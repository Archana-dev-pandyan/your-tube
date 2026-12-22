import comment from "../Modals/comment.js";
import users from "../Modals/Auth.js";
import mongoose from "mongoose";
import commentReport from "../Modals/commentReport.js";
import fetch from "node-fetch";
import loginHistory from "../Modals/loginHistory.js";

const EDIT_DELETE_LIMIT = 30 * 60 * 1000; // 30 minutes

const getAuthenticatedUser = async (req) => {
  const email = req.firebaseUser?.email;

  if (!email) return null;

  return await users.findOne({ email });
};
// Basic profanity filter
// Extend with your own Hindi / Marathi words
const PROFANITY_WORDS = ["fuck", "shit", "bitch", "asshole", "bastard"];

const LEET = {
  "@": "a",
  4: "a",
  3: "e",
  1: "i",
  "!": "i",
  0: "o",
  $: "s",
  5: "s",
  7: "t",
};

// catches the word itself plus disguises like sh1t, f.u.c.k, sh!t
const containsProfanity = (text) => {
  const tokens = text.toLowerCase().split(/\s+/);
  return tokens.some((token) => {
    const plain = token.replace(/[^\p{L}\p{N}]/gu, "");
    const decoded = [...token]
      .map((ch) => LEET[ch] || ch)
      .join("")
      .replace(/[^\p{L}]/gu, "");
    return PROFANITY_WORDS.includes(plain) || PROFANITY_WORDS.includes(decoded);
  });
};

const normalizeComment = (text) =>
  text.toLowerCase().replace(/\s+/g, " ").trim();

const hasRepeatedCharacters = (text) =>
  /(.)\1{6,}/u.test(text) || /(.{2,4})\1{7,}/u.test(text);

const hasMostlySymbols = (text) => {
  const stripped = text
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/\s/g, "");
  if (stripped.length < 8) return false;
  const letters = (stripped.match(/[\p{L}\p{N}]/gu) || []).length;
  return letters / stripped.length < 0.3;
};

const hasExcessiveEmojis = (text) =>
  (text.match(/\p{Extended_Pictographic}/gu) || []).length > 10;

const hasSuspiciousLinks = (text) => {
  const dangerous = /(javascript:|data:|vbscript:)/i;
  const links = text.match(/https?:\/\/\S+/gi) || [];
  return dangerous.test(text) || links.length > 2;
};

// one place for all text rules, used by post, reply and edit
const validateCommentText = (text) => {
  if (text.length > 2000) return "Comment cannot exceed 2000 characters";
  if (containsProfanity(text))
    return "Your comment contains inappropriate language";
  if (hasRepeatedCharacters(text)) return "Avoid excessive repeated characters";
  if (hasMostlySymbols(text))
    return "Your comment contains too many special characters";
  if (hasExcessiveEmojis(text)) return "Too many emojis in one comment";
  if (hasSuspiciousLinks(text))
    return "Your comment contains suspicious links or too many links";
  return null;
};

