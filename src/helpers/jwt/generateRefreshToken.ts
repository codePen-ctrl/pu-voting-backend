import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";

import { env } from "../../config/env.js";

export interface RefreshTokenPayload {
    userId: number;
}

export interface GeneratedRefreshToken {
    token: string;
    jti: string;
}

export function generateRefreshToken(
    payload: RefreshTokenPayload,
): GeneratedRefreshToken {

    const jti = randomUUID();

    const token = jwt.sign(
        {
            userId: payload.userId,
            jti,
        },
        env.JWT_REFRESH_SECRET,
        {
            expiresIn: "10d",
        },
    );

    return {
        token,
        jti,
    };
}