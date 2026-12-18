import { adminAuth } from "../config/firebaseAdmin.js";

const verifyTokenOptional = async (req, res, next) => {
  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ")) {
    try {
      req.firebaseUser = await adminAuth.verifyIdToken(header.split(" ")[1]);
    } catch {
      /* treat as signed out */
    }
  }
  next();
};

export default verifyTokenOptional;