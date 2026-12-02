import mongoose from "mongoose";

const commentReportSchema = new mongoose.Schema(
  {
    commentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "comment",
      required: true,
    },

    reportedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "user",
      required: true,
    },

    reason: {
      type: String,
      enum: ["spam", "harassment", "offensive", "other"],
      required: true,
    },

    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },

    status: {
      type: String,
      enum: ["pending", "reviewed", "dismissed", "action_taken"],
      default: "pending",
    },
    reviewedBy: {
  type: mongoose.Schema.Types.ObjectId,
  ref: "user",
  default: null,
},

reviewedAt: {
  type: Date,
  default: null,
},

adminNote: {
  type: String,
  trim: true,
  maxlength: 500,
  default: "",
},
  },
  { timestamps: true }
);

// Prevent the same user from reporting the same comment twice
commentReportSchema.index(
  { commentId: 1, reportedBy: 1 },
  { unique: true }
);

export default mongoose.model("commentReport", commentReportSchema);