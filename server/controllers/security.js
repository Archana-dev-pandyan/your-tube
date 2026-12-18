import crypto from "crypto";
import mongoose from "mongoose";
import UAParser from "ua-parser-js";
import users from "../Modals/Auth.js";
import loginHistory from "../Modals/loginHistory.js";
import { adminAuth } from "../config/firebaseAdmin.js";
import trustedDevice from "../Modals/trustedDevice.js";
import otpChallenge from "../Modals/otpChallenge.js";
import { sendOtpMail } from "../utils/mailer.js";

const TRUST_DAYS = Number(process.env.TRUSTED_DEVICE_DAYS || 30);
const OTP_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const MAX_RESENDS = 3;
const RESEND_COOLDOWN_MS = 30 * 1000;

// ---------- helpers ----------
const getAuthenticatedUser = async (req) => {
  const email = req.firebaseUser?.email;
  if (!email) return null;
  return await users.findOne({ email });
};

// 5:00 AM to 11:59 AM IST = light, everything else = dark
const themeForNow = () => {
  const hour = process.env.THEME_TEST_HOUR
    ? Number(process.env.THEME_TEST_HOUR) // optional override, for testing only
    : Number(
        new Date().toLocaleString("en-GB", {
          timeZone: "Asia/Kolkata",
          hour: "numeric",
          hourCycle: "h23",
        })
      );
  return hour >= 5 && hour < 12 ? "light" : "dark";
};

const getIp = (req) =>
  (req.headers["x-forwarded-for"]?.split(",")[0] || req.socket.remoteAddress || "")
    .trim()
    .replace(/^::ffff:/, "");

const isPrivateIp = (ip) =>
  !ip ||
  ip === "::1" ||
  ip === "127.0.0.1" ||
  /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);

