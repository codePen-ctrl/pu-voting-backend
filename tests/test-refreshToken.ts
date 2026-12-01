import {
    login,
    refreshToken,
} from "../src/auth/index.js";

async function main() {
    try {
        // 1. Login and get a fresh refresh token
        const loginResult = await login({
            email: "spyae9266@gmail.com",
            password: "codePen@9994",
        });

        const oldRefreshToken =
            loginResult.refreshToken;

        console.log("Login successful.");

        // 2. Rotate the refresh token
        const refreshResult =
            await refreshToken({
                refreshToken: oldRefreshToken,
            });

        console.log("Refresh successful.");

        console.log({
            accessToken:
                refreshResult.accessToken.slice(0, 20) + "...",

            refreshToken:
                refreshResult.refreshToken.slice(0, 20) + "...",
        });

        // 3. Try using the OLD refresh token again
        try {
            await refreshToken({
                refreshToken: oldRefreshToken,
            });

            console.error(
                "ERROR: Old refresh token was accepted.",
            );
        } catch (error) {
            console.log(
                "Old refresh token correctly rejected.",
            );

            if (error instanceof Error) {
                console.log(error.message);
            }
        }

    } catch (error) {
        console.error("Refresh token test failed:");

        if (error instanceof Error) {
            console.error(error.message);
        } else {
            console.error(error);
        }
    }
}

main();