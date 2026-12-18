export const PLAN_RANK = { free: 0, bronze: 1, silver: 2, gold: 3 };
export const DAILY_DOWNLOADS = { free: 1, bronze: 3, silver: 7, gold: 9999 };
export const PERIOD_DAYS = { monthly: 30, quarterly: 90, yearly: 365 };

export const PLANS = {
  free: {
    name: "Free",
    prices: {},
    features: [
      "Limited premium videos",
      "480p streaming",
      "Restricted watch time",
      "1 download per day",
      "Contains ads",
    ],
  },
  bronze: {
    name: "Bronze",
    prices: { monthly: 99, quarterly: 269, yearly: 999 },
    features: [
      "720p streaming",
      "3 downloads per day",
      "Ad-free viewing",
      "Unlimited watch time",
    ],
  },
  silver: {
    name: "Silver",
    prices: { monthly: 199, quarterly: 549, yearly: 1999 },
    features: [
      "1080p streaming",
      "7 downloads per day",
      "Ad-free viewing",
      "Priority content access",
      "Faster streaming",
    ],
  },
  gold: {
    name: "Gold",
    prices: { monthly: 399, quarterly: 1099, yearly: 3999 },
    features: [
      "4K streaming",
      "Unlimited downloads",
      "Exclusive premium courses",
      "Fastest streaming",
      "Ad-free viewing",
    ],
  },
};
export const getFreeWatchSeconds = () =>
  Number(process.env.FREE_WATCH_SECONDS) || 30 * 60;