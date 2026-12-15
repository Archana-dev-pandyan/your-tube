import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import { getProgress, saveProgress } from "../controllers/progress.js";

const routes = express.Router();

routes.get("/:videoId", verifyToken, getProgress);
routes.post("/:videoId", verifyToken, saveProgress);

export default routes;