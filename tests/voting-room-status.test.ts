import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { effectiveRoomStatusSql, votingOpenSql } from "../src/services/voting-room-status.js";

// Test the actual SQL expressions on a disposable in-memory database.
// Register MySQL's UTC_TIMESTAMP as an exact, controllable fixture clock.
// No project database, credentials, users, elections or votes are accessed.
function fixture(now = "2026-12-23 02:30:00") {
    const db = new DatabaseSync(":memory:");
    let clock = now;
    db.function("UTC_TIMESTAMP", () => clock);
    db.exec(`CREATE TABLE voting_rooms (
        id INTEGER PRIMARY KEY, status TEXT NOT NULL,
        starts_at TEXT, ends_at TEXT, results_published INTEGER NOT NULL DEFAULT 0
    ); CREATE TABLE votes (room_id INTEGER);`);
    const add = db.prepare(
        "INSERT INTO voting_rooms(id, status, starts_at, ends_at) VALUES (?, ?, ?, ?)",
    );
    add.run(1, "DRAFT", "2026-12-23 01:00:00", "2026-12-23 04:00:00");
    add.run(2, "UPCOMING", "2026-12-23 02:30:00", "2026-12-23 04:00:00");
    add.run(3, "PUBLISHED", "2026-12-23 01:00:00", "2026-12-23 02:30:00");
    add.run(4, "CLOSED", "2026-12-23 01:00:00", "2026-12-23 04:00:00");
    add.run(5, "UPCOMING", null, "2026-12-23 04:00:00");
    add.run(6, "PUBLISHED", null, null);
    add.run(7, "UPCOMING", "2026-12-23 02:30:00", "2026-12-23 02:30:00");
    add.run(8, "PUBLISHED", "2026-12-23 03:00:00", "2026-12-23 04:00:00");
    return {
        db,
        setClock(value: string) { clock = value; },
        read(id: number) {
            const row = db.prepare(
                `SELECT ${effectiveRoomStatusSql("vr")} AS status,
                    ${votingOpenSql("vr")} AS can_vote
                  FROM voting_rooms vr WHERE id = ?`,
            ).get(id);
            return [row?.status, Boolean(row?.can_vote)];
        },
        studentRooms() {
            return db.prepare("SELECT id FROM voting_rooms WHERE status IN ('UPCOMING', 'PUBLISHED', 'CLOSED') ORDER BY id").all().map((r) => r.id);
        },
        submit(id: number) {
            return db.prepare(
                `INSERT INTO votes(room_id)
                 SELECT id FROM voting_rooms WHERE id = ? AND ${votingOpenSql()}`,
            ).run(id).changes;
        },
        publish(id: number) {
            return db.prepare(
                `UPDATE voting_rooms SET status = 'CLOSED', results_published = 1
                 WHERE id = ? AND (${effectiveRoomStatusSql()}) = 'CLOSED'`,
            ).run(id).changes;
        },
    };
}

test("scheduled room opens at exact UTC boundary without changing stored status on reads", () => {
    const f = fixture("2026-12-23 02:29:59");
    try {
        assert.deepEqual(f.read(2), ["UPCOMING", false]);
        assert.equal(f.submit(2), 0);
        f.setClock("2026-12-23 02:30:00");
        assert.deepEqual(f.read(2), ["PUBLISHED", true]);
        assert.equal(f.submit(2), 1);
        assert.equal(f.db.prepare("SELECT status FROM voting_rooms WHERE id=2").get()?.status, "UPCOMING");
    } finally { f.db.close(); }
});

test("end boundary wins over start; vote insert rejects at and after closing", () => {
    const f = fixture("2026-12-23 03:59:59");
    try {
        assert.deepEqual(f.read(2), ["PUBLISHED", true]);
        assert.equal(f.submit(2), 1);
        f.setClock("2026-12-23 04:00:00");
        assert.deepEqual(f.read(2), ["CLOSED", false]);
        assert.equal(f.submit(2), 0);
        assert.deepEqual(f.read(7), ["CLOSED", false]);
    } finally { f.db.close(); }
});

test("DRAFT and explicit CLOSED cannot open from timestamps; drafts are excluded", () => {
    const f = fixture();
    try {
        assert.deepEqual(f.read(1), ["DRAFT", false]);
        assert.deepEqual(f.read(4), ["CLOSED", false]);
        assert.equal(f.submit(1), 0);
        assert.equal(f.submit(4), 0);
        assert.ok(!f.studentRooms().includes(1));
        assert.ok(f.studentRooms().includes(2));
        assert.deepEqual(f.read(5), ["UPCOMING", false]);
        assert.deepEqual(f.read(6), ["PUBLISHED", true]);
        assert.deepEqual(f.read(8), ["PUBLISHED", false]);
    } finally { f.db.close(); }
});

test("publication refuses active/draft rooms and persists effective closure atomically", () => {
    const f = fixture("2026-12-23 02:29:59");
    try {
        assert.equal(f.publish(1), 0);
        assert.equal(f.publish(2), 0);
        assert.equal(f.publish(3), 0);
        f.setClock("2026-12-23 02:30:00");
        assert.equal(f.publish(3), 1);
        const row = f.db.prepare("SELECT status, results_published FROM voting_rooms WHERE id=3").get();
        assert.equal(row?.status, "CLOSED");
        assert.equal(row?.results_published, 1);
        assert.equal(f.publish(2), 0);
        f.setClock("2026-12-23 04:00:00");
        assert.equal(f.publish(2), 1);
        assert.equal(f.submit(2), 0);
    } finally { f.db.close(); }
});
