import { tools } from "../tools/index.js";
import { withTransaction } from "../database/transaction.js";

import {
    verifyRefreshToken,
} from "../helpers/index.js";
import { verifyRefreshTokenHash } from "../helpers/token/refreshTokenHash.js";

import { AppError } from "../core/errors/AppError.js";
import { ErrorCode } from "../core/errors/errorCodes.js";

import type {
    LogoutInput,
    LogoutResult,
} from "./auth.types.js";

import type { RowDataPacket } from "mysql2/promise";

interface StoredRefreshToken extends RowDataPacket {
    id: number;
    user_id: number;
    jti: string;
    token_hash: string;
    revoked_at: Date | string | null;
}

export async function logout(
    input: LogoutInput,
): Promise<LogoutResult> {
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

    await withTransaction(async (connection) => {
        const tokens = await tools.getTable<StoredRefreshToken>({
            table: "refresh_tokens",
            columns: [
                "id",
                "user_id",
                "jti",
                "token_hash",
                "revoked_at",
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
            throw new AppError(
                ErrorCode.UNAUTHORIZED,
                "Refresh token is invalid.",
                401,
            );
        }

        const valid = await verifyRefreshTokenHash(
            input.refreshToken,
            storedToken.token_hash,
        );

        if (!valid) {
            throw new AppError(
                ErrorCode.UNAUTHORIZED,
                "Refresh token is invalid.",
                401,
            );
        }

        if (storedToken.revoked_at !== null) {
            throw new AppError(
                ErrorCode.UNAUTHORIZED,
                "Refresh token is already revoked.",
                401,
            );
        }

        const now = new Date();

        const result = await tools.updateTable({
            table: "refresh_tokens",
            data: {
                revoked_at: now,
                last_used_at: now,
            },
            where: {
                id: storedToken.id,
                revoked_at: null,
            },
            connection,
        });

        if (result.affectedRows !== 1) {
            throw new AppError(
                ErrorCode.UNAUTHORIZED,
                "Refresh token is already revoked.",
                401,
            );
        }
    });

    return {
        success: true,
    };
}