import mongoose from "mongoose";

const subscriptionSchema = new mongoose.Schema(
  {
    userid: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true, index: true },
    plan: { type: String, enum: ["bronze", "silver", "gold"], required: true },
    period: { type: String, enum: ["monthly", "quarterly", "yearly"], required: true },
    orderId: { type: String, required: true, unique: true },
    paymentId: { type: String, unique: true, sparse: true }, // sparse: unpaid orders have none
    invoiceNumber: String,
    amount: Number,
    currency: { type: String, default: "INR" },
    status: {
      type: String,
      enum: ["created", "paid", "failed", "cancelled"],
      default: "created",
    },
    failureReason: String,
    startDate: Date,
    expiryDate: Date,
    autoRenew: { type: Boolean, default: true }, // renewal policy: reminder, not automatic charge
  },
  { timestamps: true }
);

export default mongoose.model("subscription", subscriptionSchema);