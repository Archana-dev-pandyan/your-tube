import { franc } from "franc";
import comment from "../Modals/comment.js";
import users from "../Modals/Auth.js";
import mongoose from "mongoose";
import commentReport from "../Modals/commentReport.js";
import fetch from "node-fetch";


const EDIT_DELETE_LIMIT = 30 * 60 * 1000; // 30 minutes

const getAuthenticatedUser = async (req) => {
  const email = req.firebaseUser?.email;

  if (!email) return null;

  return await users.findOne({ email });
};
// Basic profanity filter
const PROFANITY_WORDS = [
  "fuck",
  "shit",
  "bitch",
  "asshole",
  "bastard",
];

const containsProfanity = (text) => {
  const normalizedText = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ");

  const words = normalizedText.split(/\s+/);

  return words.some((word) => PROFANITY_WORDS.includes(word));
};

// Normalize comments for duplicate checking
const normalizeComment = (text) =>
  text.toLowerCase().replace(/\s+/g, " ").trim();

// Detect excessive repeated characters
const hasRepeatedCharacters = (text) =>
  /(.)\1{6,}/u.test(text);

// Detect excessive emojis
const hasExcessiveEmojis = (text) => {
  const emojis = text.match(/\p{Extended_Pictographic}/gu) || [];
  return emojis.length > 10;
};

// Detect suspicious links and excessive URLs
const hasSuspiciousLinks = (text) => {
  const dangerousPatterns = /(javascript:|data:|vbscript:)/i;
  const links = text.match(/https?:\/\/\S+/gi) || [];

  return dangerousPatterns.test(text) || links.length > 2;
};
// POST COMMENT
export const postcomment = async (req, res) => {
  try {
    const authenticatedUser = await getAuthenticatedUser(req);

    if (!authenticatedUser) {
      return res.status(401).json({ message: "User not found" });
    }

    const { videoid, commentbody, mentions = [] } = req.body;

    if (!mongoose.Types.ObjectId.isValid(videoid)) {
      return res.status(400).json({ message: "Invalid video ID" });
    }

    if (!commentbody?.trim()) {
      return res.status(400).json({
        message: "Comment cannot be empty",
      });
    }

    const cleanComment = commentbody.trim();

    // Check comment length
    if (cleanComment.length > 2000) {
      return res.status(400).json({
        message: "Comment cannot exceed 2000 characters",
      });
    }

    // Check for inappropriate words
    if (containsProfanity(cleanComment)) {
      return res.status(400).json({
        message: "Your comment contains inappropriate language",
      });
    }
    // Repeated character detection
if (hasRepeatedCharacters(cleanComment)) {
  return res.status(400).json({
    message: "Avoid excessive repeated characters",
  });
}

// Excessive emoji detection
if (hasExcessiveEmojis(cleanComment)) {
  return res.status(400).json({
    message: "Too many emojis in one comment",
  });
}

// Suspicious link detection
if (hasSuspiciousLinks(cleanComment)) {
  return res.status(400).json({
    message: "Your comment contains suspicious links or too many links",
  });
}

// Duplicate comment detection (within the last 60 seconds)
const recentComments = await comment.find({
  userid: authenticatedUser._id,
  videoid,
  createdAt: {
    $gte: new Date(Date.now() - 60 * 1000),
  },
}).select("commentbody").limit(20);

const isDuplicate = recentComments.some(
  (item) =>
    normalizeComment(item.commentbody) ===
    normalizeComment(cleanComment)
);

if (isDuplicate) {
  return res.status(400).json({
    message: "You have already posted this comment recently",
  });
}

    const validMentionIds = Array.isArray(mentions)
      ? mentions.filter((id) => mongoose.Types.ObjectId.isValid(id))
      : [];

    const existingMentionUsers = await users.find({
      _id: { $in: validMentionIds },
    }).select("_id");

    const verifiedMentionIds = existingMentionUsers.map(
      (mentionedUser) => mentionedUser._id
    );
const newComment = await comment.create({
  videoid,
  userid: authenticatedUser._id,
  commentbody: cleanComment,
  mentions: verifiedMentionIds,
  usercommented: authenticatedUser.name,
  profileImage: authenticatedUser.image || "",
  userLocation: authenticatedUser.location || "",
});

    return res.status(201).json({
      message: "Comment posted successfully",
      comment: newComment,
    });

  } catch (error) {
    console.error("Post comment error:", error);

    return res.status(500).json({
      message: "Something went wrong",
    });
  }
};

// GET COMMENTS

