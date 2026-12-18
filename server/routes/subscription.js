import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import {
  getPlans,
  getMySubscription,
  createOrder,
  verifyPayment,
  markPaymentIssue,
  syncPayments,
  cancelSubscription,
} from "../controllers/subscription.js";

const routes = express.Router();

routes.get("/plans", getPlans);
routes.get("/me", verifyToken, getMySubscription);
routes.post("/create-order", verifyToken, createOrder);
routes.post("/verify", verifyToken, verifyPayment);
routes.post("/payment-issue", verifyToken, markPaymentIssue);
routes.post("/cancel", verifyToken, cancelSubscription);
routes.post("/sync", verifyToken, syncPayments);

export default routes;