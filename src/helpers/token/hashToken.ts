import argon2 from "argon2";

export async function hashToken(
    token: string,
): Promise<string> {
    return argon2.hash(token);
}