export const getallcomment = async (req, res) => {
  try {
    const { videoid } = req.params;

    if (!mongoose.Types.ObjectId.isValid(videoid)) {
      return res.status(400).json({
        message: "Invalid video ID",
      });
    }

    const comments = await comment
     .find({
  videoid,
  $or: [
    { status: "visible" },
    { status: { $exists: false } },
    { status: "deleted" },
  ],
})
      .populate("mentions", "name channelname image")
      .sort({ commentedon: -1 });

    return res.status(200).json(comments);

  } catch (error) {
    console.error("Get comments error:", error);

    return res.status(500).json({
      message: "Something went wrong",
    });
  }
};


// CHECK COMMENT OWNER AND TIME LIMIT
const findEditableComment = async (id, authenticatedUser) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return { error: "INVALID_ID" };
  }

  const existingComment = await comment.findOne({
    _id: id,
    userid: authenticatedUser._id,
  });

  if (!existingComment) {
    return { error: "NOT_OWNER" };
  }

  const commentAge = Date.now() - new Date(existingComment.commentedon).getTime();

  if (commentAge > EDIT_DELETE_LIMIT) {
    return { error: "TIME_EXPIRED" };
  }

  return { existingComment };
};

// EDIT COMMENT

// EDIT COMMENT


export const editcomment = async (req, res) => {
  try {
    const authenticatedUser = await getAuthenticatedUser(req);

    if (!authenticatedUser) {
      return res.status(401).json({
        message: "Please log in",
      });
    }

    const { id } = req.params;

    const {
      commentbody,
      mentions = [],
      expectedUpdatedAt,
    } = req.body;

    // Validate original comment version
    if (
      !expectedUpdatedAt ||
      isNaN(new Date(expectedUpdatedAt).getTime())
    ) {
      return res.status(400).json({
        message: "Original comment version is required",
      });
    }

    // Validate comment body
    if (typeof commentbody !== "string" || !commentbody.trim()) {
      return res.status(400).json({
        message: "Comment cannot be empty",
      });
    }

    if (commentbody.trim().length > 2000) {
      return res.status(400).json({
        message: "Comment cannot exceed 2000 characters",
      });
    }

    // Validate mentions array
    if (!Array.isArray(mentions)) {
      return res.status(400).json({
        message: "Mentions must be an array",
      });
    }

    // Validate and remove duplicate user IDs
    const uniqueMentionIds = [...new Set(mentions)];

    const invalidIds = uniqueMentionIds.filter(
      (mentionId) =>
        typeof mentionId !== "string" ||
        !mongoose.Types.ObjectId.isValid(mentionId)
    );

    if (invalidIds.length > 0) {
      return res.status(400).json({
        message: "Invalid mention user ID",
      });
    }

    // Verify mentioned users exist
    const validUsers = await users.find({
      _id: { $in: uniqueMentionIds },
    }).select("_id");

    if (validUsers.length !== uniqueMentionIds.length) {
      return res.status(400).json({
        message: "One or more mentioned users do not exist",
      });
    }

    const verifiedMentionIds = validUsers.map(
      (mentionedUser) => mentionedUser._id
    );

    // Check comment ownership and editing time limit
    const result = await findEditableComment(id, authenticatedUser);

    if (result.error === "INVALID_ID") {
      return res.status(400).json({
        message: "Invalid comment ID",
      });
    }

    if (result.error === "NOT_OWNER") {
      return res.status(403).json({
        message: "You cannot edit this comment",
      });
    }

    if (result.error === "TIME_EXPIRED") {
      return res.status(403).json({
        message: "The 30-minute editing time limit has expired",
      });
    }

    const existingComment = result.existingComment;

    // Compare against the version originally loaded by the client
    const updateFilter = {
      _id: id,
      userid: authenticatedUser._id,
      commentedon: {
        $gte: new Date(Date.now() - EDIT_DELETE_LIMIT),
      },
      updatedAt: new Date(expectedUpdatedAt),
    };

    // Update comment only if its original version is unchanged
    const updatedComment = await comment.findOneAndUpdate(
      updateFilter,
      {
        $set: {
          commentbody: commentbody.trim(),
          mentions: verifiedMentionIds,
          isEdited: true,
          editedAt: new Date(),
          translations: [],
        },
        $push: {
          editHistory: {
            previousText: existingComment.commentbody,
            editedAt: new Date(),
          },
        },
      },
      {
        returnDocument: "after",
        runValidators: true,
      }
    );

    if (!updatedComment) {
      return res.status(409).json({
        message:
          "Comment was changed by another request. Please refresh and try again.",
      });
    }

    return res.status(200).json({
      message: "Comment updated successfully",
      comment: updatedComment,
    });

  } catch (error) {
    console.error("Edit comment error:", error);

    return res.status(500).json({
      message: "Something went wrong",
    });
  }
};



