import { login } from "../src/auth/index.js";

async function main() {
    try {
        const result = await login({
            email: "spyae9266@gmail.com",
            password: "Password123!",
        });

        console.log("Login successful:");
        console.log({
            userId: result.userId,
            email: result.email,
            accessToken: result.accessToken,
            refreshToken: result.refreshToken,
        });
    } catch (error) {
        console.error("Login failed:");

        if (error instanceof Error) {
            console.error(error.message);
        } else {
            console.error(error);
        }
    }
}

main();