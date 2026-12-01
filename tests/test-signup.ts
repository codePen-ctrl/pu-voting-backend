import { signup } from "../src/auth/index.js";

async function main() {
    try {
        const result = await signup({
            email: "spyae9266@gmail.com",
            password: "Password123!",
        });

        console.log("Signup successful:");
        console.log(result);
    } catch (error) {
        console.error("Signup failed:");

        if (error instanceof Error) {
            console.error(error.message);
        } else {
            console.error(error);
        }
    }
}

main();