
import mongoose from "mongoose";

const videochema = mongoose.Schema(
  {
    videotitle: { type: String, required: true },
    filename: { type: String, required: true },
    filetype: { type: String, required: true },
    filepath: { type: String, required: true },
    filesize: { type: String, required: true },
    videochanel: { type: String, required: true },
    requiredPlan: { type: String, enum: ["free","bronze","silver","gold"], default: "free" },
    Like: { type: Number, default: 0 },
    views: { type: Number, default: 0 },
    uploader: { type: String },
        requiredPlan: {
      type: String,
      enum: ["free", "bronze", "silver", "gold"],
      default: "free",
    },
    subtitles: [{ label: String, srclang: String, src: String }],
  },
  {
    timestamps: true,
  }
);

export default mongoose.model("videofiles", videochema);
