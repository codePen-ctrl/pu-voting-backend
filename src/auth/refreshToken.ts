import type { RowDataPacket } from "mysql2/promise";

import { withTransaction } from "../database/transaction.js";
import { tools } from "../tools/index.js";

import {
    generateAccessToken,
    generateRefreshToken,
    verifyRefreshToken,
} from "../helpers/index.js";
import { hashRefreshToken, verifyRefreshTokenHash } from "../helpers/token/refreshTokenHash.js";

import { AppError } from "../core/errors/AppError.js";
import { ErrorCode } from "../core/errors/errorCodes.js";

import type {
    RefreshTokenInput,
    RefreshTokenResult,
} from "./auth.types.js";

interface StoredRefreshToken extends RowDataPacket {
    id: number;
    user_id: number;
    jti: string;
    token_hash: string;
    expires_at: Date | string;
    revoked_at: Date | string | null;
    replaced_by_token_id: number | null;
}

interface RefreshUser extends RowDataPacket {
    id: number;
    email_verified: boolean | number;
    status: string;
    token_version: number;
}

type RefreshOutcome =
    | {
          type: "SUCCESS";
          accessToken: string;
          refreshToken: string;
      }
    | {
          type:
              | "INVALID"
              | "EXPIRED"
              | "REUSED"
              | "ACCOUNT_INACTIVE";
      };

export async function refreshToken(
    input: RefreshTokenInput,
): Promise<RefreshTokenResult> {
    if (!input.refreshToken) {
        throw new AppError(
            ErrorCode.UNAUTHORIZED,
            "Refresh token is required.",
            401,
        );
    }

    let payload: ReturnType<typeof verifyRefreshToken>;

    try {
        payload = verifyRefreshToken(input.refreshToken);
    } catch {
        throw new AppError(
            ErrorCode.UNAUTHORIZED,
            "Invalid refresh token.",
            401,
        );
    }

    const { userId, jti } = payload;
    const now = new Date();

    const outcome = await withTransaction(
        async (connection): Promise<RefreshOutcome> => {
            // Lock the user first to keep the lock order consistent.
            const users = await tools.getTable<RefreshUser>({
                table: "users",
                columns: [
                    "id",
                    "email_verified",
                    "status",
                    "token_version",
                ],
                where: { id: userId },
                limit: 1,
                connection,
                lock: "UPDATE",
            });

            const user = users[0];

            // Lock the refresh-token row.
            const tokens = await tools.getTable<StoredRefreshToken>({
                table: "refresh_tokens",
                columns: [
                    "id",
                    "user_id",
                    "jti",
                    "token_hash",
                    "expires_at",
                    "revoked_at",
                    "replaced_by_token_id",
                ],
                where: {
                    user_id: userId,
                    jti,
                },
                limit: 1,
                connection,
                lock: "UPDATE",
            });

            const storedToken = tokens[0];

            if (!storedToken) {
                return { type: "INVALID" };
            }

            const valid = await verifyRefreshTokenHash(
                input.refreshToken,
                storedToken.token_hash,
            );

            if (!valid) {
                return { type: "INVALID" };
            }

            // A previously rotated token has been reused.
            if (
                storedToken.revoked_at !== null &&
                storedToken.replaced_by_token_id !== null
            ) {
                await tools.updateTable({
                    table: "refresh_tokens",
                    data: { revoked_at: now },
                    where: {
                        user_id: userId,
                        revoked_at: null,
                    },
                    connection,
                });

                return { type: "REUSED" };
            }

            if (storedToken.revoked_at !== null) {
                return { type: "INVALID" };
            }

            const expiresAt = new Date(storedToken.expires_at);

            if (
                Number.isNaN(expiresAt.getTime()) ||
                expiresAt.getTime() <= now.getTime()
            ) {
                return { type: "EXPIRED" };
            }

            // Do not refresh tokens for missing, unverified, or inactive accounts.
            if (
                !user ||
                !Boolean(user.email_verified) ||
                user.status !== "ACTIVE"
            ) {
                await tools.updateTable({
                    table: "refresh_tokens",
                    data: { revoked_at: now },
                    where: {
                        user_id: userId,
                        revoked_at: null,
                    },
                    connection,
                });

                return { type: "ACCOUNT_INACTIVE" };
            }

            // Generate tokens using the current database token version.
            const accessToken = generateAccessToken({
                userId,
                tokenVersion: Number(user.token_version),
            });

            const generated = generateRefreshToken({ userId });
            const newRefreshToken = generated.token;
            const newRefreshTokenHash = hashRefreshToken(newRefreshToken);

            const newExpiresAt = new Date(
                now.getTime() + 30 * 24 * 60 * 60 * 1000,
            );

            const inserted = await tools.setTable({
                table: "refresh_tokens",
                data: {
                    jti: generated.jti,
                    user_id: userId,
                    token_hash: newRefreshTokenHash,
                    expires_at: newExpiresAt,
                    revoked_at: null,
                    replaced_by_token_id: null,
                    last_used_at: null,
                },
                connection,
            });

            const updated = await tools.updateTable({
                table: "refresh_tokens",
                data: {
                    revoked_at: now,
                    replaced_by_token_id: inserted.insertId,
                    last_used_at: now,
                },
                where: {
                    id: storedToken.id,
                    revoked_at: null,
                },
                connection,
            });

            if (updated.affectedRows !== 1) {
                throw new AppError(
                    ErrorCode.UNAUTHORIZED,
                    "Refresh token has already been used.",
                    401,
                );
            }

            return {
                type: "SUCCESS",
                accessToken,
                refreshToken: newRefreshToken,
            };
        },
    );

    if (outcome.type === "INVALID") {
        throw new AppError(
            ErrorCode.UNAUTHORIZED,
            "Refresh token is invalid.",
            401,
        );
    }

    if (outcome.type === "EXPIRED") {
        throw new AppError(
            ErrorCode.UNAUTHORIZED,
            "Refresh token has expired.",
            401,
        );
    }

    if (outcome.type === "REUSED") {
        throw new AppError(
            ErrorCode.UNAUTHORIZED,
            "Refresh token reuse detected. Please log in again.",
            401,
        );
    }

    if (outcome.type === "ACCOUNT_INACTIVE") {
        throw new AppError(
            ErrorCode.UNAUTHORIZED,
            "Your account is not active or your email is not verified. Please log in again.",
            401,
        );
    }

    if (outcome.type !== "SUCCESS") {
        throw new AppError(
            ErrorCode.UNAUTHORIZED,
            "Unable to refresh token.",
            401,
        );
    }

    return {
        accessToken: outcome.accessToken,
        refreshToken: outcome.refreshToken,
    };
}