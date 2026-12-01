import { login } from "../src/auth/index.js";

async function testAdminLogin(): Promise<void> {
    try {
        const result = await login({
            email: "pyaesone668658@gmail.com",
            password: "AdminTest@123",
        });

        console.log("Admin login successful:");
        console.log(result);
    } catch (error) {
        console.error(
            "Admin login failed:",
            error,
        );
    }
}

void testAdminLogin();