// DELETE COMMENT

export const deletecomment = async (req, res) => {
  try {
    const authenticatedUser = await getAuthenticatedUser(req);

    if (!authenticatedUser) {
      return res.status(401).json({ message: "Please log in" });
    }

    const { id } = req.params;

    const result = await findEditableComment(id, authenticatedUser);

    if (result.error === "INVALID_ID") {
      return res.status(400).json({ message: "Invalid comment ID" });
    }

    if (result.error === "NOT_OWNER") {
      return res.status(403).json({
        message: "You cannot delete this comment",
      });
    }

    if (result.error === "TIME_EXPIRED") {
      return res.status(403).json({
        message: "The 30-minute deletion time limit has expired",
      });
    }

    // Soft delete instead of permanently removing the comment
    const deletedComment = await comment.findOneAndUpdate(
      {
        _id: id,
        userid: authenticatedUser._id,
        commentedon: {
          $gte: new Date(Date.now() - EDIT_DELETE_LIMIT),
        },
      },
      {
        $set: {
          status: "deleted",
          deletedAt: new Date(),
        },
      },
      {
        new: true,
      }
    );

    if (!deletedComment) {
      return res.status(403).json({
        message: "The deletion time limit has expired",
      });
    }

    return res.status(200).json({
      message: "Comment deleted successfully",
      comment: true,
    });

  } catch (error) {
    console.error("Delete comment error:", error);
    return res.status(500).json({
      message: "Something went wrong",
    });
  }
};


// LIKE / DISLIKE COMMENT
export const reactToComment = async (req, res) => {
  try {
    const authenticatedUser = await getAuthenticatedUser(req);

    if (!authenticatedUser) {
      return res.status(401).json({ message: "Please log in" });
    }

    const { id } = req.params;
    const { reaction } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid comment ID" });
    }

    if (!["like", "dislike"].includes(reaction)) {
      return res.status(400).json({
        message: "Reaction must be like or dislike",
      });
    }

    const existingComment = await comment.findOne({
  _id: id,
  $or: [
    { status: "visible" },
    { status: { $exists: false } },
  ],
});

    if (!existingComment) {
      return res.status(404).json({ message: "Comment not found" });
    }

    const userId = authenticatedUser._id;

    const alreadyLiked = existingComment.likes.some(
      (id) => id.equals(userId)
    );

    const alreadyDisliked = existingComment.dislikes.some(
      (id) => id.equals(userId)
    );

    if (reaction === "like") {
      if (alreadyLiked) {
        existingComment.likes.pull(userId);
      } else {
        existingComment.likes.addToSet(userId);
        existingComment.dislikes.pull(userId);
      }
    }

    if (reaction === "dislike") {
      if (alreadyDisliked) {
        existingComment.dislikes.pull(userId);
      } else {
        existingComment.dislikes.addToSet(userId);
        existingComment.likes.pull(userId);
      }
    }

    await existingComment.save();

    return res.status(200).json({
      message: "Reaction updated successfully",
      likesCount: existingComment.likes.length,
      dislikesCount: existingComment.dislikes.length,
      userReaction: alreadyLiked && reaction === "like"
        ? null
        : alreadyDisliked && reaction === "dislike"
        ? null
        : reaction,
    });

  } catch (error) {
    console.error("Comment reaction error:", error);

    return res.status(500).json({
      message: "Something went wrong",
    });
  }
};

// REPLY TO COMMENT
export const replyToComment = async (req, res) => {
  try {
    const authenticatedUser = await getAuthenticatedUser(req);

    if (!authenticatedUser) {
      return res.status(401).json({ message: "Please log in" });
    }

    const { id } = req.params;
    const { commentbody, mentions = [] } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: "Invalid parent comment ID",
      });
    }

    if (
      typeof commentbody !== "string" ||
      !commentbody.trim()
    ) {
      return res.status(400).json({
        message: "Reply cannot be empty",
      });
    }

    if (commentbody.trim().length > 2000) {
      return res.status(400).json({
        message: "Reply cannot exceed 2000 characters",
      });
    }

    // Find the original comment
    const parent = await comment.findOne({
      _id: id,
      status: "visible",
    });

    if (!parent) {
      return res.status(404).json({
        message: "Parent comment not found",
      });
    }

    // Create the reply
   const validMentions = Array.isArray(mentions)
  ? [...new Set(
      mentions.filter((mentionId) =>
        mongoose.Types.ObjectId.isValid(mentionId)
      )
    )]
  : [];

