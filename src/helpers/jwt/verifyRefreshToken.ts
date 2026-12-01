import jwt from "jsonwebtoken";

import { env } from "../../config/env.js";

export interface VerifiedRefreshToken {
    userId: number;
    jti: string;
}

export function verifyRefreshToken(
    token: string,
): VerifiedRefreshToken {

    const payload = jwt.verify(
        token,
        env.JWT_REFRESH_SECRET,
    );

    if (
        typeof payload === "string" ||
        typeof payload.userId !== "number" || 
        typeof payload.jti !== "string"
    ) {
        throw new Error(
            "Invalid refresh token payload.",
        );
    }

    return {
        userId: payload.userId,
        jti: payload.jti,
    };
}