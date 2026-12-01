import argon2 from "argon2";

export async function hashOtp(
    otp: string,
): Promise<string> {
    return argon2.hash(otp);
}