import { login, refreshToken } from "../src/auth/index.js";
import { tools } from "../src/tools/index.js";
import { verifyRefreshToken } from "../src/helpers/index.js";

async function main(): Promise<void> {
    try {
        const loginResult = await login({
            email: "spyae9266@gmail.com",
            password: "codePen@9994",
        });

        const token = loginResult.refreshToken;
        const payload = verifyRefreshToken(token);

        await tools.updateTable({
            table: "refresh_tokens",
            data: {
                expires_at: new Date("2020-01-01T00:00:00Z"),
            },
            where: {
                user_id: payload.userId,
                jti: payload.jti,
            },
        });

        try {
            await refreshToken({ refreshToken: token });

            console.error("FAIL: Expired refresh token was accepted.");
            process.exitCode = 1;
        } catch (error) {
            if (
                error instanceof Error &&
                error.message === "Refresh token has expired."
            ) {
                console.log("PASS: Expired refresh token correctly rejected.");
            } else {
                console.error("FAIL: Unexpected error:", error);
                process.exitCode = 1;
            }
        }
    } catch (error) {
        console.error("Test setup failed:", error);
        process.exitCode = 1;
    }
}

void main();