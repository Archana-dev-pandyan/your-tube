import mongoose from "mongoose";
import users from "../Modals/Auth.js";
import watchProgress from "../Modals/watchProgress.js";

const COMPLETE_PERCENT = 90; // configurable: watched % at which a video counts as completed

const getAuthenticatedUser = async (req) => {
  const email = req.firebaseUser?.email;
  if (!email) return null;
  return await users.findOne({ email });
};

export const getProgress = async (req, res) => {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ message: "User not found" });

    const { videoId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(videoId)) {
      return res.status(400).json({ message: "Invalid video ID" });
    }

    const progress = await watchProgress.findOne({ userid: user._id, videoid: videoId });

    return res.status(200).json({
      position: progress?.position || 0,
      duration: progress?.duration || 0,
      percent: progress?.percent || 0,
      completed: progress?.completed || false,
    });
  } catch (error) {
    console.error("Get progress error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

export const saveProgress = async (req, res) => {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ message: "User not found" });

    const { videoId } = req.params;
    const position = Number(req.body.position);
    const duration = Number(req.body.duration);

    if (!mongoose.Types.ObjectId.isValid(videoId)) {
      return res.status(400).json({ message: "Invalid video ID" });
    }
    if (!Number.isFinite(position) || !Number.isFinite(duration) || position < 0 || duration <= 0) {
      return res.status(400).json({ message: "Invalid progress values" });
    }

    const percent = Math.min((position / duration) * 100, 100);
    const existing = await watchProgress.findOne({ userid: user._id, videoid: videoId });

    const progress = await watchProgress.findOneAndUpdate(
      { userid: user._id, videoid: videoId },
      {
        $set: {
          position: Math.min(position, duration),
          duration,
          percent,
          // once completed, it stays completed
          completed: existing?.completed || percent >= COMPLETE_PERCENT,
          lastWatchedAt: new Date(),
        },
      },
      { upsert: true, new: true }
    );

    return res.status(200).json({ completed: progress.completed });
  } catch (error) {
    console.error("Save progress error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};