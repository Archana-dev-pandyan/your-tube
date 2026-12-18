
import { adminAuth } from "../config/firebaseAdmin.js";

const verifyToken = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        message: "Authentication token is required",
      });
    }

    const token = authHeader.split(" ")[1];

      const decodedToken = await adminAuth.verifyIdToken(token, true);

      req.firebaseUser = decodedToken;

    next();
  } catch (error) {
    console.error("Token verification failed:", error.message);

    return res.status(401).json({
      message: "Invalid or expired authentication token",
    });
  }
};

export default verifyToken;
