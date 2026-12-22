import ReCAPTCHA from "react-google-recaptcha";
import React, { useEffect, useState, useRef } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "./ui/avatar";
import { Textarea } from "./ui/textarea";
import { Button } from "./ui/button";
import { formatDistanceToNow } from "date-fns";
import { useUser } from "@/lib/AuthContext";
import axiosInstance from "@/lib/axiosinstance";

interface Comment {
  _id: string;
  videoid: string;
  userid: string;
  commentbody: string;
  usercommented: string;
  profileImage?: string;
  updatedAt?: string;
  userLocation?: string;
  commentedon: string;
  mentions: MentionUser[];
  likes: string[];
  dislikes: string[];
  isEdited: boolean;
  editedAt: string | null;

  editHistory: {
    previousText: string;
    editedAt: string;
  }[];
  translations?: {
    language: string;
    translatedText: string;
    translatedAt?: string;
  }[];

  parentComment: string | null;
  userReaction?: "like" | "dislike" | null;
  status?: "visible" | "flagged" | "hidden" | "deleted";
  deletedAt?: string | null;
}

const renderCommentText = (text: string, mentions: MentionUser[] = []) => {
  if (!Array.isArray(mentions) || !mentions.length) return text;

  const names = mentions
    .filter((user) => user && typeof user === "object")
    .map((user) => {
      const channelName =
        typeof user.channelname === "string" ? user.channelname.trim() : "";

      const name = typeof user.name === "string" ? user.name.trim() : "";

      return channelName || name;
    })
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);

  if (!names.length) return text;

  const escapedNames = names.map((name) =>
    name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  );

  const regex = new RegExp(
    `@(${escapedNames.join("|")})(?=$|[\\s.,!?;:])`,
    "gi",
  );

  const result: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      result.push(text.slice(lastIndex, match.index));
    }

    result.push(
      <span key={key++} className="text-blue-500 font-semibold">
        @{match[1]}
      </span>,
    );

    lastIndex = regex.lastIndex;
  }

  result.push(text.slice(lastIndex));

  return result;
};

interface MentionUser {
  _id: string;
  name: string;
  channelname?: string;
  image?: string;
}

