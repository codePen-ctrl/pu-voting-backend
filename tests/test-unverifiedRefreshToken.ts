import { login, refreshToken } from "../src/auth/index.js";
import { tools } from "../src/tools/index.js";
import { verifyRefreshToken } from "../src/helpers/index.js";

async function main(): Promise<void> {
    let userId: number | undefined;

    try {
        const loginResult = await login({
            email: "spyae9266@gmail.com",
            password: "codePen@9994",
        });

        const token = loginResult.refreshToken;
        const payload = verifyRefreshToken(token);
        userId = payload.userId;

        await tools.updateTable({
            table: "users",
            data: { email_verified: 0 },
            where: { id: userId },
        });

        try {
            await refreshToken({ refreshToken: token });

            console.error("FAIL: Unverified account was allowed to refresh.");
            process.exitCode = 1;
        } catch (error) {
            if (
                error instanceof Error &&
                error.message.includes("account is not active")
            ) {
                console.log("PASS: Unverified account refresh correctly rejected.");
            } else {
                console.error("FAIL: Unexpected error:", error);
                process.exitCode = 1;
            }
        }
    } catch (error) {
        console.error("Test setup failed:", error);
        process.exitCode = 1;
    } finally {
        if (userId !== undefined) {
            try {
                await tools.updateTable({
                    table: "users",
                    data: { email_verified: 1 },
                    where: { id: userId },
                });

                console.log("Test account email verification restored.");
            } catch (error) {
                console.error(
                    "WARNING: Could not restore email_verified. Check the database manually.",
                    error,
                );
                process.exitCode = 1;
            }
        }
    }
}

void main();