const newReply = await comment.create({
  videoid: parent.videoid,
  userid: authenticatedUser._id,
  commentbody: commentbody.trim(),
  usercommented: authenticatedUser.name,
  profileImage: authenticatedUser.image || "",
  parentComment: parent._id,
  mentions: validMentions,
});

    return res.status(201).json({
      message: "Reply posted successfully",
      reply: newReply,
    });

  } catch (error) {
    console.error("Reply error:", error);

    return res.status(500).json({
      message: "Something went wrong",
    });
  }
};

// SEARCH USERS FOR COMMENT MENTIONS
export const searchUsersForMention = async (req, res) => {
  try {
    const { query } = req.query;

    if (!query || typeof query !== "string" || !query.trim()) {
      return res.status(400).json({
        message: "Search query is required",
      });
    }

    const searchTerm = query.trim().replace(/^@/, "");

    if (!searchTerm) {
      return res.status(400).json({
        message: "Search query is required",
      });
    }

    const matchedUsers = await users.find({
      $or: [
        { channelname: { $regex: searchTerm, $options: "i" } },
        { name: { $regex: searchTerm, $options: "i" } },
      ],
    })
      .select("_id name channelname image")
      .limit(10);

    return res.status(200).json({
      users: matchedUsers,
    });
  } catch (error) {
    console.error("Mention search error:", error);

    return res.status(500).json({
      message: "Unable to search users",
    });
  }
};
// REPORT COMMENT
export const reportComment = async (req, res) => {
  try {
    const authenticatedUser = await getAuthenticatedUser(req);

    if (!authenticatedUser) {
      return res.status(401).json({
        message: "Please log in to report a comment",
      });
    }

    const { id } = req.params;
    const { reason, description = "" } = req.body;

    // Validate comment ID
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: "Invalid comment ID",
      });
    }

    // Validate report reason
    const allowedReasons = [
      "spam",
      "harassment",
      "offensive",
      "other",
    ];

    if (!allowedReasons.includes(reason)) {
      return res.status(400).json({
        message: "Please select a valid report reason",
      });
    }

    if (
      typeof description !== "string" ||
      description.length > 500
    ) {
      return res.status(400).json({
        message: "Description cannot exceed 500 characters",
      });
    }

    // Check whether the comment exists
    const existingComment = await comment.findById(id);

    if (!existingComment || existingComment.status === "deleted") {
      return res.status(404).json({
        message: "Comment not found",
      });
    }

    // Save report in MongoDB
    const newReport = await commentReport.create({
      commentId: id,
      reportedBy: authenticatedUser._id,
      reason,
      description: description.trim(),
    });

    // Increment the report count
    await comment.findByIdAndUpdate(id, {
      $inc: { reportsCount: 1 },
    });

    return res.status(201).json({
      message: "Comment reported successfully",
      report: newReport,
    });

  } catch (error) {
    // Prevent duplicate reports
    if (error.code === 11000) {
      return res.status(409).json({
        message: "You have already reported this comment",
      });
    }

    console.error("Report comment error:", error);

    return res.status(500).json({
      message: "Something went wrong",
    });
  }
};

// ADMIN: GET ALL PENDING COMMENT REPORTS

export const getPendingReports = async (req, res) => {
  try {
    const reports = await commentReport
      .find({
        status: { $in: ["pending", "action_taken"] },
      })
      .populate("commentId")
      .populate("reportedBy", "name email")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      message: "Reports fetched successfully",
      totalReports: reports.length,
      reports,
    });

  } catch (error) {
    console.error("Fetch reports error:", error);

    return res.status(500).json({
      message: "Unable to fetch reports",
    });
  }
};


