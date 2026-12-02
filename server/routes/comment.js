import { rateLimit } from "express-rate-limit";
import express from "express";

import {
  deletecomment,
  getallcomment,
  postcomment,
  editcomment,
  reactToComment,
  replyToComment,
  searchUsersForMention,
    reportComment,
     getPendingReports,
     moderateCommentReport,
     translateComment,
} from "../controllers/comment.js";

import requireAdmin from "../middleware/requireAdmin.js";
import verifyToken from "../middleware/verifyToken.js";
import verifyCaptcha from "../middleware/verifyCaptcha.js";

// Rate limit for posting comments and replies

const commentPostingLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.firebaseUser.uid,
  skip: (req) => req.captchaVerified === true,
  handler: (req, res) => {
    return res.status(429).json({
      message: "Too many comments. CAPTCHA verification required.",
      captchaRequired: true,
    });
  },
});

const routes = express.Router();

// View comments (public)

routes.post(
  "/reply/:id",
  verifyToken,
  commentPostingLimiter,
  replyToComment
);
// Report comment (login required)
routes.post("/report/:id", verifyToken, reportComment);

routes.get("/search-users", searchUsersForMention);

// Admin: View pending comment reports
routes.get(
  "/admin/reports",
  verifyToken,
  requireAdmin,
  getPendingReports
);
// Admin: Moderate reported comments
routes.patch(
  "/admin/reports/:id",
  verifyToken,
  requireAdmin,
  moderateCommentReport
);
// Translate comment (login required)
routes.post(
  "/translate/:id",
  verifyToken,
  translateComment
);
routes.get("/:videoid", getallcomment);

// Post comment (login required)
routes.post(
  "/postcomment",
  verifyToken,
  verifyCaptcha,
  commentPostingLimiter,
  postcomment
);

routes.post(
  "/reply/:id",
  verifyToken,
  verifyCaptcha,
  commentPostingLimiter,
  replyToComment
);

// Edit comment (login required)
routes.post("/editcomment/:id", verifyToken, editcomment);

// Delete comment (login required)
routes.delete("/deletecomment/:id", verifyToken, deletecomment);

// Like / dislike comment (login required)
routes.post("/react/:id", verifyToken, reactToComment);



export default routes;
