import { refreshToken } from "../src/auth/index.js";

async function main(): Promise<void> {
    try {
        await refreshToken({
            refreshToken: "invalid.refresh.token",
        });

        console.error("FAIL: Invalid refresh token was accepted.");
        process.exitCode = 1;
    } catch (error) {
        if (
            error instanceof Error &&
            error.message === "Invalid refresh token."
        ) {
            console.log("PASS: Invalid refresh token correctly rejected.");
        } else {
            console.error("FAIL: Unexpected error:", error);
            process.exitCode = 1;
        }
    }
}

void main();