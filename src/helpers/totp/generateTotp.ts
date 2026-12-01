import { generateSync } from "otplib";
import { env } from "../../config/env.js";

export function generateTotp(): string {
    return generateSync({
        secret: env.ADMIN_CREATION_SECRET,
        period: 5 * 60
    });
}