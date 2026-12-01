import {
    login,
} from "../src/auth/index.js";

import {
    verifyAccessToken,
} from "../src/helpers/index.js";

async function main() {
    try {
        const loginResult = await login({
            email: "spyae9266@gmail.com",
            password: "Password123!",
        });

        console.log("Login successful.");

        const accessToken =
            loginResult.accessToken;

        const payload =
            verifyAccessToken(
                accessToken,
            );

        console.log(
            "Access token verified:",
            payload,
        );

        try {
            verifyAccessToken(
                "invalid-token",
            );

            console.error(
                "ERROR: Invalid token was accepted.",
            );
        } catch {
            console.log(
                "Invalid access token correctly rejected.",
            );
        }

    } catch (error) {
        console.error(
            "Access token test failed:",
        );

        if (error instanceof Error) {
            console.error(error.message);
        } else {
            console.error(error);
        }
    }
}

main();