import { Transform } from "stream";
import { pipeline } from "stream";
import fs from "fs";
import path from "path";
import jwt from "jsonwebtoken";
import UAParser from "ua-parser-js";
import { fileURLToPath } from "url";
import { DAILY_DOWNLOADS, PLAN_RANK } from "../config/plans.js";
import download from "../Modals/download.js";
import downloadQuota from "../Modals/downloadQuota.js";
import users from "../Modals/Auth.js";
import video from "../Modals/video.js";


const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ROOT = path.resolve(__dirname, "..");

const MAX_DEVICES = 3;
const REQUIRE_REGISTERED_DEVICE = true; // set false to switch the device rule off
const STALE_MINUTES = 15;

// Same pattern as your comment controller
const getAuthenticatedUser = async (req) => {
  const email = req.firebaseUser?.email;
  if (!email) return null;
  return await users.findOne({ email });
};

// Expired plans count as Free immediately, even before Task 3's cleanup job exists
const getEffectivePlan = (user) => {
  if (
    user.plan &&
    user.plan !== "free" &&
    user.planExpiry &&
    new Date(user.planExpiry) > new Date()
  ) {
    return user.plan;
  }
  return "free";
};

const istDay = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

const getIp = (req) =>
  (req.headers["x-forwarded-for"]?.split(",")[0] || req.socket.remoteAddress || "").trim();

// Works with "uploads/xxx.mp4" (what multer saved) from any start folder
const resolveVideoPath = (v) =>
  v?.filepath ? path.resolve(SERVER_ROOT, v.filepath) : null;

// Atomic: only increments while under the limit, so two devices can't both take the last slot
const reserveSlot = async (userid, dayKey, limit) => {
  try {
    const doc = await downloadQuota.findOneAndUpdate(
      { userid, dayKey, used: { $lt: limit } },
      { $inc: { used: 1 } },
      { upsert: true, new: true }
    );
    return !!doc;
  } catch (error) {
    if (error.code === 11000) return false; // row exists and is already at the limit
    throw error;
  }
};

const releaseSlot = (userid, dayKey) =>
  downloadQuota.updateOne(
    { userid, dayKey, used: { $gt: 0 } },
    { $inc: { used: -1 } }
  );

// Downloads stuck in "started" (tab closed, server restart) -> interrupted + quota refunded
const cleanupStale = async (userid) => {
  const cutoff = new Date(Date.now() - STALE_MINUTES * 60 * 1000);
  const stale = await download.find({
    userid,
    status: "started",
    createdAt: { $lt: cutoff },
  });

  for (const item of stale) {
    item.status = "interrupted";
    if (item.countsAgainstQuota) {
      await releaseSlot(userid, item.dayKey);
      item.countsAgainstQuota = false;
    }
    await item.save();
  }
};

