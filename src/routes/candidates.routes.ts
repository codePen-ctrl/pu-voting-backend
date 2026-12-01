
import { Router } from "express";
import type {
    Request,
    Response,
    NextFunction,
} from "express";
import type {
    PoolConnection,
    ResultSetHeader,
    RowDataPacket,
} from "mysql2/promise";
import multer from "multer";
import { randomUUID } from "node:crypto";

import { pool } from "../database/connection.js";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { requireRole } from "../middleware/requireRole.js";
import { AppError } from "../core/errors/AppError.js";
import {
    getCandidatePhotoUrl,
    removeCandidatePhoto,
    uploadCandidatePhoto,
} from "../services/candidate-photo-storage.js";

const router = Router();

router.use(authMiddleware);
router.use(requireRole("admin"));

const MAX_PHOTO_SIZE = 5 * 1024 * 1024;
const MAX_PHOTOS_PER_REQUEST = 10;

const allowedPhotoTypes = new Set([
    "image/jpeg",
    "image/png",
    "image/webp",
]);

const photoUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: MAX_PHOTO_SIZE,
        files: MAX_PHOTOS_PER_REQUEST,
    },
    fileFilter(_req, file, callback) {
        if (!allowedPhotoTypes.has(file.mimetype)) {
            callback(
                fail(
                    "INVALID_FILE_TYPE",
                    "Upload JPEG, PNG, or WebP images.",
                ),
            );
            return;
        }

        callback(null, true);
    },
});

interface CandidateRow extends RowDataPacket {
    id: number;
    room_id: number;
    student_user_id: number;
    photo_path: string | null;
    created_at: Date | string;
    updated_at: Date | string;
    room_name: string;
    room_status: string;
    mub_id: string;
    student_name: string;
    email: string;
    position_id: number | null;
    position_name: string | null;
    sort_order: number | null;
}

interface CandidatePhotoRow extends RowDataPacket {
    id: number;
    candidate_id: number;
    storage_path: string;
    sort_order: number;
    created_at: Date | string;
}

interface RoomRow extends RowDataPacket {
    id: number;
    status: string;
}

interface StudentRow extends RowDataPacket {
    id: number;
}

interface PositionRow extends RowDataPacket {
    id: number;
}

interface CandidateBody {
    roomId?: unknown;
    studentUserId?: unknown;
    positionIds?: unknown;
}

interface CandidateRecord extends RowDataPacket {
    id: number;
    room_id: number;
    student_user_id: number;
    photo_path: string | null;
    room_status?: string;
}

function fail(
    reason: string,
    message: string,
    status = 400,
): AppError {
    return new AppError(reason, message, status);
}

function positiveId(value: unknown, field: string): number {
    const id =
        typeof value === "number"
            ? value
            : typeof value === "string" &&
                /^[1-9]\d*$/.test(value)
                ? Number(value)
                : NaN;

    if (!Number.isSafeInteger(id) || id <= 0) {
        throw fail(
            "VALIDATION_ERROR",
            `${field} must be a positive integer.`,
        );
    }

    return id;
}

function positionIds(value: unknown): number[] {
    if (!Array.isArray(value) || value.length === 0) {
        throw fail(
            "VALIDATION_ERROR",
            "Select at least one position.",
        );
    }

    const ids = value.map((id) =>
        positiveId(id, "positionIds"),
    );

    if (new Set(ids).size !== ids.length) {
        throw fail(
            "VALIDATION_ERROR",
            "Duplicate position IDs are not allowed.",
        );
    }

    return ids;
}

function parseOptionalPositiveId(
    value: unknown,
    field: string,
): number | undefined {
    return value === undefined
        ? undefined
        : positiveId(value, field);
}

function hasValidImageSignature(
    buffer: Buffer,
    mimeType: string,
): boolean {
    if (mimeType === "image/jpeg") {
        return (
            buffer.length >= 3 &&
            buffer[0] === 0xff &&
            buffer[1] === 0xd8 &&
            buffer[2] === 0xff
        );
    }

    if (mimeType === "image/png") {
        return (
            buffer.length >= 8 &&
            buffer[0] === 0x89 &&
            buffer[1] === 0x50 &&
            buffer[2] === 0x4e &&
            buffer[3] === 0x47 &&
            buffer[4] === 0x0d &&
            buffer[5] === 0x0a &&
            buffer[6] === 0x1a &&
            buffer[7] === 0x0a
        );
    }

    if (mimeType === "image/webp") {
        return (
            buffer.length >= 12 &&
            buffer.toString("ascii", 0, 4) === "RIFF" &&
            buffer.toString("ascii", 8, 12) === "WEBP"
        );
    }

    return false;
}

