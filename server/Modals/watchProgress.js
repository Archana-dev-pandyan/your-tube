import mongoose from "mongoose";

const watchProgressSchema = new mongoose.Schema(
  {
    userid: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true },
    videoid: { type: mongoose.Schema.Types.ObjectId, ref: "videofiles", required: true },
    position: { type: Number, default: 0 },
    duration: { type: Number, default: 0 },
    percent: { type: Number, default: 0 },
    completed: { type: Boolean, default: false },
    lastWatchedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

watchProgressSchema.index({ userid: 1, videoid: 1 }, { unique: true });

export default mongoose.model("watchprogress", watchProgressSchema);