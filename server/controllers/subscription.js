import Razorpay from "razorpay";
import crypto from "crypto";
import subscription from "../Modals/subscription.js";
import users from "../Modals/Auth.js";
import { PLANS, PLAN_RANK, PERIOD_DAYS } from "../config/plans.js";
import { sendInvoiceMail } from "../utils/mailer.js";

let razorpayClient;
const getRazorpay = () => {
  if (!razorpayClient) {
    razorpayClient = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET,
    });
  }
  return razorpayClient;
};

// Same pattern as your comment controller
const getAuthenticatedUser = async (req) => {
  const email = req.firebaseUser?.email;
  if (!email) return null;
  return await users.findOne({ email });
};

const isActive = (u) =>
  u.plan && u.plan !== "free" && u.planExpiry && new Date(u.planExpiry) > new Date();

// PLANS (public)
export const getPlans = (req, res) => res.status(200).json(PLANS);

// MY SUBSCRIPTION DASHBOARD
export const getMySubscription = async (req, res) => {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ message: "User not found" });

    const active = isActive(user);
    const plan = active ? user.plan : "free";

    const history = await subscription
      .find({ userid: user._id, status: "paid" })
      .sort({ createdAt: -1 });

    return res.status(200).json({
      plan,
      expiry: active ? user.planExpiry : null,
      daysLeft: active
        ? Math.ceil((new Date(user.planExpiry) - Date.now()) / 86400000)
        : 0,
      nextRenewal: active && history[0]?.autoRenew ? user.planExpiry : null,
      autoRenew: history[0]?.autoRenew || false,
      features: PLANS[plan].features,
      billingHistory: history,
    });
  } catch (error) {
    console.error("My subscription error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

// CREATE RAZORPAY ORDER
export const createOrder = async (req, res) => {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ message: "User not found" });

    const { plan, period } = req.body;
    const price = PLANS[plan]?.prices?.[period];

    if (!price) {
      return res.status(400).json({ message: "Invalid plan or period" });
    }

    // Upgrade / renew allowed. Downgrade only after the current plan ends.
       if (isActive(user) && PLAN_RANK[plan] < PLAN_RANK[user.plan] && !req.body.confirmDowngrade) {
      return res.status(409).json({
        needsConfirm: true,
        message: `You are switching to a lower plan. It starts now, and the remaining time on your ${user.plan.toUpperCase()} plan is not refunded.`,
      });
    }

    // Duplicate-attempt guard: reuse a fresh unpaid order for the same plan and period
    const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);
    const existing = await subscription.findOne({
      userid: user._id,
      plan,
      period,
      status: "created",
      createdAt: { $gt: tenMinutesAgo },
    });

    if (existing) {
      return res.status(200).json({
        orderId: existing.orderId,
        amount: existing.amount * 100,
        currency: "INR",
        key: process.env.RAZORPAY_KEY_ID,
      });
    }

   const order = await getRazorpay().orders.create({
      amount: price * 100, // paise
      currency: "INR",
      receipt: `rcpt_${Date.now()}`,
      notes: { userId: String(user._id), plan, period },
    });

    await subscription.create({
      userid: user._id,
      plan,
      period,
      orderId: order.id,
      amount: price,
    });

    return res.status(200).json({
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      key: process.env.RAZORPAY_KEY_ID,
    });
  } catch (error) {
    console.error("Create order error:", error);
    return res.status(500).json({ message: "Could not create order" });
  }
};

// shared by verifyPayment and syncPayments
const activate = async (user, sub, paymentId) => {
  // claim the order atomically so verify and sync can never both activate it
  const claimed = await subscription.findOneAndUpdate(
    { _id: sub._id, status: { $ne: "paid" } },
    { $set: { status: "paid" } },
    { new: true }
  );
  if (!claimed) return sub; // someone else already activated it

  const base =
    isActive(user) && user.plan === claimed.plan ? new Date(user.planExpiry) : new Date();
  const expiry = new Date(base.getTime() + PERIOD_DAYS[claimed.period] * 86400000);

  claimed.paymentId = paymentId;
  claimed.startDate = new Date();
  claimed.expiryDate = expiry;
  claimed.invoiceNumber = `INV-${new Date().getFullYear()}-${Date.now().toString().slice(-8)}`;
  await claimed.save();

  user.plan = claimed.plan;
  user.planExpiry = expiry;
  await user.save();

  sendInvoiceMail(user.email, claimed).catch((e) =>
    console.error("Invoice mail failed:", e.message)
  );
  return claimed;
};

// VERIFY PAYMENT (the only place a plan is activated)
export const verifyPayment = async (req, res) => {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ message: "User not found" });

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ message: "Missing payment details" });
    }

    const sub = await subscription.findOne({
      orderId: razorpay_order_id,
      userid: user._id,
    });

    if (!sub) return res.status(404).json({ message: "Order not found" });

    // Idempotent: a repeated verify (refresh, double click) changes nothing
    if (sub.status === "paid") {
      return res.status(200).json({ message: "Already verified", subscription: sub });
    }

    const expected = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    const valid =
      expected.length === razorpay_signature.length &&
      crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(razorpay_signature));

    if (!valid) {
      sub.status = "failed";
      sub.failureReason = "Signature mismatch";
      await sub.save();
      return res.status(400).json({ message: "Payment verification failed" });
    }

      const activated = await activate(user, sub, razorpay_payment_id);
   return res.status(200).json({ message: "Subscription activated", subscription: activated });
  } catch (error) {
    console.error("Verify payment error:", error);
    return res.status(500).json({ message: "Verification error" });
  }
};

// FAILED / CANCELLED POPUP
export const markPaymentIssue = async (req, res) => {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ message: "User not found" });

    const { orderId, status, reason = "" } = req.body;

    if (!["failed", "cancelled"].includes(status)) {
      return res.status(400).json({ message: "Invalid status" });
    }

    // Only touches unpaid orders, so a paid one can never be overwritten
    await subscription.updateOne(
      { orderId, userid: user._id, status: "created" },
      { status, failureReason: String(reason).slice(0, 200) }
    );

    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("Payment issue error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

// CANCEL (access continues until expiry, renewal stops)
export const cancelSubscription = async (req, res) => {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ message: "User not found" });

    await subscription.updateMany(
      { userid: user._id, status: "paid" },
      { autoRenew: false }
    );

    return res.status(200).json({
      message: "Renewal cancelled. You keep access until your plan expires.",
    });
  } catch (error) {
    console.error("Cancel subscription error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

// finds payments that succeeded at Razorpay but were never confirmed by the browser
export const syncPayments = async (req, res) => {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ message: "User not found" });

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const pending = await subscription.find({
      userid: user._id,
      status: "created",
      createdAt: { $gt: since },
    });

    let activated = 0;
    for (const sub of pending) {
      try {
        const result = await getRazorpay().orders.fetchPayments(sub.orderId);
        const paid = (result.items || []).find(
          (p) => p.status === "captured" && p.amount === sub.amount * 100
        );
        if (paid) {
          await activate(user, sub, paid.id);
          activated += 1;
        }
      } catch (error) {
        console.error("Payment sync error:", error.message);
      }
    }

    return res.status(200).json({ activated });
  } catch (error) {
    console.error("Sync payments error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};