function photoExtension(mimeType: string): string {
    const extensions: Record<string, string> = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
    };

    const extension = extensions[mimeType];

    if (!extension) {
        throw fail(
            "INVALID_FILE_TYPE",
            "Upload a JPEG, PNG, or WebP image.",
        );
    }

    return extension;
}

/**
 * Candidate management is allowed only while a room is DRAFT
 * or UPCOMING.
 *
 * PUBLISHED and CLOSED rooms remain read-only.
 * The room row is locked to prevent concurrent status changes
 * during the current database transaction.
 */
async function ensureCandidateManagementRoom(
    connection: PoolConnection,
    roomId: number,
): Promise<void> {
    const [rows] = await connection.query<RoomRow[]>(
        `SELECT id, status
         FROM voting_rooms
         WHERE id = ?
         FOR UPDATE`,
        [roomId],
    );

    const room = rows[0];

    if (!room) {
        throw fail(
            "NOT_FOUND",
            "Voting room not found.",
            404,
        );
    }

    if (
        room.status !== "DRAFT" &&
        room.status !== "UPCOMING"
    ) {
        throw fail(
            "BAD_REQUEST",
            "Candidates can only be added, updated, or removed in draft or upcoming voting rooms.",
            409,
        );
    }
}

async function ensureEligibleStudent(
    connection: PoolConnection,
    roomId: number,
    studentUserId: number,
): Promise<void> {
    const [students] =
        await connection.query<StudentRow[]>(
            `SELECT u.id
             FROM users u
             INNER JOIN student_profiles sp
                ON sp.user_id = u.id
             WHERE u.id = ?
               AND u.status = 'ACTIVE'
               AND EXISTS (
                   SELECT 1
                   FROM user_roles ur
                   INNER JOIN roles r ON r.id = ur.role_id
                   WHERE ur.user_id = u.id
                     AND r.name = 'student'
               )
             LIMIT 1`,
            [studentUserId],
        );

    if (!students[0]) {
        throw fail(
            "VALIDATION_ERROR",
            "The selected student does not exist or is not active.",
        );
    }

    const [eligibility] =
        await connection.query<RowDataPacket[]>(
            `SELECT 1 AS eligible
             WHERE
                 EXISTS (
                     SELECT 1
                     FROM student_departments sd
                     INNER JOIN voting_room_departments rd
                        ON rd.department_id = sd.department_id
                     WHERE sd.student_user_id = ?
                       AND rd.room_id = ?
                 )
                 AND (
                     NOT EXISTS (
                         SELECT 1
                         FROM voting_room_academic_years
                         WHERE room_id = ?
                     )
                     OR EXISTS (
                         SELECT 1
                         FROM student_academic_years say
                         INNER JOIN voting_room_academic_years ry
                            ON ry.academic_year_id = say.academic_year_id
                         WHERE say.student_user_id = ?
                           AND ry.room_id = ?
                     )
                 )
                 AND (
                     NOT EXISTS (
                         SELECT 1
                         FROM voting_room_sections
                         WHERE room_id = ?
                     )
                     OR EXISTS (
                         SELECT 1
                         FROM student_sections ss
                         INNER JOIN voting_room_sections rs
                            ON rs.section_id = ss.section_id
                         WHERE ss.student_user_id = ?
                           AND rs.room_id = ?
                     )
                 )`,
            [
                studentUserId,
                roomId,
                roomId,
                studentUserId,
                roomId,
                roomId,
                studentUserId,
                roomId,
            ],
        );

    if (!eligibility[0]) {
        throw fail(
            "VALIDATION_ERROR",
            "The selected student is outside this voting room's eligibility scope.",
        );
    }
}

