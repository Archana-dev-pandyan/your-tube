import mongoose from "mongoose";

const watchUsageSchema = new mongoose.Schema({
  userid: { type: mongoose.Schema.Types.ObjectId, required: true },
  dayKey: { type: String, required: true },
  seconds: { type: Number, default: 0 },
});
watchUsageSchema.index({ userid: 1, dayKey: 1 }, { unique: true });

export default mongoose.model("watchusage", watchUsageSchema);