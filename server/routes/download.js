import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import {
  startDownload,
  streamFile,
  getMyDownloads,
} from "../controllers/download.js";

const routes = express.Router();

routes.post("/start/:videoId", verifyToken, startDownload);
routes.get("/file/:token", streamFile);
routes.get("/mine", verifyToken, getMyDownloads);

export default routes;