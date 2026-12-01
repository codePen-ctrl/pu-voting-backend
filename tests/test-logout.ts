import {
    login,
    logout,
    refreshToken,
} from "../src/auth/index.js";

async function main(): Promise<void> {
    // 1. Login
    const loginResult = await login({
        email: "spyae9266@gmail.com",
        password: "codePen@9994",
    });

    const token = loginResult.refreshToken;

    console.log("PASS: Login successful.");

    // 2. Logout
    const logoutResult = await logout({
        refreshToken: token,
    });

    if (logoutResult.success !== true) {
        throw new Error("Logout did not return success.");
    }

    console.log("PASS: Logout successful.");

    // 3. Verify the revoked token cannot refresh
    let rejected = false;

    try {
        await refreshToken({
            refreshToken: token,
        });
    } catch (error) {
        rejected = true;

        if (error instanceof Error) {
            console.log("Expected rejection:", error.message);
        }
    }

    if (!rejected) {
        throw new Error("Revoked refresh token was accepted.");
    }

    console.log("PASS: Revoked refresh token correctly rejected.");
    console.log("\nAll logout tests passed.");
}

main().catch((error: unknown) => {
    console.error("FAIL: Logout test failed.", error);
    process.exitCode = 1;
});