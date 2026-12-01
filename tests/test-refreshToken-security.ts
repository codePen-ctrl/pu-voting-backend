const BASE_URL = "http://localhost:3000";
const LOGIN_URL = `${BASE_URL}/api/auth/login`;
const REFRESH_URL = `${BASE_URL}/api/auth/refresh`;

const EMAIL = process.env.TEST_AUTH_EMAIL;
const PASSWORD = process.env.TEST_AUTH_PASSWORD;

interface ApiResponse {
success?: boolean;
reason?: string;
message?: string;
data?: {
userId?: number;
email?: string;
refreshed?: boolean;
accessToken?: string;
refreshToken?: string;
};
}

interface HttpResult {
status: number;
body: ApiResponse;
setCookies: string[];
}

function assert(condition: boolean, message: string): void {
if (!condition) {
throw new Error(`FAIL: ${message}`);
}
}

function getCookieValue(
setCookies: string[],
name: string,
): string | undefined {
for (const cookie of setCookies) {
const firstPart = cookie.split(";")[0];

    if (firstPart === undefined) {
        continue;
    }

    const separator = firstPart.indexOf("=");

    if (separator < 0) {
        continue;
    }

    const cookieName = firstPart.slice(0, separator);
    const cookieValue = firstPart.slice(separator + 1);

    if (cookieName === name) {
        return cookieValue;
    }
}

return undefined;

}

function buildCookieHeader(
accessToken?: string,
refreshToken?: string,
): string {
const cookies: string[] = [];

if (accessToken) {
    cookies.push(`accessToken=${accessToken}`);
}

if (refreshToken) {
    cookies.push(`refreshToken=${refreshToken}`);
}

return cookies.join("; ");

}

