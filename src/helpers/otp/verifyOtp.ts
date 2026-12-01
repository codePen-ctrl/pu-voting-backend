import argon2 from "argon2";

export async function verifyOtp(
    otp: string,
    otpHash: string,
): Promise<boolean> {
    if (!otp || !otpHash) {
        return false;
    }

    try {
        return await argon2.verify(
            otpHash,
            otp,
        );
    } catch {
        return false;
    }
}