// Free HTTPS IP lookup. On localhost it returns the caller's public IP instead.
const lookupLocation = async (ip) => {
  try {
    const url = isPrivateIp(ip)
      ? "https://ipwho.is/"
      : `https://ipwho.is/${encodeURIComponent(ip)}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(4000) });
    const data = await response.json();
    if (!data.success) throw new Error("lookup failed");
    return {
      ip: data.ip || ip,
      city: data.city || "Unknown",
      state: data.region || "Unknown",
      country: data.country || "Unknown",
      latitude: data.latitude,
      longitude: data.longitude,
    };
  } catch {
    return { ip, city: "Unknown", state: "Unknown", country: "Unknown" };
  }
};

const buildContext = async (req) => {
  const ua = new UAParser(req.headers["user-agent"]).getResult();
  const geo = await lookupLocation(getIp(req));

  return {
    deviceId: req.headers["x-device-id"] || "",
    ...geo,
    browser: ua.browser.name || "Unknown",
    browserVersion: ua.browser.version || "",
    os: `${ua.os.name || "Unknown"} ${ua.os.version || ""}`.trim(),
    deviceType:
      ua.device.type === "mobile" ? "Mobile" : ua.device.type === "tablet" ? "Tablet" : "Desktop",
    deviceModel: [ua.device.vendor, ua.device.model].filter(Boolean).join(" "),
  };
};

const locKey = (ctx) => `${ctx.city}|${ctx.state}`;

const recordLogin = (user, ctx, status, reason = "") =>
  loginHistory.create({
    userid: user._id,
    status,
    reason,
    ip: ctx.ip,
    browser: ctx.browser,
    browserVersion: ctx.browserVersion,
    os: ctx.os,
    deviceType: ctx.deviceType,
    deviceModel: ctx.deviceModel,
    deviceId: ctx.deviceId,
    city: ctx.city,
    state: ctx.state,
    country: ctx.country,
    latitude: ctx.latitude,
    longitude: ctx.longitude,
  });

const hashOtp = (otp) =>
  crypto
    .createHmac("sha256", process.env.OTP_SECRET || process.env.DOWNLOAD_SECRET || "dev-secret")
    .update(String(otp))
    .digest("hex");

const safeEqual = (a, b) =>
  a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

const generateOtp = () => String(crypto.randomInt(100000, 1000000));

const maskEmail = (email) => {
  const [name, domain] = email.split("@");
  return `${name.slice(0, 2)}***@${domain}`;
};

const deliverOtp = async (user, otp, reasons) => {
  if (process.env.OTP_DEV_LOG === "true") {
    console.log(`[DEV] OTP for ${user.email}: ${otp}`);
  }
  try {
    await sendOtpMail(user.email, otp, reasons);
  } catch (error) {
    if (process.env.OTP_DEV_LOG !== "true") throw error;
    console.error("OTP email failed (dev mode, continuing):", error.message);
  }
};

const upsertTrustedDevice = (user, ctx) =>
  trustedDevice.findOneAndUpdate(
    { userid: user._id, deviceId: ctx.deviceId },
    {
      $set: {
        browser: `${ctx.browser} ${ctx.browserVersion}`.trim(),
        os: ctx.os,
        deviceType: ctx.deviceType,
        deviceModel: ctx.deviceModel,
        trustedUntil: new Date(Date.now() + TRUST_DAYS * 86400000),
        lastUsedAt: new Date(),
        revoked: false,
      },
           $addToSet: {
        ips: ctx.ip,
        ...(ctx.city !== "Unknown" && ctx.state !== "Unknown"
          ? { locations: locKey(ctx) }
          : {}),
      },
    },
    { upsert: true, new: true }
  );

// Theme is set automatically at a fresh login, unless the user chose one manually
const finalizeLogin = async (user, freshLogin) => {
  const before = user.theme;
  if (!user.theme || (freshLogin && user.themeSource !== "manual")) {
    user.theme = themeForNow();
    await user.save();
  }
  // TEMPORARY: remove after testing
  console.log("[theme]", {
    freshLogin,
    themeSource: user.themeSource,
    before,
    after: user.theme,
    hourOverride: process.env.THEME_TEST_HOUR || null,
  });
  return user;
};

const evaluateRisk = async (user, ctx) => {
  const trusted = await trustedDevice.findOne({
    userid: user._id,
    deviceId: ctx.deviceId,
    revoked: false,
  });

  const reasons = [];

  if (!trusted || trusted.trustedUntil < new Date()) {
    reasons.push("New or untrusted browser/device");
  } else {
    if (!trusted.ips.includes(ctx.ip)) reasons.push("New IP address");
       const locationKnown = ctx.city !== "Unknown" && ctx.state !== "Unknown";
    if (locationKnown && !trusted.locations.includes(locKey(ctx))) {
      reasons.push("Different city or state");
    }
  }

  return { trusted, reasons };
};

const issueChallenge = async (res, user, ctx, reasons, freshLogin) => {
  // Reuse a live challenge so double requests don't send two emails
  let challenge = await otpChallenge.findOne({
    userid: user._id,
    deviceId: ctx.deviceId,
    used: false,
    expiresAt: { $gt: new Date() },
  });

  if (!challenge) {
    const otp = generateOtp();
    challenge = await otpChallenge.create({
      userid: user._id,
      deviceId: ctx.deviceId,
      otpHash: hashOtp(otp),
      expiresAt: new Date(Date.now() + OTP_MINUTES * 60000),
      lastSentAt: new Date(),
      reasons,
      freshLogin,
    });

    try {
      await deliverOtp(user, otp, reasons);
    } catch (error) {
      await challenge.deleteOne();
      console.error("OTP delivery failed:", error.message);
      return res.status(502).json({
        message: "Could not send the verification code. Please try again.",
      });
    }

    await recordLogin(user, ctx, "otp_required", reasons.join("; "));
  }

  return res.status(200).json({
    otpRequired: true,
    challengeId: challenge._id,
    maskedEmail: maskEmail(user.email),
    reasons: challenge.reasons,
    expiresAt: challenge.expiresAt,
  });
};

// ---------- LOGIN ----------
export const secureLogin = async (req, res) => {
  try {
    const email = req.firebaseUser?.email;
    if (!email) return res.status(401).json({ message: "Authentication required" });

    const ctx = await buildContext(req);
    if (!ctx.deviceId) {
      return res.status(400).json({ message: "Device ID missing" });
    }

    const { name, image, freshLogin = false } = req.body;

    let user = await users.findOne({ email });
    if (!user) user = await users.create({ email, name, image });

    // First ever login on this account: this device becomes the baseline
    const knownDevices = await trustedDevice.countDocuments({ userid: user._id });
    const hasHistory = await loginHistory.exists({ userid: user._id });
    if (knownDevices === 0 && !hasHistory) {
      await upsertTrustedDevice(user, ctx);
      await recordLogin(user, ctx, "success", "First login, device trusted");
      return res.status(200).json({ result: await finalizeLogin(user, freshLogin) });
    }

    const { trusted, reasons } = await evaluateRisk(user, ctx);

    if (reasons.length === 0) {
      trusted.lastUsedAt = new Date();
      await trusted.save();
      await recordLogin(user, ctx, "success");
      return res.status(200).json({ result: await finalizeLogin(user, freshLogin) });
    }

    return await issueChallenge(res, user, ctx, reasons, freshLogin);
  } catch (error) {
    console.error("Secure login error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

// ---------- VERIFY OTP ----------
export const verifyOtp = async (req, res) => {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ message: "User not found" });

    const { challengeId, otp, trustDevice = true } = req.body;
    const ctx = await buildContext(req);

    if (!mongoose.Types.ObjectId.isValid(challengeId) || !/^\d{6}$/.test(String(otp))) {
      return res.status(400).json({ message: "Enter the 6-digit code" });
    }

    const challenge = await otpChallenge.findOne({
      _id: challengeId,
      userid: user._id,
      deviceId: ctx.deviceId,
      used: false,
    });

    if (!challenge || challenge.expiresAt < new Date()) {
      return res.status(410).json({ message: "Code expired. Please request a new one." });
    }

    if (challenge.attempts >= MAX_ATTEMPTS) {
      return res.status(429).json({ message: "Too many wrong attempts. Request a new code." });
    }

    if (!safeEqual(hashOtp(otp), challenge.otpHash)) {
      challenge.attempts += 1;
      await challenge.save();
      await recordLogin(user, ctx, "otp_failed", `Wrong code (attempt ${challenge.attempts})`);
      const left = MAX_ATTEMPTS - challenge.attempts;
      return res.status(400).json({
        message: left > 0 ? `Incorrect code. ${left} attempt(s) left.` : "Too many wrong attempts. Request a new code.",
      });
    }

    challenge.used = true;
    await challenge.save();

    if (trustDevice) await upsertTrustedDevice(user, ctx);
    await recordLogin(user, ctx, "otp_verified", trustDevice ? "Device trusted" : "Not trusted");

    return res.status(200).json({ result: await finalizeLogin(user, challenge.freshLogin) });
  } catch (error) {
    console.error("Verify OTP error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

// ---------- RESEND OTP ----------
export const resendOtp = async (req, res) => {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ message: "User not found" });

    const { challengeId } = req.body;
    const deviceId = req.headers["x-device-id"];

    if (!mongoose.Types.ObjectId.isValid(challengeId)) {
      return res.status(400).json({ message: "Invalid request" });
    }

    const challenge = await otpChallenge.findOne({
      _id: challengeId,
      userid: user._id,
      deviceId,
      used: false,
    });

    if (!challenge) return res.status(404).json({ message: "Request not found. Please sign in again." });

    if (challenge.resendCount >= MAX_RESENDS) {
      return res.status(429).json({ message: "Resend limit reached. Please sign in again later." });
    }

    const wait = RESEND_COOLDOWN_MS - (Date.now() - new Date(challenge.lastSentAt).getTime());
    if (wait > 0) {
      return res.status(429).json({
        message: `Please wait ${Math.ceil(wait / 1000)} seconds before requesting another code.`,
      });
    }

    const otp = generateOtp();
    challenge.otpHash = hashOtp(otp);
    challenge.expiresAt = new Date(Date.now() + OTP_MINUTES * 60000);
    challenge.attempts = 0;
    challenge.resendCount += 1;
    challenge.lastSentAt = new Date();
    await challenge.save();

    await deliverOtp(user, otp, challenge.reasons);

    return res.status(200).json({ message: "A new code has been sent." });
  } catch (error) {
    console.error("Resend OTP error:", error);
    return res.status(500).json({ message: "Could not resend the code" });
  }
};

// ---------- THEME (manual change) ----------
export const setTheme = async (req, res) => {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ message: "User not found" });

    const { theme } = req.body;
    if (!["light", "dark"].includes(theme)) {
      return res.status(400).json({ message: "Theme must be light or dark" });
    }

    user.theme = theme;
    user.themeSource = "manual";
    await user.save();

    return res.status(200).json({ result: user });
  } catch (error) {
    console.error("Set theme error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

// ---------- ACCOUNT SECURITY PAGE ----------
export const getSecurityOverview = async (req, res) => {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ message: "User not found" });

    const currentDeviceId = req.headers["x-device-id"];

    const history = await loginHistory
      .find({ userid: user._id })
      .sort({ createdAt: -1 })
      .limit(50);

    const devices = await trustedDevice
      .find({ userid: user._id, revoked: false })
      .sort({ lastUsedAt: -1 });

    return res.status(200).json({
      history,
      devices: devices.map((d) => ({
        id: d._id,
        browser: d.browser,
        os: d.os,
        deviceType: d.deviceType,
        deviceModel: d.deviceModel,
        trustedUntil: d.trustedUntil,
        lastUsedAt: d.lastUsedAt,
        current: d.deviceId === currentDeviceId,
      })),
    });
  } catch (error) {
    console.error("Security overview error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

export const revokeDevice = async (req, res) => {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ message: "User not found" });

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid device ID" });
    }

    await trustedDevice.updateOne(
      { _id: req.params.id, userid: user._id },
      { revoked: true }
    );

    return res.status(200).json({ message: "Device removed" });
  } catch (error) {
    console.error("Revoke device error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

// SIGN OUT EVERYWHERE: ends every login session and removes all trusted devices
export const signOutEverywhere = async (req, res) => {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ message: "User not found" });

    await trustedDevice.updateMany({ userid: user._id }, { revoked: true });
    await adminAuth.revokeRefreshTokens(req.firebaseUser.uid);

    const ctx = await buildContext(req);
    await recordLogin(user, ctx, "session_revoked", "Signed out of all devices");

    return res.status(200).json({ message: "Signed out of all devices" });
  } catch (error) {
    console.error("Sign out everywhere error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};