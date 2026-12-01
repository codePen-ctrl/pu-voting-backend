import { tools } from "../tools/index.js";

import {
    validateEmail,
    generateOtp,
    hashOtp,
    sendEmailCode,
} from "../helpers/index.js";

import { AppError } from "../core/errors/AppError.js";
import { ErrorCode } from "../core/errors/errorCodes.js";

import type {
    ResendVerificationCodeInput,
    ResendVerificationCodeResult,
} from "./auth.types.js";

export async function resendVerificationCode(
    input: ResendVerificationCodeInput,
): Promise<ResendVerificationCodeResult> {

    const email =
        input.email.trim().toLowerCase();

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

    if (Boolean(user.email_verified)) {
        throw new AppError(
            ErrorCode.BAD_REQUEST,
            "Email address is already verified.",
            400,
        );
    }

    // Invalidate all previous verification codes.
    await tools.updateTable({
        table: "email_verifications",
        data: {
            used_at: new Date(),
        },
        where: {
            user_id: Number(user.id),
            used_at: null,
        },
    });

    const otp = generateOtp();

    const otpHash =
        await hashOtp(otp);

    const expiresAt =
        new Date(
            Date.now() +
            10 * 60 * 1000,
        );

    await tools.setTable({
        table: "email_verifications",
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
        userId: Number(user.id),
        email,
        message:
            "A new verification code has been sent to your email.",
    };
}