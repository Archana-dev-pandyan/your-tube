import "dotenv/config";
import mongoose from "mongoose";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { v2 as cloudinary } from "cloudinary";
import video from "./Modals/video.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

await mongoose.connect(process.env.DB_URL);

// only videos that have a local path (skips ones already moved, and broken records)
const docs = await video.find({
  filepath: { $type: "string", $not: /^https?:\/\// },
});
console.log(`${docs.length} video(s) to move`);

for (const d of docs) {
  const abs = path.resolve(ROOT, d.filepath);

  if (!fs.existsSync(abs)) {
    console.log("SKIPPED (file not on this computer):", d.videotitle, d.filepath);
    continue;
  }

  try {
    const r = await cloudinary.uploader.upload(abs, {
      resource_type: "video",
      folder: "yourtube",
    });

    if (!r?.secure_url) {
      console.log("FAILED (no link returned):", d.videotitle, Object.keys(r || {}));
      continue;
    }

    d.filepath = r.secure_url;
    d.filesize = String(r.bytes || d.filesize || "");
    await d.save();
    console.log("MOVED:", d.videotitle);
  } catch (error) {
    console.log("FAILED:", d.videotitle, "-", error?.message || error);
  }
}

await mongoose.disconnect();
console.log("Done");