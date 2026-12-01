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

        // Temporarily deactivate this test account.
        await tools.updateTable({
            table: "users",
            data: { status: "DISABLED" },
            where: { id: userId },
        });

        try {
            await refreshToken({ refreshToken: token });

            console.error("FAIL: Inactive account was allowed to refresh.");
            process.exitCode = 1;
        } catch (error) {
            if (
                error instanceof Error &&
                error.message.includes("account is not active")
            ) {
                console.log("PASS: Inactive account refresh correctly rejected.");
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
                // Restore the test account's original active status.
                await tools.updateTable({
                    table: "users",
                    data: { status: "ACTIVE" },
                    where: { id: userId },
                });

                console.log("Test account status restored to ACTIVE.");
            } catch (error) {
                console.error(
                    "WARNING: Could not restore account status. Check the database manually.",
                    error,
                );
                process.exitCode = 1;
            }
        }
    }
}

void main();