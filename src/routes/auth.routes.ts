import { Router } from "express";

import {
  adminSignup,
  verifyEmail,
  login,
  refreshToken,
  logout,
  forgotPassword,
  verifyResetCode,
  resetPassword,
  resendVerificationCode,
} from "../auth/index.js";

import { env } from "../config/env.js";
import { authMiddleware, passwordChangeAuthMiddleware } from "../middleware/authMiddleware.js";
import { requireRole } from "../middleware/requireRole.js";
import { requirePermission } from "../middleware/requirePermission.js";
import {
  adminSignupRateLimits,
  changePasswordRateLimit,
  forgotPasswordRateLimits,
  loginRateLimits,
  resendVerificationRateLimits,
  resetPasswordRateLimits,
  signupRateLimits,
  verifyEmailRateLimits,
  verifyResetCodeRateLimits,
} from "../middleware/rate-limit.middleware.js";
import { tools } from "../tools/index.js";
import { hashPassword, verifyPassword, validatePassword } from "../helpers/index.js";
import { withTransaction } from "../database/transaction.js";
import { AppError } from "../core/errors/AppError.js";

const router = Router();
router.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

const ACCESS_TOKEN_MAX_AGE = 15 * 60 * 1000;
const REFRESH_TOKEN_MAX_AGE = 30 * 24 * 60 * 60 * 1000;

const cookieOptions = {
  httpOnly: true,
  secure: env.NODE_ENV === "production",
  sameSite: (env.NODE_ENV === "production" ? "none" : "lax") as "none" | "lax",
  path: "/",
};

function setAuthCookies(
  res: Parameters<Parameters<typeof router.post>[1]>[1],
  accessToken: string,
  refreshTokenValue: string,
) {
  res.cookie("accessToken", accessToken, {
    ...cookieOptions,
    maxAge: ACCESS_TOKEN_MAX_AGE,
  });

  res.cookie("refreshToken", refreshTokenValue, {
    ...cookieOptions,
    maxAge: REFRESH_TOKEN_MAX_AGE,
  });
}

function clearAuthCookies(
  res: Parameters<Parameters<typeof router.post>[1]>[1],
) {
  res.clearCookie("accessToken", cookieOptions);
  res.clearCookie("refreshToken", cookieOptions);
}

function isUnauthorizedError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "statusCode" in error &&
    error.statusCode === 401
  );
}

// Student accounts are provisioned by election administrators.
router.post("/signup", ...signupRateLimits, (_req, res) => {
  res.status(403).json({
    success: false,
    reason: "SIGNUP_DISABLED",
    message: "Student accounts are created by election administrators.",
  });
});

