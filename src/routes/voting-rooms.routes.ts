
import { Router } from "express";
import type { Request, Response, NextFunction } from "express";
import type {
    PoolConnection,
    RowDataPacket,
    ResultSetHeader,
} from "mysql2/promise";

import { pool } from "../database/connection.js";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { requireRole } from "../middleware/requireRole.js";
import { AppError } from "../core/errors/AppError.js";

const router = Router();

router.use(authMiddleware);
router.use(requireRole("admin"));

type RoomStatus = "DRAFT" | "UPCOMING" | "PUBLISHED" | "CLOSED";

interface RoomBody {
    name?: unknown;
    description?: unknown;
    starts_at?: unknown;
    ends_at?: unknown;
    departmentIds?: unknown;
    academicYearIds?: unknown;
    sectionIds?: unknown;
    positions?: unknown;
}

interface RoomRow extends RowDataPacket {
    id: number;
    name: string;
    description: string | null;
    starts_at: Date | string | null;
    ends_at: Date | string | null;
    status: RoomStatus;
    created_by: number;
    created_at: Date | string;
    updated_at: Date | string;
    has_started?: number;
}

interface IdRow extends RowDataPacket {
    id: number;
}

interface PositionRow extends RowDataPacket {
    id: number;
    room_id: number;
    name: string;
    sort_order: number;
}

interface Scope {
    departmentIds: number[];
    academicYearIds: number[];
    sectionIds: number[];
}

interface ValidatedRoom {
    name?: string;
    description?: string | null;
    starts_at?: string | null;
    ends_at?: string | null;
    scope?: Scope;
    positions?: string[];
}

function fail(
    reason: string,
    message: string,
    status = 400,
): AppError {
    return new AppError(reason, message, status);
}

function parseId(value: string | string[] | undefined): number {
    if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
        throw fail("VALIDATION_ERROR", "ID must be a positive integer.");
    }

    const id = Number(value);

    if (!Number.isSafeInteger(id)) {
        throw fail("VALIDATION_ERROR", "ID is outside the supported range.");
    }

    return id;
}

function parseIds(value: unknown, field: string): number[] {
    if (value === undefined) return [];

    if (
        !Array.isArray(value) ||
        value.some(
            (id) =>
                typeof id !== "number" ||
                !Number.isSafeInteger(id) ||
                id <= 0,
        )
    ) {
        throw fail(
            "VALIDATION_ERROR",
            `${field} must contain positive integer IDs.`,
        );
    }

    if (new Set(value).size !== value.length) {
        throw fail(
            "VALIDATION_ERROR",
            `${field} must not contain duplicate IDs.`,
        );
    }

    return value as number[];
}

/**
 * Accepts a date-time value and returns a UTC MySQL DATETIME string.
 *
 * MySQL DATETIME values in this application are stored as UTC:
 * YYYY-MM-DD HH:mm:ss
 */
function parseDateTime(
    value: unknown,
    field: string,
): string | null {
    if (value === undefined || value === null || value === "") {
        return null;
    }

    if (typeof value !== "string") {
        throw fail("VALIDATION_ERROR", `${field} must be a date-time string.`);
    }

    const timestamp = Date.parse(value);

    if (!Number.isFinite(timestamp)) {
        throw fail("VALIDATION_ERROR", `${field} is not a valid date-time.`);
    }

    return new Date(timestamp)
        .toISOString()
        .slice(0, 19)
        .replace("T", " ");
}

/**
 * Normalizes a date read from MySQL into a UTC DATETIME string.
 * Existing DATETIME strings are already stored as UTC.
 */
function toMysqlDateTime(
    value: Date | string | null,
): string | null {
    if (value === null) return null;

    if (value instanceof Date) {
        if (!Number.isFinite(value.getTime())) {
            throw fail("VALIDATION_ERROR", "Invalid date-time in database.");
        }

        return value.toISOString().slice(0, 19).replace("T", " ");
    }

    const trimmed = value.trim();

    if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}/.test(trimmed)) {
        return trimmed.slice(0, 19).replace("T", " ");
    }

    const timestamp = Date.parse(trimmed);

    if (!Number.isFinite(timestamp)) {
        throw fail("VALIDATION_ERROR", "Invalid date-time in database.");
    }

    return new Date(timestamp).toISOString().slice(0, 19).replace("T", " ");
}