async function ensurePositionsBelongToRoom(
    connection: PoolConnection,
    roomId: number,
    ids: number[],
): Promise<void> {
    const [positions] =
        await connection.query<PositionRow[]>(
            `SELECT id
             FROM voting_room_positions
             WHERE room_id = ?
               AND id IN (?)`,
            [roomId, ids],
        );

    if (positions.length !== ids.length) {
        throw fail(
            "VALIDATION_ERROR",
            "One or more positions do not belong to this voting room.",
        );
    }
}

async function candidateQuery(
    conditions: string,
    params: unknown[],
): Promise<CandidateRow[]> {
    const [rows] = await pool.query<CandidateRow[]>(
        `SELECT
            c.id,
            c.room_id,
            c.student_user_id,
            c.photo_path,
            c.created_at,
            c.updated_at,
            vr.name AS room_name,
            vr.status AS room_status,
            sp.mub_id,
            sp.name AS student_name,
            u.email,
            p.id AS position_id,
            p.name AS position_name,
            p.sort_order
         FROM candidates c
         INNER JOIN voting_rooms vr
            ON vr.id = c.room_id
         INNER JOIN users u
            ON u.id = c.student_user_id
         INNER JOIN student_profiles sp
            ON sp.user_id = u.id
         LEFT JOIN candidate_positions cp
            ON cp.candidate_id = c.id
         LEFT JOIN voting_room_positions p
            ON p.id = cp.position_id
         ${conditions}
         ORDER BY c.created_at DESC, c.id DESC,
                  p.sort_order, p.id`,
        params,
    );

    return rows;
}

async function mapCandidates(rows: CandidateRow[]) {
    type MappedCandidate = {
        id: number;
        room_id: number;
        room_name: string;
        room_status: string;
        student_user_id: number;
        mub_id: string;
        student_name: string;
        email: string;
        photo_path: string | null;
        photo_url: string | null;
        photos: Array<{
            id: number;
            photo_path: string;
            photo_url: string | null;
            sort_order: number;
            created_at: Date | string;
        }>;
        created_at: Date | string;
        updated_at: Date | string;
        positions: Array<{
            id: number;
            name: string;
            sort_order: number;
        }>;
    };

    const mapped = new Map<number, MappedCandidate>();

    for (const row of rows) {
        let candidate = mapped.get(Number(row.id));

        if (!candidate) {
            candidate = {
                id: Number(row.id),
                room_id: Number(row.room_id),
                room_name: row.room_name,
                room_status: row.room_status,
                student_user_id: Number(row.student_user_id),
                mub_id: row.mub_id,
                student_name: row.student_name,
                email: row.email,
                photo_path: row.photo_path ?? null,
                photo_url: getCandidatePhotoUrl(
                    row.photo_path ?? null,
                ),
                photos: [],
                created_at: row.created_at,
                updated_at: row.updated_at,
                positions: [],
            };

            mapped.set(Number(row.id), candidate);
        }

        if (row.position_id !== null) {
            candidate.positions.push({
                id: Number(row.position_id),
                name: row.position_name!,
                sort_order: Number(row.sort_order),
            });
        }
    }

    const candidates = [...mapped.values()];

    if (candidates.length === 0) {
        return candidates;
    }

    const candidateIds = candidates.map(
        (candidate) => candidate.id,
    );

    const [photoRows] =
        await pool.query<CandidatePhotoRow[]>(
            `SELECT
                id,
                candidate_id,
                storage_path,
                sort_order,
                created_at
             FROM candidate_photos
             WHERE candidate_id IN (?)
             ORDER BY sort_order ASC, id ASC`,
            [candidateIds],
        );

    const candidatesById = new Map(
        candidates.map((candidate) => [
            candidate.id,
            candidate,
        ]),
    );

    for (const photo of photoRows) {
        const candidate = candidatesById.get(
            Number(photo.candidate_id),
        );

        if (!candidate) continue;

        candidate.photos.push({
            id: Number(photo.id),
            photo_path: photo.storage_path,
            photo_url: getCandidatePhotoUrl(
                photo.storage_path,
            ),
            sort_order: Number(photo.sort_order),
            created_at: photo.created_at,
        });
    }

    // Keep the old fields useful for existing frontend code.
    // Prefer the legacy path when present; otherwise use the first photo.
    for (const candidate of candidates) {
        if (!candidate.photo_path && candidate.photos[0]) {
            candidate.photo_path =
                candidate.photos[0].photo_path;
            candidate.photo_url =
                candidate.photos[0].photo_url;
        }
    }

    return candidates;
}

