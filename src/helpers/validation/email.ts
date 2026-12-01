export interface EmailValidationOptions {
    allowExtensions?: string[];
}

export function validateEmail(
    email: string,
    options: EmailValidationOptions = {}
): boolean {

    const normalizedEmail = email.trim().toLowerCase();

    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailPattern.test(normalizedEmail)) return false;

    const {
        allowExtensions
    } = options;

    if (
        !allowExtensions || 
        allowExtensions.length === 0
    ) return true;

    const domain = normalizedEmail.split("@")[1];

    if (!domain) return false;

    const extension = domain.split(".")[0]?.toLocaleLowerCase();

    if (!extension) return false;

    return allowExtensions.map((item) => item.toLowerCase()).includes(extension);
}