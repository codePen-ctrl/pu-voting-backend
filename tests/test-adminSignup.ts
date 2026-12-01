import { adminSignup } from "../src/auth/index.js";
import { generateTotp } from "../src/helpers/index.js";

async function testAdminSignup(): Promise<void> {
    try {
        const adminCode = generateTotp();

        const result = await adminSignup({
            email: "pyaesone668658@gmail.com",
            password: "AdminTest@123",
            adminCode,
        });

        console.log("Admin signup successful:");
        console.log(result);
    } catch (error) {
        console.error("Admin signup failed:", error);
    }
}

void testAdminSignup();