// shown on every comment: profile location, else the city seen at their last login
const getUserLocation = async (user) => {
  if (user.location?.trim()) return user.location.trim();
  const last = await loginHistory
    .findOne({ userid: user._id, city: { $nin: [null, "", "Unknown"] } })
    .sort({ createdAt: -1 });
  return last ? [last.city, last.state].filter(Boolean).join(", ") : "";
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
    const problem = validateCommentText(cleanComment);
    if (problem) return res.status(400).json({ message: problem });

    // Check comment length

    // Duplicate comment detection (within the last 60 seconds)
    const recentComments = await comment
      .find({
        userid: authenticatedUser._id,
        videoid,
        createdAt: {
          $gte: new Date(Date.now() - 60 * 1000),
        },
      })
      .select("commentbody")
      .limit(20);

    const isDuplicate = recentComments.some(
      (item) =>
        normalizeComment(item.commentbody) === normalizeComment(cleanComment),
    );

    if (isDuplicate) {
      return res.status(400).json({
        message: "You have already posted this comment recently",
      });
    }

    const validMentionIds = Array.isArray(mentions)
      ? mentions.filter((id) => mongoose.Types.ObjectId.isValid(id))
      : [];

    const existingMentionUsers = await users
      .find({
        _id: { $in: validMentionIds },
      })
      .select("_id");

    const verifiedMentionIds = existingMentionUsers.map(
      (mentionedUser) => mentionedUser._id,
    );
    const newComment = await comment.create({
      videoid,
      userid: authenticatedUser._id,
      commentbody: cleanComment,
      mentions: verifiedMentionIds,
      usercommented: authenticatedUser.name,
      profileImage: authenticatedUser.image || "",
      userLocation: await getUserLocation(authenticatedUser),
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
      .sort({ commentedon: -1 })
      .lean();

    return res
      .status(200)
      .json(
        comments.map((c) =>
          c.status === "deleted"
            ? {
                ...c,
                commentbody: "",
                mentions: [],
                editHistory: [],
                translations: [],
              }
            : c,
        ),
      );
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

  const commentAge =
    Date.now() - new Date(existingComment.commentedon).getTime();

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

    const { commentbody, mentions = [], expectedEditCount } = req.body;

    if (!Number.isInteger(expectedEditCount) || expectedEditCount < 0) {
      return res
        .status(400)
        .json({ message: "Original comment version is required" });
    }

    // Validate comment body
    if (typeof commentbody !== "string" || !commentbody.trim()) {
      return res.status(400).json({
        message: "Comment cannot be empty",
      });
    }

    const problem = validateCommentText(commentbody.trim());

    if (problem) {
      return res.status(400).json({ message: problem });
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
        !mongoose.Types.ObjectId.isValid(mentionId),
    );

    if (invalidIds.length > 0) {
      return res.status(400).json({
        message: "Invalid mention user ID",
      });
    }

    // Verify mentioned users exist
    const validUsers = await users
      .find({
        _id: { $in: uniqueMentionIds },
      })
      .select("_id");

    if (validUsers.length !== uniqueMentionIds.length) {
      return res.status(400).json({
        message: "One or more mentioned users do not exist",
      });
    }

    const verifiedMentionIds = validUsers.map(
      (mentionedUser) => mentionedUser._id,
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
      $expr: {
        $eq: [{ $size: { $ifNull: ["$editHistory", []] } }, expectedEditCount],
      },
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
      },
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
      },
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
      $or: [{ status: "visible" }, { status: { $exists: false } }],
    });

    if (!existingComment) {
      return res.status(404).json({ message: "Comment not found" });
    }

    const userId = authenticatedUser._id;

    const alreadyLiked = existingComment.likes.some((id) => id.equals(userId));

    const alreadyDisliked = existingComment.dislikes.some((id) =>
      id.equals(userId),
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
      userReaction:
        alreadyLiked && reaction === "like"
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

    if (typeof commentbody !== "string" || !commentbody.trim()) {
      return res.status(400).json({
        message: "Reply cannot be empty",
      });
    }

    if (commentbody.trim().length > 2000) {
      return res.status(400).json({
        message: "Reply cannot exceed 2000 characters",
      });
    }
    const problem = validateCommentText(commentbody.trim());
    if (problem) return res.status(400).json({ message: problem });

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
      ? [
          ...new Set(
            mentions.filter((mentionId) =>
              mongoose.Types.ObjectId.isValid(mentionId),
            ),
          ),
        ]
      : [];

    const newReply = await comment.create({
      videoid: parent.videoid,
      userid: authenticatedUser._id,
      commentbody: commentbody.trim(),
      usercommented: authenticatedUser.name,
      profileImage: authenticatedUser.image || "",
      userLocation: await getUserLocation(authenticatedUser),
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

    const matchedUsers = await users
      .find({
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
    const allowedReasons = ["spam", "harassment", "offensive", "other"];

    if (!allowedReasons.includes(reason)) {
      return res.status(400).json({
        message: "Please select a valid report reason",
      });
    }

    if (typeof description !== "string" || description.length > 500) {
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
    if (String(existingComment.userid) === String(authenticatedUser._id)) {
      return res
        .status(400)
        .json({ message: "You cannot report your own comment" });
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
      $set: { flaggedForReview: true },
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
// ---------- translation helpers ----------
const splitText = (text, max = 800) => {
  const chunks = [];
  let rest = text;
  while (rest.length > max) {
    let cut = rest.lastIndexOf(" ", max);
    if (cut < max / 2) cut = max;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest.trim()) chunks.push(rest);
  return chunks;
};

// free web endpoint, detects the source language by itself
const translateWithGoogle = async (text, target) => {
  const url = new URL("https://translate.googleapis.com/translate_a/single");
  url.searchParams.set("client", "gtx");
  url.searchParams.set("sl", "auto");
  url.searchParams.set("tl", target);
  url.searchParams.set("dt", "t");
  url.searchParams.set("q", text);

  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`Google ${response.status}`);

  const data = await response.json();
  const translated = (data?.[0] || []).map((part) => part?.[0] || "").join("");
  if (!translated.trim()) throw new Error("Empty translation");
  return { translated, source: data?.[2] || null };
};

// fallback
const translateWithMyMemory = async (text, target) => {
  const url = new URL("https://api.mymemory.translated.net/get");
  url.searchParams.set("q", text);
  url.searchParams.set("langpair", `Autodetect|${target}`);
  url.searchParams.set("de", process.env.MAIL_FROM || "archupandyan@gmail.com");

  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  const data = await response.json();
  const translated = data?.responseData?.translatedText || "";

  if (!response.ok || Number(data?.responseStatus) !== 200 || !translated ||
      translated.toUpperCase().includes("MYMEMORY WARNING")) {
    throw new Error(`MyMemory ${data?.responseStatus}: ${data?.responseDetails || ""}`);
  }
  return { translated, source: null };
};
let serverTranslationPausedUntil = 0; // after a failure, skip the blocked services for 10 minutes

export const translateComment = async (req, res) => {
  try {
    const { id } = req.params;
    const { language } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid comment ID" });
    }

    const supportedLanguages = ["en", "hi", "mr", "fr", "es", "de"];
    if (!supportedLanguages.includes(language)) {
      return res.status(400).json({ message: "Unsupported or missing target language" });
    }

    const existingComment = await comment.findById(id);
    if (!existingComment || existingComment.status === "deleted") {
      return res.status(404).json({ message: "Comment not found" });
    }

    // reuse a saved translation: no service call needed
    const cached = existingComment.translations.find((t) => t.language === language);
    if (cached) {
      return res.status(200).json({ translatedText: cached.translatedText, language, cached: true });
    }
        if (Date.now() < serverTranslationPausedUntil) {
      return res.status(502).json({
        message: "Translation is unavailable right now. Please try again in a moment.",
        clientFallback: true,
      });
    }

    const originalText = existingComment.commentbody.trim();
    const chunks = splitText(originalText);

    let translatedText = "";
    let sourceLanguage = null;

    try {
      const parts = [];
      for (const chunk of chunks) {
        const r = await translateWithGoogle(chunk, language);
        parts.push(r.translated);
        sourceLanguage = sourceLanguage || r.source;
      }
      translatedText = parts.join(" ").trim();
    } catch (primaryError) {
      console.error("Primary translation failed:", primaryError.message);
      try {
        const parts = [];
        for (const chunk of chunks) {
          parts.push((await translateWithMyMemory(chunk, language)).translated);
        }
        translatedText = parts.join(" ").trim();
            } catch (fallbackError) {
        console.error("Fallback translation failed:", fallbackError.message);
        serverTranslationPausedUntil = Date.now() + 10 * 60 * 1000;
        return res.status(502).json({
          message: "Translation is unavailable right now. Please try again in a moment.",
          clientFallback: true,
        });
      }
    }

    // already in the chosen language: show it as it is
    if (sourceLanguage && sourceLanguage.split("-")[0] === language) {
      return res.status(200).json({ translatedText: originalText, language, cached: false });
    }

    existingComment.translations.push({ language, translatedText });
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
      message: "Translation is unavailable right now. Please try again in a moment.",
    });
  }
};
// NOTIFICATIONS: replies to my comments and mentions of me
export const getNotifications = async (req, res) => {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ message: "Please log in" });

    const mine = await comment.find({ userid: user._id }).select("_id").lean();
    const myIds = mine.map((c) => String(c._id));

    const items = await comment
      .find({
        userid: { $ne: user._id },
        $and: [
          { $or: [{ status: "visible" }, { status: { $exists: false } }] },
          { $or: [{ parentComment: { $in: mine.map((c) => c._id) } }, { mentions: user._id }] },
        ],
      })
      .sort({ commentedon: -1 })
      .limit(20)
      .select("videoid commentbody usercommented commentedon parentComment")
      .lean();

    return res.status(200).json(
      items.map((i) => ({
        id: i._id,
        videoId: i.videoid,
        from: i.usercommented,
        text: i.commentbody.slice(0, 100),
        at: i.commentedon,
        type: myIds.includes(String(i.parentComment)) ? "reply" : "mention",
      }))
    );
  } catch (error) {
    console.error("Notifications error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};