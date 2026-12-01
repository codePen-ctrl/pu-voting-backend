import { verifySync } from "otplib";
import { env } from "../../config/env.js";

export function verifyTotp(
    token: string,
): boolean {
    if (!token) {
        return false;
    }

    try {
        return verifySync({
            token,
            secret: env.ADMIN_CREATION_SECRET,
            period: 5 * 60,
        }).valid;
    } catch {
        return false;
    }
}