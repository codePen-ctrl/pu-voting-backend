import { verifyEmail } from "../src/auth/index.js";

async function testAdminVerifyEmail(): Promise<void> {
    try {
        const result = await verifyEmail({
            email: "pyaesone668658@gmail.com",
            code: "925429",
        });

        console.log("Admin email verification successful:");
        console.log(result);
    } catch (error) {
        console.error(
            "Admin email verification failed:",
            error,
        );
    }
}

void testAdminVerifyEmail();