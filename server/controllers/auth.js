
import mongoose from "mongoose";
import users from "../Modals/Auth.js";

export const login = async (req, res) => {
  try {
    // Get verified Firebase user information
    const firebaseUser = req.firebaseUser;

    if (!firebaseUser || !firebaseUser.email) {
      return res.status(401).json({
        message: "Invalid Firebase user",
      });
    }

    const { email, name, picture } = firebaseUser;

    // Find existing MongoDB user
    let existingUser = await users.findOne({ email });

    if (!existingUser) {
      // Create a new user if one doesn't exist
      existingUser = await users.create({
        email,
        name: name || "User",
        image: picture || "",
      });
    } else {
      // Update profile information from verified Firebase data
      existingUser.name = name || existingUser.name;
      existingUser.image = picture || existingUser.image;

      await existingUser.save();
    }

    return res.status(200).json({
      result: existingUser,
    });

  } catch (error) {
    console.error("Login error:", error);

    return res.status(500).json({
      message: "Something went wrong",
    });
  }
};


export const updateprofile = async (req, res) => {
  const { id } = req.params;
  const { channelname, description, preferredLanguage, location } = req.body;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({
      message: "Invalid user ID",
    });
  }

  try {
    // Find the MongoDB user
    const existingUser = await users.findById(id);

    if (!existingUser) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    // Verify authenticated Firebase user
    if (existingUser.email !== req.firebaseUser?.email) {
      return res.status(403).json({
        message: "You are not authorized to update this profile",
      });
    }

    const supportedLanguages = ["en", "hi", "mr", "fr", "es", "de"];

    if (
      preferredLanguage !== undefined &&
      !supportedLanguages.includes(preferredLanguage)
    ) {
      return res.status(400).json({
        message: "Unsupported preferred language",
      });
    }

    // Check whether location is received
    console.log("LOCATION RECEIVED:", location);

    const updatedUser = await users.findByIdAndUpdate(
      id,
      {
        $set: {
          channelname,
          description,
          ...(preferredLanguage !== undefined && {
            preferredLanguage,
          }),
          ...(location !== undefined && {
            location: location.trim(),
          }),
        },
      },
      {
        new: true,
        runValidators: true,
      }
    );

    // Check whether location is saved
    console.log("UPDATED USER LOCATION:", updatedUser.location);

    return res.status(200).json(updatedUser);

  } catch (error) {
    console.error("Profile update error:", error);

    return res.status(500).json({
      message: "Something went wrong",
    });
  }
};
