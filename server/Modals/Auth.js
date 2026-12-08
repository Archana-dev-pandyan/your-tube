import mongoose from "mongoose";

const userschema = mongoose.Schema({
  email: { type: String, required: true },
  name: { type: String },
  channelname: { type: String },
  description: { type: String },
  image: { type: String },
  location: {
  type: String,
  default: "",
},
  preferredLanguage: {
  type: String,
  default: "en",
},
  joinedon: { type: Date, default: Date.now },

  // User role
  role: {
    type: String,
    enum: ["user", "admin"],
    default: "user",
  },
    theme: { type: String, enum: ["light", "dark"], default: null },
  themeSource: { type: String, enum: ["auto", "manual"], default: "auto" },
    // Subscription (used by downloads now, payments in Task 3)
  plan: {
    type: String,
    enum: ["free", "bronze", "silver", "gold"],
    default: "free",
  },
  planExpiry: { type: Date, default: null },
});


export default mongoose.model("user", userschema);