async function removeStoredPhotos(
    paths: Array<string | null | undefined>,
): Promise<void> {
    const uniquePaths = [
        ...new Set(
            paths.filter(
                (path): path is string =>
                    typeof path === "string" &&
                    path.trim().length > 0,
            ),
        ),
    ];

    for (const path of uniquePaths) {
        try {
            await removeCandidatePhoto(path);
        } catch (error) {
            // A storage cleanup failure must not undo a committed DB change.
            console.error(
                "Unable to remove candidate photo from storage:",
                path,
                error,
            );
        }
    }
}

/**
 * Shared upload handler for the new multi-photo endpoint and
 * the legacy single-photo endpoint.
 *
 * Every upload creates a candidate_photos record. Existing photos
 * are preserved; this handler does not replace or delete them.
 */
async function uploadCandidateFiles(
    req: Request,
    res: Response,
    next: NextFunction,
    files: Express.Multer.File[],
): Promise<void> {
    const connection = await pool.getConnection();

    let transactionStarted = false;
    const uploadedPaths: string[] = [];

    try {
        const id = positiveId(req.params.id, "id");

        if (files.length === 0) {
            throw fail(
                "VALIDATION_ERROR",
                "Choose at least one photo to upload.",
            );
        }

        for (const file of files) {
            if (
                !hasValidImageSignature(
                    file.buffer,
                    file.mimetype,
                )
            ) {
                throw fail(
                    "INVALID_FILE_CONTENT",
                    "One or more files are not valid JPEG, PNG, or WebP images.",
                );
            }
        }

        await connection.beginTransaction();
        transactionStarted = true;

        const [rows] =
            await connection.query<CandidateRecord[]>(
                `SELECT
                    c.id,
                    c.room_id,
                    c.student_user_id,
                    c.photo_path
                 FROM candidates c
                 WHERE c.id = ?
                 FOR UPDATE`,
                [id],
            );

        const candidate = rows[0];

        if (!candidate) {
            throw fail(
                "NOT_FOUND",
                "Candidate not found.",
                404,
            );
        }

        await ensureCandidateManagementRoom(
            connection,
            Number(candidate.room_id),
        );

        const [sortRows] =
            await connection.query<RowDataPacket[]>(
                `SELECT COALESCE(MAX(sort_order), -1) AS max_sort_order
                 FROM candidate_photos
                 WHERE candidate_id = ?`,
                [id],
            );

        let nextSortOrder =
            Number(sortRows[0]?.max_sort_order ?? -1) + 1;

        for (const file of files) {
            const extension = photoExtension(file.mimetype);
            const path =
                `candidates/${id}/${randomUUID()}.${extension}`;

            await uploadCandidatePhoto({
                path,
                buffer: file.buffer,
                contentType: file.mimetype,
            });

            uploadedPaths.push(path);

            await connection.execute(
                `INSERT INTO candidate_photos
                    (candidate_id, storage_path, sort_order)
                 VALUES (?, ?, ?)`,
                [id, path, nextSortOrder],
            );

            nextSortOrder += 1;
        }

        // Keep the old single-photo field populated for compatibility.
        if (!candidate.photo_path && uploadedPaths[0]) {
            await connection.execute(
                `UPDATE candidates
                 SET photo_path = ?
                 WHERE id = ?`,
                [uploadedPaths[0], id],
            );
        }

        await connection.commit();
        transactionStarted = false;

        const updatedRows = await candidateQuery(
            "WHERE c.id = ?",
            [id],
        );

        res.status(201).json({
            success: true,
            message:
                files.length === 1
                    ? "Candidate photo uploaded successfully."
                    : "Candidate photos uploaded successfully.",
            data: (await mapCandidates(updatedRows))[0],
        });
    } catch (error) {
        if (transactionStarted) {
            await connection.rollback().catch(
                () => undefined,
            );

            // Only remove uploads when the DB transaction did not commit.
            await removeStoredPhotos(uploadedPaths);
        }

        next(error);
    } finally {
        connection.release();
    }
}

