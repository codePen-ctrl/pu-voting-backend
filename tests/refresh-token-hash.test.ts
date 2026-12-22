import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import {
    hashRefreshToken,
    verifyRefreshTokenHash,
} from "../src/helpers/token/refreshTokenHash.js";
import { hashToken } from "../src/helpers/token/hashToken.js";
import { verifyTokenHash } from "../src/helpers/token/verifyTokenHash.js";

const makeSyntheticRefresh = () =>
    jwt.sign(
        { userId: 1, jti: randomUUID() },
        "synthetic-refresh-only-for-isolated-tests",
        { expiresIn: "1h" },
    );

test("versioned refresh digest verifies only the original token", async () => {
    const token = makeSyntheticRefresh();
    const digest = hashRefreshToken(token);
    assert.match(digest, /^sha256:v1:[0-9a-f]{64}$/);
    assert.notEqual(digest, token);
    assert.equal(hashRefreshToken(token), digest);
    assert.equal(await verifyRefreshTokenHash(token, digest), true);
    assert.equal(await verifyRefreshTokenHash(makeSyntheticRefresh(), digest), false);
});

test("malformed or unsupported hashes fail closed", async () => {
    const token = makeSyntheticRefresh();
    for (const bad of [
        "",
        "sha256:v2:" + "a".repeat(64),
        "sha256:v1:" + "a".repeat(63),
        "sha256:v1:" + "z".repeat(64),
        "sha256:v1:" + "a".repeat(65),
        "$argon2id$malformed",
    ]) {
        assert.equal(await verifyRefreshTokenHash(token, bad), false);
    }
    assert.equal(await verifyRefreshTokenHash("", hashRefreshToken(token)), false);
});

test("legacy Argon2 sessions verify and rotation uses the new format", async () => {
    const token = makeSyntheticRefresh();
    const legacy = await hashToken(token);
    assert.match(legacy, /^\$argon2id\$/);
    assert.equal(await verifyRefreshTokenHash(token, legacy), true);
    assert.equal(await verifyRefreshTokenHash(makeSyntheticRefresh(), legacy), false);

    const replacement = makeSyntheticRefresh();
    const digest = hashRefreshToken(replacement);
    assert.equal(await verifyRefreshTokenHash(replacement, digest), true);
    assert.equal(await verifyRefreshTokenHash(token, digest), false);
});

test("low-entropy reset codes still use Argon2 and reject refresh digests", async () => {
    const code = "246810";
    const stored = await hashToken(code);
    assert.match(stored, /^\$argon2id\$/);
    assert.equal(await verifyTokenHash(code, stored), true);
    assert.equal(await verifyTokenHash("135791", stored), false);
    assert.equal(await verifyTokenHash(code, hashRefreshToken(code)), false);
});
