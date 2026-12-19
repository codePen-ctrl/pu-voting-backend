import rateLimit from "express-rate-limit";

// General API: 200 requests / 15 minutes
export const globalRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 70,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    reason: "RATE_LIMIT_EXCEEDED",
    message: "Too many requests. Please try again later.",
  },
});

// Authentication: 10 requests / 15 minutes
export const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    reason: "AUTH_RATE_LIMIT_EXCEEDED",
    message: "Too many authentication attempts. Please try again later.",
  },
});

// Vote submission/change: 10 requests / 15 minutes
export const votingRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    reason: "VOTING_RATE_LIMIT_EXCEEDED",
    message: "Too many voting requests. Please try again later.",
  },
});

// Results: 100 requests / 15 minutes
export const resultsRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 50,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    reason: "RESULTS_RATE_LIMIT_EXCEEDED",
    message: "Too many results requests. Please try again later.",
  },
});
