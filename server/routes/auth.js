
import express from "express";
import { login, updateprofile } from "../controllers/auth.js";
import verifyToken from "../middleware/verifyToken.js";

const routes = express.Router();

routes.post("/login", verifyToken, login);

routes.patch("/update/:id", verifyToken, updateprofile);

export default routes;
