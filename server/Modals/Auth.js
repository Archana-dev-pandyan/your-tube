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
});

export default mongoose.model("user", userschema);