/**
 * Converts a UTC MySQL DATETIME string into a timestamp.
 */
function dateTimeToTimestamp(value: string | null): number | null {
    if (value === null) return null;

    const timestamp = Date.parse(`${value.replace(" ", "T")}Z`);

    if (!Number.isFinite(timestamp)) {
        throw fail("VALIDATION_ERROR", "Invalid date-time.");
    }

    return timestamp;
}

function validatePositions(value: unknown): string[] {
    if (!Array.isArray(value) || value.length === 0) {
        throw fail(
            "VALIDATION_ERROR",
            "Provide at least one position for the room.",
        );
    }

    const positions = value.map((item) => {
        if (typeof item !== "string") {
            throw fail(
                "VALIDATION_ERROR",
                "Each position must be a string.",
            );
        }

        const name = item.trim();

        if (!name || name.length > 100) {
            throw fail(
                "VALIDATION_ERROR",
                "Position names must contain 1 to 100 characters.",
            );
        }

        return name;
    });

    const normalized = positions.map((name) => name.toLowerCase());

    if (new Set(normalized).size !== normalized.length) {
        throw fail(
            "VALIDATION_ERROR",
            "Position names must not contain duplicates.",
        );
    }

    return positions;
}

function validateBody(
    body: RoomBody,
    partial = false,
): ValidatedRoom {
    const result: ValidatedRoom = {};

    if (!partial || body.name !== undefined) {
        if (typeof body.name !== "string" || !body.name.trim()) {
            throw fail("VALIDATION_ERROR", "Room name is required.");
        }

        const name = body.name.trim();

        if (name.length > 200) {
            throw fail(
                "VALIDATION_ERROR",
                "Room name cannot exceed 200 characters.",
            );
        }

        result.name = name;
    }

    if (!partial || body.description !== undefined) {
        if (
            body.description !== undefined &&
            body.description !== null &&
            typeof body.description !== "string"
        ) {
            throw fail(
                "VALIDATION_ERROR",
                "Description must be a string or null.",
            );
        }

        const description =
            typeof body.description === "string"
                ? body.description.trim()
                : null;

        if (description && description.length > 65535) {
            throw fail("VALIDATION_ERROR", "Description is too long.");
        }

        result.description = description || null;
    }

    if (!partial || body.starts_at !== undefined) {
        result.starts_at = parseDateTime(body.starts_at, "starts_at");
    }

    if (!partial || body.ends_at !== undefined) {
        result.ends_at = parseDateTime(body.ends_at, "ends_at");
    }

    const hasScopeField =
        body.departmentIds !== undefined ||
        body.academicYearIds !== undefined ||
        body.sectionIds !== undefined;

    if (!partial || hasScopeField) {
        result.scope = {
            departmentIds: parseIds(body.departmentIds, "departmentIds"),
            academicYearIds: parseIds(
                body.academicYearIds,
                "academicYearIds",
            ),
            sectionIds: parseIds(body.sectionIds, "sectionIds"),
        };
    }

    if (!partial || body.positions !== undefined) {
        result.positions = validatePositions(body.positions);
    }

    return result;
}

async function validateScope(
    connection: PoolConnection,
    scope: Scope,
): Promise<void> {
    const {
        departmentIds,
        academicYearIds,
        sectionIds,
    } = scope;

    if (departmentIds.length === 0) {
        throw fail(
            "VALIDATION_ERROR",
            "Select at least one eligible department.",
        );
    }

    if (sectionIds.length > 0 && academicYearIds.length === 0) {
        throw fail(
            "VALIDATION_ERROR",
            "Select academic years when selecting sections.",
        );
    }

    const [departments] = await connection.query<IdRow[]>(
        "SELECT id FROM departments WHERE id IN (?)",
        [departmentIds],
    );

    if (departments.length !== departmentIds.length) {
        throw fail(
            "VALIDATION_ERROR",
            "One or more selected departments do not exist.",
        );
    }

    if (academicYearIds.length > 0) {
        const [years] = await connection.query<IdRow[]>(
            `SELECT id
             FROM academic_years
             WHERE id IN (?)
               AND department_id IN (?)`,
            [academicYearIds, departmentIds],
        );

        if (years.length !== academicYearIds.length) {
            throw fail(
                "VALIDATION_ERROR",
                "Every selected academic year must belong to a selected department.",
            );
        }
    }

    if (sectionIds.length > 0) {
        const [sections] = await connection.query<IdRow[]>(
            `SELECT id
             FROM sections
             WHERE id IN (?)
               AND academic_year_id IN (?)`,
            [sectionIds, academicYearIds],
        );

        if (sections.length !== sectionIds.length) {
            throw fail(
                "VALIDATION_ERROR",
                "Every selected section must belong to a selected academic year.",
            );
        }
    }
}

