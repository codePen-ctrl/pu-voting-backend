import { createHash, timingSafeEqual } from "node:crypto";
import { verifyTokenHash } from "./verifyTokenHash.js";

const PREFIX = "sha256:v1:";

// Refresh tokens are signed and contain a random JTI; unlike passwords and
// one-time codes they already have high entropy. Never use this for OTPs.
export function hashRefreshToken(token: string): string {
    return PREFIX + createHash("sha256").update(token, "utf8").digest("hex");
}

export async function verifyRefreshTokenHash(
    token: string,
    storedHash: string,
): Promise<boolean> {
    if (!token || !storedHash) {
        return false;
    }

    if (storedHash.startsWith(PREFIX)) {
        const storedDigest = storedHash.slice(PREFIX.length);
        if (!/^[0-9a-f]{64}$/.test(storedDigest)) {
            return false;
        }
        const actualDigest = hashRefreshToken(token).slice(PREFIX.length);
        return timingSafeEqual(
            Buffer.from(storedDigest, "hex"),
            Buffer.from(actualDigest, "hex"),
        );
    }

    // Older sessions remain valid. Normal refresh-token rotation writes the
    // versioned digest for the replacement, so no DB-wide migration is needed.
    if (/^\$argon2(?:id|i|d)\$/.test(storedHash)) {
        return verifyTokenHash(token, storedHash);
    }

    return false;
}
