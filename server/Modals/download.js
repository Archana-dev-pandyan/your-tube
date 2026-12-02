import mongoose from "mongoose";

const downloadSchema = new mongoose.Schema(
  {
    userid: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true, index: true },
    videoid: { type: mongoose.Schema.Types.ObjectId, ref: "videofiles", required: true },
    // snapshots, so history survives even if the video is later deleted
    videotitle: String,
    fileSize: Number,
    plan: String,
    dayKey: { type: String, index: true }, // IST date, e.g. 2026-12-02
    status: {
      type: String,
      enum: ["started", "completed", "failed", "interrupted"],
      default: "started",
    },
    countsAgainstQuota: { type: Boolean, default: true },
    ip: String,
    browser: String,
    os: String,
    deviceType: String,
    deviceId: String,
  },
  { timestamps: true } // createdAt = download date/time
);

export default mongoose.model("download", downloadSchema);