async function saveScope(
    connection: PoolConnection,
    roomId: number,
    scope: Scope,
): Promise<void> {
    await connection.execute(
        "DELETE FROM voting_room_sections WHERE room_id = ?",
        [roomId],
    );

    await connection.execute(
        "DELETE FROM voting_room_academic_years WHERE room_id = ?",
        [roomId],
    );

    await connection.execute(
        "DELETE FROM voting_room_departments WHERE room_id = ?",
        [roomId],
    );

    for (const departmentId of scope.departmentIds) {
        await connection.execute(
            `INSERT INTO voting_room_departments (room_id, department_id)
             VALUES (?, ?)`,
            [roomId, departmentId],
        );
    }

    for (const academicYearId of scope.academicYearIds) {
        await connection.execute(
            `INSERT INTO voting_room_academic_years (room_id, academic_year_id)
             VALUES (?, ?)`,
            [roomId, academicYearId],
        );
    }

    for (const sectionId of scope.sectionIds) {
        await connection.execute(
            `INSERT INTO voting_room_sections (room_id, section_id)
             VALUES (?, ?)`,
            [roomId, sectionId],
        );
    }
}

async function savePositions(
    connection: PoolConnection,
    roomId: number,
    positions: string[],
): Promise<void> {
    const [existingRows] = await connection.query<PositionRow[]>(
        `SELECT id, room_id, name, sort_order
         FROM voting_room_positions
         WHERE room_id = ?
         ORDER BY sort_order, id
         FOR UPDATE`,
        [roomId],
    );

    const [voteRows] = await connection.query<RowDataPacket[]>(
        `SELECT 1 AS found
         FROM votes
         WHERE position_id IN (
             SELECT id
             FROM voting_room_positions
             WHERE room_id = ?
         )
         LIMIT 1`,
        [roomId],
    );

    const [candidateRows] = await connection.query<RowDataPacket[]>(
        `SELECT 1 AS found
         FROM candidates
         WHERE room_id = ?
         LIMIT 1`,
        [roomId],
    );

    const hasVotes = voteRows.length > 0;
    const hasCandidates = candidateRows.length > 0;

    if (hasVotes || hasCandidates) {
        const unchanged =
            existingRows.length === positions.length &&
            existingRows.every(
                (position, index) =>
                    position.name === positions[index] &&
                    position.sort_order === index,
            );

        if (!unchanged) {
            throw fail(
                "BAD_REQUEST",
                "Positions cannot be changed or removed while candidates or votes exist in this voting room.",
                409,
            );
        }

        // Preserve existing position IDs and their relationships.
        return;
    }

    await connection.execute(
        "DELETE FROM voting_room_positions WHERE room_id = ?",
        [roomId],
    );

    for (const [index, name] of positions.entries()) {
        await connection.execute(
            `INSERT INTO voting_room_positions
                (room_id, name, sort_order)
             VALUES (?, ?, ?)`,
            [roomId, name, index],
        );
    }
}

