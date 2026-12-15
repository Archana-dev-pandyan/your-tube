
import mongoose from "mongoose";

const translationSchema = new mongoose.Schema(
  {
    language: { type: String, required: true },
    translatedText: { type: String, required: true },
    translatedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const editHistorySchema = new mongoose.Schema(
  {
    previousText: { type: String, required: true },
    editedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const commentSchema = new mongoose.Schema(
  {
    // Comment author and video
    userid: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "user",
      required: true,
    },

    videoid: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "videofiles",
      required: true,
    },

    // Comment content
    commentbody: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },

    usercommented: {
      type: String,
      required: true,
    },

    commentedon: {
      type: Date,
      default: Date.now,
    },

    // Editing information
    isEdited: {
      type: Boolean,
      default: false,
    },

    editedAt: {
      type: Date,
      default: null,
    },

    editHistory: [editHistorySchema],

    // Replies
    parentComment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "comment",
      default: null,
    },

    // Likes and dislikes
    likes: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: "user",
    }],

    dislikes: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: "user",
    }],

    // User mentions
    mentions: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: "user",
    }],

    // Translation cache
    translations: [translationSchema],

    // User information
    userLocation: {
      type: String,
      default: "",
    },

    profileImage: {
      type: String,
      default: "",
    },

    // Moderation
    status: {
      type: String,
      enum: ["visible", "flagged", "hidden", "deleted"],
      default: "visible",
    },

    reportsCount: {
      type: Number,
      default: 0,
    },

    flaggedForReview: { type: Boolean, default: false },

    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

commentSchema.index({ videoid: 1, commentedon: -1 });
commentSchema.index({ parentComment: 1 });

export default mongoose.model("comment", commentSchema);
