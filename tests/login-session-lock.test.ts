import test from "node:test";
import assert from "node:assert/strict";
import argon2 from "argon2";

test("login locks current user before inserting refresh session and rejects stale credentials", async () => {
    // Explicitly isolated: production dotenv is not read and all database
    // operations are replaced with in-process fakes before calling login.
    Object.assign(process.env, {
        DOTENV_CONFIG_PATH: "nonexistent-login-unit-test.env",
        NODE_ENV: "test",
        DB_HOST: "127.0.0.1",
        DB_PORT: "1",
        DB_USER: "synthetic",
        DB_PASSWORD: "synthetic",
        DB_NAME: "synthetic_login_unit_test",
        DB_SSL: "false",
        JWT_ACCESS_SECRET: "synthetic-access-test-only-signing-key-123",
        JWT_REFRESH_SECRET: "synthetic-refresh-test-only-signing-key-456",
        ADMIN_CREATION_SECRET: "synthetic-admin-test-only",
        RESEND_API_KEY: "synthetic",
        RESEND_FROM_NAME: "synthetic",
        RESEND_FROM_EMAIL: "synthetic@example.test",
        SUPABASE_URL: "",
        SUPABASE_SERVICE_ROLE_KEY: "",
        CORS_ORIGIN: "http://localhost:5173",
    });
    const { login } = await import("../src/auth/login.js");
    const { pool } = await import("../src/database/connection.js");
    const { tools } = await import("../src/tools/index.js");
    const password = "Synthetic-Password!2026";
    const initial = {
        id: 42, email: "synthetic@example.test",
        password_hash: await argon2.hash(password),
        email_verified: 1, status: "ACTIVE", token_version: 2,
    };

    let current = { ...initial };
    let activeTransaction = false;
    let inserted = 0;
    const fakeConnection = {
        async beginTransaction() { activeTransaction = true; },
        async commit() { activeTransaction = false; },
        async rollback() { activeTransaction = false; },
        release() {},
    };
    const originalConnection = pool.getConnection;
    const originalGet = tools.getTable;
    const originalSet = tools.setTable;

    try {
        pool.getConnection = (async () => fakeConnection) as never;
        tools.getTable = (async (options: Record<string, unknown>) => {
            assert.equal(options.table, "users");
            if (options.lock === "UPDATE") {
                assert.equal(activeTransaction, true);
                assert.equal(options.connection, fakeConnection);
                return [current];
            }
            assert.equal(activeTransaction, false);
            return [initial];
        }) as never;
        tools.setTable = (async (options: Record<string, unknown>) => {
            assert.equal(activeTransaction, true);
            assert.equal(options.connection, fakeConnection);
            assert.equal(options.table, "refresh_tokens");
            const data = options.data as Record<string, unknown>;
            assert.match(String(data.token_hash), /^sha256:v1:[0-9a-f]{64}$/);
            inserted++;
            return { insertId: 1 };
        }) as never;

        for (const changed of [
            { token_version: 3 },
            { password_hash: "new-password-hash" },
            { status: "INACTIVE" },
            { email_verified: 0 },
            { email: "changed@example.test" },
        ]) {
            current = { ...initial, ...changed };
            await assert.rejects(
                login({ email: initial.email, password }),
                /Account changed during login/,
            );
            assert.equal(inserted, 0);
            assert.equal(activeTransaction, false);
        }

        current = { ...initial };
        const result = await login({ email: initial.email, password });
        assert.equal(result.userId, initial.id);
        assert.ok(result.refreshToken);
        assert.ok(result.accessToken);
        assert.equal(inserted, 1);
        assert.equal(activeTransaction, false);
    } finally {
        pool.getConnection = originalConnection;
        tools.getTable = originalGet;
        tools.setTable = originalSet;
        await pool.end();
    }
});