async function getRoomDetails(roomId: number) {
    const [rooms] = await pool.query<RoomRow[]>(
        "SELECT * FROM voting_rooms WHERE id = ?",
        [roomId],
    );

    const room = rooms[0];

    if (!room) {
        throw fail("NOT_FOUND", "Voting room not found.", 404);
    }

    const [departments] = await pool.query<RowDataPacket[]>(
        `SELECT d.id, d.code, d.name
         FROM voting_room_departments rd
         JOIN departments d ON d.id = rd.department_id
         WHERE rd.room_id = ?
         ORDER BY d.name`,
        [roomId],
    );

    const [academicYears] = await pool.query<RowDataPacket[]>(
        `SELECT ay.id, ay.name, ay.department_id
         FROM voting_room_academic_years ry
         JOIN academic_years ay ON ay.id = ry.academic_year_id
         WHERE ry.room_id = ?
         ORDER BY ay.name`,
        [roomId],
    );

    const [sections] = await pool.query<RowDataPacket[]>(
        `SELECT s.id, s.name, s.academic_year_id
         FROM voting_room_sections rs
         JOIN sections s ON s.id = rs.section_id
         WHERE rs.room_id = ?
         ORDER BY s.name`,
        [roomId],
    );

    const [positions] = await pool.query<PositionRow[]>(
        `SELECT id, room_id, name, sort_order
         FROM voting_room_positions
         WHERE room_id = ?
         ORDER BY sort_order, id`,
        [roomId],
    );

    return {
        ...room,
        scope: {
            departments,
            academicYears,
            sections,
        },
        positions,
    };
}

/**
 * Synchronizes time-based statuses.
 *
 * DRAFT remains DRAFT until published.
 * UPCOMING becomes PUBLISHED when starts_at arrives.
 * UPCOMING/PUBLISHED become CLOSED when ends_at arrives.
 *
 * When roomId is supplied, only that room is synchronized.
 */
async function syncVotingRoomStatuses(
    roomId?: number,
): Promise<void> {
    const parameters: number[] = [];

    const roomFilter = roomId === undefined ? "" : " AND id = ?";

    if (roomId !== undefined) {
        parameters.push(roomId);
    }

    await pool.execute(
        `UPDATE voting_rooms
         SET status = 'CLOSED'
         WHERE status IN ('UPCOMING', 'PUBLISHED')
           AND ends_at IS NOT NULL
           AND ends_at <= UTC_TIMESTAMP()
           ${roomFilter}`,
        parameters,
    );

    await pool.execute(
        `UPDATE voting_rooms
         SET status = 'PUBLISHED'
         WHERE status = 'UPCOMING'
           AND starts_at IS NOT NULL
           AND starts_at <= UTC_TIMESTAMP()
           AND (ends_at IS NULL OR ends_at > UTC_TIMESTAMP())
           ${roomFilter}`,
        parameters,
    );
}

// GET /api/voting-rooms
router.get(
    "/",
    async (_req: Request, res: Response, next: NextFunction) => {
        try {
            await syncVotingRoomStatuses();

            const [rooms] = await pool.query<RoomRow[]>(
                `SELECT *
                 FROM voting_rooms
                 ORDER BY created_at DESC, id DESC`,
            );

            res.status(200).json({
                success: true,
                message: "Voting rooms retrieved successfully.",
                data: rooms,
            });
        } catch (error) {
            next(error);
        }
    },
);

// GET /api/voting-rooms/:id
router.get(
    "/:id",
    async (req: Request, res: Response, next: NextFunction) => {
        try {
            const id = parseId(req.params.id);

            await syncVotingRoomStatuses(id);

            const room = await getRoomDetails(id);

            res.status(200).json({
                success: true,
                message: "Voting room retrieved successfully.",
                data: room,
            });
        } catch (error) {
            next(error);
        }
    },
);

