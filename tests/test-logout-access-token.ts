
const BASE_URL = "http://localhost:3000";
const LOGIN_URL = `${BASE_URL}/api/auth/login`;
const LOGOUT_URL = `${BASE_URL}/api/auth/logout`;
const PROTECTED_URL = `${BASE_URL}/api/auth/protected`;

const EMAIL = "spyae9266@gmail.com";
const PASSWORD = "codePen@9995";

interface ApiResponse {
    success?: boolean;
    reason?: string;
    message?: string;
    data?: {
        accessToken?: string;
        refreshToken?: string;
    };
}

async function post(
    url: string,
    body: Record<string, unknown>,
): Promise<{ status: number; body: ApiResponse }> {
    const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });

    const text = await response.text();

    let parsed: ApiResponse = {};

    try {
        parsed = text ? (JSON.parse(text) as ApiResponse) : {};
    } catch {
        throw new Error(
            `Expected JSON from ${url}. HTTP ${response.status}: ${text.slice(0, 200)}`,
        );
    }

    return { status: response.status, body: parsed };
}

async function getProtected(
    accessToken: string,
): Promise<{ status: number; body: ApiResponse }> {
    const response = await fetch(PROTECTED_URL, {
        method: "GET",
        headers: {
            Authorization: `Bearer ${accessToken}`,
        },
    });

    const text = await response.text();

    let parsed: ApiResponse = {};

    try {
        parsed = text ? (JSON.parse(text) as ApiResponse) : {};
    } catch {
        throw new Error(
            `Expected JSON from ${PROTECTED_URL}. HTTP ${response.status}: ${text.slice(0, 200)}`,
        );
    }

    return { status: response.status, body: parsed };
}

function assert(condition: boolean, message: string): void {
    if (!condition) {
        throw new Error(`FAIL: ${message}`);
    }
}

async function main(): Promise<void> {
    console.log("Starting logout access-token security test...\n");

    // 1. Login.
    const login = await post(LOGIN_URL, {
        email: EMAIL,
        password: PASSWORD,
    });

    assert(
        login.status === 200,
        `Login failed. HTTP ${login.status}: ${login.body.message ?? "Unknown error"}`,
    );

    
    const accessToken = login.body.data?.accessToken;
    const refreshToken = login.body.data?.refreshToken;

    if (typeof accessToken !== "string" || accessToken.length === 0) {
        throw new Error("Login response did not contain data.accessToken.");
    }

    if (typeof refreshToken !== "string" || refreshToken.length === 0) {
        throw new Error("Login response did not contain data.refreshToken.");
    }

    assert(
        typeof accessToken === "string" && accessToken.length > 0,
        "Login response did not contain data.accessToken.",
    );

    assert(
        typeof refreshToken === "string" && refreshToken.length > 0,
        "Login response did not contain data.refreshToken.",
    );

    console.log("PASS: Login successful.");

    // 2. Verify access token works before logout.
    const beforeLogout = await getProtected(accessToken);

    assert(
        beforeLogout.status === 200,
        `Access token should work before logout. HTTP ${beforeLogout.status}. Check the protected route URL if you receive 404.`,
    );

    console.log("PASS: Access token works before logout.");

    // 3. Logout.
    const logout = await post(LOGOUT_URL, { refreshToken });

    assert(
        logout.status === 200,
        `Logout failed. HTTP ${logout.status}: ${logout.body.message ?? "Unknown error"}`,
    );

    console.log("PASS: Logout successful.");

    // 4. Check the old access token after logout.
    const afterLogout = await getProtected(accessToken);

    if (afterLogout.status === 401) {
        console.log("PASS: Old access token rejected after logout.");
    } else if (afterLogout.status === 200) {
        console.log(
            "INFO: Old access token still works after logout.",
        );
        console.log(
            "This matches the current design if logout only revokes refresh tokens.",
        );
        console.log(
            "Immediate access-token revocation would require an additional mechanism.",
        );
    } else {
        throw new Error(
            `Unexpected response after logout: HTTP ${afterLogout.status}. ${afterLogout.body.message ?? ""}`,
        );
    }

    console.log("\nAccess-token logout test completed.");
}

async function run(): Promise<void> {
    try {
        await main();
    } catch (error) {
        console.error("\nAccess-token logout test failed:");
        console.error(error);
        process.exitCode = 1;
    }
}

void run();