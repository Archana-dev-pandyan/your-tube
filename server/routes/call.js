import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import { createMeeting, getMeeting } from "../controllers/call.js";

const routes = express.Router();

routes.post("/create", verifyToken, createMeeting);
routes.get("/:roomId", verifyToken, getMeeting);

export default routes;