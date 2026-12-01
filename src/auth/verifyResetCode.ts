import { tools } from "../tools/index.js";

import {
    validateEmail,
    verifyOtp,
} from "../helpers/index.js";

import { AppError } from "../core/errors/AppError.js";
import { ErrorCode } from "../core/errors/errorCodes.js";

import type {
    VerifyResetCodeInput,
    VerifyResetCodeResult,
} from "./auth.types.js";

export async function verifyResetCode(
    input: VerifyResetCodeInput
): Promise<VerifyResetCodeResult> {

    const email =
        input.email.trim().toLowerCase();

    const code =
        input.code.trim();

    if (!validateEmail(email)) {
        throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            "Invalid email address.",
            400,
        );
    }

    if (!code) {
        throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            "Reset code is required.",
            400,
        );
    }

    const users =
        await tools.getTable({
            table: "users",
            columns: ["id", "email"],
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

    const resetCodes =
        await tools.getTable({
            table: "password_resets",
            columns: [
                "id",
                "code_hash",
                "expires_at",
                "verified_at",
                "used_at",
                "attempts",
            ],
            where: {
                user_id: Number(user.id),
                used_at: null,
            },
            orderBy: {
                id: "DESC",
            },
            limit: 1,
        });

    if (resetCodes.length === 0) {
        throw new AppError(
            ErrorCode.NOT_FOUND,
            "No active password reset request was found.",
            404,
        );
    }

    const resetCode = resetCodes[0];

    if (!resetCode) {
        throw new AppError(
            ErrorCode.NOT_FOUND,
            "No active password reset request was found.",
            404,
        );
    }

    if (resetCode.verified_at !== null) {
        throw new AppError(
            ErrorCode.BAD_REQUEST,
            "Reset code has already been verified.",
            400,
        );
    }

    const expiresAt =
        new Date(
            resetCode.expires_at as string | Date,
        );

    if (
        Number.isNaN(expiresAt.getTime()) ||
        expiresAt.getTime() <= Date.now()
    ) {
        throw new AppError(
            ErrorCode.UNAUTHORIZED,
            "Reset code has expired.",
            401,
        );
    }

    const attempts =
        Number(resetCode.attempts ?? 0);

    if (attempts >= 5) {
        throw new AppError(
            ErrorCode.UNAUTHORIZED,
            "Too many reset code attempts.",
            401,
        );
    }

    const valid =
        await verifyOtp(
            code,
            String(resetCode.code_hash),
        );

    if (!valid) {
        await tools.updateTable({
            table: "password_resets",
            data: {
                attempts: attempts + 1,
            },
            where: {
                id: Number(resetCode.id),
            },
        });

        throw new AppError(
            ErrorCode.UNAUTHORIZED,
            "Invalid reset code.",
            401,
        );
    }

    await tools.updateTable({
        table: "password_resets",
        data: {
            verified_at: new Date(),
        },
        where: {
            id: Number(resetCode.id),
        },
    });

    return {
        email,
        verified: true,
    };
}