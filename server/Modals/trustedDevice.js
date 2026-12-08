import mongoose from "mongoose";

const trustedDeviceSchema = new mongoose.Schema(
  {
    userid: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true },
    deviceId: { type: String, required: true },
    browser: String,
    os: String,
    deviceType: String,
    deviceModel: String,
    ips: [String],
    locations: [String], // "city|state"
    trustedUntil: Date,
    lastUsedAt: Date,
    revoked: { type: Boolean, default: false },
  },
  { timestamps: true }
);

trustedDeviceSchema.index({ userid: 1, deviceId: 1 }, { unique: true });

export default mongoose.model("trusteddevice", trustedDeviceSchema);