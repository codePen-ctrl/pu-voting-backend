import jwt from "jsonwebtoken";

import { env } from "../../config/env.js";

export interface VerifiedAccessToken {
    userId: number;
    tokenVersion: number;
}

export function verifyAccessToken(
    token: string,
): VerifiedAccessToken {

    const payload = jwt.verify(
        token,
        env.JWT_ACCESS_SECRET,
    );

    if (
        typeof payload === "string" ||
        typeof payload.userId !== "number" ||
        typeof payload.tokenVersion !== "number"
    ) {
        throw new Error(
            "Invalid access token payload.",
        );
    }

    return {
        userId: payload.userId,
        tokenVersion: payload.tokenVersion,
    };
}