// GET /api/candidates?roomId=1&search=name
router.get(
    "/",
    async (req: Request, res: Response, next: NextFunction) => {
        try {
            const roomId =
                req.query.roomId === undefined
                    ? undefined
                    : positiveId(
                        req.query.roomId,
                        "roomId",
                    );

            const search =
                typeof req.query.search === "string"
                    ? req.query.search.trim()
                    : "";

            const conditions: string[] = [];
            const params: unknown[] = [];

            if (roomId !== undefined) {
                conditions.push("c.room_id = ?");
                params.push(roomId);
            }

            if (search) {
                conditions.push(
                    "(sp.name LIKE ? OR sp.mub_id LIKE ? OR u.email LIKE ?)",
                );

                const pattern = `%${search}%`;
                params.push(pattern, pattern, pattern);
            }

            const where = conditions.length
                ? `WHERE ${conditions.join(" AND ")}`
                : "";

            const rows = await candidateQuery(
                where,
                params,
            );

            res.status(200).json({
                success: true,
                message: "Candidates retrieved successfully.",
                data: await mapCandidates(rows),
            });
        } catch (error) {
            next(error);
        }
    },
);

// GET /api/candidates/:id
router.get(
    "/:id",
    async (req: Request, res: Response, next: NextFunction) => {
        try {
            const id = positiveId(req.params.id, "id");
            const rows = await candidateQuery(
                "WHERE c.id = ?",
                [id],
            );

            if (!rows.length) {
                throw fail(
                    "NOT_FOUND",
                    "Candidate not found.",
                    404,
                );
            }

            res.status(200).json({
                success: true,
                message: "Candidate retrieved successfully.",
                data: (await mapCandidates(rows))[0],
            });
        } catch (error) {
            next(error);
        }
    },
);

// POST /api/candidates
router.post(
    "/",
    async (req: Request, res: Response, next: NextFunction) => {
        const connection = await pool.getConnection();
        let transactionStarted = false;

        try {
            const body = req.body as CandidateBody;
            const roomId = positiveId(
                body.roomId,
                "roomId",
            );
            const studentUserId = positiveId(
                body.studentUserId,
                "studentUserId",
            );
            const ids = positionIds(body.positionIds);

            await connection.beginTransaction();
            transactionStarted = true;

            await ensureCandidateManagementRoom(
                connection,
                roomId,
            );
            await ensureEligibleStudent(
                connection,
                roomId,
                studentUserId,
            );
            await ensurePositionsBelongToRoom(
                connection,
                roomId,
                ids,
            );

            const [duplicates] =
                await connection.query<RowDataPacket[]>(
                    `SELECT id
                     FROM candidates
                     WHERE room_id = ?
                       AND student_user_id = ?
                     LIMIT 1
                     FOR UPDATE`,
                    [roomId, studentUserId],
                );

            if (duplicates.length) {
                throw fail(
                    "DUPLICATE",
                    "This student is already a candidate in this room.",
                    409,
                );
            }

            const [insert] =
                await connection.execute<ResultSetHeader>(
                    `INSERT INTO candidates
                        (room_id, student_user_id)
                     VALUES (?, ?)`,
                    [roomId, studentUserId],
                );

            for (const positionId of ids) {
                await connection.execute(
                    `INSERT INTO candidate_positions
                        (candidate_id, position_id)
                     VALUES (?, ?)`,
                    [insert.insertId, positionId],
                );
            }

            await connection.commit();
            transactionStarted = false;

            const rows = await candidateQuery(
                "WHERE c.id = ?",
                [insert.insertId],
            );

            res.status(201).json({
                success: true,
                message: "Candidate created successfully.",
                data: (await mapCandidates(rows))[0],
            });
        } catch (error) {
            if (transactionStarted) {
                await connection.rollback().catch(
                    () => undefined,
                );
            }

            next(error);
        } finally {
            connection.release();
        }
    },
);