// POST /api/voting-rooms
router.post(
    "/",
    async (req: Request, res: Response, next: NextFunction) => {
        const connection = await pool.getConnection();

        try {
            const body = validateBody(req.body as RoomBody);
            const scope = body.scope!;
            const positions = body.positions!;

            const startsTimestamp = dateTimeToTimestamp(body.starts_at ?? null);
            const endsTimestamp = dateTimeToTimestamp(body.ends_at ?? null);

            if (
                startsTimestamp !== null &&
                endsTimestamp !== null &&
                startsTimestamp >= endsTimestamp
            ) {
                throw fail(
                    "VALIDATION_ERROR",
                    "ends_at must be later than starts_at.",
                );
            }

            const requestUser = (
                req as Request & { user?: { userId: number } }
            ).user;

            if (
                !requestUser ||
                !Number.isSafeInteger(requestUser.userId) ||
                requestUser.userId <= 0
            ) {
                throw fail(
                    "UNAUTHORIZED",
                    "Authenticated user information is missing.",
                    401,
                );
            }

            await connection.beginTransaction();

            await validateScope(connection, scope);

            // New rooms always start as DRAFT.
            // Publishing determines whether the room becomes UPCOMING or PUBLISHED.
            const [insert] = await connection.execute<ResultSetHeader>(
                `INSERT INTO voting_rooms
                    (name, description, starts_at, ends_at, status, created_by)
                 VALUES (?, ?, ?, ?, 'DRAFT', ?)`,
                [
                    body.name!,
                    body.description ?? null,
                    body.starts_at ?? null,
                    body.ends_at ?? null,
                    requestUser.userId,
                ],
            );

            await saveScope(connection, insert.insertId, scope);
            await savePositions(connection, insert.insertId, positions);

            await connection.commit();

            const room = await getRoomDetails(insert.insertId);

            res.status(201).json({
                success: true,
                message: "Voting room created successfully.",
                data: room,
            });
        } catch (error) {
            await connection.rollback().catch(() => undefined);
            next(error);
        } finally {
            connection.release();
        }
    },
);

// PATCH /api/voting-rooms/:id
// DRAFT rooms are editable.
// UPCOMING rooms are editable only before their start time.
// PUBLISHED and CLOSED rooms cannot be edited.
router.patch(
    "/:id",
    async (req: Request, res: Response, next: NextFunction) => {
        const connection = await pool.getConnection();
        let transactionStarted = false;

        try {
            const id = parseId(req.params.id);
            const body = validateBody(req.body as RoomBody, true);

            await connection.beginTransaction();
            transactionStarted = true;

            // Lock the room and synchronize its status using database time.
            const [lockedRows] = await connection.query<RoomRow[]>(
                `SELECT *
                 FROM voting_rooms
                 WHERE id = ?
                 FOR UPDATE`,
                [id],
            );

            const lockedRoom = lockedRows[0];

            if (!lockedRoom) {
                throw fail("NOT_FOUND", "Voting room not found.", 404);
            }

            if (
                lockedRoom.status === "UPCOMING" &&
                lockedRoom.ends_at !== null
            ) {
                await connection.execute(
                    `UPDATE voting_rooms
                     SET status = 'CLOSED'
                     WHERE id = ?
                       AND status = 'UPCOMING'
                       AND ends_at <= UTC_TIMESTAMP()`,
                    [id],
                );
            }

            await connection.execute(
                `UPDATE voting_rooms
                 SET status = 'PUBLISHED'
                 WHERE id = ?
                   AND status = 'UPCOMING'
                   AND starts_at IS NOT NULL
                   AND starts_at <= UTC_TIMESTAMP()
                   AND (ends_at IS NULL OR ends_at > UTC_TIMESTAMP())`,
                [id],
            );

            const [existingRows] = await connection.query<RoomRow[]>(
                `SELECT *,
                        (starts_at IS NOT NULL
                         AND starts_at <= UTC_TIMESTAMP()) AS has_started
                 FROM voting_rooms
                 WHERE id = ?
                 FOR UPDATE`,
                [id],
            );

            const existing = existingRows[0];

            if (!existing) {
                throw fail("NOT_FOUND", "Voting room not found.", 404);
            }

            if (existing.status === "CLOSED") {
                throw fail(
                    "BAD_REQUEST",
                    "Closed voting rooms cannot be edited.",
                    409,
                );
            }

            if (existing.status === "PUBLISHED") {
                throw fail(
                    "BAD_REQUEST",
                    "Voting rooms cannot be edited after voting starts.",
                    409,
                );
            }

            if (
                existing.status !== "DRAFT" &&
                existing.status !== "UPCOMING"
            ) {
                throw fail(
                    "BAD_REQUEST",
                    "This voting room cannot be edited in its current status.",
                    409,
                );
            }

            const startsAt =
                body.starts_at !== undefined
                    ? body.starts_at
                    : toMysqlDateTime(existing.starts_at);

            const endsAt =
                body.ends_at !== undefined
                    ? body.ends_at
                    : toMysqlDateTime(existing.ends_at);

            const startsTimestamp = dateTimeToTimestamp(startsAt);
            const endsTimestamp = dateTimeToTimestamp(endsAt);

            if (
                startsTimestamp !== null &&
                endsTimestamp !== null &&
                startsTimestamp >= endsTimestamp
            ) {
                throw fail(
                    "VALIDATION_ERROR",
                    "ends_at must be later than starts_at.",
                );
            }

            // An UPCOMING room must remain scheduled for a future start.
            if (existing.status === "UPCOMING") {
                const [timeRows] = await connection.query<RowDataPacket[]>(
                    `SELECT
                        (? IS NOT NULL AND ? > UTC_TIMESTAMP())
                            AS starts_in_future`,
                    [startsAt, startsAt],
                );

                if (Number(timeRows[0]?.starts_in_future) !== 1) {
                    throw fail(
                        "BAD_REQUEST",
                        "Upcoming voting rooms can only be edited before their start time. Set a future start time.",
                        409,
                    );
                }
            }

            if (body.scope) {
                await validateScope(connection, body.scope);
            }

            await connection.execute(
                `UPDATE voting_rooms
                 SET name = ?,
                     description = ?,
                     starts_at = ?,
                     ends_at = ?
                 WHERE id = ?`,
                [
                    body.name ?? existing.name,
                    body.description !== undefined
                        ? body.description
                        : existing.description,
                    startsAt,
                    endsAt,
                    id,
                ],
            );

            if (body.scope) {
                await saveScope(connection, id, body.scope);
            }

            if (body.positions) {
                await savePositions(connection, id, body.positions);
            }

            await connection.commit();
            transactionStarted = false;

            const room = await getRoomDetails(id);

            res.status(200).json({
                success: true,
                message: "Voting room updated successfully.",
                data: room,
            });
        } catch (error) {
            if (transactionStarted) {
                await connection.rollback().catch(() => undefined);
            }

            next(error);
        } finally {
            connection.release();
        }
    },
);