router.post("/admin/signup", ...adminSignupRateLimits, async (req, res, next) => {
  try {
    const result = await adminSignup({
      email: req.body.email,
      password: req.body.password,
      adminCode: req.body.adminCode,
    });

    res.status(201).json({
      success: true,
      reason: "ADMIN_SIGNUP_SUCCESS",
      message: "Admin account created. Please verify your email.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
});

router.post("/resend-verification-code", ...resendVerificationRateLimits, async (req, res, next) => {
  try {
    const result = await resendVerificationCode({
      email: req.body.email,
    });

    res.status(200).json({
      success: true,
      reason: "VERIFICATION_CODE_RESENT",
      message: "A new verification code has been sent.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
});

router.post("/verify-email", ...verifyEmailRateLimits, async (req, res, next) => {
  try {
    const result = await verifyEmail({
      email: req.body.email,
      code: req.body.code,
    });

    res.status(200).json({
      success: true,
      reason: "EMAIL_VERIFIED",
      message: "Email verification successful.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
});

router.post("/forgot-password", ...forgotPasswordRateLimits, async (req, res, next) => {
  try {
    const result = await forgotPassword({
      email: req.body.email,
    });

    res.status(200).json({
      success: true,
      reason: "PASSWORD_RESET_CODE_SENT",
      message: "Password reset code has been sent.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
});

router.post("/verify-reset-code", ...verifyResetCodeRateLimits, async (req, res, next) => {
  try {
    const result = await verifyResetCode({
      email: req.body.email,
      code: req.body.code,
    });

    res.status(200).json({
      success: true,
      reason: "RESET_CODE_VERIFIED",
      message: "Password reset code verified successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
});

router.post("/reset-password", ...resetPasswordRateLimits, async (req, res, next) => {
  try {
    const result = await resetPassword({
      email: req.body.email,
      code: req.body.code,
      newPassword: req.body.newPassword,
    });

    res.status(200).json({
      success: true,
      reason: "PASSWORD_RESET_SUCCESS",
      message: "Password has been reset successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
});

/**

Login



Tokens are stored in HttpOnly cookies.

Neither token is returned in the response body.
*/
router.post("/login", ...loginRateLimits, async (req, res, next) => {
  try {
    const result = await login({
      email: req.body.email,
      password: req.body.password,
    });

    setAuthCookies(res, result.accessToken, result.refreshToken);

    res.status(200).json({
      success: true,
      reason: "LOGIN_SUCCESS",
      message: "Login successful.",
      data: {
        userId: result.userId,
        email: result.email,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**

Refresh access and refresh tokens.



The refresh token is read only from the HttpOnly cookie.

The existing refresh service handles database validation,

token rotation, and reuse detection.
*/
router.post("/refresh", async (req, res, next) => {
  const currentRefreshToken = req.cookies?.refreshToken;

  if (
    typeof currentRefreshToken !== "string" ||
    currentRefreshToken.length === 0
  ) {
    clearAuthCookies(res);

    res.status(401).json({
      success: false,
      reason: "UNAUTHORIZED",
      message: "Refresh token is missing or expired. Please log in again.",
    });

    return;
  }

  try {
    const result = await refreshToken({
      refreshToken: currentRefreshToken,
    });

    setAuthCookies(res, result.accessToken, result.refreshToken);

    res.status(200).json({
      success: true,
      reason: "TOKEN_REFRESHED",
      message: "Access token refreshed successfully.",
      data: {
        refreshed: true,
      },
    });
  } catch (error) {
    if (isUnauthorizedError(error)) {
      clearAuthCookies(res);
    }

    next(error);
  }
});

/** Logout */
router.post("/logout", async (req, res, next) => {
  try {
    const refreshTokenValue = req.cookies?.refreshToken;

    if (!refreshTokenValue) {
      clearAuthCookies(res);

      return res.status(401).json({
        success: false,
        message: "Refresh token is required.",
      });
    }

    await logout({
      refreshToken: refreshTokenValue,
    });

    clearAuthCookies(res);

    return res.status(200).json({
      success: true,
      message: "Logged out successfully.",
    });
  } catch (error) {
    if (isUnauthorizedError(error)) {
      clearAuthCookies(res);
    }

    next(error);
  }
});

// Existing middleware test routes

router.get("/protected", authMiddleware, (req, res) => {
  res.status(200).json({
    success: true,
    reason: "AUTHENTICATED",
    message: "Authentication successful.",
    user: req.user,
  });
});

router.get("/admin", authMiddleware, requireRole("admin"), (req, res) => {
  res.status(200).json({
    success: true,
    reason: "AUTHORIZED",
    message: "Admin authorization successful.",
    user: req.user,
  });
});

router.get(
  "/permission",
  authMiddleware,
  requirePermission("users.delete"),
  (req, res) => {
    res.status(200).json({
      success: true,
      reason: "PERMISSION_GRANTED",
      message: "Permission authorization successful.",
      user: req.user,
    });
  },
);

router.get("/me", passwordChangeAuthMiddleware, async (req, res, next) => {
  try {
    const userId = req.user!.userId;

    const users = await tools.getTable({
      table: "users",
      columns: ["id", "email", "status", "email_verified", "created_at", "must_change_password"],
      where: {
        id: userId,
      },
      first: true,
    });

    const user = users[0];

    if (!user) {
      res.status(404).json({
        success: false,
        reason: "USER_NOT_FOUND",
        message: "User account was not found.",
      });

      return;
    }

    // Retrieve user roles.
    const userRoles = await tools.getTable({
      table: "user_roles",
      columns: ["role_id"],
      where: {
        user_id: userId,
      },
    });

    const roleIds = userRoles.map((item) => Number(item.role_id));

    const roles =
      roleIds.length > 0
        ? await tools.getTable({
            table: "roles",
            columns: ["name"],
            where: {
              id: {
                $in: roleIds,
              },
            },
          })
        : [];

    const roleNames = roles.map((item) => String(item.name).toLowerCase());

    // TODO: Replace these with your actual student-assignment
    // tables and relationship columns.
    const departments = await tools.getTable({
      table: "student_departments",
      columns: ["department_id"],
      where: {
        student_user_id: userId,
      },
    });

    const departmentIds = departments.map((item) => Number(item.department_id));

    const departmentRecords =
      departmentIds.length > 0
        ? await tools.getTable({
            table: "departments",
            columns: ["id", "name"],
            where: {
              id: {
                $in: departmentIds,
              },
            },
          })
        : [];

    const academicYearAssignments = await tools.getTable({
      table: "student_academic_years",
      columns: ["academic_year_id"],
      where: {
        student_user_id: userId,
      },
    });

    const academicYearIds = academicYearAssignments.map((item) =>
      Number(item.academic_year_id),
    );

    const academicYearRecords =
      academicYearIds.length > 0
        ? await tools.getTable({
            table: "academic_years",
            columns: ["id", "name"],
            where: {
              id: {
                $in: academicYearIds,
              },
            },
          })
        : [];

    const sectionAssignments = await tools.getTable({
      table: "student_sections",
      columns: ["section_id"],
      where: {
        student_user_id: userId,
      },
    });

    const sectionIds = sectionAssignments.map((item) =>
      Number(item.section_id),
    );

    const sectionRecords =
      sectionIds.length > 0
        ? await tools.getTable({
            table: "sections",
            columns: ["id", "name"],
            where: {
              id: {
                $in: sectionIds,
              },
            },
          })
        : [];

    res.status(200).json({
      success: true,
      reason: "USER_PROFILE_RETRIEVED",
      message: "User profile retrieved successfully.",
      data: {
        user: {
          ...user,
          must_change_password: Boolean(Number(user.must_change_password)),
          roles: roleNames,
          departments: departmentRecords,
          academicYears: academicYearRecords,
          sections: sectionRecords,
        },
      },
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/auth/change-password
router.post("/change-password", passwordChangeAuthMiddleware, changePasswordRateLimit, async (req, res, next) => {
  try {
    const userId = req.user!.userId;

    const { currentPassword, newPassword } = req.body ?? {};

    // Validate required fields
    if (
      typeof currentPassword !== "string" ||
      typeof newPassword !== "string" ||
      !currentPassword ||
      !newPassword
    ) {
      res.status(400).json({
        success: false,
        reason: "VALIDATION_ERROR",
        message: "Current password and new password are required.",
      });
      return;
    }

    const passwordValidation = validatePassword(newPassword);
    if (!passwordValidation.valid) {
      res.status(400).json({
        success: false,
        reason: passwordValidation.reason,
        message: passwordValidation.error,
      });
      return;
    }

    // Prevent reusing the current password
    if (currentPassword === newPassword) {
      res.status(400).json({
        success: false,
        reason: "SAME_PASSWORD",
        message: "New password must be different from the current password.",
      });
      return;
    }

    // Find the authenticated user's password hash
    const users = await tools.getTable({
      table: "users",
      columns: ["id", "password_hash", "token_version", "status", "email_verified"],
      where: {
        id: userId,
      },
      first: true,
    });

    const user = users[0];

    if (!user) {
      res.status(404).json({
        success: false,
        reason: "USER_NOT_FOUND",
        message: "User account was not found.",
      });
      return;
    }

    if (Number(user.token_version) !== req.user!.tokenVersion ||
        user.status !== "ACTIVE" || !Boolean(user.email_verified)) {
      throw new AppError("UNAUTHORIZED", "Your session has expired. Please log in again.", 401);
    }

    // Verify the current password before locking the database row.
    const currentPasswordIsValid = await verifyPassword(
      currentPassword,
      String(user.password_hash),
    );

    if (!currentPasswordIsValid) {
      res.status(400).json({
        success: false,
        reason: "INVALID_CURRENT_PASSWORD",
        message: "Your current password is incorrect.",
      });
      return;
    }

    // Hash the new password using your existing helper
    const newPasswordHash = await hashPassword(newPassword);

    // Lock the user first, matching the token refresh/reset lock order.
    // Re-check the version after hashing so concurrent changes cannot use stale credentials.
    await withTransaction(async (connection) => {
      const [lockedUser] = await tools.getTable({
        table: "users",
        columns: ["id", "password_hash", "token_version", "status", "email_verified"],
        where: { id: userId },
        limit: 1,
        lock: "UPDATE",
        connection,
      });

      if (!lockedUser ||
          Number(lockedUser.token_version) !== req.user!.tokenVersion ||
          lockedUser.password_hash !== user.password_hash ||
          lockedUser.status !== "ACTIVE" ||
          !Boolean(lockedUser.email_verified)) {
        throw new AppError("UNAUTHORIZED", "Your session has expired. Please log in again.", 401);
      }

      const updated = await tools.updateTable({
        table: "users",
        data: {
          password_hash: newPasswordHash,
          must_change_password: false,
          token_version: Number(lockedUser.token_version) + 1,
        },
        where: { id: userId },
        connection,
      });
      if (updated.affectedRows !== 1) {
        throw new AppError("INTERNAL_ERROR", "Unable to update your password.", 500);
      }

      const now = new Date();
      await tools.updateTable({
        table: "refresh_tokens",
        data: { revoked_at: now },
        where: { user_id: userId, revoked_at: null },
        connection,
      });
      await tools.updateTable({
        table: "password_resets",
        data: { used_at: now },
        where: { user_id: userId, used_at: null },
        connection,
      });
    });

    clearAuthCookies(res);
    // All prior access and refresh tokens are now invalid; sign in again.

    res.status(200).json({
      success: true,
      reason: "PASSWORD_CHANGED",
      message: "Password changed successfully. Please log in again.",
    });
  } catch (error) {
    next(error);
  }
});

export default router;
