import { tools } from "../tools/index.js";

import {
    validateEmail,
    verifyPassword,
    generateAccessToken,
    generateRefreshToken,
    hashToken,
} from "../helpers/index.js";

import { AppError } from "../core/errors/AppError.js";
import { ErrorCode } from "../core/errors/errorCodes.js";

import type {
    LoginInput,
    LoginResult,
} from "./auth.types.js";

export async function login(
    input: LoginInput,
): Promise<LoginResult> {

    const email =
        input.email
            .trim()
            .toLowerCase();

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
                "password_hash",
                "email_verified",
                "status",
                "token_version",
            ],
            where: {
                email,
            },
            limit: 1,
        });

    if (users.length === 0) {
        throw new AppError(
            ErrorCode.UNAUTHORIZED,
            "Invalid email or password.",
            401,
        );
    }

    const user = users[0];

    if (user?.email_verified !== 1) {
        throw new AppError(
            ErrorCode.UNAUTHORIZED,
            "Email is not verified.",
            401,
        );
    }

    if (user?.status !== "ACTIVE") {
        throw new AppError(
            ErrorCode.FORBIDDEN,
            "Account is not active.",
            403,
        );
    }

    const passwordValid =
        await verifyPassword(
            input.password,
            user?.password_hash,
        );

    if (!passwordValid) {
        throw new AppError(
            ErrorCode.UNAUTHORIZED,
            "Invalid email or password.",
            401,
        );
    }

    const userId =
        Number(user.id);

    const accessToken =
        generateAccessToken({
            userId,
            tokenVersion: Number(user.token_version),
        });

    const generatedRefreshToken =
        generateRefreshToken({
            userId,
        });

    const refreshToken =
        generatedRefreshToken.token;

    const jti =
        generatedRefreshToken.jti;

    const refreshTokenHash =
        await hashToken(
            refreshToken,
        );

    const expiresAt =
        new Date(
            Date.now() +
            30 * 24 * 60 * 60 * 1000,
        );

    await tools.setTable({
        table: "refresh_tokens",
        data: {
            jti,
            user_id: userId,
            token_hash: refreshTokenHash,
            expires_at: expiresAt,
            revoked_at: null,
            replaced_by_token_id: null,
            last_used_at: null,
        },
    });

    return {
        userId,
        email: user.email,
        accessToken,
        refreshToken,
    };
}