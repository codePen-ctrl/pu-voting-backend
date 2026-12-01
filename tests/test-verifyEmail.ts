import { verifyEmail } from "../src/auth/index.js";

async function main() {
    try {
        const result = await verifyEmail({
            email: "spyae9266@gmail.com",
            code: "768618",
        });

        console.log("Email verification successful:");
        console.log(result);
    } catch (error) {
        console.error("Email verification failed:");

        if (error instanceof Error) {
            console.error(error.message);
        } else {
            console.error(error);
        }
    }
}

main();