// PATCH /api/candidates/:id
router.patch(
    "/:id",
    async (req: Request, res: Response, next: NextFunction) => {
        const connection = await pool.getConnection();
        let transactionStarted = false;

        try {
            const id = positiveId(req.params.id, "id");
            const body = req.body as CandidateBody;

            const nextStudentId = parseOptionalPositiveId(
                body.studentUserId,
                "studentUserId",
            );

            const nextPositionIds =
                body.positionIds === undefined
                    ? undefined
                    : positionIds(body.positionIds);

            if (
                nextStudentId === undefined &&
                nextPositionIds === undefined
            ) {
                throw fail(
                    "VALIDATION_ERROR",
                    "Provide studentUserId or positionIds to update.",
                );
            }

            await connection.beginTransaction();
            transactionStarted = true;

            const [existingRows] =
                await connection.query<RowDataPacket[]>(
                    `SELECT id, room_id, student_user_id
                     FROM candidates
                     WHERE id = ?
                     FOR UPDATE`,
                    [id],
                );

            const existing = existingRows[0];

            if (!existing) {
                throw fail(
                    "NOT_FOUND",
                    "Candidate not found.",
                    404,
                );
            }

            const roomId = Number(existing.room_id);
            const studentUserId =
                nextStudentId ??
                Number(existing.student_user_id);

            await ensureCandidateManagementRoom(
                connection,
                roomId,
            );

            // Prevent modifying a candidate after votes have been recorded.
            const [voteRows] =
                await connection.query<RowDataPacket[]>(
                    `SELECT 1 AS found
                     FROM votes
                     WHERE candidate_id = ?
                     LIMIT 1`,
                    [id],
                );

            if (voteRows.length > 0) {
                throw fail(
                    "BAD_REQUEST",
                    "This candidate cannot be modified because votes have already been recorded.",
                    409,
                );
            }

            if (nextStudentId !== undefined) {
                await ensureEligibleStudent(
                    connection,
                    roomId,
                    studentUserId,
                );

                const [duplicates] =
                    await connection.query<RowDataPacket[]>(
                        `SELECT id
                         FROM candidates
                         WHERE room_id = ?
                           AND student_user_id = ?
                           AND id <> ?
                         LIMIT 1`,
                        [roomId, studentUserId, id],
                    );

                if (duplicates.length) {
                    throw fail(
                        "DUPLICATE",
                        "This student is already a candidate in this room.",
                        409,
                    );
                }

                await connection.execute(
                    `UPDATE candidates
                     SET student_user_id = ?
                     WHERE id = ?`,
                    [studentUserId, id],
                );
            }

            if (nextPositionIds !== undefined) {
                await ensurePositionsBelongToRoom(
                    connection,
                    roomId,
                    nextPositionIds,
                );

                await connection.execute(
                    `DELETE FROM candidate_positions
                     WHERE candidate_id = ?`,
                    [id],
                );

                for (const positionId of nextPositionIds) {
                    await connection.execute(
                        `INSERT INTO candidate_positions
                            (candidate_id, position_id)
                         VALUES (?, ?)`,
                        [id, positionId],
                    );
                }
            }

            await connection.commit();
            transactionStarted = false;

            const rows = await candidateQuery(
                "WHERE c.id = ?",
                [id],
            );

            res.status(200).json({
                success: true,
                message: "Candidate updated successfully.",
                data: (await mapCandidates(rows))[0],
            });
        } catch (error) {
            if (transactionStarted) {
                await connection.rollback().catch(
                    () => undefined,
                );
            }

            next(error);
        } finally {
            connection.release();
        }
    },
);

// POST /api/candidates/:id/photos
// Upload multiple files using FormData field name "photos".
router.post(
    "/:id/photos",
    photoUpload.array(
        "photos",
        MAX_PHOTOS_PER_REQUEST,
    ),
    async (req: Request, res: Response, next: NextFunction) => {
        await uploadCandidateFiles(
            req,
            res,
            next,
            (req.files ?? []) as Express.Multer.File[],
        );
    },
);

// POST /api/candidates/:id/photo
// Legacy single-photo endpoint. It adds a photo instead of
// replacing existing photos, preserving the multi-photo collection.
router.post(
    "/:id/photo",
    photoUpload.single("photo"),
    async (req: Request, res: Response, next: NextFunction) => {
        await uploadCandidateFiles(
            req,
            res,
            next,
            req.file ? [req.file] : [],
        );
    },
);

