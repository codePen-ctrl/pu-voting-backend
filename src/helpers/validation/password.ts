export interface PasswordValidationOptions {
    minLength?: number;
    maxLength?: number;
    requireUppercase?: boolean;
    requireLowercase?: boolean;
    requireNumber?: boolean;
    requireSpecialCharacter?: boolean;
}

export interface PasswordValidationResult {
    valid: boolean;
    reason: string;
    error: string;
}


export function validatePassword(
    password: string,
    options: PasswordValidationOptions = {},
): PasswordValidationResult {
    const {
        minLength = 8,
        maxLength = 128,
        requireUppercase = true,
        requireLowercase = true,
        requireNumber = true,
        requireSpecialCharacter = true,
    } = options;

    if (password.length < minLength) {
        return {
            valid: false,
            reason: "INVALID_PASSWORD",
            error: `Password must be at least ${minLength} characters long.`,
        };
    }

    if (password.length > maxLength) {
        return {
            valid: false,
            reason: "INVALID_PASSWORD",
            error: `Password must not exceed ${maxLength} characters.`,
        };
    }

    if (
        requireUppercase &&
        !/[A-Z]/.test(password)
    ) {
        return {
            valid: false,
            reason: "INVALID_PASSWORD",
            error: "Password must contain at least one uppercase letter.",
        };
    }

    if (
        requireLowercase &&
        !/[a-z]/.test(password)
    ) {
        return {
            valid: false,
            reason: "INVALID_PASSWORD",
            error: "Password must contain at least one lowercase letter.",
        };
    }

    if (
        requireNumber &&
        !/[0-9]/.test(password)
    ) {
        return {
            valid: false,
            reason: "INVALID_PASSWORD",
            error: "Password must contain at least one number.",
        };
    }

    if (
        requireSpecialCharacter &&
        !/[^A-Za-z0-9]/.test(password)
    ) {
        return {
            valid: false,
            reason: "INVALID_PASSWORD",
            error: "Password must contain at least one special character.",
        };
    }

    return {
        valid: true,
        reason: "",
        error: "",
    };
}