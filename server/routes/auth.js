import express from "express";
import { updateprofile } from "../controllers/auth.js";
import {
  secureLogin,
  verifyOtp,
  resendOtp,
  setTheme,
  getSecurityOverview,
  signOutEverywhere,
  revokeDevice,
} from "../controllers/security.js";
import verifyToken from "../middleware/verifyToken.js";

const routes = express.Router();

routes.post("/login", verifyToken, secureLogin);
routes.post("/verify-otp", verifyToken, verifyOtp);
routes.post("/resend-otp", verifyToken, resendOtp);
routes.post("/security/sign-out-all", verifyToken, signOutEverywhere);
routes.patch("/theme", verifyToken, setTheme);
routes.get("/security", verifyToken, getSecurityOverview);
routes.delete("/security/devices/:id", verifyToken, revokeDevice);

routes.patch("/update/:id", verifyToken, updateprofile);

export default routes;