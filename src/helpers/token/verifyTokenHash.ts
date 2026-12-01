import argon2 from "argon2";

export async function verifyTokenHash(
    token: string,
    tokenHash: string,
): Promise<boolean> {
    if (!token || !tokenHash) {
        return false;
    }

    try {
        return await argon2.verify(
            tokenHash,
            token,
        );
    } catch {
        return false;
    }
}