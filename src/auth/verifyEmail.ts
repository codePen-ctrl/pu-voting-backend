import {
    tools
} from "../tools/index.js";

import {
    validateEmail,
    verifyOtp,
    verifyTotp,
} from "../helpers/index.js";

import { AppError } from "../core/errors/AppError.js";
import { ErrorCode } from "../core/errors/errorCodes.js";

import type {
    VerifyEmailInput,
    VerifyEmailResult,
} from "./auth.types.js";

export async function verifyEmail(
    input: VerifyEmailInput
): Promise<VerifyEmailResult> {
    
    const email = input.email.trim().toLowerCase();

    if (!validateEmail(email)) {
        throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            "Invalid email address",
            400
        );
    }

    const code = input.code.trim();

    if (!/^\d{6}$/.test(code)) {
        throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            "Verification code must be 6 digits.",
            400,
        );
    }

    const users = await tools.getTable({
        table: "users",
        columns: [
            "id",
            "email",
            "email_verified",
            "status"
        ],
        where: {
            email
        },
        limit: 1
    });

    if (users.length === 0) {
        throw new AppError(
            ErrorCode.NOT_FOUND,
            "User not found.",
            404
        );
    }

    const user = users[0];

    if (user?.email_verified === true) {
        throw new AppError(
            ErrorCode.BAD_REQUEST,
            "Email is already verified.",
            400
        );
    }

    const verifications = await tools.getTable({
        table: "email_verifications",
            columns: [
                "id",
                "user_id",
                "code_hash",
                "expires_at",
                "verified_at",
                "used_at",
            ],
            where: {
                user_id: user?.id,
            },
            orderBy: {
                created_at: "DESC",
            },
            limit: 1,
    });

    if (verifications.length === 0) {
        throw new AppError(
            ErrorCode.NOT_FOUND,
            "Verification code not found.",
            404
        );
    }

    const verification = verifications[0];

    if (verification?.used_at !== null) {
        throw new AppError(
            ErrorCode.BAD_REQUEST,
            "Verification code has already been used.",
            400
        );
    }

    const expiresAt = new Date(verification?.expires_at);

    if (
        Number.isNaN(expiresAt.getTime())
        || expiresAt.getTime() <= Date.now()

    ){
        throw new AppError(
            ErrorCode.UNAUTHORIZED,
            "Verification code has expired.",
            401
        );
    }

    const valid = await verifyOtp(code, verification?.code_hash);

    if (!valid) {
        throw new AppError(
            ErrorCode.UNAUTHORIZED,
            "Invalid verification code.",
            401
        );
    }

    const now = new Date();

    await tools.updateTable({
        table: "email_verifications",
        data: {
            verified_at: now,
            used_at: now
        },
        where: {
            id: verification?.id
        }
    });

    await tools.updateTable({
        table: "users",
        data: {
            email_verified: true,
            status: "ACTIVE"
        },
        where: {
            id: user?.id
        }
    });

    return {
        userId: Number(user?.id),
        email: user?.email,
        status: "ACTIVE",
        emailVerified: true
    };
}