// DELETE /api/candidates/:id/photos/:photoId
router.delete(
    "/:id/photos/:photoId",
    async (req: Request, res: Response, next: NextFunction) => {
        const connection = await pool.getConnection();

        let transactionStarted = false;
        let removedPath: string | null = null;

        try {
            const id = positiveId(req.params.id, "id");
            const photoId = positiveId(
                req.params.photoId,
                "photoId",
            );

            await connection.beginTransaction();
            transactionStarted = true;

            const [candidateRows] =
                await connection.query<CandidateRecord[]>(
                    `SELECT
                        id,
                        room_id,
                        student_user_id,
                        photo_path
                     FROM candidates
                     WHERE id = ?
                     FOR UPDATE`,
                    [id],
                );

            const candidate = candidateRows[0];

            if (!candidate) {
                throw fail(
                    "NOT_FOUND",
                    "Candidate not found.",
                    404,
                );
            }

            await ensureCandidateManagementRoom(
                connection,
                Number(candidate.room_id),
            );

            const [photoRows] =
                await connection.query<CandidatePhotoRow[]>(
                    `SELECT
                        id,
                        candidate_id,
                        storage_path,
                        sort_order,
                        created_at
                     FROM candidate_photos
                     WHERE id = ?
                       AND candidate_id = ?
                     FOR UPDATE`,
                    [photoId, id],
                );

            const photo = photoRows[0];

            if (!photo) {
                throw fail(
                    "NOT_FOUND",
                    "Candidate photo not found.",
                    404,
                );
            }

            removedPath = photo.storage_path;

            await connection.execute(
                `DELETE FROM candidate_photos
                 WHERE id = ?
                   AND candidate_id = ?`,
                [photoId, id],
            );

            // Keep the legacy field pointing to a remaining photo.
            if (candidate.photo_path === removedPath) {
                const [remainingRows] =
                    await connection.query<CandidatePhotoRow[]>(
                        `SELECT
                            id,
                            candidate_id,
                            storage_path,
                            sort_order,
                            created_at
                         FROM candidate_photos
                         WHERE candidate_id = ?
                         ORDER BY sort_order ASC, id ASC
                         LIMIT 1`,
                        [id],
                    );

                await connection.execute(
                    `UPDATE candidates
                     SET photo_path = ?
                     WHERE id = ?`,
                    [
                        remainingRows[0]?.storage_path ?? null,
                        id,
                    ],
                );
            }

            await connection.commit();
            transactionStarted = false;

            await removeStoredPhotos([removedPath]);

            const updatedRows = await candidateQuery(
                "WHERE c.id = ?",
                [id],
            );

            res.status(200).json({
                success: true,
                message: "Candidate photo removed successfully.",
                data: (await mapCandidates(updatedRows))[0],
            });
        } catch (error) {
            if (transactionStarted) {
                await connection.rollback().catch(
                    () => undefined,
                );
            }

            next(error);
        } finally {
            connection.release();
        }
    },
);

