import jwt from "jsonwebtoken";
import { env } from "../../config/env";

export interface AccessTokenPayload {
    userId: number;
    tokenVersion: number;
}

export function generateAccessToken(
    payload: AccessTokenPayload
): string {

    return jwt.sign(
        {
            userId: payload.userId,
            tokenVersion: payload.tokenVersion
        },

        env.JWT_ACCESS_SECRET,
        {
            expiresIn: "15m"
        }
    );
}