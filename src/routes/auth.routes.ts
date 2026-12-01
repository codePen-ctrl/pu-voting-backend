import { Router } from "express";

import {
signup,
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
import { authMiddleware } from "../middleware/authMiddleware.js";
import { requireRole } from "../middleware/requireRole.js";
import { requirePermission } from "../middleware/requirePermission.js";
import { tools } from "../tools/index.js";
import { hashPassword, verifyPassword } from "../helpers/index.js";

const router = Router();

const ACCESS_TOKEN_MAX_AGE = 15 * 60 * 1000;
const REFRESH_TOKEN_MAX_AGE = 30 * 24 * 60 * 60 * 1000;

const cookieOptions = {
httpOnly: true,
secure: env.NODE_ENV === "production",
sameSite: "lax" as const,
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

router.post("/signup", async (req, res, next) => {
try {
const result = await signup({
email: req.body.email,
password: req.body.password,
});

    res.status(201).json({
        success: true,
        reason: "SIGNUP_SUCCESS",
        message: "Account created. Please verify your email.",
        data: result,
    });
} catch (error) {
    next(error);
}

});

router.post("/admin/signup", async (req, res, next) => {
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

router.post("/resend-verification-code", async (req, res, next) => {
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

router.post("/verify-email", async (req, res, next) => {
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

router.post("/forgot-password", async (req, res, next) => {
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

router.post("/verify-reset-code", async (req, res, next) => {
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

router.post("/reset-password", async (req, res, next) => {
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
router.post("/login", async (req, res, next) => {
try {
const result = await login({
email: req.body.email,
password: req.body.password,
});

 setAuthCookies(
     res,
     result.accessToken,
     result.refreshToken,
 );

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

 setAuthCookies(
     res,
     result.accessToken,
     result.refreshToken,
 );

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

router.get(
"/admin",
authMiddleware,
requireRole("admin"),
(req, res) => {
res.status(200).json({
success: true,
reason: "AUTHORIZED",
message: "Admin authorization successful.",
user: req.user,
});
},
);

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

router.get("/me", authMiddleware, async (req, res, next) => {
    try {
        const userId = req.user!.userId;

        const users = await tools.getTable({
            table: "users",
            columns: [
                "id",
                "email",
                "status",
                "email_verified",
                "created_at",
            ],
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

        const roleIds = userRoles.map(
            (item) => Number(item.role_id),
        );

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

        const roleNames = roles.map(
            (item) => String(item.name).toLowerCase(),
        );

        // TODO: Replace these with your actual student-assignment
        // tables and relationship columns.
        const departments = await tools.getTable({
            table: "student_departments",
            columns: ["department_id"],
            where: {
                student_user_id: userId,
            },
        });

        const departmentIds = departments.map(
            (item) => Number(item.department_id),
        );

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

        const academicYearIds = academicYearAssignments.map(
            (item) => Number(item.academic_year_id),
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

        const sectionIds = sectionAssignments.map(
            (item) => Number(item.section_id),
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
router.post(
    "/change-password",
    authMiddleware,
    async (req, res, next) => {
        try {
            const userId = req.user!.userId;

            const {
                currentPassword,
                newPassword,
            } = req.body ?? {};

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
                    message:
                        "Current password and new password are required.",
                });
                return;
            }

            // Validate new password length
            if (newPassword.length < 8) {
                res.status(400).json({
                    success: false,
                    reason: "PASSWORD_TOO_SHORT",
                    message:
                        "New password must be at least 8 characters long.",
                });
                return;
            }

            // Prevent reusing the current password
            if (currentPassword === newPassword) {
                res.status(400).json({
                    success: false,
                    reason: "SAME_PASSWORD",
                    message:
                        "New password must be different from the current password.",
                });
                return;
            }

            // Find the authenticated user's password hash
            const users = await tools.getTable({
                table: "users",
                columns: ["id", "password_hash"],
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

            // Verify the current password using your existing helper
            const currentPasswordIsValid =
                await verifyPassword(
                    currentPassword,
                    String(user.password_hash),
                );

            if (!currentPasswordIsValid) {
                res.status(400).json({
                    success: false,
                    reason: "INVALID_CURRENT_PASSWORD",
                    message:
                        "Your current password is incorrect.",
                });
                return;
            }

            // Hash the new password using your existing helper
            const newPasswordHash =
                await hashPassword(newPassword);

            // Update the password in the database
            await tools.updateTable({
                table: "users",
                data: {
                    password_hash: newPasswordHash,
                },
                where: {
                    id: userId,
                },
            });

            res.status(200).json({
                success: true,
                reason: "PASSWORD_CHANGED",
                message: "Password changed successfully.",
            });
        } catch (error) {
            next(error);
        }
    },
);

export default router;