// DELETE /api/voting-rooms/:id
// Only DRAFT or CLOSED rooms can be deleted.
router.delete(
    "/:id",
    async (req: Request, res: Response, next: NextFunction) => {
        const connection = await pool.getConnection();
        let transactionStarted = false;

        try {
            const id = parseId(req.params.id);

            await connection.beginTransaction();
            transactionStarted = true;

            const [rooms] = await connection.query<RoomRow[]>(
                `SELECT *
                 FROM voting_rooms
                 WHERE id = ?
                 FOR UPDATE`,
                [id],
            );

            const lockedRoom = rooms[0];

            if (!lockedRoom) {
                throw fail("NOT_FOUND", "Voting room not found.", 404);
            }

            // Synchronize time-based statuses while holding the room lock.
            await connection.execute(
                `UPDATE voting_rooms
                 SET status = 'CLOSED'
                 WHERE id = ?
                   AND status IN ('UPCOMING', 'PUBLISHED')
                   AND ends_at IS NOT NULL
                   AND ends_at <= UTC_TIMESTAMP()`,
                [id],
            );

            await connection.execute(
                `UPDATE voting_rooms
                 SET status = 'PUBLISHED'
                 WHERE id = ?
                   AND status = 'UPCOMING'
                   AND starts_at IS NOT NULL
                   AND starts_at <= UTC_TIMESTAMP()
                   AND (ends_at IS NULL OR ends_at > UTC_TIMESTAMP())`,
                [id],
            );

            const [currentRows] = await connection.query<RoomRow[]>(
                `SELECT *
                 FROM voting_rooms
                 WHERE id = ?
                 FOR UPDATE`,
                [id],
            );

            const room = currentRows[0];

            if (!room) {
                throw fail("NOT_FOUND", "Voting room not found.", 404);
            }

            if (!["DRAFT", "CLOSED"].includes(room.status)) {
                throw fail(
                    "BAD_REQUEST",
                    "Only draft or closed voting rooms can be deleted.",
                    409,
                );
            }

            // Delete votes linked to the room's positions or candidates.
            await connection.execute(
                `DELETE FROM votes
                 WHERE position_id IN (
                     SELECT id
                     FROM voting_room_positions
                     WHERE room_id = ?
                 )
                 OR candidate_id IN (
                     SELECT id
                     FROM candidates
                     WHERE room_id = ?
                 )`,
                [id, id],
            );

            // Delete candidate-position relationships.
            await connection.execute(
                `DELETE cp
                 FROM candidate_positions cp
                 INNER JOIN candidates c
                    ON c.id = cp.candidate_id
                 WHERE c.room_id = ?`,
                [id],
            );

            // Delete candidates belonging to this room.
            await connection.execute(
                "DELETE FROM candidates WHERE room_id = ?",
                [id],
            );

            // Delete positions.
            await connection.execute(
                "DELETE FROM voting_room_positions WHERE room_id = ?",
                [id],
            );

            // Delete eligibility scope relationships.
            await connection.execute(
                "DELETE FROM voting_room_sections WHERE room_id = ?",
                [id],
            );

            await connection.execute(
                "DELETE FROM voting_room_academic_years WHERE room_id = ?",
                [id],
            );

            await connection.execute(
                "DELETE FROM voting_room_departments WHERE room_id = ?",
                [id],
            );

            const [result] = await connection.execute<ResultSetHeader>(
                `DELETE FROM voting_rooms
                 WHERE id = ?
                   AND status IN ('DRAFT', 'CLOSED')`,
                [id],
            );

            if (result.affectedRows === 0) {
                throw fail(
                    "BAD_REQUEST",
                    "The voting room could not be deleted. Please reload and try again.",
                    409,
                );
            }

            await connection.commit();
            transactionStarted = false;

            res.status(200).json({
                success: true,
                message:
                    "Voting room and its associated votes deleted successfully.",
                data: { id },
            });
        } catch (error) {
            if (transactionStarted) {
                await connection.rollback().catch(() => undefined);
            }

            next(error);
        } finally {
            connection.release();
        }
    },
);

