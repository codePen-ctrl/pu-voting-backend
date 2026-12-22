import type { PoolConnection, RowDataPacket } from "mysql2/promise";

import { withTransaction } from "../database/transaction.js";
import { tools } from "../tools/index.js";

import {
    validateEmail,
    validatePassword,
    hashPassword,
    verifyTokenHash,
} from "../helpers/index.js";

import { AppError } from "../core/errors/AppError.js";
import { ErrorCode } from "../core/errors/errorCodes.js";

import type {
    ResetPasswordInput,
    ResetPasswordResult,
} from "./auth.types.js";

interface UserRow extends RowDataPacket {
    id: number;
    email: string;
    token_version: number;
}

interface PasswordResetRow extends RowDataPacket {
    id: number;
    user_id: number;
    code_hash: string;
    expires_at: Date | string;
    verified_at: Date | string | null;
    used_at: Date | string | null;
}

export async function resetPassword(
    input: ResetPasswordInput,
): Promise<ResetPasswordResult> {
    const email = input.email.trim().toLowerCase();
    const code = input.code.trim();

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

    const passwordValidation = validatePassword(input.newPassword);

    if (!passwordValidation.valid) {
        throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            passwordValidation.error,
            400,
        );
    }

    // Hash the password before opening the transaction.
    const passwordHash = await hashPassword(input.newPassword);

    await withTransaction(async (connection: PoolConnection) => {
        // Lock the user row first.
        const users = await tools.getTable<UserRow>({
            table: "users",
            columns: ["id", "email", "token_version"],
            where: { email },
            limit: 1,
            lock: "UPDATE",
            connection,
        });

        const user = users[0];

        if (!user) {
            throw new AppError(
                ErrorCode.NOT_FOUND,
                "Account not found.",
                404,
            );
        }

        // Lock the latest unused password-reset request.
        const resetCodes = await tools.getTable<PasswordResetRow>({
            table: "password_resets",
            columns: [
                "id",
                "user_id",
                "code_hash",
                "expires_at",
                "verified_at",
                "used_at",
            ],
            where: {
                user_id: user.id,
                used_at: null,
            },
            orderBy: { id: "DESC" },
            limit: 1,
            lock: "UPDATE",
            connection,
        });

        const resetCode = resetCodes[0];

        if (!resetCode) {
            throw new AppError(
                ErrorCode.NOT_FOUND,
                "No active password reset request was found.",
                404,
            );
        }

        if (resetCode.verified_at === null) {
            throw new AppError(
                ErrorCode.UNAUTHORIZED,
                "Reset code has not been verified.",
                401,
            );
        }

        const validCode = await verifyTokenHash(
            code,
            resetCode.code_hash,
        );

        if (!validCode) {
            throw new AppError(
                ErrorCode.UNAUTHORIZED,
                "Invalid reset code.",
                401,
            );
        }

        const expiresAt = new Date(resetCode.expires_at);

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

        const now = new Date();

        // Mark the verified reset code as used.
        const resetResult = await tools.updateTable({
            table: "password_resets",
            data: { used_at: now },
            where: {
                id: resetCode.id,
                user_id: user.id,
                used_at: null,
                verified_at: { $ne: null },
            },
            connection,
        });

        if (resetResult.affectedRows !== 1) {
            throw new AppError(
                ErrorCode.UNAUTHORIZED,
                "Reset code has already been used.",
                401,
            );
        }

        // Change the password and increment the access-token version.
        const passwordResult = await tools.updateTable({
            table: "users",
            data: {
                password_hash: passwordHash,
                must_change_password: false,
                token_version: Number(user.token_version) + 1,
            },
            where: { id: user.id },
            connection,
        });

        if (passwordResult.affectedRows !== 1) {
            throw new AppError(
                ErrorCode.INTERNAL_ERROR,
                "Failed to update the password.",
                500,
            );
        }

        // Invalidate any other outstanding reset codes.
        await tools.updateTable({
            table: "password_resets",
            data: { used_at: now },
            where: {
                user_id: user.id,
                used_at: null,
            },
            connection,
        });

        // Revoke all active refresh sessions.
        await tools.updateTable({
            table: "refresh_tokens",
            data: { revoked_at: now },
            where: {
                user_id: user.id,
                revoked_at: null,
            },
            connection,
        });
    });

    return {
        email,
        passwordReset: true,
    };
}