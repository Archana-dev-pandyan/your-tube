import mongoose from "mongoose";

const meetingSchema = new mongoose.Schema(
  {
    roomId: { type: String, required: true, unique: true },
    hostid: { type: String, required: true },
    type: { type: String, enum: ["one-to-one", "group"], default: "group" },
    maxParticipants: { type: Number, default: 6 },
    startedAt: Date,
    endedAt: Date,
  },
  { timestamps: true }
);

export default mongoose.model("meeting", meetingSchema);