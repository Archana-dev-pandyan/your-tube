import video from "../Modals/video.js";
import users from "../Modals/Auth.js";
import watchUsage from "../Modals/watchUsage.js";
import { PLAN_RANK, getFreeWatchSeconds } from "../config/plans.js";
import { v2 as cloudinary } from "cloudinary";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// tolerates "Gold", " gold " and unknown values (treated as free)
const requiredPlanOf = (v) => {
  const p = String(v.requiredPlan || "free").trim().toLowerCase();
  return p in PLAN_RANK ? p : "free";
};

const planOf = (u) =>
  u?.plan && u.plan !== "free" && u.planExpiry && new Date(u.planExpiry) > new Date()
    ? u.plan
    : "free";

const istDay = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

// uploads to Cloudinary when it is configured, otherwise keeps the local-disk behaviour
export const uploadvideo = async (req, res) => {
  if (req.file === undefined) {
    return res.status(404).json({ message: "plz upload a mp4 video file only" });
  }

  const useCloud = !!process.env.CLOUDINARY_CLOUD_NAME;

  try {
    let storedPath = req.file.path;
    let storedSize = req.file.size;

    if (useCloud) {
      cloudinary.config({
        cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
        api_key: process.env.CLOUDINARY_API_KEY,
        api_secret: process.env.CLOUDINARY_API_SECRET,
      });
           const result = await cloudinary.uploader.upload(req.file.path, {
        resource_type: "video",
        folder: "yourtube",
      });
      if (!result?.secure_url) throw new Error("Cloudinary returned no link");
      storedPath = result.secure_url;
      storedSize = result.bytes || req.file.size;
      storedPath = result.secure_url;
      storedSize = result.bytes || req.file.size;
    }

    const file = new video({
      videotitle: req.body.videotitle,
      filename: req.file.originalname,
      filepath: storedPath,
      filetype: req.file.mimetype,
      filesize: storedSize,
      videochanel: req.body.videochanel,
      uploader: req.body.uploader,
    });
    await file.save();
    return res.status(201).json("file uploaded successfully");
  } catch (error) {
    console.error("Upload error:", error?.message || error);
    return res.status(500).json({ message: "Upload failed. Please try again." });
  } finally {
    if (useCloud) fs.promises.unlink(req.file.path).catch(() => {});
  }
};

// premium videos are listed without their file path, so the file cannot be opened directly
export const getallvideo = async (req, res) => {
  try {
    const files = await video.find().lean();
    return res.status(200).send(
      files.map((f) => {
        const needed = requiredPlanOf(f);
        return needed !== "free"
          ? { ...f, filepath: "", locked: true, requiredPlan: needed }
          : f;
      })
    );
  } catch (error) {
    console.error(" error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

// can this viewer watch this video? premium videos only reveal the file path if allowed
export const getVideoAccess = async (req, res) => {
  try {
    const v = await video.findById(req.params.id);
    if (!v) return res.status(404).json({ message: "Video not found" });

    const email = req.firebaseUser?.email;
    const user = email ? await users.findOne({ email }) : null;
    const plan = planOf(user);
    const required = requiredPlanOf(v);
    const allowed = PLAN_RANK[plan] >= PLAN_RANK[required];

        const remote = /^https?:\/\//i.test(v.filepath || "");
    const fileMissing =
      allowed &&
      !remote &&
      !(v.filepath && fs.existsSync(path.resolve(SERVER_ROOT, v.filepath)));

    // TEMPORARY: remove after testing


    let watchedSeconds = 0;
    if (user && plan === "free") {
      const usage = await watchUsage.findOne({ userid: user._id, dayKey: istDay() });
      watchedSeconds = usage?.seconds || 0;
    }

    return res.status(200).json({
      allowed,
      requiredPlan: required,
      plan,
      fileMissing,
      filepath: allowed ? v.filepath : null,
      freeLimitSeconds: user && plan === "free" ? getFreeWatchSeconds() : null,
      watchedSeconds,
    });
  } catch (error) {
    console.error("Video access error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

// the player reports watched seconds; Free users have a daily limit
export const addWatchTime = async (req, res) => {
  try {
    const email = req.firebaseUser?.email;
    const user = email ? await users.findOne({ email }) : null;
    if (!user) return res.status(401).json({ message: "User not found" });

    if (planOf(user) !== "free") {
      return res.status(200).json({ limitReached: false, unlimited: true });
    }

    const seconds = Math.min(Math.max(Number(req.body.seconds) || 0, 0), 15);
    const usage = await watchUsage.findOneAndUpdate(
      { userid: user._id, dayKey: istDay() },
      { $inc: { seconds } },
      { upsert: true, new: true }
    );
    const limit = getFreeWatchSeconds();

    return res.status(200).json({
      limitReached: usage.seconds >= limit,
      watchedSeconds: usage.seconds,
      limitSeconds: limit,
    });
  } catch (error) {
    console.error("Watch time error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};