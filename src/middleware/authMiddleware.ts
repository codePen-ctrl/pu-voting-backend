import type { RequestHandler } from "express";
import type { RowDataPacket } from "mysql2/promise";

import { tools } from "../tools/index.js";
import { verifyAccessToken } from "../helpers/index.js";

import { AppError } from "../core/errors/AppError.js";
import { ErrorCode } from "../core/errors/errorCodes.js";

interface AuthUser extends RowDataPacket {
    id: number;
    token_version: number;
    status: string;
    email_verified: boolean | number;
}

declare global {
    namespace Express {
        interface Request {
            user?: {
                userId: number;
            };
        }
    }
}

export const authMiddleware: RequestHandler = async (
    req,
    _res,
    next,
) => {
    const authorization = req.headers.authorization;

    // Support both Authorization header and HttpOnly cookie.
    let token: string | undefined;

    if (authorization) {
        const [schema, headerToken, ...extraParts] =
            authorization.split(" ");

        if (
            schema !== "Bearer" ||
            !headerToken ||
            extraParts.length > 0
        ) {
            return next(
                new AppError(
                    ErrorCode.UNAUTHORIZED,
                    "Invalid authorization header.",
                    401,
                ),
            );
        }

        token = headerToken;
    } else {
        token = req.cookies?.accessToken;
    }

    if (!token) {
        return next(
            new AppError(
                ErrorCode.UNAUTHORIZED,
                "Authentication token is required.",
                401,
            ),
        );
    }

    let payload: ReturnType<typeof verifyAccessToken>;

    try {
        payload = verifyAccessToken(token);
    } catch {
        return next(
            new AppError(
                ErrorCode.UNAUTHORIZED,
                "Invalid or expired access token.",
                401,
            ),
        );
    }

    try {
        const users = await tools.getTable<AuthUser>({
            table: "users",
            columns: [
                "id",
                "token_version",
                "status",
                "email_verified",
            ],
            where: {
                id: payload.userId,
            },
            limit: 1,
        });

        const user = users[0];

        if (
            !user ||
            Number(user.token_version) !== payload.tokenVersion
        ) {
            return next(
                new AppError(
                    ErrorCode.UNAUTHORIZED,
                    "Access token has been invalidated.",
                    401,
                ),
            );
        }

        if (
            user.status !== "ACTIVE" ||
            !Boolean(user.email_verified)
        ) {
            return next(
                new AppError(
                    ErrorCode.UNAUTHORIZED,
                    "Account is inactive or unverified.",
                    401,
                ),
            );
        }

        req.user = {
            userId: payload.userId,
        };

        return next();
    } catch (error) {
        return next(error);
    }
};