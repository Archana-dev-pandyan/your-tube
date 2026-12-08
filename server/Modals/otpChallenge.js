import mongoose from "mongoose";

const otpChallengeSchema = new mongoose.Schema(
  {
    userid: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true },
    deviceId: { type: String, required: true },
    otpHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    attempts: { type: Number, default: 0 },
    resendCount: { type: Number, default: 0 },
    lastSentAt: Date,
    reasons: [String],
    freshLogin: { type: Boolean, default: false },
    used: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// MongoDB deletes old challenges automatically an hour after expiry
otpChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 3600 });

export default mongoose.model("otpchallenge", otpChallengeSchema);