// START DOWNLOAD
export const startDownload = async (req, res) => {
  try {
    const authenticatedUser = await getAuthenticatedUser(req);
    if (!authenticatedUser) {
      return res.status(401).json({ message: "User not found" });
    }

    const deviceId = req.headers["x-device-id"];
    if (!deviceId) {
      return res.status(400).json({ message: "Device ID missing" });
    }

    // 1. Subscription -> plan -> daily limit
    const plan = getEffectivePlan(authenticatedUser);
    const limit = DAILY_DOWNLOADS[plan];
    const dayKey = istDay();

    // 2. Video exists and its file is accessible
    const videoDoc = await video.findById(req.params.videoId);
    if (!videoDoc) {
      return res.status(404).json({ message: "Video not found" });
    }
           const needed = String(videoDoc.requiredPlan || "free").trim().toLowerCase();
    if (needed in PLAN_RANK && PLAN_RANK[plan] < PLAN_RANK[needed]) {
      return res.status(403).json({
        message: `This is a ${needed} plan video. Please upgrade to download it.`,
      });
    }

    const filePath = resolveVideoPath(videoDoc);
    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).json({
        message: "Video file is not available for download",
      });
    }

    // 3. Registered devices = distinct devices already used for downloads
    if (REQUIRE_REGISTERED_DEVICE) {
      const devices = await download.distinct("deviceId", {
        userid: authenticatedUser._id,
      });

      if (!devices.includes(deviceId) && devices.length >= MAX_DEVICES) {
        return res.status(403).json({
          message: `Downloads are limited to ${MAX_DEVICES} registered devices.`,
        });
      }
    }

    await cleanupStale(authenticatedUser._id);

    // 4. Duplicate / refresh: same video, same day, already counted -> reuse, no extra quota
    let record = await download.findOne({
      userid: authenticatedUser._id,
      videoid: videoDoc._id,
      dayKey,
      countsAgainstQuota: true,
      status: { $in: ["started", "completed"] },
    });

    if (!record) {
      // 5. Atomic quota reservation (handles simultaneous multi-device requests)
      const reserved = await reserveSlot(authenticatedUser._id, dayKey, limit);

      if (!reserved) {
        return res.status(429).json({
          message:
            plan === "free"
              ? "Free users can download only 1 video per day. Upgrade for more."
              : `Daily download limit (${limit}) reached. Resets at midnight IST.`,
        });
      }

      const ua = new UAParser(req.headers["user-agent"]).getResult();

      record = await download.create({
        userid: authenticatedUser._id,
        videoid: videoDoc._id,
        videotitle: videoDoc.videotitle,
        fileSize: fs.statSync(filePath).size,
        plan,
        dayKey,
        ip: getIp(req),
        browser: `${ua.browser.name || "Unknown"} ${ua.browser.version || ""}`.trim(),
        os: ua.os.name || "Unknown",
        deviceType: ua.device.type || "desktop",
        deviceId,
      });
    } else if (record.status === "completed") {
      record.status = "started"; // downloading the same file again today is free
      await record.save();
    }

    // 6. Short-lived signed token authorizes the real file request
    const token = jwt.sign(
      { did: String(record._id), uid: String(authenticatedUser._id) },
      process.env.DOWNLOAD_SECRET,
      { expiresIn: "2m" }
    );

    return res.status(200).json({ url: `/download/file/${token}` });
  } catch (error) {
    console.error("Start download error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

// STREAM FILE (no verifyToken: a browser navigation can't send the Authorization header,
// so the signed token is the authorization)
export const streamFile = async (req, res) => {
  let payload;

  try {
    payload = jwt.verify(req.params.token, process.env.DOWNLOAD_SECRET);
  } catch {
    return res.status(401).json({ message: "Download link expired" });
  }

  try {
    const record = await download.findOne({
      _id: payload.did,
      userid: payload.uid,
      status: "started",
    });

    if (!record) {
      return res.status(410).json({ message: "Download link already used" });
    }

    const videoDoc = await video.findById(record.videoid);
    const filePath = resolveVideoPath(videoDoc);

    if (!filePath || !fs.existsSync(filePath)) {
      record.status = "failed";
      if (record.countsAgainstQuota) {
        await releaseSlot(record.userid, record.dayKey);
        record.countsAgainstQuota = false;
      }
      await record.save();
      return res.status(404).json({ message: "File missing" });
    }

    // When the connection closes, decide completed vs interrupted
    res.on("close", async () => {
      try {
        const finished = res.writableFinished;
        const fresh = await download.findById(record._id);
        if (!fresh || fresh.status !== "started") return;

        fresh.status = finished ? "completed" : "interrupted";

        if (!finished && fresh.countsAgainstQuota) {
          await releaseSlot(fresh.userid, fresh.dayKey); // interrupted costs no quota
          fresh.countsAgainstQuota = false;
        }
        await fresh.save();
      } catch (error) {
        console.error("Download close handler error:", error);
      }
    });

      const safeName =
      (videoDoc.videotitle || "video").replace(/[^\w\- ]+/g, "").trim() || "video";
    const fileName = `${safeName}${path.extname(filePath) || ".mp4"}`;

    // TEMPORARY: slow download so you can cancel it mid-way (testing only)
    if (process.env.DOWNLOAD_SLOW_TEST === "true") {
      res.setHeader("Content-Type", "video/mp4");
      res.setHeader("Content-Length", fs.statSync(filePath).size);
      res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);

      const slow = new Transform({
        transform(chunk, enc, cb) {
          setTimeout(() => cb(null, chunk), 200); // ~300 KB/s
        },
      });

      return pipeline(
        fs.createReadStream(filePath, { highWaterMark: 64 * 1024 }),
        slow,
        res,
        () => {} // errors on cancel are expected
      );
    }

    return res.download(filePath, fileName);
  } catch (error) {
    console.error("Stream file error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

// MY DOWNLOADS (history + remaining quota)
export const getMyDownloads = async (req, res) => {
  try {
    const authenticatedUser = await getAuthenticatedUser(req);
    if (!authenticatedUser) {
      return res.status(401).json({ message: "User not found" });
    }

    const plan = getEffectivePlan(authenticatedUser);
    const limit = DAILY_DOWNLOADS[plan];

    const quota = await downloadQuota.findOne({
      userid: authenticatedUser._id,
      dayKey: istDay(),
    });
    const used = quota?.used || 0;

        const list = await download
      .find({ userid: authenticatedUser._id })
      .populate("videoid", "filepath")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      plan,
      dailyLimit: limit,
      used,
      remaining: Math.max(limit - used, 0),
            downloads: list.map((item) => ({
        id: item._id,
        videoId: item.videoid?._id || item.videoid,
        title: item.videotitle,
        filepath: item.videoid?.filepath || null,
        downloadedAt: item.createdAt,
        status: item.status,
        fileSize: item.fileSize,
        planUsed: item.plan,
      })),
    });
  } catch (error) {
    console.error("Get downloads error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};