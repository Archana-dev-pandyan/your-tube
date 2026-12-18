import express from "express";
import {
  getallvideo,
  uploadvideo,
  getVideoAccess,
  addWatchTime,
} from "../controllers/video.js";
import upload from "../filehelper/filehelper.js";
import verifyToken from "../middleware/verifyToken.js";
import verifyTokenOptional from "../middleware/verifyTokenOptional.js";

const routes = express.Router();

routes.post("/upload", upload.single("file"), uploadvideo);
routes.get("/getall", getallvideo);
routes.get("/access/:id", verifyTokenOptional, getVideoAccess);
routes.post("/watch-time", verifyToken, addWatchTime);
export default routes;