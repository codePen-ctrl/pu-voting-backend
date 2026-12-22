import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import type { AddressInfo } from "node:net";
import argon2 from "argon2";

test("temporary passwords gate every protected route and change/reset invalidates sessions", async () => {
  // Synthetic secrets, dummy unreachable DB and mocked transaction methods.
  Object.assign(process.env, {
    DOTENV_CONFIG_PATH: "nonexistent-password-gate-test.env",
    NODE_ENV: "test",
    DB_HOST: "127.0.0.1",
    DB_PORT: "1",
    DB_USER: "synthetic",
    DB_PASSWORD: "synthetic",
    DB_NAME: "synthetic_password_gate_test",
    DB_SSL: "false",
    JWT_ACCESS_SECRET: "synthetic-first-login-access-signing-key-123",
    JWT_REFRESH_SECRET: "synthetic-first-login-refresh-signing-key-456",
    ADMIN_CREATION_SECRET: "synthetic-admin-test-only",
    RESEND_API_KEY: "synthetic",
    RESEND_FROM_NAME: "synthetic",
    RESEND_FROM_EMAIL: "synthetic@example.test",
    SUPABASE_URL: "",
    SUPABASE_SERVICE_ROLE_KEY: "",
    CORS_ORIGIN: "http://localhost:5173",
  });
  const { default: router } = await import("../src/routes/auth.routes.js");
  const { tools } = await import("../src/tools/index.js");
  const { pool } = await import("../src/database/connection.js");
  const { errorHandler } = await import("../src/middleware/error-handler.js");
  const { generateAccessToken } = await import("../src/helpers/index.js");
  const { authMiddleware } = await import("../src/middleware/authMiddleware.js");

  const id = 42;
  const initialPassword = "Synthetic-Temp!2026";
  const nextPassword = "Synthetic-New!2026";
  const resetPassword = "Synthetic-Reset!2026";
  const code = "246810";
  const user = {
    id,
    email: "synthetic@example.test",
    status: "ACTIVE",
    token_version: 1,
    email_verified: 1,
    must_change_password: 1,
    password_hash: await argon2.hash(initialPassword),
  };
  const reset = {
    id: 1, user_id: id,
    code_hash: await argon2.hash(code),
    expires_at: new Date(Date.now() + 100000),
    verified_at: new Date(),
    used_at: null as Date | null,
  };
  let tx = false;
  let revocations = 0;
  let commitCount = 0;
  let rollbackCount = 0;
  let staleVersion = false;
  const fakeConnection = {
    async beginTransaction() { tx = true; },
    async commit() { tx = false; commitCount++; },
    async rollback() { tx = false; rollbackCount++; },
    release() {},
  };
  const originalGet = tools.getTable;
  const originalUpdate = tools.updateTable;
  const originalConnection = pool.getConnection;
  let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
  try {
    pool.getConnection = (async () => fakeConnection) as never;
    tools.getTable = (async (options: any) => {
      if (options.lock) {
        assert.equal(tx, true);
        assert.equal(options.connection, fakeConnection);
      }
      let rows: Record<string, unknown>[] = [];
      switch (options.table) {
        case "users": rows = [{ ...user, ...(staleVersion && options.lock ? {token_version: 99} : {}) }]; break;
        case "user_roles": rows = [{ role_id: 1 }]; break;
        case "roles": rows = [{ name: "student" }]; break;
        case "password_resets": rows = reset.used_at ? [] : [{ ...reset }]; break;
        case "student_departments":
        case "student_academic_years":
        case "student_sections": break;
        default: throw new Error("Unexpected mocked table: " + options.table);
      }
      return rows.map(row => Object.fromEntries(options.columns.map((name: string) => [name, row[name]])));
    }) as never;
    tools.updateTable = (async (options: any) => {
      assert.equal(tx, true, "changes must occur inside transaction");
      assert.equal(options.connection, fakeConnection);
      if (options.table === "users") Object.assign(user, options.data);
      else if (options.table === "refresh_tokens") { assert.equal(options.where.user_id,id); assert.equal(options.where.revoked_at,null); revocations++; }
      else if (options.table === "password_resets") reset.used_at = options.data.used_at;
      else throw new Error("Unexpected update table: " + options.table);
      return { affectedRows: 1 };
    }) as never;

    const app = express();
    app.use(express.json());
    app.use("/api/auth",router);
    // Represents middleware shared by all protected resource routers.
    app.get("/api/student/test", authMiddleware, (_req,res) => res.json({success:true}));
    app.use(errorHandler);
    server = app.listen(0,"127.0.0.1");
    await new Promise<void>(resolve => server!.once("listening", resolve));
    const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
    const token = (version: number) => generateAccessToken({userId:id,tokenVersion:version});
    const request = async (path:string, access?:string, body?:object) => {
      const res = await fetch(base+path, {
        method: body ? "POST" : "GET",
        headers: {...(access ? {Authorization:"Bearer "+access} : {}), ...(body ? {"Content-Type":"application/json"} : {})},
        body: body ? JSON.stringify(body) : undefined,
      });
      return {res, data: await res.json() as any};
    };

    assert.equal((await request("/api/auth/signup",undefined,{email:user.email,password:initialPassword})).res.status,403);
    assert.equal((await request("/api/student/test")).res.status,401);
    const blocked = await request("/api/student/test",token(1));
    assert.equal(blocked.res.status,403);
    assert.equal(blocked.data.reason,"PASSWORD_CHANGE_REQUIRED");
    const me = await request("/api/auth/me",token(1));
    assert.equal(me.res.status,200);
    assert.equal(me.data.data.user.must_change_password,true);
    assert.equal(me.data.data.user.password_hash,undefined);

    const bad = await request("/api/auth/change-password",token(1),{currentPassword:"wrong",newPassword:nextPassword});
    assert.equal(bad.res.status,400);
    const weak = await request("/api/auth/change-password",token(1),{currentPassword:initialPassword,newPassword:"weak"});
    assert.equal(weak.res.status,400);

    staleVersion = true;
    const stale = await request("/api/auth/change-password",token(1),{currentPassword:initialPassword,newPassword:nextPassword});
    assert.equal(stale.res.status,401);
    assert.equal(rollbackCount,1);
    staleVersion = false;
    assert.equal(user.must_change_password,1);
    assert.equal(revocations,0);

    const changed = await request("/api/auth/change-password",token(1),{currentPassword:initialPassword,newPassword:nextPassword});
    assert.equal(changed.res.status,200);
    assert.equal(changed.data.reason,"PASSWORD_CHANGED");
    assert.match(changed.res.headers.get("set-cookie") ?? "",/accessToken=;/);
    assert.match(changed.res.headers.get("set-cookie") ?? "",/refreshToken=;/);
    assert.equal(user.must_change_password,false);
    assert.equal(user.token_version,2);
    assert.equal(revocations,1);
    assert.equal(commitCount,1);
    assert.equal(await argon2.verify(user.password_hash,nextPassword),true);
    assert.equal((await request("/api/student/test",token(1))).res.status,401);
    assert.equal((await request("/api/student/test",token(2))).res.status,200);

    // Verify the reset flow separately with a temporary-password account again.
    user.must_change_password = 1;
    reset.used_at = null;
    const resetResult = await request("/api/auth/reset-password",undefined,{email:user.email,code,newPassword:resetPassword});
    assert.equal(resetResult.res.status,200);
    assert.equal(user.must_change_password,false);
    assert.equal(user.token_version,3);
    assert.equal(revocations,2);
    assert.equal(commitCount,2);
    assert.equal((await request("/api/student/test",token(2))).res.status,401);
    assert.equal((await request("/api/student/test",token(3))).res.status,200);
    assert.ok(reset.used_at);
    assert.equal(await argon2.verify(user.password_hash,resetPassword),true);
  } finally {
    if (server) {
      server.closeAllConnections();
      await new Promise<void>(resolve => server!.close(()=>resolve()));
    }
    pool.getConnection=originalConnection;
    tools.getTable=originalGet;
    tools.updateTable=originalUpdate;
    await pool.end();
  }
});