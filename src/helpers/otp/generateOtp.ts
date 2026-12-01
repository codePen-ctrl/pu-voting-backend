import { randomInt } from "node:crypto";

export interface GenerateOtpOptions {
    length?: number;
}

export function generateOtp(
    options: GenerateOtpOptions = {}
): string {

    const {
        length = 6
    } = options;

    if(
        !Number.isInteger(length) || 
        length < 4 ||
        length > 10
    ) {
        throw new Error(
            "OTP length must be between 4 and 10.",
        );
    }

    const min = 10 ** (length - 1);

    const max = 10 ** length;

    return randomInt(min, max).toString();
}