// POST /api/voting-rooms/:id/publish
// Future start time => UPCOMING.
// Start time reached => PUBLISHED.
router.post(
    "/:id/publish",
    async (req: Request, res: Response, next: NextFunction) => {
        const connection = await pool.getConnection();
        let transactionStarted = false;

        try {
            const id = parseId(req.params.id);

            await connection.beginTransaction();
            transactionStarted = true;

            const [rows] = await connection.query<RoomRow[]>(
                `SELECT *
                 FROM voting_rooms
                 WHERE id = ?
                 FOR UPDATE`,
                [id],
            );

            const room = rows[0];

            if (!room) {
                throw fail("NOT_FOUND", "Voting room not found.", 404);
            }

            if (room.status !== "DRAFT") {
                throw fail(
                    "BAD_REQUEST",
                    "Only draft voting rooms can be published.",
                    409,
                );
            }

            if (!room.starts_at || !room.ends_at) {
                throw fail(
                    "VALIDATION_ERROR",
                    "Set the voting start and end dates before publishing.",
                );
            }

            const startsAt = toMysqlDateTime(room.starts_at);
            const endsAt = toMysqlDateTime(room.ends_at);

            const startsTimestamp = dateTimeToTimestamp(startsAt);
            const endsTimestamp = dateTimeToTimestamp(endsAt);

            if (
                startsTimestamp === null ||
                endsTimestamp === null ||
                startsTimestamp >= endsTimestamp
            ) {
                throw fail(
                    "VALIDATION_ERROR",
                    "The end date must be later than the start date.",
                );
            }

            const [timeRows] = await connection.query<RowDataPacket[]>(
                `SELECT (? > UTC_TIMESTAMP()) AS end_is_future`,
                [endsAt],
            );

            if (Number(timeRows[0]?.end_is_future) !== 1) {
                throw fail(
                    "VALIDATION_ERROR",
                    "The voting room end time must be in the future to publish.",
                );
            }

            const [positions] = await connection.query<RowDataPacket[]>(
                "SELECT id FROM voting_room_positions WHERE room_id = ?",
                [id],
            );

            if (positions.length === 0) {
                throw fail(
                    "VALIDATION_ERROR",
                    "Add at least one position before publishing.",
                );
            }

            const [departments] = await connection.query<RowDataPacket[]>(
                "SELECT department_id FROM voting_room_departments WHERE room_id = ?",
                [id],
            );

            if (departments.length === 0) {
                throw fail(
                    "VALIDATION_ERROR",
                    "Select at least one eligible department before publishing.",
                );
            }

            await connection.execute(
                `UPDATE voting_rooms
                 SET status = CASE
                     WHEN starts_at > UTC_TIMESTAMP() THEN 'UPCOMING'
                     ELSE 'PUBLISHED'
                 END
                 WHERE id = ?`,
                [id],
            );

            await connection.commit();
            transactionStarted = false;

            // Sync again in case the scheduled start/end time was reached.
            await syncVotingRoomStatuses(id);

            const updatedRoom = await getRoomDetails(id);

            res.status(200).json({
                success: true,
                message:
                    updatedRoom.status === "UPCOMING"
                        ? "Voting room published and scheduled."
                        : "Voting room published successfully.",
                data: updatedRoom,
            });
        } catch (error) {
            if (transactionStarted) {
                await connection.rollback().catch(() => undefined);
            }

            next(error);
        } finally {
            connection.release();
        }
    },
);


 // POST /api/voting-rooms/:id/unpublish
 // Both UPCOMING and PUBLISHED rooms can be returned to DRAFT.
 // CLOSED rooms cannot be returned to DRAFT.
