import mongoose from "mongoose";

const loginHistorySchema = new mongoose.Schema(
  {
    userid: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true, index: true },
    status: {
      type: String,
      enum: ["success", "otp_required", "otp_verified", "otp_failed","session_revoked"],
      required: true,
    },
    reason: String,
    ip: String,
    browser: String,
    browserVersion: String,
    os: String,
    deviceType: String,
    deviceModel: String,
    deviceId: String,
    city: String,
    state: String,
    country: String,
    latitude: Number,
    longitude: Number,
  },
  { timestamps: true }
);

export default mongoose.model("loginhistory", loginHistorySchema);