export const moderateCommentReport = async (req, res) => {
  try {
    const { id } = req.params;
    const { action, adminNote = "" } = req.body;

    const validActions = ["dismiss", "hide", "restore"];

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: "Invalid report ID",
      });
    }

    if (!validActions.includes(action)) {
      return res.status(400).json({
        message: "Invalid moderation action",
      });
    }

    if (typeof adminNote !== "string" || adminNote.length > 500) {
      return res.status(400).json({
        message: "Admin note must be within 500 characters",
      });
    }

    const report = await commentReport.findById(id);

    if (!report) {
      return res.status(404).json({
        message: "Report not found",
      });
    }

    const reportedComment = await comment.findById(report.commentId);

    if (!reportedComment) {
      return res.status(404).json({
        message: "Reported comment not found",
      });
    }

    if (action === "dismiss") {
      if (report.status !== "pending") {
        return res.status(400).json({
          message: "Only pending reports can be dismissed",
        });
      }

      report.status = "dismissed";
    }

    if (action === "hide") {
      if (report.status !== "pending") {
        return res.status(400).json({
          message: "Only pending reports can be processed",
        });
      }

      reportedComment.status = "hidden";
      await reportedComment.save();

      report.status = "action_taken";
    }

    if (action === "restore") {
      if (reportedComment.status !== "hidden") {
        return res.status(400).json({
          message: "This comment is not hidden",
        });
      }

      if (reportedComment.status === "deleted") {
        return res.status(400).json({
          message: "Deleted comments cannot be restored",
        });
      }

      reportedComment.status = "visible";
      await reportedComment.save();

      report.status = "reviewed";
    }

    report.reviewedBy = req.adminUser._id;
    report.reviewedAt = new Date();
    report.adminNote = adminNote.trim();

    await report.save();

    return res.status(200).json({
      message: `Report ${action} action completed successfully`,
      report,
    });

  } catch (error) {
    console.error("Moderation error:", error);

    return res.status(500).json({
      message: "Unable to process moderation action",
    });
  }
};
export const translateComment = async (req, res) => {
  try {
    const { id } = req.params;
    const { language } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: "Invalid comment ID",
      });
    }

    const supportedLanguages = ["en", "hi", "mr", "fr", "es", "de"];

    if (!supportedLanguages.includes(language)) {
      return res.status(400).json({
        message: "Unsupported or missing target language",
      });
    }

    const existingComment = await comment.findById(id);

    if (!existingComment || existingComment.status === "deleted") {
      return res.status(404).json({
        message: "Comment not found",
      });
    }

    const originalText = existingComment.commentbody.trim();

    if (language === "en" && franc(originalText, { minLength: 3 }) === "eng") {
      return res.status(200).json({
        translatedText: originalText,
        language,
      });
    }

    // Detect the original language.
    const detectedLanguage = franc(originalText, { minLength: 3 });
    console.log("Original comment:", originalText);
console.log("Detected language:", detectedLanguage);

const languageMap = {
  eng: "en",
  sco: "en", // Fallback for English text misidentified as Scots
  hin: "hi",
  mar: "mr",
  fra: "fr",
  spa: "es",
  deu: "de",
};

    const sourceLanguage =
  languageMap[detectedLanguage] ||
  (detectedLanguage === "som" ? "en" : null);

    if (!sourceLanguage) {
      return res.status(422).json({
        message:
          "Unable to identify the comment language. Please use a longer comment.",
      });
    }

    if (sourceLanguage === language) {
      return res.status(200).json({
        translatedText: originalText,
        language,
        cached: false,
      });
    }

    // Reuse an existing cached translation.
    const cachedTranslation = existingComment.translations.find(
      (item) => item.language === language
    );

    if (cachedTranslation) {
      return res.status(200).json({
        translatedText: cachedTranslation.translatedText,
        language,
        cached: true,
      });
    }

    // Split text into chunks of at most 450 UTF-8 bytes.
    // This keeps requests below MyMemory's 500-byte limit.
    const chunks = [];
    let currentChunk = "";

    for (const character of originalText) {
      if (
        Buffer.byteLength(currentChunk + character, "utf8") > 450
      ) {
        if (currentChunk) {
          chunks.push(currentChunk);
        }
        currentChunk = character;
      } else {
        currentChunk += character;
      }
    }

    if (currentChunk) {
      chunks.push(currentChunk);
    }

    // Translate each chunk using the detected source language.
    const translatedChunks = [];

    for (const chunk of chunks) {
      const url = new URL("https://api.mymemory.translated.net/get");

      url.searchParams.set("q", chunk);
      url.searchParams.set(
        "langpair",
        `${sourceLanguage}|${language}`
      );

      const response = await fetch(url, {
        signal: AbortSignal.timeout(10000),
      });

      const data = await response.json();

      if (
        !response.ok ||
        data.responseStatus !== 200 ||
        !data.responseData?.translatedText
      ) {
        return res.status(502).json({
          message: "Translation service failed. Please try again.",
        });
      }

      translatedChunks.push(data.responseData.translatedText);
    }

    const translatedText = translatedChunks.join("");

    if (!translatedText.trim()) {
      return res.status(502).json({
        message: "Translation returned an empty result.",
      });
    }

    // Save the successful translation in the existing cache.
    existingComment.translations.push({
      language,
      translatedText,
    });

    await existingComment.save();

    return res.status(200).json({
      message: "Comment translated successfully",
      translatedText,
      language,
      sourceLanguage,
      cached: false,
    });

  } catch (error) {
    console.error("Translation error:", error);

    return res.status(500).json({
      message: "Unable to translate comment. Please try again.",
    });
  }
};