import mongoose from "mongoose";

const quotaSchema = new mongoose.Schema({
  userid: { type: mongoose.Schema.Types.ObjectId, required: true },
  dayKey: { type: String, required: true },
  used: { type: Number, default: 0 },
});

// This unique index is what makes the atomic limit check safe
quotaSchema.index({ userid: 1, dayKey: 1 }, { unique: true });

export default mongoose.model("downloadquota", quotaSchema);