export function verificationCodeEmail(
    code: string,
): {
    subject: string;
    text: string;
    html: string;
} {
    return {
        subject: "Email Verification Code",

        text: `Your email verification code is: ${code}

This code will expire soon.

If you did not request this code, you can ignore this email.`,

        html: `
            <div style="font-family: Arial, sans-serif;">
                <h2>Email Verification</h2>

                <p>Your verification code is:</p>

                <h1>${code}</h1>

                <p>This code will expire soon.</p>

                <p>
                    If you did not request this code,
                    you can ignore this email.
                </p>
            </div>
        `,
    };
}