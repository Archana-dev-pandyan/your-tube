import cron from "node-cron";
import users from "../Modals/Auth.js";

export const startExpiryJob = () => {
  // every hour
  cron.schedule("0 * * * *", async () => {
    try {
      const result = await users.updateMany(
        { plan: { $ne: "free" }, planExpiry: { $lt: new Date() } },
        { $set: { plan: "free", planExpiry: null } }
      );
      if (result.modifiedCount) {
        console.log(`Downgraded ${result.modifiedCount} expired subscription(s)`);
      }
    } catch (error) {
      console.error("Expiry job error:", error);
    }
  });
};