// DELETE /api/candidates/:id/photo
// Legacy endpoint: remove the photo referenced by the old photo_path
// field, or the first available photo if that field is empty.
router.delete(
    "/:id/photo",
    async (req: Request, res: Response, next: NextFunction) => {
        const connection = await pool.getConnection();

        let transactionStarted = false;
        let removedPath: string | null = null;

        try {
            const id = positiveId(req.params.id, "id");

            await connection.beginTransaction();
            transactionStarted = true;

            const [candidateRows] =
                await connection.query<CandidateRecord[]>(
                    `SELECT
                        id,
                        room_id,
                        student_user_id,
                        photo_path
                     FROM candidates
                     WHERE id = ?
                     FOR UPDATE`,
                    [id],
                );

            const candidate = candidateRows[0];

            if (!candidate) {
                throw fail(
                    "NOT_FOUND",
                    "Candidate not found.",
                    404,
                );
            }

            await ensureCandidateManagementRoom(
                connection,
                Number(candidate.room_id),
            );

            let [photoRows] =
                await connection.query<CandidatePhotoRow[]>(
                    `SELECT
                        id,
                        candidate_id,
                        storage_path,
                        sort_order,
                        created_at
                     FROM candidate_photos
                     WHERE candidate_id = ?
                       AND storage_path = ?
                     LIMIT 1
                     FOR UPDATE`,
                    [id, candidate.photo_path],
                );

            if (!photoRows[0] && !candidate.photo_path) {
                [photoRows] =
                    await connection.query<CandidatePhotoRow[]>(
                        `SELECT
                            id,
                            candidate_id,
                            storage_path,
                            sort_order,
                            created_at
                         FROM candidate_photos
                         WHERE candidate_id = ?
                         ORDER BY sort_order ASC, id ASC
                         LIMIT 1
                         FOR UPDATE`,
                        [id],
                    );
            }

            const photo = photoRows[0];

            removedPath =
                photo?.storage_path ??
                candidate.photo_path ??
                null;

            if (photo) {
                await connection.execute(
                    `DELETE FROM candidate_photos
                     WHERE id = ?
                       AND candidate_id = ?`,
                    [photo.id, id],
                );
            }

            const [remainingRows] =
                await connection.query<CandidatePhotoRow[]>(
                    `SELECT
                        id,
                        candidate_id,
                        storage_path,
                        sort_order,
                        created_at
                     FROM candidate_photos
                     WHERE candidate_id = ?
                     ORDER BY sort_order ASC, id ASC
                     LIMIT 1`,
                    [id],
                );

            await connection.execute(
                `UPDATE candidates
                 SET photo_path = ?
                 WHERE id = ?`,
                [
                    remainingRows[0]?.storage_path ?? null,
                    id,
                ],
            );

            await connection.commit();
            transactionStarted = false;

            await removeStoredPhotos([removedPath]);

            const updatedRows = await candidateQuery(
                "WHERE c.id = ?",
                [id],
            );

            res.status(200).json({
                success: true,
                message: "Candidate photo removed successfully.",
                data: (await mapCandidates(updatedRows))[0],
            });
        } catch (error) {
            if (transactionStarted) {
                await connection.rollback().catch(
                    () => undefined,
                );
            }

            next(error);
        } finally {
            connection.release();
        }
    },
);

// DELETE /api/candidates/:id
router.delete(
    "/:id",
    async (req: Request, res: Response, next: NextFunction) => {
        const connection = await pool.getConnection();

        let transactionStarted = false;
        let photoPaths: string[] = [];

        try {
            const id = positiveId(req.params.id, "id");

            await connection.beginTransaction();
            transactionStarted = true;

            const [rows] =
                await connection.query<CandidateRecord[]>(
                    `SELECT
                        id,
                        room_id,
                        student_user_id,
                        photo_path
                     FROM candidates
                     WHERE id = ?
                     FOR UPDATE`,
                    [id],
                );

            const candidate = rows[0];

            if (!candidate) {
                throw fail(
                    "NOT_FOUND",
                    "Candidate not found.",
                    404,
                );
            }

            await ensureCandidateManagementRoom(
                connection,
                Number(candidate.room_id),
            );

            // Do not delete a candidate who has recorded votes.
            const [voteRows] =
                await connection.query<RowDataPacket[]>(
                    `SELECT 1 AS found
                     FROM votes
                     WHERE candidate_id = ?
                     LIMIT 1`,
                    [id],
                );

            if (voteRows.length > 0) {
                throw fail(
                    "BAD_REQUEST",
                    "This candidate cannot be deleted because votes have already been recorded.",
                    409,
                );
            }

            const [photoRows] =
                await connection.query<CandidatePhotoRow[]>(
                    `SELECT
                        id,
                        candidate_id,
                        storage_path,
                        sort_order,
                        created_at
                     FROM candidate_photos
                     WHERE candidate_id = ?
                     FOR UPDATE`,
                    [id],
                );

            photoPaths = [
                candidate.photo_path,
                ...photoRows.map(
                    (photo) => photo.storage_path,
                ),
            ].filter(
                (path): path is string =>
                    typeof path === "string" &&
                    path.trim().length > 0,
            );

            await connection.execute(
                "DELETE FROM candidates WHERE id = ?",
                [id],
            );

            await connection.commit();
            transactionStarted = false;

            // Remove stored files after the database transaction succeeds.
            await removeStoredPhotos(photoPaths);

            res.status(200).json({
                success: true,
                message: "Candidate deleted successfully.",
                data: { id },
            });
        } catch (error) {
            if (transactionStarted) {
                await connection.rollback().catch(
                    () => undefined,
                );
            }

            next(error);
        } finally {
            connection.release();
        }
    },
);

export default router;