import users from "../Modals/Auth.js";

const requireAdmin = async (req, res, next) => {
  try {
    // Get authenticated Firebase email
    const email = req.firebaseUser?.email;

    if (!email) {
      return res.status(401).json({
        message: "Authentication required",
      });
    }

    // Find user in MongoDB
    const authenticatedUser = await users.findOne({ email });

    if (!authenticatedUser) {
      return res.status(401).json({
        message: "User not found",
      });
    }

    // Check admin role
    if (authenticatedUser.role !== "admin") {
      return res.status(403).json({
        message: "Access denied. Admin privileges required.",
      });
    }

    // Allow admin to continue
    req.adminUser = authenticatedUser;

    next();

  } catch (error) {
    console.error("Admin authorization error:", error);

    return res.status(500).json({
      message: "Something went wrong",
    });
  }
};

export default requireAdmin;