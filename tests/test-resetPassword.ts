import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

import {
    login,
    forgotPassword,
    verifyResetCode,
    resetPassword,
    refreshToken,
} from "../src/auth/index.js";

const BASE_URL = "http://localhost:3000";
const PROTECTED_URL = `${BASE_URL}/api/auth/protected`;

const email = "spyae9266@gmail.com";
const currentPassword = "codePen@9994";
const newPassword = "codePen@9995";

async function expectUnauthorized(
    label: string,
    operation: () => Promise<unknown>,
): Promise<void> {
    try {
        await operation();

        throw new Error(
            `FAIL: ${label} was accepted but should have been rejected.`,
        );
    } catch (error) {
        if (
            error instanceof Error &&
            error.message.startsWith("FAIL:")
        ) {
            throw error;
        }

        console.log(`PASS: ${label} correctly rejected.`);
    }
}

async function testOldAccessToken(
    accessToken: string,
): Promise<void> {
    const response = await fetch(PROTECTED_URL, {
        method: "GET",
        headers: {
            Authorization: `Bearer ${accessToken}`,
        },
    });

    if (response.status !== 401) {
        const body = await response.text();

        throw new Error(
            `FAIL: Expected old access token to return 401, got ${response.status}. Response: ${body}`,
        );
    }

    console.log(
        "PASS: Old access token correctly rejected.",
    );
}

async function main(): Promise<void> {
    // 1. Login and preserve the original tokens.
    const loginResult = await login({
        email,
        password: currentPassword,
    });

    const oldAccessToken = loginResult.accessToken;
    const oldRefreshToken = loginResult.refreshToken;

    console.log("PASS: Login successful.");

    // 2. Confirm the original access token works before reset.
    const beforeResetResponse = await fetch(PROTECTED_URL, {
        method: "GET",
        headers: {
            Authorization: `Bearer ${oldAccessToken}`,
        },
    });

    if (!beforeResetResponse.ok) {
        throw new Error(
            `FAIL: Original access token was rejected before reset. HTTP ${beforeResetResponse.status}. Check BASE_URL and PROTECTED_URL.`,
        );
    }

    console.log(
        "PASS: Original access token works before reset.",
    );

    // 3. Request a password-reset code.
    await forgotPassword({ email });

    console.log(
        "PASS: Password-reset request submitted.",
    );

    // 4. Enter the code received by email.
    const readline = createInterface({
        input: stdin,
        output: stdout,
    });

    let code: string;

    try {
        code = (
            await readline.question(
                "Enter the password-reset code from your email: ",
            )
        ).trim();
    } finally {
        readline.close();
    }

    if (!code) {
        throw new Error("FAIL: Reset code cannot be empty.");
    }

    // 5. Verify the reset code.
    await verifyResetCode({
        email,
        code,
    });

    console.log("PASS: Reset code verified.");

    // 6. Reset the password.
    await resetPassword({
        email,
        code,
        newPassword,
    });

    console.log("PASS: Password reset successful.");

    // 7. The old access token must now fail at the protected endpoint.
    await testOldAccessToken(oldAccessToken);

    // 8. The old refresh token must also be rejected.
    await expectUnauthorized(
        "Old refresh token",
        () =>
            refreshToken({
                refreshToken: oldRefreshToken,
            }),
    );

    // 9. Login with the new password.
    const newLoginResult = await login({
        email,
        password: newPassword,
    });

    console.log("PASS: Login with the new password successful.");

    // 10. Confirm the newly issued access token works.
    const afterResetResponse = await fetch(PROTECTED_URL, {
        method: "GET",
        headers: {
            Authorization: `Bearer ${newLoginResult.accessToken}`,
        },
    });

    if (!afterResetResponse.ok) {
        const body = await afterResetResponse.text();

        throw new Error(
            `FAIL: New access token was rejected. HTTP ${afterResetResponse.status}. Response: ${body}`,
        );
    }

    console.log(
        "PASS: New access token works after password reset.",
    );

    console.log("\nAll password-reset security tests passed.");
}

main().catch((error: unknown) => {
    console.error("\nPassword-reset security test failed:");
    console.error(error);
    process.exitCode = 1;
});