const splitForBrowser = (text: string, max: number) => {
  const chunks: string[] = [];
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

// used when the server's translation services are blocked: runs from the visitor's own connection
const translateInBrowser = async (text: string, target: string): Promise<string | null> => {
  const clean = text.trim().slice(0, 1500);
  if (!clean) return null;

  // 1) Google's web endpoint
  try {
    const url =
      "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&dt=t&tl=" +
      encodeURIComponent(target) +
      "&q=" +
      encodeURIComponent(clean);
    const res = await fetch(url);
    if (res.ok) {
      const data = await res.json();
      const out = (data?.[0] || []).map((p: any) => p?.[0] || "").join("");
      if (out.trim()) return out;
    }
  } catch {
    /* try the next service */
  }

  // 2) MyMemory (built for browser use, 500 characters per request)
  try {
    const parts: string[] = [];
    for (const chunk of splitForBrowser(clean, 450)) {
      const url =
        "https://api.mymemory.translated.net/get?q=" +
        encodeURIComponent(chunk) +
        "&langpair=Autodetect|" +
        encodeURIComponent(target);
      const res = await fetch(url);
      const data = await res.json();
      const out = data?.responseData?.translatedText || "";
      if (
        Number(data?.responseStatus) !== 200 ||
        !out ||
        out.toUpperCase().includes("MYMEMORY WARNING")
      ) {
        return null;
      }
      parts.push(out);
    }
    return parts.join(" ");
  } catch {
    return null;
  }
};
const Comments = ({ videoId }: any) => {
  const [comments, setComments] = useState<Comment[]>([]);
  const [newComment, setNewComment] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [loading, setLoading] = useState(true);
  const [translatedComments, setTranslatedComments] = useState<
    Record<string, string>
  >({});

  const [translatingCommentId, setTranslatingCommentId] = useState<
    string | null
  >(null);

  const [selectedLanguage, setSelectedLanguage] = useState("en");

  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [isSubmittingReply, setIsSubmittingReply] = useState(false);
  const [replyMentionQuery, setReplyMentionQuery] = useState<string | null>(
    null,
  );
  const [replyMentionUsers, setReplyMentionUsers] = useState<MentionUser[]>([]);
  const [replyMentionStartIndex, setReplyMentionStartIndex] = useState(-1);
  const [selectedReplyMentionIds, setSelectedReplyMentionIds] = useState<
    string[]
  >([]);
  const [isSearchingReplyMentions, setIsSearchingReplyMentions] =
    useState(false);
  // EDIT COMMENT MENTION STATES
  const [editMentionQuery, setEditMentionQuery] = useState<string | null>(null);
  const [editMentionUsers, setEditMentionUsers] = useState<MentionUser[]>([]);
  const [editMentionStartIndex, setEditMentionStartIndex] = useState(-1);
  const [selectedEditMentionIds, setSelectedEditMentionIds] = useState<
    string[]
  >([]);
  const [isSearchingEditMentions, setIsSearchingEditMentions] = useState(false);
  const [selectedEditMentionUsers, setSelectedEditMentionUsers] = useState<
    MentionUser[]
  >([]);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const setError = (key: string, message: string) =>
    setErrors((prev) => ({ ...prev, [key]: message }));
  const clearError = (key: string) =>
    setErrors((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  const errText = (error: any, fallback: string) =>
    error?.response?.data?.message || fallback;

  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionUsers, setMentionUsers] = useState<MentionUser[]>([]);
  const [mentionStartIndex, setMentionStartIndex] = useState(-1);
  const [selectedMentionIds, setSelectedMentionIds] = useState<string[]>([]);
  const [isSearchingMentions, setIsSearchingMentions] = useState(false);
  const [sortBy, setSortBy] = useState<
    "newest" | "oldest" | "mostLiked" | "relevant"
  >("newest");
  const captchaRef = useRef<ReCAPTCHA>(null);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [isCaptchaRequired, setIsCaptchaRequired] = useState(false);
  // REPORT COMMENT / REPLY
  const [reportingCommentId, setReportingCommentId] = useState<string | null>(
    null,
  );
  const [reportReason, setReportReason] = useState<
    "spam" | "harassment" | "offensive" | "other"
  >("spam");
  const [reportDescription, setReportDescription] = useState("");
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);

  const sortedComments = [...comments]
    .filter((comment) => !comment.parentComment)
    .sort((a, b) => {
      if (sortBy === "newest") {
        return (
          new Date(b.commentedon).getTime() - new Date(a.commentedon).getTime()
        );
      }

      if (sortBy === "oldest") {
        return (
          new Date(a.commentedon).getTime() - new Date(b.commentedon).getTime()
        );
      }

      if (sortBy === "mostLiked") {
        return (b.likes?.length || 0) - (a.likes?.length || 0);
      }

      const aReplies = comments.filter(
        (reply) => reply.parentComment === a._id,
      ).length;

      const bReplies = comments.filter(
        (reply) => reply.parentComment === b._id,
      ).length;

      const aScore = (a.likes?.length || 0) + aReplies;
      const bScore = (b.likes?.length || 0) + bReplies;

      return bScore - aScore;
    });

  // 1. SEARCH USERS FOR NEW COMMENTS
  useEffect(() => {
    if (!mentionQuery?.trim()) {
      setMentionUsers([]);
      return;
    }

    let isActive = true;

    const timer = setTimeout(async () => {
      try {
        setIsSearchingMentions(true);

        const res = await axiosInstance.get("/comment/search-users", {
          params: { query: mentionQuery },
        });

        if (isActive) {
          setMentionUsers(res.data.users || []);
        }
      } catch (error) {
        console.error("Mention search error:", error);

        if (isActive) setMentionUsers([]);
      } finally {
        if (isActive) setIsSearchingMentions(false);
      }
    }, 300);

    return () => {
      isActive = false;
      clearTimeout(timer);
    };
  }, [mentionQuery]);

  // 2. SEARCH USERS FOR REPLIES
  useEffect(() => {
    if (!replyMentionQuery?.trim()) {
      setReplyMentionUsers([]);
      return;
    }

    let isActive = true;

    const timer = setTimeout(async () => {
      try {
        setIsSearchingReplyMentions(true);

        const res = await axiosInstance.get("/comment/search-users", {
          params: { query: replyMentionQuery },
        });

        if (isActive) {
          setReplyMentionUsers(res.data.users || []);
        }
      } catch (error) {
        console.error("Reply mention search error:", error);

        if (isActive) setReplyMentionUsers([]);
      } finally {
        if (isActive) setIsSearchingReplyMentions(false);
      }
    }, 300);

    return () => {
      isActive = false;
      clearTimeout(timer);
    };
  }, [replyMentionQuery]);
  // 3. SEARCH USERS WHILE EDITING COMMENTS
  useEffect(() => {
    if (!editMentionQuery?.trim()) {
      setEditMentionUsers([]);
      return;
    }

    let isActive = true;

    const timer = setTimeout(async () => {
      try {
        setIsSearchingEditMentions(true);

        const res = await axiosInstance.get("/comment/search-users", {
          params: { query: editMentionQuery },
        });

        if (isActive) {
          setEditMentionUsers(res.data.users || []);
        }
      } catch (error) {
        console.error("Edit mention search error:", error);

        if (isActive) setEditMentionUsers([]);
      } finally {
        if (isActive) setIsSearchingEditMentions(false);
      }
    }, 300);

    return () => {
      isActive = false;
      clearTimeout(timer);
    };
  }, [editMentionQuery]);

  const { user, login } = useUser();

  useEffect(() => {
    if (user?.preferredLanguage) {
      setSelectedLanguage(user.preferredLanguage);
    }
  }, [user?.preferredLanguage]);

  useEffect(() => {
    loadComments();
  }, [videoId, selectedLanguage]);

  // LOAD COMMENTS
  const loadComments = async () => {
    try {
      const res = await axiosInstance.get(`/comment/${videoId}`);

      const fetchedComments: Comment[] = res.data;

      setComments(fetchedComments);

      // Restore previously saved translations from MongoDB
      const savedTranslations: Record<string, string> = {};

      fetchedComments.forEach((comment) => {
        const cachedTranslation = comment.translations?.find(
          (item) => item.language === selectedLanguage,
        );

        if (cachedTranslation) {
          savedTranslations[comment._id] = cachedTranslation.translatedText;
        }
      });

      setTranslatedComments(savedTranslations);
    } catch (error) {
      console.error("Error loading comments:", error);
    } finally {
      setLoading(false);
    }
  };

  // POST COMMENT

  const handleSubmitComment = async () => {
    if (!user || !newComment.trim()) return;

    if (isCaptchaRequired && !captchaToken) {
      setError("new", "Please complete the CAPTCHA to continue.");
      return;
    }
    clearError("new");

    setIsSubmitting(true);

    try {
      const res = await axiosInstance.post("/comment/postcomment", {
        videoid: videoId,
        commentbody: newComment,
        mentions: selectedMentionIds,
        captchaToken: isCaptchaRequired ? captchaToken : null,
      });

      if (res.data.comment) {
        setComments((prev) => [res.data.comment, ...prev]);
      }

      setNewComment("");
      setSelectedMentionIds([]);
      setMentionQuery(null);
      setMentionUsers([]);

      setCaptchaToken(null);
      setIsCaptchaRequired(false);
      captchaRef.current?.reset();
    } catch (error: any) {
      setError("new", errText(error, "Unable to post your comment."));
      const message =
        error.response?.data?.message ||
        "Unable to add comment. Please try again.";

      if (error.response?.data?.captchaRequired) {
        setIsCaptchaRequired(true);
      }

      if (isCaptchaRequired && error.response?.status === 400) {
        setCaptchaToken(null);
        captchaRef.current?.reset();
      }

      alert(message);
      console.error("Error adding comment:", message);
    } finally {
      setIsSubmitting(false);
    }
  };

  // START EDITING
  const handleEdit = (comment: Comment) => {
    setEditingCommentId(comment._id);
    setEditText(comment.commentbody);

    const existingMentions = comment.mentions || [];

    setSelectedEditMentionUsers(existingMentions);
    setSelectedEditMentionIds(
      existingMentions.map((mentionUser) => mentionUser._id),
    );

    setEditMentionQuery(null);
    setEditMentionUsers([]);
    setEditMentionStartIndex(-1);
  };

  // SAVE EDITED COMMENT

  const [isUpdatingComment, setIsUpdatingComment] = useState(false);

  const handleUpdateComment = async () => {
    if (!editText.trim() || !editingCommentId) return;

    const editingComment = comments.find((c) => c._id === editingCommentId);

    if (!editingComment) {
      setError(
        `edit-${editingCommentId}`,
        "Comment not found. Please refresh and try again.",
      );
      return;
    }

    setIsUpdatingComment(true);

    try {
      const res = await axiosInstance.post(
        `/comment/editcomment/${editingCommentId}`,
        {
          commentbody: editText.trim(),
          mentions: selectedEditMentionIds,
          expectedEditCount: editingComment.editHistory?.length || 0,
        },
      );

      if (res.data.comment) {
        setComments((prev) =>
          prev.map((c) => (c._id === editingCommentId ? res.data.comment : c)),
        );

        setTranslatedComments((prev) => {
          const updated = { ...prev };
          delete updated[editingCommentId];
          return updated;
        });

        setEditingCommentId(null);
        setEditText("");
      }
    } catch (error: any) {
      if (error?.response?.status === 409) {
        setError(
          `edit-${editingCommentId}`,
          "This comment was changed elsewhere. It has been refreshed. Please edit again.",
        );
        await loadComments();
        setEditingCommentId(null);
      } else {
        setError(
          `edit-${editingCommentId}`,
          errText(error, "Unable to save your edit."),
        );
      }
    } finally {
      setIsUpdatingComment(false);
    }
  };

  // DELETE COMMENT

  const handleDelete = async (id: string) => {
    try {
      const res = await axiosInstance.delete(`/comment/deletecomment/${id}`);

      if (res.data.comment) {
        setComments((prev) =>
          prev.map((c) =>
            c._id === id
              ? {
                  ...c,
                  status: "deleted",
                  deletedAt: new Date().toISOString(),
                }
              : c,
          ),
        );

        setTranslatedComments((prev) => {
          const updated = { ...prev };
          delete updated[id];
          return updated;
        });
      }
    } catch (error: any) {
      alert(errText(error, "Unable to delete this comment."));
    }
  };
  // REPORT COMMENT OR REPLY
  const handleReportSubmit = async (commentId: string) => {
    if (!user) {
      alert("Please log in to report content.");
      return;
    }

    setIsSubmittingReport(true);

    try {
      await axiosInstance.post(`/comment/report/${commentId}`, {
        reason: reportReason,
        description: reportDescription.trim(),
      });

      alert(
        "Report submitted successfully. Thank you for helping keep the community safe.",
      );

      setReportingCommentId(null);
      setReportReason("spam");
      setReportDescription("");
    } catch (error: any) {
      if (error.response?.status === 409) {
        alert("You have already reported this content.");
      } else {
        alert(
          error.response?.data?.message ||
            "Unable to submit report. Please try again.",
        );
      }
    } finally {
      setIsSubmittingReport(false);
    }
  };

  // TRANSLATE COMMENT
  const handleTranslate = async (commentId: string) => {
  setTranslatingCommentId(commentId);
  try {
    const res = await axiosInstance.post(`/comment/translate/${commentId}`, {
      language: selectedLanguage,
    });
    setTranslatedComments((prev) => ({ ...prev, [commentId]: res.data.translatedText }));
  } catch (error: any) {
    const original = comments.find((c) => c._id === commentId)?.commentbody;
    const fallback =
      error?.response?.data?.clientFallback && original
        ? await translateInBrowser(original, selectedLanguage)
        : null;

    if (fallback) {
      setTranslatedComments((prev) => ({ ...prev, [commentId]: fallback }));
    } else {
      alert(
        error?.response?.data?.message ||
          "Unable to translate this comment right now. Please try again in a moment."
      );
    }
  } finally {
    setTranslatingCommentId(null);
  }
};
  // LIKE / DISLIKE COMMENT
  const handleReaction = async (
    commentId: string,
    reaction: "like" | "dislike",
  ) => {
    if (!user) {
      alert("Please log in to react to comments.");
      return;
    }

    try {
      const res = await axiosInstance.post(`/comment/react/${commentId}`, {
        reaction,
      });

      setComments((prev) =>
        prev.map((c) => {
          if (c._id !== commentId) return c;

          const currentReaction =
            c.userReaction ||
            (c.likes?.includes(user._id)
              ? "like"
              : c.dislikes?.includes(user._id)
                ? "dislike"
                : null);

          const nextReaction = res.data.userReaction;

          let updatedLikes = [...(c.likes || [])];
          let updatedDislikes = [...(c.dislikes || [])];

          // Remove the user's previous reaction
          updatedLikes = updatedLikes.filter((id) => id !== user._id);

          updatedDislikes = updatedDislikes.filter((id) => id !== user._id);

          // Add the new reaction if it is not being removed
          if (nextReaction === "like") {
            updatedLikes.push(user._id);
          } else if (nextReaction === "dislike") {
            updatedDislikes.push(user._id);
          }

          return {
            ...c,
            likes: updatedLikes,
            dislikes: updatedDislikes,
            userReaction: nextReaction,
          };
        }),
      );
    } catch (error) {
      console.error("Error reacting to comment:", error);
    }
  };
  // REPLY TO COMMENT
  const handleReplySubmit = async (parentCommentId: string) => {
    if (!user || !replyText.trim()) return;

    if (isCaptchaRequired && !captchaToken) {
      setError(
        `reply-${parentCommentId}`,
        "Please complete the CAPTCHA to continue.",
      );
      return;
    }

    clearError(`reply-${parentCommentId}`);
    setIsSubmittingReply(true);

    try {
      const res = await axiosInstance.post(
        `/comment/reply/${parentCommentId}`,
        {
          commentbody: replyText.trim(),
          mentions: selectedReplyMentionIds,
          captchaToken: isCaptchaRequired ? captchaToken : null,
        },
      );

      if (res.data.reply) {
        setComments((prev) => [...prev, res.data.reply]);
      }

      setReplyText("");
      setReplyingToId(null);
      setSelectedReplyMentionIds([]);
      setReplyMentionQuery(null);
      setReplyMentionUsers([]);
      setReplyMentionStartIndex(-1);

      setCaptchaToken(null);
      setIsCaptchaRequired(false);
      captchaRef.current?.reset();
    } catch (error: any) {
      if (error?.response?.data?.captchaRequired) {
        setIsCaptchaRequired(true);
      }

      setError(
        `reply-${parentCommentId}`,
        errText(error, "Unable to post your reply."),
      );
    } finally {
      setIsSubmittingReply(false);
    }
  };

  const handleCommentChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    const cursor = e.target.selectionStart;

    setNewComment(value);

    const atIndex = value.lastIndexOf("@", cursor - 1);

    if (atIndex !== -1 && (atIndex === 0 || /\s/.test(value[atIndex - 1]))) {
      const query = value.slice(atIndex + 1, cursor);

      if (query.length > 0 && !/[\s@]/.test(query)) {
        setMentionStartIndex(atIndex);
        setMentionQuery(query);
        return;
      }
    }

    setMentionQuery(null);
    setMentionUsers([]);
  };

  const handleSelectMention = (mentionUser: MentionUser) => {
    const displayName = mentionUser.channelname?.trim() || mentionUser.name;

    const queryLength = mentionQuery?.length || 0;

    const before = newComment.slice(0, mentionStartIndex);
    const after = newComment.slice(mentionStartIndex + 1 + queryLength);

    const updatedComment = `${before}@${displayName} ${after}`;

    setNewComment(updatedComment);

    setSelectedMentionIds((prev) =>
      prev.includes(mentionUser._id) ? prev : [...prev, mentionUser._id],
    );

    setMentionQuery(null);
    setMentionUsers([]);
    setMentionStartIndex(-1);
  };

  const handleReplyChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    const cursor = e.target.selectionStart;

    setReplyText(value);

    const atIndex = value.lastIndexOf("@", cursor - 1);

    if (atIndex !== -1 && (atIndex === 0 || /\s/.test(value[atIndex - 1]))) {
      const query = value.slice(atIndex + 1, cursor);

      if (query.length > 0 && !/[\s@]/.test(query)) {
        setReplyMentionStartIndex(atIndex);
        setReplyMentionQuery(query);
        return;
      }
    }

    setReplyMentionQuery(null);
    setReplyMentionUsers([]);
  };

  const handleSelectReplyMention = (mentionUser: MentionUser) => {
    const displayName = mentionUser.channelname?.trim() || mentionUser.name;
    const queryLength = replyMentionQuery?.length || 0;

    const before = replyText.slice(0, replyMentionStartIndex);
    const after = replyText.slice(replyMentionStartIndex + 1 + queryLength);

    const updatedReply = `${before}@${displayName} ${after}`;

    setReplyText(updatedReply);

    setSelectedReplyMentionIds((prev) =>
      prev.includes(mentionUser._id) ? prev : [...prev, mentionUser._id],
    );

    setReplyMentionQuery(null);
    setReplyMentionUsers([]);
    setReplyMentionStartIndex(-1);
  };

  const handleLanguageChange = async (language: string) => {
    if (!user?._id) return;

    try {
      const res = await axiosInstance.patch(`/user/update/${user._id}`, {
        preferredLanguage: language,
      });

      login(res.data);
      setSelectedLanguage(language);
    } catch (error) {
      console.error("Error updating preferred language:", error);
      alert("Unable to update preferred language.");
    }
  };
  // HANDLE EDIT TEXT CHANGES AND DETECT @MENTIONS
  const handleEditChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    const cursor = e.target.selectionStart;

    setEditText(value);

    // Keep only mentions whose names are still present in the text
    const remainingUsers = selectedEditMentionUsers.filter((mentionUser) => {
      const displayName =
        mentionUser.channelname?.trim() || mentionUser.name.trim();

      return value.toLowerCase().includes(`@${displayName}`.toLowerCase());
    });

    setSelectedEditMentionUsers(remainingUsers);
    setSelectedEditMentionIds(remainingUsers.map((u) => u._id));

    const atIndex = value.lastIndexOf("@", cursor - 1);

    if (atIndex !== -1 && (atIndex === 0 || /\s/.test(value[atIndex - 1]))) {
      const query = value.slice(atIndex + 1, cursor);

      if (query.length > 0 && !/[\s@]/.test(query)) {
        setEditMentionStartIndex(atIndex);
        setEditMentionQuery(query);
        return;
      }
    }

    setEditMentionQuery(null);
    setEditMentionUsers([]);
  };

  // SELECT A USER FROM EDIT-MENTION SUGGESTIONS
  const handleSelectEditMention = (mentionUser: MentionUser) => {
    const displayName = mentionUser.channelname?.trim() || mentionUser.name;

    const queryLength = editMentionQuery?.length || 0;

    const before = editText.slice(0, editMentionStartIndex);
    const after = editText.slice(editMentionStartIndex + 1 + queryLength);

    const updatedText = `${before}@${displayName} ${after}`;

    setEditText(updatedText);

    setSelectedEditMentionUsers((prev) => {
      const updatedUsers = prev.some((u) => u._id === mentionUser._id)
        ? prev
        : [...prev, mentionUser];

      setSelectedEditMentionIds(updatedUsers.map((u) => u._id));

      return updatedUsers;
    });

    setEditMentionQuery(null);
    setEditMentionUsers([]);
    setEditMentionStartIndex(-1);
  };

  if (loading) {
    return <div>Loading comments...</div>;
  }

  const EDIT_WINDOW_MS = 30 * 60 * 1000;

  const withinEditWindow = (c: Comment) =>
    Date.now() - new Date(c.commentedon).getTime() < EDIT_WINDOW_MS;
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold">
          {comments.filter((c) => !c.parentComment).length} Comments
        </h2>

        <select
          value={sortBy}
          onChange={(e) =>
            setSortBy(
              e.target.value as "newest" | "oldest" | "mostLiked" | "relevant",
            )
          }
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:border-gray-600 outline-none cursor-pointer"
        >
          <option
            value="newest"
            className="bg-white text-gray-900 dark:bg-gray-800 dark:text-white"
          >
            Newest first
          </option>
          <option
            value="oldest"
            className="bg-white text-gray-900 dark:bg-gray-800 dark:text-white"
          >
            Oldest first
          </option>
          <option
            value="mostLiked"
            className="bg-white text-gray-900 dark:bg-gray-800 dark:text-white"
          >
            Most liked
          </option>
          <option
            value="relevant"
            className="bg-white text-gray-900 dark:bg-gray-800 dark:text-white"
          >
            Most relevant
          </option>
        </select>

        <div className="flex items-center gap-2 mb-3">
          <label className="text-sm">Translate to:</label>
          <select
            value={selectedLanguage}
            onChange={(e) => handleLanguageChange(e.target.value)}
            className="border rounded px-2 py-1 text-sm"
          >
            <option value="hi">Hindi</option>
            <option value="mr">Marathi</option>
            <option value="fr">French</option>
            <option value="es">Spanish</option>
            <option value="de">German</option>
            <option value="en">English</option>
          </select>
        </div>
      </div>

      {/* ADD COMMENT */}
      {user && (
        <div className="flex gap-4">
          <Avatar className="w-10 h-10">
            <AvatarImage src={user.image || ""} />
            <AvatarFallback>{user.name?.[0] || "U"}</AvatarFallback>
          </Avatar>

          <div className="flex-1 space-y-2">
            <Textarea
              placeholder="Add a comment..."
              value={newComment}
              onChange={handleCommentChange}
              className="min-h-[80px] resize-none border-0 border-b-2 rounded-none focus-visible:ring-0"
            />

            {mentionQuery && (
              <div className="mt-2 max-w-sm rounded-lg border bg-white shadow-md dark:bg-gray-900">
                {isSearchingMentions ? (
                  <p className="p-3 text-sm text-gray-500">
                    Searching users...
                  </p>
                ) : mentionUsers.length > 0 ? (
                  mentionUsers.map((mentionUser) => (
                    <button
                      key={mentionUser._id}
                      type="button"
                      onClick={() => handleSelectMention(mentionUser)}
                      className="flex w-full items-center gap-3 p-3 text-left hover:bg-gray-100 dark:hover:bg-gray-800"
                    >
                      <Avatar className="h-8 w-8">
                        <AvatarImage src={mentionUser.image || ""} />
                        <AvatarFallback>
                          {mentionUser.name?.[0] || "U"}
                        </AvatarFallback>
                      </Avatar>

                      <div>
                        <p className="text-sm font-medium">
                          {mentionUser.name}
                        </p>
                        <p className="text-xs text-gray-500">
                          @{mentionUser.channelname || mentionUser.name}
                        </p>
                      </div>
                    </button>
                  ))
                ) : (
                  <p className="p-3 text-sm text-gray-500">No users found</p>
                )}
              </div>
            )}

            {errors.new && <p className="text-sm text-red-500">{errors.new}</p>}

            {isCaptchaRequired && !replyingToId && (
              <div className="mb-4">
                <ReCAPTCHA
                  ref={captchaRef}
                  sitekey={process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY || ""}
                  onChange={(token) => setCaptchaToken(token)}
                  onExpired={() => setCaptchaToken(null)}
                />
              </div>
            )}
            <div className="flex gap-2 justify-end">
              <Button
                variant="ghost"
                onClick={() => setNewComment("")}
                disabled={!newComment.trim() || isSubmitting}
              >
                Cancel
              </Button>

              <Button
                onClick={handleSubmitComment}
                disabled={!newComment.trim() || isSubmitting}
              >
                {isSubmitting ? "Posting..." : "Comment"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* DISPLAY COMMENTS */}
      <div className="space-y-4">
        {comments.length === 0 ? (
          <p className="text-sm text-gray-500 italic">
            No comments yet. Be the first to comment!
          </p>
        ) : (
          sortedComments.map((comment) => {
            const isLiked = user ? comment.likes?.includes(user._id) : false;

            const isDisliked = user
              ? comment.dislikes?.includes(user._id)
              : false;

            return (
              <div key={comment._id} className="flex gap-4">
                <Avatar className="w-10 h-10">
                  <AvatarImage
                    src={comment.profileImage || "/placeholder.svg"}
                    alt={comment.usercommented}
                  />
                  <AvatarFallback>
                    {comment.usercommented?.[0] || "U"}
                  </AvatarFallback>
                </Avatar>

                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="font-medium text-sm">
                      {comment.usercommented}
                      <span className="text-xs text-muted-foreground">
                        · {comment.userLocation || "Location unavailable"}
                      </span>
                    </span>

                    <span
                      className="text-xs text-gray-600"
                      title={new Date(comment.commentedon).toLocaleString()}
                    >
                      {new Date(comment.commentedon).toLocaleString()} (
                      <span
                        className="text-xs text-gray-600"
                        title={new Date(comment.commentedon).toLocaleString()}
                      >
                        {new Date(comment.commentedon).toLocaleString()} (
                        {formatDistanceToNow(new Date(comment.commentedon))}{" "}
                        ago)
                      </span>
                    </span>

                    {comment.isEdited && (
                      <span className="text-xs text-gray-500">(edited)</span>
                    )}
                  </div>

                  {/* COMMENT EDIT HISTORY */}
                  {comment.editHistory?.length > 0 && (
                    <details className="mt-2 text-xs text-gray-500">
                      <summary className="cursor-pointer hover:text-blue-600">
                        View edit history ({comment.editHistory.length})
                      </summary>

                      <div className="mt-2 space-y-2 border-l-2 pl-3">
                        {comment.editHistory.map((history, index) => (
                          <div key={index}>
                            <p>{history.previousText}</p>
                            <span className="text-gray-400">
                              Edited{" "}
                              {formatDistanceToNow(new Date(history.editedAt))}{" "}
                              ago
                            </span>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                  {editingCommentId === comment._id ? (
                    <div className="space-y-2">
                      <Textarea value={editText} onChange={handleEditChange} />
                      {errors[`edit-${comment._id}`] && (
                        <p className="text-sm text-red-500">
                          {errors[`edit-${comment._id}`]}
                        </p>
                      )}

                      {editMentionQuery && (
                        <div className="mt-2 max-w-sm rounded-lg border bg-white shadow-md dark:bg-gray-900">
                          {isSearchingEditMentions ? (
                            <p className="p-3 text-sm text-gray-500">
                              Searching users...
                            </p>
                          ) : editMentionUsers.length > 0 ? (
                            editMentionUsers.map((mentionUser) => (
                              <button
                                key={mentionUser._id}
                                type="button"
                                onClick={() =>
                                  handleSelectEditMention(mentionUser)
                                }
                                className="flex w-full items-center gap-3 p-3 text-left hover:bg-gray-100 dark:hover:bg-gray-800"
                              >
                                <Avatar className="h-8 w-8">
                                  <AvatarImage src={mentionUser.image || ""} />
                                  <AvatarFallback>
                                    {mentionUser.name?.[0] || "U"}
                                  </AvatarFallback>
                                </Avatar>

                                <div>
                                  <p className="text-sm font-medium">
                                    {mentionUser.name}
                                  </p>
                                  <p className="text-xs text-gray-500">
                                    @
                                    {mentionUser.channelname ||
                                      mentionUser.name}
                                  </p>
                                </div>
                              </button>
                            ))
                          ) : (
                            <p className="p-3 text-sm text-gray-500">
                              No users found
                            </p>
                          )}
                        </div>
                      )}

                      <div className="flex gap-2 justify-end">
                        <Button
                          onClick={handleUpdateComment}
                          disabled={!editText.trim() || isUpdatingComment}
                        >
                          {isUpdatingComment ? "Saving..." : "Save"}
                        </Button>

                        <Button
                          variant="ghost"
                          onClick={() => {
                            setEditingCommentId(null);
                            setEditText("");
                          }}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {comment.status === "deleted" ? (
                        <p className="text-sm italic text-gray-500">
                          This comment has been deleted.
                        </p>
                      ) : (
                        <p className="text-sm whitespace-pre-wrap">
                          {renderCommentText(
                            comment.commentbody,
                            comment.mentions,
                          )}
                        </p>
                      )}

                      <div className="mt-2">
                        <Button
                          variant="outline"
                          size="sm"
                          className="bg-white text-gray-900 border border-gray-300 hover:bg-gray-100 dark:bg-white dark:text-gray-900 dark:border-gray-300 dark:hover:bg-gray-200"
                          onClick={() => handleTranslate(comment._id)}
                          disabled={translatingCommentId === comment._id}
                        >
                          {translatingCommentId === comment._id
                            ? "Translating..."
                            : "Translate"}
                        </Button>

                        {translatedComments[comment._id] && (
                          <p className="text-sm mt-2 text-blue-600">
                            {translatedComments[comment._id]}
                          </p>
                        )}
                      </div>

                      {/* LIKE AND DISLIKE BUTTONS */}
                      <div className="flex items-center gap-4 mt-3">
                        <button
                          onClick={() => handleReaction(comment._id, "like")}
                          className={`text-sm flex items-center gap-1 ${
                            isLiked
                              ? "text-blue-600 font-semibold"
                              : "text-gray-500"
                          }`}
                        >
                          👍 {comment.likes?.length || 0}
                        </button>

                        <button
                          onClick={() => handleReaction(comment._id, "dislike")}
                          className={`text-sm flex items-center gap-1 ${
                            isDisliked
                              ? "text-red-600 font-semibold"
                              : "text-gray-500"
                          }`}
                        >
                          👎 {comment.dislikes?.length || 0}
                        </button>
                      </div>
                      {/* REPLY BUTTON */}
                      {user && comment.status !== "deleted" && (
                        <div className="mt-2">
                          <button
                            className="text-sm text-gray-500 hover:text-blue-600"
                            onClick={() => {
                              setReplyingToId(
                                replyingToId === comment._id
                                  ? null
                                  : comment._id,
                              );
                              setReplyText("");
                            }}
                          >
                            Reply
                          </button>

                          <span className="text-xs text-gray-500 ml-3">
                            {
                              comments.filter(
                                (reply) => reply.parentComment === comment._id,
                              ).length
                            }{" "}
                            replies
                          </span>
                        </div>
                      )}

                      {/* REPLY INPUT */}
                      {replyingToId === comment._id && (
                        <div className="mt-3 space-y-2">
                          <Textarea
                            placeholder={`Reply to ${comment.usercommented}...`}
                            value={replyText}
                            onChange={handleReplyChange}
                          />

                          {replyMentionQuery && (
                            <div className="border rounded-md bg-white shadow-md max-h-48 overflow-y-auto">
                              {isSearchingReplyMentions ? (
                                <p className="p-3 text-sm text-gray-500">
                                  Searching users...
                                </p>
                              ) : replyMentionUsers.length > 0 ? (
                                replyMentionUsers.map((mentionUser) => (
                                  <button
                                    key={mentionUser._id}
                                    type="button"
                                    onClick={() =>
                                      handleSelectReplyMention(mentionUser)
                                    }
                                    className="flex items-center gap-2 w-full p-2 hover:bg-gray-100 text-left"
                                  >
                                    <Avatar className="h-7 w-7">
                                      <AvatarImage
                                        src={mentionUser.image || ""}
                                      />
                                      <AvatarFallback>
                                        {mentionUser.name?.[0] || "U"}
                                      </AvatarFallback>
                                    </Avatar>

                                    <span className="text-sm">
                                      {mentionUser.channelname?.trim() ||
                                        mentionUser.name}
                                    </span>
                                  </button>
                                ))
                              ) : (
                                <p className="p-3 text-sm text-gray-500">
                                  No users found
                                </p>
                              )}
                            </div>
                          )}

                          <div className="flex justify-end gap-2">
                            {errors[`reply-${comment._id}`] && (
                              <p className="text-sm text-red-500">
                                {errors[`reply-${comment._id}`]}
                              </p>
                            )}
                            {isCaptchaRequired && (
                              <ReCAPTCHA
                                ref={captchaRef}
                                sitekey={
                                  process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY ||
                                  ""
                                }
                                onChange={(token) => setCaptchaToken(token)}
                                onExpired={() => setCaptchaToken(null)}
                              />
                            )}
                            <Button
                              variant="ghost"
                              onClick={() => {
                                setReplyingToId(null);
                                setReplyText("");
                              }}
                            >
                              Cancel
                            </Button>

                            <Button
                              onClick={() => handleReplySubmit(comment._id)}
                              disabled={!replyText.trim() || isSubmittingReply}
                            >
                              {isSubmittingReply ? "Replying..." : "Reply"}
                            </Button>
                          </div>
                        </div>
                      )}

                      {/* DISPLAY REPLIES */}
                      <div className="ml-8 mt-3 space-y-3 border-l-2 pl-4">
                        {comments
                          .filter(
                            (reply) =>
                              String(reply.parentComment) ===
                              String(comment._id),
                          )
                          .map((reply) => (
                            <div key={reply._id} className="flex gap-3">
                              <Avatar>
                                <AvatarImage
                                  src={reply.profileImage || "/placeholder.svg"}
                                  alt={reply.usercommented}
                                />
                                <AvatarFallback>
                                  {reply.usercommented?.charAt(0).toUpperCase()}
                                </AvatarFallback>
                              </Avatar>

                              <div className="flex-1">
                                <div className="flex items-center gap-2">
                                  <span className="text-sm font-medium">
                                    {reply.usercommented}
                                  </span>

                                  <span
                                    className="text-xs text-gray-600"
                                    title={new Date(
                                      reply.commentedon,
                                    ).toLocaleString()}
                                  >
                                    {new Date(
                                      reply.commentedon,
                                    ).toLocaleString()}{" "}
                                    (
                                    {formatDistanceToNow(
                                      new Date(reply.commentedon),
                                    )}{" "}
                                    ago)
                                  </span>

                                  {reply.userLocation && (
                                    <span className="text-xs text-muted-foreground">
                                      · {reply.userLocation}
                                    </span>
                                  )}

                                  {reply.isEdited && (
                                    <span className="text-xs text-gray-500">
                                      (edited)
                                    </span>
                                  )}
                                </div>

                                {reply.status === "deleted" ? (
                                  <p className="text-sm italic text-gray-500">
                                    This reply has been deleted.
                                  </p>
                                ) : (
                                  <>
                                    <p className="text-sm mt-1 whitespace-pre-wrap">
                                      {renderCommentText(
                                        reply.commentbody,
                                        reply.mentions,
                                      )}
                                    </p>
                                    <div className="mt-1">
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        className="bg-white text-gray-900 border border-gray-300 hover:bg-gray-100 dark:bg-white dark:text-gray-900"
                                        onClick={() =>
                                          handleTranslate(reply._id)
                                        }
                                        disabled={
                                          translatingCommentId === reply._id
                                        }
                                      >
                                        {translatingCommentId === reply._id
                                          ? "Translating..."
                                          : "Translate"}
                                      </Button>

                                      {translatedComments[reply._id] && (
                                        <p className="text-sm mt-1 text-blue-600">
                                          {translatedComments[reply._id]}
                                        </p>
                                      )}
                                    </div>

                                    <div className="flex items-center gap-4 mt-2">
                                      <button
                                        onClick={() =>
                                          handleReaction(reply._id, "like")
                                        }
                                        className={`text-sm ${
                                          user &&
                                          reply.likes?.includes(user._id)
                                            ? "text-blue-600 font-semibold"
                                            : "text-gray-500"
                                        }`}
                                      >
                                        👍 {reply.likes?.length || 0}
                                      </button>

                                      <button
                                        onClick={() =>
                                          handleReaction(reply._id, "dislike")
                                        }
                                        className={`text-sm ${
                                          user &&
                                          reply.dislikes?.includes(user._id)
                                            ? "text-red-600 font-semibold"
                                            : "text-gray-500"
                                        }`}
                                      >
                                        👎 {reply.dislikes?.length || 0}
                                      </button>
                                    </div>

                                    {/* DELETE REPLY */}
                                    {user &&
                                      reply.userid === user._id &&
                                      (withinEditWindow(reply) ? (
                                        <div className="flex gap-2 mt-2 text-sm text-gray-500">
                                          <button
                                            onClick={() =>
                                              handleDelete(reply._id)
                                            }
                                            className="hover:text-red-600"
                                          >
                                            Delete
                                          </button>
                                        </div>
                                      ) : (
                                        <span className="text-xs text-gray-400">
                                          Edit window closed
                                        </span>
                                      ))}

                                    {/* REPORT REPLY */}
                                    {user && reply.userid !== user._id && (
                                      <div className="mt-2">
                                        <button
                                          onClick={() => {
                                            setReportingCommentId(
                                              reportingCommentId === reply._id
                                                ? null
                                                : reply._id,
                                            );
                                            setReportReason("spam");
                                            setReportDescription("");
                                          }}
                                          className="text-sm text-gray-500 hover:text-red-600"
                                        >
                                          Report
                                        </button>

                                        {reportingCommentId === reply._id && (
                                          <div className="mt-3 max-w-md space-y-3 rounded-lg border p-3">
                                            <p className="text-sm font-medium">
                                              Report this reply
                                            </p>

                                            <select
                                              value={reportReason}
                                              onChange={(e) =>
                                                setReportReason(
                                                  e.target.value as
                                                    | "spam"
                                                    | "harassment"
                                                    | "offensive"
                                                    | "other",
                                                )
                                              }
                                              className="w-full rounded-md border p-2 text-sm dark:bg-gray-800"
                                            >
                                              <option value="spam">Spam</option>
                                              <option value="harassment">
                                                Harassment
                                              </option>
                                              <option value="offensive">
                                                Offensive content
                                              </option>
                                              <option value="other">
                                                Other
                                              </option>
                                            </select>

                                            <Textarea
                                              placeholder="Additional details (optional)"
                                              value={reportDescription}
                                              onChange={(e) =>
                                                setReportDescription(
                                                  e.target.value,
                                                )
                                              }
                                              maxLength={500}
                                            />

                                            <div className="flex justify-end gap-2">
                                              <Button
                                                variant="ghost"
                                                onClick={() =>
                                                  setReportingCommentId(null)
                                                }
                                                disabled={isSubmittingReport}
                                              >
                                                Cancel
                                              </Button>

                                              <Button
                                                onClick={() =>
                                                  handleReportSubmit(reply._id)
                                                }
                                                disabled={isSubmittingReport}
                                              >
                                                {isSubmittingReport
                                                  ? "Submitting..."
                                                  : "Submit Report"}
                                              </Button>
                                            </div>
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>
                          ))}
                      </div>

                      {/* EDIT AND DELETE */}
                      {comment.status !== "deleted" &&
                        comment.userid === user?._id &&
                        (withinEditWindow(comment) ? (
                          <div className="flex gap-2 mt-2 text-sm text-gray-500">
                            <button onClick={() => handleEdit(comment)}>
                              Edit
                            </button>
                            <button onClick={() => handleDelete(comment._id)}>
                              Delete
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-gray-400">
                            Edit window closed
                          </span>
                        ))}

                      {/* REPORT COMMENT */}
                      {user &&
                        comment.status !== "deleted" &&
                        comment.userid !== user._id && (
                          <div className="mt-2">
                            <button
                              onClick={() => {
                                setReportingCommentId(
                                  reportingCommentId === comment._id
                                    ? null
                                    : comment._id,
                                );
                                setReportReason("spam");
                                setReportDescription("");
                              }}
                              className="text-sm text-gray-500 hover:text-red-600"
                            >
                              Report
                            </button>

                            {reportingCommentId === comment._id && (
                              <div className="mt-3 max-w-md space-y-3 rounded-lg border p-3">
                                <p className="text-sm font-medium">
                                  Report this comment
                                </p>

                                <select
                                  value={reportReason}
                                  onChange={(e) =>
                                    setReportReason(
                                      e.target.value as
                                        | "spam"
                                        | "harassment"
                                        | "offensive"
                                        | "other",
                                    )
                                  }
                                  className="w-full rounded-md border p-2 text-sm dark:bg-gray-800"
                                >
                                  <option value="spam">Spam</option>
                                  <option value="harassment">Harassment</option>
                                  <option value="offensive">
                                    Offensive content
                                  </option>
                                  <option value="other">Other</option>
                                </select>

                                <Textarea
                                  placeholder="Additional details (optional)"
                                  value={reportDescription}
                                  onChange={(e) =>
                                    setReportDescription(e.target.value)
                                  }
                                  maxLength={500}
                                />

                                <div className="flex justify-end gap-2">
                                  <Button
                                    variant="ghost"
                                    onClick={() => setReportingCommentId(null)}
                                    disabled={isSubmittingReport}
                                  >
                                    Cancel
                                  </Button>

                                  <Button
                                    onClick={() =>
                                      handleReportSubmit(comment._id)
                                    }
                                    disabled={isSubmittingReport}
                                  >
                                    {isSubmittingReport
                                      ? "Submitting..."
                                      : "Submit Report"}
                                  </Button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export default Comments;
