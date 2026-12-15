import "dotenv/config";
import progressroutes from "./routes/progress.js";
import subscriptionroutes from "./routes/subscription.js";
import { startExpiryJob } from "./jobs/expireSubscriptions.js";
import { fileURLToPath } from "url";
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import bodyParser from "body-parser";
import mongoose from "mongoose";
import userroutes from "./routes/auth.js";
import videoroutes from "./routes/video.js";
import likeroutes from "./routes/like.js";
import watchlaterroutes from "./routes/watchlater.js";
import historyrroutes from "./routes/history.js";
import http from "http";
import callroutes from "./routes/call.js";
import { initSignaling } from "./sockets/signaling.js";
import path from "path";
import commentroutes from "./routes/comment.js";
import downloadroutes from "./routes/download.js";
dotenv.config();
const app = express();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const uploadsPath = path.join(__dirname, "uploads");

console.log("Uploads folder:", uploadsPath);

app.use(cors());
app.use(express.json({ limit: "30mb", extended: true }));
app.use(express.urlencoded({ limit: "30mb", extended: true }));
app.use("/uploads", express.static(uploadsPath));
import fs from "fs";

const videoFile =
  "1793269711723-2025-06-25T06-09-29.296Z-vdo.mp4";

console.log("Uploads folder:", uploadsPath);
console.log(
  "Old video exists:",
  fs.existsSync(path.join(uploadsPath, videoFile))
);
app.get("/", (req, res) => {
  res.send("You tube backend is working");
});
app.get("/test-video-route", (req, res) => {
  res.json({
    message: "Video route diagnostic",
    videoRoutesLoaded: true,
  });
});
app.use(bodyParser.json());
app.use("/user", userroutes);
app.use("/video", videoroutes);
console.log("Video routes mounted");
app.use("/like", likeroutes);
app.use("/watch", watchlaterroutes);
app.use("/history", historyrroutes);
app.use("/comment", commentroutes);
app.use("/download", downloadroutes);
app.use("/subscription", subscriptionroutes);
app.use("/progress", progressroutes);
app.use("/call", callroutes);


startExpiryJob();
const PORT = process.env.PORT || 5000;

const server = http.createServer(app);
initSignaling(server);

server.listen(PORT, () => {
  console.log(`server running on port ${PORT}`);
});

const DBURL = process.env.DB_URL;
mongoose
  .connect(DBURL)
  .then(() => {
    console.log("Mongodb connected");
  })
  .catch((error) => {
    console.log(error);
  });