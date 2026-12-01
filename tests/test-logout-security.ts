
const BASE_URL = "http://localhost:3000";
const LOGIN_URL = `${BASE_URL}/api/auth/login`;
const LOGOUT_URL = `${BASE_URL}/api/auth/logout`;
const REFRESH_URL = `${BASE_URL}/api/auth/refresh`;

const EMAIL = "spyae9266@gmail.com";
const PASSWORD = "codePen@9995";

interface ApiResponse {
    success?: boolean;
    reason?: string;
    message?: string;
    data?: {
        userId?: number;
        email?: string;
        accessToken?: string;
        refreshToken?: string;
    };
}

interface HttpResult {
    status: number;
    body: ApiResponse;
}

async function post(
    url: string,
    body: Record<string, unknown>,
): Promise<HttpResult> {
    const response = await fetch(url, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
    });

    const text = await response.text();

    let parsed: ApiResponse;

    try {
        parsed = text ? (JSON.parse(text) as ApiResponse) : {};
    } catch {
        throw new Error(
            `Expected JSON from ${url}. HTTP ${response.status}: ${text.slice(0, 200)}`,
        );
    }

    return {
        status: response.status,
        body: parsed,
    };
}

function assert(condition: boolean, message: string): void {
    if (!condition) {
        throw new Error(`FAIL: ${message}`);
    }
}

async function main(): Promise<void> {
    console.log("Starting logout security tests...\n");

    // 1. Login and obtain a refresh token.
    const login = await post(LOGIN_URL, {
        email: EMAIL,
        password: PASSWORD,
    });

    assert(
        login.status === 200,
        `Login failed. HTTP ${login.status}: ${login.body.message ?? "Unknown error"}`,
    );

    const refreshToken = login.body.data?.refreshToken;

    assert(
        typeof refreshToken === "string" && refreshToken.length > 0,
        `Login response did not contain data.refreshToken. Response: ${JSON.stringify(login.body)}`,
    );

    console.log("PASS: Login successful.");

    // 2. Logout using the refresh token.
    const logout = await post(LOGOUT_URL, {
        refreshToken,
    });

    assert(
        logout.status === 200,
        `Logout failed. HTTP ${logout.status}: ${logout.body.message ?? "Unknown error"}`,
    );

    console.log("PASS: Logout successful.");

    // 3. Try to use the revoked refresh token.
    const refreshAfterLogout = await post(REFRESH_URL, {
        refreshToken,
    });

    assert(
        refreshAfterLogout.status === 401,
        `Revoked refresh token should return HTTP 401, received HTTP ${refreshAfterLogout.status}.`,
    );

    console.log("PASS: Refresh token rejected after logout.");

    // 4. Logout with the same revoked token again.
    const secondLogout = await post(LOGOUT_URL, {
        refreshToken,
    });

    assert(
        secondLogout.status === 401,
        `Repeated logout should return HTTP 401, received HTTP ${secondLogout.status}.`,
    );

    console.log("PASS: Repeated logout rejected with HTTP 401.");

    console.log("\nAll logout security tests passed.");
}

async function run(): Promise<void> {
    try {
        await main();
    } catch (error) {
        console.error("\nLogout security test failed:");
        console.error(error);
        process.exitCode = 1;
    }
}

void run();