router.post(
    "/:id/unpublish",
    async (req: Request, res: Response, next: NextFunction) => {
        const connection = await pool.getConnection();
        let transactionStarted = false;

        try {
            const id = parseId(req.params.id);

            await connection.beginTransaction();
            transactionStarted = true;

            // Lock the room so its status cannot be changed concurrently.
            const [rows] = await connection.query<RoomRow[]>(
                `SELECT *
                 FROM voting_rooms
                 WHERE id = ?
                 FOR UPDATE`,
                [id],
            );

            const room = rows[0];

            if (!room) {
                throw fail("NOT_FOUND", "Voting room not found.", 404);
            }

            // If the room has already ended, it must remain CLOSED.
            await connection.execute(
                `UPDATE voting_rooms
                 SET status = 'CLOSED'
                 WHERE id = ?
                   AND status IN ('UPCOMING', 'PUBLISHED')
                   AND ends_at IS NOT NULL
                   AND ends_at <= UTC_TIMESTAMP()`,
                [id],
            );

            // If an upcoming room's start time has arrived, it is now open.
            await connection.execute(
                `UPDATE voting_rooms
                 SET status = 'PUBLISHED'
                 WHERE id = ?
                   AND status = 'UPCOMING'
                   AND starts_at IS NOT NULL
                   AND starts_at <= UTC_TIMESTAMP()
                   AND (ends_at IS NULL OR ends_at > UTC_TIMESTAMP())`,
                [id],
            );

            // Read the current status after synchronizing scheduled transitions.
            const [currentRows] = await connection.query<RoomRow[]>(
                `SELECT *
                 FROM voting_rooms
                 WHERE id = ?
                 FOR UPDATE`,
                [id],
            );

            const currentRoom = currentRows[0];

            if (!currentRoom) {
                throw fail("NOT_FOUND", "Voting room not found.", 404);
            }

            if (
                currentRoom.status !== "UPCOMING" &&
                currentRoom.status !== "PUBLISHED"
            ) {
                throw fail(
                    "BAD_REQUEST",
                    currentRoom.status === "CLOSED"
                        ? "Closed voting rooms cannot be set back to draft."
                        : "Only upcoming or open voting rooms can be set back to draft.",
                    409,
                );
            }

            // Allow both upcoming and currently open rooms to return to DRAFT.
            const [result] = await connection.execute<ResultSetHeader>(
                `UPDATE voting_rooms
                 SET status = 'DRAFT'
                 WHERE id = ?
                   AND status IN ('UPCOMING', 'PUBLISHED')`,
                [id],
            );

            if (result.affectedRows === 0) {
                throw fail(
                    "BAD_REQUEST",
                    "The voting room status has changed. Refresh and try again.",
                    409,
                );
            }

            await connection.commit();
            transactionStarted = false;

            const updatedRoom = await getRoomDetails(id);

            res.status(200).json({
                success: true,
                message: "Voting room has been set back to draft.",
                data: updatedRoom,
            });
        } catch (error) {
            if (transactionStarted) {
                await connection.rollback().catch(() => undefined);
            }

            next(error);
        } finally {
            connection.release();
        }
    },
);

export default router;