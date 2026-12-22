import type { Request } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { validateEmail } from "../helpers/validation/email.js";

const rateLimitDefaults = {
  windowMs: 60 * 1000,
  standardHeaders: "draft-8",
  legacyHeaders: false,
} as const;

const generalRateLimitMessage = {
  success: false,
  reason: "RATE_LIMIT_EXCEEDED",
  message: "Too many requests. Please try again later.",
};

const authRateLimitMessage = {
  success: false,
  reason: "AUTH_RATE_LIMIT_EXCEEDED",
  message: "Too many authentication attempts. Please try again later.",
};

// Used after authentication has resolved the user ID.
function userKey(req: Request): string {
  return `user:${req.user!.userId}`;
}

function authEmailKey(req: Request): string {
  const email = typeof req.body?.email === "string"
    ? req.body.email.trim().toLowerCase()
    : "";

  return validateEmail(email)
    ? `email:${email}`
    : `ip:${ipKeyGenerator(req.ip ?? req.socket.remoteAddress ?? "unknown")}`;
}

export const globalRateLimit = rateLimit({
  ...rateLimitDefaults,
  identifier: "api-ip",
  limit: 5000,
  message: generalRateLimitMessage,
});

export const authenticatedApiRateLimit = rateLimit({
  ...rateLimitDefaults,
  identifier: "api-user",
  limit: 30,
  keyGenerator: userKey,
  message: generalRateLimitMessage,
});

function authActionLimits(action: string, emailLimit: number, countFailuresOnly = false, ipLimit = 150) {
  const options = {
    ...rateLimitDefaults,
    message: authRateLimitMessage,
  };

  return [
    rateLimit({ ...options, identifier: `${action}-ip`, limit: ipLimit }),
    rateLimit({
      ...options,
      identifier: `${action}-email`,
      limit: emailLimit,
      keyGenerator: authEmailKey,
      skipSuccessfulRequests: countFailuresOnly,
    }),
  ];
}

export const signupRateLimits = authActionLimits("signup", 5);
export const adminSignupRateLimits = authActionLimits("admin-signup", 5);
export const loginRateLimits = authActionLimits("login", 5, true, 1000);
export const resendVerificationRateLimits = authActionLimits("resend-verification", 3);
export const verifyEmailRateLimits = authActionLimits("verify-email", 5);
export const forgotPasswordRateLimits = authActionLimits("forgot-password", 3);
export const verifyResetCodeRateLimits = authActionLimits("verify-reset-code", 5);
export const resetPasswordRateLimits = authActionLimits("reset-password", 5);

export const changePasswordRateLimit = rateLimit({
  ...rateLimitDefaults,
  identifier: "change-password-user",
  limit: 5,
  keyGenerator: userKey,
  message: authRateLimitMessage,
});

export const votingRateLimit = rateLimit({
  ...rateLimitDefaults,
  identifier: "vote-user",
  limit: 10,
  keyGenerator: userKey,
  message: {
    success: false,
    reason: "VOTING_RATE_LIMIT_EXCEEDED",
    message: "Too many voting requests. Please try again later.",
  },
});

export const resultsRateLimit = rateLimit({
  ...rateLimitDefaults,
  identifier: "results-user",
  limit: 15,
  keyGenerator: userKey,
  message: {
    success: false,
    reason: "RESULTS_RATE_LIMIT_EXCEEDED",
    message: "Too many results requests. Please try again later.",
  },
});