async function post(
url: string,
body: Record<string, unknown> = {},
cookieHeader?: string,
): Promise<HttpResult> {
const headers: Record<string, string> = {
"Content-Type": "application/json",
};

if (cookieHeader) {
    headers.Cookie = cookieHeader;
}

const response = await fetch(url, {
    method: "POST",
    headers,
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
    setCookies: response.headers.getSetCookie(),
};

}

function assertHttpOnlyCookie(
setCookies: string[],
name: string,
): void {
const cookie = setCookies.find((value) =>
value.startsWith(`${name}=`),
);

assert(
    Boolean(cookie),
    `Response did not set the ${name} cookie.`,
);

assert(
    /;\s*httponly\b/i.test(cookie!),
    `${name} cookie must be HttpOnly.`,
);

assert(
    /;\s*samesite=lax\b/i.test(cookie!),
    `${name} cookie must use SameSite=Lax.`,
);

}

function assertTokensNotInJson(body: ApiResponse): void {
assert(
typeof body.data?.accessToken !== "string",
"Access token must not be returned in JSON.",
);

assert(
    typeof body.data?.refreshToken !== "string",
    "Refresh token must not be returned in JSON.",
);

}


function isCookieCleared(
    setCookies: string[],
    name: string,
): boolean {
    const cookie = setCookies.find((value) =>
        value.startsWith(`${name}=`),
    );

    if (!cookie) {
        return false;
    }

    const firstPart = cookie.split(";")[0];

    if (firstPart !== `${name}=`) {
        return false;
    }

    const hasZeroMaxAge =
        /;\s*max-age=0(?:;|$)/i.test(cookie);

    const expiresMatch = cookie.match(
        /;\s*expires=([^;]+)/i,
    );

    const expiresValue = expiresMatch?.[1];

    const hasExpiredDate =
        expiresValue !== undefined &&
        !Number.isNaN(Date.parse(expiresValue)) &&
        Date.parse(expiresValue) <= Date.now();

    return hasZeroMaxAge || hasExpiredDate;
}

async function main(): Promise<void> {
if (!EMAIL || !PASSWORD) {
throw new Error(
"Set TEST_AUTH_EMAIL and TEST_AUTH_PASSWORD before running this test.",
);
}

console.log(
    "Starting cookie-based refresh-token security tests...\n",
);

// 1. Login and capture the cookies.
const login = await post(LOGIN_URL, {
    email: EMAIL,
    password: PASSWORD,
});

assert(
    login.status === 200,
    `Login failed. HTTP ${login.status}: ${login.body.message ?? "Unknown error"}`,
);

assertTokensNotInJson(login.body);

assertHttpOnlyCookie(login.setCookies, "accessToken");
assertHttpOnlyCookie(login.setCookies, "refreshToken");

const oldAccessToken = getCookieValue(
    login.setCookies,
    "accessToken",
);

const oldRefreshToken = getCookieValue(
    login.setCookies,
    "refreshToken",
);

assert(
    Boolean(oldAccessToken && oldRefreshToken),
    "Login did not provide both authentication cookies.",
);

console.log("PASS: Login sets both HttpOnly cookies.");
console.log("PASS: Login does not return tokens in JSON.");

// 2. Refresh using cookies, not request-body tokens.
const rotation = await post(
    REFRESH_URL,
    {},
    buildCookieHeader(oldAccessToken, oldRefreshToken),
);

assert(
    rotation.status === 200,
    `Refresh failed. HTTP ${rotation.status}: ${rotation.body.message ?? "Unknown error"}`,
);

assertTokensNotInJson(rotation.body);

assertHttpOnlyCookie(rotation.setCookies, "accessToken");
assertHttpOnlyCookie(rotation.setCookies, "refreshToken");

const newAccessToken = getCookieValue(
    rotation.setCookies,
    "accessToken",
);

const newRefreshToken = getCookieValue(
    rotation.setCookies,
    "refreshToken",
);

assert(
    Boolean(newAccessToken && newRefreshToken),
    "Refresh did not set both replacement cookies.",
);

assert(
    newRefreshToken !== oldRefreshToken,
    "Refresh did not rotate the refresh token.",
);

console.log("PASS: Refresh works using cookies.");
console.log("PASS: Refresh rotates the refresh token.");
console.log("PASS: Refreshed tokens are not returned in JSON.");

// 3. Reuse the original, already-rotated refresh token.
const reuse = await post(
    REFRESH_URL,
    {},
    buildCookieHeader(oldAccessToken, oldRefreshToken),
);

assert(
    reuse.status === 401,
    `Reused refresh token should return HTTP 401, received HTTP ${reuse.status}.`,
);

assert(
    isCookieCleared(reuse.setCookies, "accessToken"),
    "Reuse response should clear the accessToken cookie.",
);

assert(
    isCookieCleared(reuse.setCookies, "refreshToken"),
    "Reuse response should clear the refreshToken cookie.",
);

console.log("PASS: Reused refresh token returns HTTP 401.");
console.log("PASS: Reuse failure clears both cookies.");

// 4. Reuse detection should revoke the replacement session too.
const afterReuse = await post(
    REFRESH_URL,
    {},
    buildCookieHeader(newAccessToken, newRefreshToken),
);

assert(
    afterReuse.status === 401,
    `Replacement refresh token should be rejected after reuse detection. Received HTTP ${afterReuse.status}.`,
);

console.log(
    "PASS: Replacement refresh token rejected after reuse detection.",
);

// 5. Refresh without cookies.
const missingCookie = await post(REFRESH_URL, {});

assert(
    missingCookie.status === 401,
    `Refresh without cookies should return HTTP 401, received HTTP ${missingCookie.status}.`,
);

assert(
    isCookieCleared(missingCookie.setCookies, "accessToken"),
    "Missing-cookie response should clear the accessToken cookie.",
);

assert(
    isCookieCleared(missingCookie.setCookies, "refreshToken"),
    "Missing-cookie response should clear the refreshToken cookie.",
);

console.log("PASS: Missing refresh cookie returns HTTP 401.");
console.log("PASS: Missing-cookie response clears both cookies.");

console.log(
    "\nAll cookie-based refresh security tests passed.",
);

}

async function run(): Promise<void> {
try {
await main();
} catch (error) {
console.error(
"\nRefresh-token security test failed:",
);
console.error(error);
process.exitCode = 1;
}
}

void run();