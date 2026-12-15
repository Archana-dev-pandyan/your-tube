import crypto from "crypto";
import meeting from "../Modals/meeting.js";
import users from "../Modals/Auth.js";

const MAX_GROUP = 6;
const LETTERS = "abcdefghijkmnpqrstuvwxyz23456789";
const part = (n) =>
  Array.from({ length: n }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join("");

const getAuthenticatedUser = async (req) => {
  const email = req.firebaseUser?.email;
  if (!email) return null;
  return await users.findOne({ email });
};

export const createMeeting = async (req, res) => {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ message: "User not found" });

    const type = req.body.type === "one-to-one" ? "one-to-one" : "group";
    const roomId = `${part(3)}-${part(4)}-${part(3)}`;

    await meeting.create({
      roomId,
      hostid: String(user._id),
      type,
      maxParticipants: type === "one-to-one" ? 2 : MAX_GROUP,
    });

    return res.status(201).json({ roomId, type });
  } catch (error) {
    console.error("Create meeting error:", error);
    return res.status(500).json({ message: "Could not create the meeting" });
  }
};

export const getMeeting = async (req, res) => {
  try {
    const meet = await meeting.findOne({ roomId: req.params.roomId });
    if (!meet) return res.status(404).json({ message: "Meeting not found" });

    return res.status(200).json({
      roomId: meet.roomId,
      type: meet.type,
      maxParticipants: meet.maxParticipants,
      ended: !!meet.endedAt,
    });
  } catch (error) {
    console.error("Get meeting error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};