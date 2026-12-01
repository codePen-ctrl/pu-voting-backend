import { tools } from "../tools";

import {
    validateEmail,
    generateOtp,
    hashOtp,
    sendEmailCode,
} from "../helpers/index.js";

import { AppError } from "../core/errors/AppError.js";
import { ErrorCode } from "../core/errors/errorCodes.js";

import type {
    ForgotPasswordInput,
    ForgotPasswordResult,
} from "./auth.types.js";

export async function forgotPassword(
    input: ForgotPasswordInput,
): Promise<ForgotPasswordResult> {

    const email = input.email.trim().toLowerCase();

    if (!validateEmail(email)) {
        throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            "Invalid email address.",
            400,
        );
    }

    const users =
        await tools.getTable({
            table: "users",
            columns: [
                "id",
                "email",
                "email_verified",
                "status",
            ],
            where: {
                email,
            },
            limit: 1,
        });

    if (users.length === 0) {
        throw new AppError(
            ErrorCode.NOT_FOUND,
            "Account not found.",
            404,
        );
    }

    const user = users[0];

    if (!user) {
        throw new AppError(
            ErrorCode.NOT_FOUND,
            "Account not found.",
            404,
        );
    }

    if (!Boolean(user?.email_verified)) {
        throw new AppError(
            ErrorCode.UNAUTHORIZED,
            "Email address is not verified.",
            401,
        );
    }

    if (user.status !== "ACTIVE") {
        throw new AppError(
            ErrorCode.FORBIDDEN,
            "This account is not active.",
            403,
        );
    }

    const otp = generateOtp();
    const otpHash = await hashOtp(otp);

    const expiresAt =
        new Date(
            Date.now() +
            10 * 60 * 1000,
        );

    await tools.setTable({
        table: "password_resets",
        data: {
            user_id: Number(user.id),
            code_hash: otpHash,
            expires_at: expiresAt,
            verified_at: null,
            attempts: 0,
            used_at: null,
        },
    });

    await sendEmailCode({
        to: email,
        code: otp,
    });

    return {
        email,
        message: "Password reset code has been sent to your email.",
    };
}