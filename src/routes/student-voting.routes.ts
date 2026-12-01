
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
import { getCandidatePhotoUrl } from "../services/candidate-photo-storage.js";

const router = Router();

router.use(authMiddleware);
router.use(requireRole("student"));

type RoomStatus = "DRAFT" | "PUBLISHED" | "CLOSED";

interface RoomRow extends RowDataPacket {
    id: number;
    name: string;
    description: string | null;
    starts_at: Date | string | null;
    ends_at: Date | string | null;
    status: RoomStatus;
}

interface PositionRow extends RowDataPacket {
    id: number;
    name: string;
    sort_order: number;
}

interface CandidateRow extends RowDataPacket {
    id: number;
    room_id: number;
    student_user_id: number;
    student_name: string;
    mub_id: string;
    photo_path: string | null;
    position_id: number;
    position_name: string;
    sort_order: number;
}

interface CandidatePhotoRow extends RowDataPacket {
    id: number;
    candidate_id: number;
    storage_path: string;
    sort_order: number;
    created_at: Date | string;
}

interface VoteCountRow extends RowDataPacket {
    position_id: number;
    vote_count: number;
}

interface IdRow extends RowDataPacket {
    id: number;
}

interface RoomStatusRow extends RoomRow {
    can_vote: number;
}

interface CandidatePhoto {
    id: number;
    photo_path: string;
    photo_url: string | null;
    sort_order: number;
    created_at: Date | string;
}

function fail(
    reason: string,
    message: string,
    status = 400,
): AppError {
    return new AppError(reason, message, status);
}

function positiveId(
    value: string | string[] | undefined,
    field: string,
): number {
    if (
        typeof value !== "string" ||
        !/^[1-9]\d*$/.test(value)
    ) {
        throw fail(
            "VALIDATION_ERROR",
            `${field} must be a positive integer.`,
        );
    }

    const id = Number(value);

    if (!Number.isSafeInteger(id)) {
        throw fail(
            "VALIDATION_ERROR",
            `${field} is outside the supported range.`,
        );
    }

    return id;
}

function getStudentUserId(req: Request): number {
    const user = (
        req as Request & {
            user?: { userId: number };
        }
    ).user;

    if (
        !user ||
        !Number.isSafeInteger(user.userId) ||
        user.userId <= 0
    ) {
        throw fail(
            "UNAUTHORIZED",
            "Authenticated student information is missing.",
            401,
        );
    }

    return user.userId;
}

function isVotingOpen(room: RoomRow): boolean {
    const now = Date.now();

    const startsAt = room.starts_at
        ? new Date(room.starts_at).getTime()
        : null;

    const endsAt = room.ends_at
        ? new Date(room.ends_at).getTime()
        : null;

    if (
        startsAt !== null &&
        !Number.isFinite(startsAt)
    ) {
        return false;
    }

    if (
        endsAt !== null &&
        !Number.isFinite(endsAt)
    ) {
        return false;
    }

    return (
        room.status === "PUBLISHED" &&
        (startsAt === null || now >= startsAt) &&
        (endsAt === null || now < endsAt)
    );
}

/**
 * Verify that the room exists and the student is eligible
 * according to the room's configured department/year/section scope.
 *
 * Academic-year and section restrictions apply only when the room
 * has those restrictions configured.
 */
async function ensureRoomEligibility(
    connection: PoolConnection,
    roomId: number,
    studentUserId: number,
): Promise<RoomRow> {
    const [rooms] = await connection.query<RoomRow[]>(
        `SELECT
            id,
            name,
            description,
            starts_at,
            ends_at,
            status
         FROM voting_rooms
         WHERE id = ?
         LIMIT 1`,
        [roomId],
    );

    const room = rooms[0];

    if (!room) {
        throw fail(
            "NOT_FOUND",
            "Voting room not found.",
            404,
        );
    }

    if (room.status === "DRAFT") {
        throw fail(
            "ROOM_NOT_AVAILABLE",
            "This voting room has not been published.",
            403,
        );
    }

    const [students] = await connection.query<RowDataPacket[]>(
        `SELECT u.id
         FROM users u
         INNER JOIN student_profiles sp
            ON sp.user_id = u.id
         WHERE u.id = ?
           AND u.status = 'ACTIVE'
           AND EXISTS (
               SELECT 1
               FROM user_roles ur
               INNER JOIN roles r
                  ON r.id = ur.role_id
               WHERE ur.user_id = u.id
                 AND r.name = 'student'
           )
         LIMIT 1`,
        [studentUserId],
    );

    if (!students.length) {
        throw fail(
            "FORBIDDEN",
            "An active student account is required to access this room.",
            403,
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

    if (!eligibility.length) {
        throw fail(
            "FORBIDDEN",
            "You are not eligible to access this voting room.",
            403,
        );
    }

    return room;
}

async function getPositions(
    roomId: number,
): Promise<PositionRow[]> {
    const [positions] = await pool.query<PositionRow[]>(
        `SELECT id, name, sort_order
         FROM voting_room_positions
         WHERE room_id = ?
         ORDER BY sort_order, id`,
        [roomId],
    );

    return positions;
}

/**
 * GET /api/student-voting/rooms
 *
 * Return published/closed rooms the current student can access.
 */
router.get(
    "/rooms",
    async (
        req: Request,
        res: Response,
        next: NextFunction,
    ) => {
        try {
            const studentUserId = getStudentUserId(req);

            const [rooms] = await pool.query<RoomRow[]>(
                `SELECT
                    vr.id,
                    vr.name,
                    vr.description,
                    vr.starts_at,
                    vr.ends_at,
                    vr.status
                 FROM voting_rooms vr
                 WHERE vr.status IN ('PUBLISHED', 'CLOSED')
                   AND EXISTS (
                       SELECT 1
                       FROM student_departments sd
                       INNER JOIN voting_room_departments rd
                          ON rd.department_id = sd.department_id
                       WHERE sd.student_user_id = ?
                         AND rd.room_id = vr.id
                   )
                   AND (
                       NOT EXISTS (
                           SELECT 1
                           FROM voting_room_academic_years
                           WHERE room_id = vr.id
                       )
                       OR EXISTS (
                           SELECT 1
                           FROM student_academic_years say
                           INNER JOIN voting_room_academic_years ry
                              ON ry.academic_year_id = say.academic_year_id
                           WHERE say.student_user_id = ?
                             AND ry.room_id = vr.id
                       )
                   )
                   AND (
                       NOT EXISTS (
                           SELECT 1
                           FROM voting_room_sections
                           WHERE room_id = vr.id
                       )
                       OR EXISTS (
                           SELECT 1
                           FROM student_sections ss
                           INNER JOIN voting_room_sections rs
                              ON rs.section_id = ss.section_id
                           WHERE ss.student_user_id = ?
                             AND rs.room_id = vr.id
                       )
                   )
                 ORDER BY vr.created_at DESC, vr.id DESC`,
                [
                    studentUserId,
                    studentUserId,
                    studentUserId,
                ],
            );

            const result = await Promise.all(
                rooms.map(async (room) => {
                    const positions = await getPositions(
                        Number(room.id),
                    );

                    const [votedPositions] =
                        await pool.query<IdRow[]>(
                            `SELECT DISTINCT position_id AS id
                             FROM votes
                             WHERE room_id = ?
                               AND voter_user_id = ?`,
                            [room.id, studentUserId],
                        );

                    const votedIds = new Set(
                        votedPositions.map((row) =>
                            Number(row.id),
                        ),
                    );

                    return {
                        ...room,
                        id: Number(room.id),
                        can_vote: isVotingOpen(room),
                        positions_count: positions.length,
                        voted_positions_count:
                            votedIds.size,
                        has_voted:
                            positions.length > 0 &&
                            positions.every((position) =>
                                votedIds.has(Number(position.id)),
                            ),
                    };
                }),
            );

            res.status(200).json({
                success: true,
                message: "Voting rooms retrieved successfully.",
                data: result,
            });
        } catch (error) {
            next(error);
        }
    },
);

/**
 * GET /api/student-voting/rooms/:roomId
 *
 * Return room details, positions, candidates, and candidate photos.
 */
router.get(
    "/rooms/:roomId",
    async (
        req: Request,
        res: Response,
        next: NextFunction,
    ) => {
        try {
            const roomId = positiveId(
                req.params.roomId,
                "roomId",
            );

            const studentUserId = getStudentUserId(req);

            const connection = await pool.getConnection();

            let room: RoomRow;

            try {
                room = await ensureRoomEligibility(
                    connection,
                    roomId,
                    studentUserId,
                );
            } finally {
                connection.release();
            }

            const positions = await getPositions(roomId);

            const [candidateRows] =
                await pool.query<CandidateRow[]>(
                    `SELECT
                        c.id,
                        c.room_id,
                        c.student_user_id,
                        c.photo_path,
                        sp.name AS student_name,
                        sp.mub_id,
                        p.id AS position_id,
                        p.name AS position_name,
                        p.sort_order
                     FROM candidates c
                     INNER JOIN student_profiles sp
                        ON sp.user_id = c.student_user_id
                     INNER JOIN users u
                        ON u.id = c.student_user_id
                     INNER JOIN candidate_positions cp
                        ON cp.candidate_id = c.id
                     INNER JOIN voting_room_positions p
                        ON p.id = cp.position_id
                     WHERE c.room_id = ?
                       AND p.room_id = ?
                       AND u.status = 'ACTIVE'
                     ORDER BY p.sort_order, p.id, sp.name, c.id`,
                    [roomId, roomId],
                );

            const [photoRows] =
                await pool.query<CandidatePhotoRow[]>(
                    `SELECT
                        cp.id,
                        cp.candidate_id,
                        cp.storage_path,
                        cp.sort_order,
                        cp.created_at
                     FROM candidate_photos cp
                     INNER JOIN candidates c
                        ON c.id = cp.candidate_id
                     WHERE c.room_id = ?
                     ORDER BY
                        cp.candidate_id,
                        cp.sort_order,
                        cp.id`,
                    [roomId],
                );

            const photosByCandidate =
                new Map<number, CandidatePhoto[]>();

            for (const photo of photoRows) {
                const candidateId = Number(
                    photo.candidate_id,
                );

                const photos =
                    photosByCandidate.get(candidateId) ?? [];

                photos.push({
                    id: Number(photo.id),
                    photo_path: photo.storage_path,
                    photo_url: getCandidatePhotoUrl(
                        photo.storage_path,
                    ),
                    sort_order: Number(photo.sort_order),
                    created_at: photo.created_at,
                });

                photosByCandidate.set(
                    candidateId,
                    photos,
                );
            }

            const [votedPositions] =
                await pool.query<IdRow[]>(
                    `SELECT DISTINCT position_id AS id
                     FROM votes
                     WHERE room_id = ?
                       AND voter_user_id = ?`,
                    [roomId, studentUserId],
                );

            const votedIds = new Set(
                votedPositions.map((row) =>
                    Number(row.id),
                ),
            );

            const candidatesByPosition =
                new Map<number, Array<{
                    id: number;
                    student_user_id: number;
                    student_name: string;
                    mub_id: string;
                    photo_url: string | null;
                    photos: CandidatePhoto[];
                }>>();

            for (const candidate of candidateRows) {
                const candidateId = Number(candidate.id);
                const positionId = Number(
                    candidate.position_id,
                );

                const photos =
                    photosByCandidate.get(candidateId) ?? [];

                const candidateData = {
                    id: candidateId,
                    student_user_id: Number(
                        candidate.student_user_id,
                    ),
                    student_name: candidate.student_name,
                    mub_id: candidate.mub_id,
                    photo_url:
                        getCandidatePhotoUrl(
                            candidate.photo_path,
                        ) ?? photos[0]?.photo_url ?? null,
                    photos,
                };

                const list =
                    candidatesByPosition.get(positionId) ?? [];

                list.push(candidateData);

                candidatesByPosition.set(
                    positionId,
                    list,
                );
            }

            const resultPositions = positions.map(
                (position) => ({
                    id: Number(position.id),
                    name: position.name,
                    sort_order: Number(
                        position.sort_order,
                    ),
                    has_voted: votedIds.has(
                        Number(position.id),
                    ),
                    candidates:
                        candidatesByPosition.get(
                            Number(position.id),
                        ) ?? [],
                }),
            );

            res.status(200).json({
                success: true,
                message: "Voting room retrieved successfully.",
                data: {
                    ...room,
                    id: Number(room.id),
                    can_vote: isVotingOpen(room),
                    has_voted:
                        resultPositions.length > 0 &&
                        resultPositions.every(
                            (position) => position.has_voted,
                        ),
                    positions: resultPositions,
                },
            });
        } catch (error) {
            next(error);
        }
    },
);


/**
 * GET /api/student-voting/rooms/:roomId/status
 *
 * Return the current student's voting status for every position
 * and all candidate IDs they have already voted for in this room.
 */
router.get(
    "/rooms/:roomId/status",
    async (
        req: Request,
        res: Response,
        next: NextFunction,
    ) => {
        try {
            const roomId = positiveId(
                req.params.roomId,
                "roomId",
            );

            const studentUserId = getStudentUserId(req);
            const connection = await pool.getConnection();

            let room: RoomRow;

            try {
                room = await ensureRoomEligibility(
                    connection,
                    roomId,
                    studentUserId,
                );
            } finally {
                connection.release();
            }

            const positions = await getPositions(roomId);

            const [votes] = await pool.query<
                (RowDataPacket & {
                    position_id: number;
                    candidate_id: number;
                })[]
            >(
                `SELECT position_id, candidate_id
                 FROM votes
                 WHERE room_id = ?
                   AND voter_user_id = ?`,
                [roomId, studentUserId],
            );

            // Map each position to the candidate the student selected.
            const votesByPosition = new Map(
                votes.map((vote) => [
                    Number(vote.position_id),
                    Number(vote.candidate_id),
                ]),
            );

            // Unique candidate IDs already voted for in this room.
            // This allows the frontend to disable those candidates
            // across all positions and after a page refresh.
            const votedCandidateIds = [
                ...new Set(
                    votes.map((vote) =>
                        Number(vote.candidate_id),
                    ),
                ),
            ];

            const resultPositions = positions.map(
                (position) => ({
                    id: Number(position.id),
                    name: position.name,
                    sort_order: Number(
                        position.sort_order,
                    ),
                    has_voted: votesByPosition.has(
                        Number(position.id),
                    ),
                    candidate_id:
                        votesByPosition.get(
                            Number(position.id),
                        ) ?? null,
                }),
            );

            res.status(200).json({
                success: true,
                message: "Voting status retrieved successfully.",
                data: {
                    room_id: roomId,
                    status: room.status,
                    can_vote: isVotingOpen(room),
                    has_voted:
                        resultPositions.length > 0 &&
                        resultPositions.every(
                            (position) => position.has_voted,
                        ),
                    positions: resultPositions,

                    // NEW: candidate IDs already selected by this student.
                    voted_candidate_ids: votedCandidateIds,
                },
            });
        } catch (error) {
            next(error);
        }
    },
);

/**
 * POST /api/student-voting/rooms/:roomId/votes
 *
 * Body:
 * {
 *   "positionId": 1,
 *   "candidateId": 5
 * }
 *
 * The server verifies room eligibility, voting dates, candidate
 * eligibility, and duplicate votes inside a transaction.
 */
router.post(
    "/rooms/:roomId/votes",
    async (
        req: Request,
        res: Response,
        next: NextFunction,
    ) => {
        const connection = await pool.getConnection();

        let transactionStarted = false;

        try {
            const roomId = positiveId(
                req.params.roomId,
                "roomId",
            );

            const studentUserId = getStudentUserId(req);

            const body = req.body as {
                positionId?: unknown;
                candidateId?: unknown;
            };

            const positionId =
                typeof body.positionId === "number" &&
                Number.isSafeInteger(body.positionId) &&
                body.positionId > 0
                    ? body.positionId
                    : 0;

            const candidateId =
                typeof body.candidateId === "number" &&
                Number.isSafeInteger(body.candidateId) &&
                body.candidateId > 0
                    ? body.candidateId
                    : 0;

            if (!positionId || !candidateId) {
                throw fail(
                    "VALIDATION_ERROR",
                    "positionId and candidateId must be positive integers.",
                );
            }

            await connection.beginTransaction();
            transactionStarted = true;

            // Serialize voting operations for this room.
            const [rooms] = await connection.query<RoomRow[]>(
                `SELECT
                    id,
                    name,
                    description,
                    starts_at,
                    ends_at,
                    status
                 FROM voting_rooms
                 WHERE id = ?
                 FOR UPDATE`,
                [roomId],
            );

            const room = rooms[0];

            if (!room) {
                throw fail(
                    "NOT_FOUND",
                    "Voting room not found.",
                    404,
                );
            }

            if (room.status !== "PUBLISHED") {
                throw fail(
                    "VOTING_CLOSED",
                    "This voting room is not accepting votes.",
                    409,
                );
            }

            await ensureRoomEligibility(
                connection,
                roomId,
                studentUserId,
            );

            if (!isVotingOpen(room)) {
                throw fail(
                    "VOTING_CLOSED",
                    "Voting is not open at this time.",
                    409,
                );
            }

            const [positions] =
                await connection.query<PositionRow[]>(
                    `SELECT id, name, sort_order
                     FROM voting_room_positions
                     WHERE id = ?
                       AND room_id = ?
                     LIMIT 1`,
                    [positionId, roomId],
                );

            if (!positions.length) {
                throw fail(
                    "VALIDATION_ERROR",
                    "The selected position does not belong to this voting room.",
                );
            }

            const [candidates] =
                await connection.query<IdRow[]>(
                    `SELECT c.id
                     FROM candidates c
                     INNER JOIN users u
                        ON u.id = c.student_user_id
                     INNER JOIN candidate_positions cp
                        ON cp.candidate_id = c.id
                     WHERE c.id = ?
                       AND c.room_id = ?
                       AND cp.position_id = ?
                       AND u.status = 'ACTIVE'
                     LIMIT 1`,
                    [
                        candidateId,
                        roomId,
                        positionId,
                    ],
                );

            if (!candidates.length) {
                throw fail(
                    "VALIDATION_ERROR",
                    "The selected candidate is not eligible for this position.",
                );
            }

            const [existingPositionVote] =
                await connection.query<RowDataPacket[]>(
                    `SELECT id
                     FROM votes
                     WHERE room_id = ?
                       AND position_id = ?
                       AND voter_user_id = ?
                     LIMIT 1`,
                    [
                        roomId,
                        positionId,
                        studentUserId,
                    ],
                );

            if (existingPositionVote.length) {
                throw fail(
                    "ALREADY_VOTED",
                    "You have already voted for this position.",
                    409,
                );
            }

            const [existingCandidateVote] =
                await connection.query<RowDataPacket[]>(
                    `SELECT id
                     FROM votes
                     WHERE room_id = ?
                       AND candidate_id = ?
                       AND voter_user_id = ?
                     LIMIT 1`,
                    [
                        roomId,
                        candidateId,
                        studentUserId,
                    ],
                );

            if (existingCandidateVote.length) {
                throw fail(
                    "DUPLICATE_CANDIDATE_VOTE",
                    "You have already voted for this candidate in this room.",
                    409,
                );
            }

            await connection.execute<ResultSetHeader>(
                `INSERT INTO votes
                    (
                        room_id,
                        position_id,
                        candidate_id,
                        voter_user_id
                    )
                 VALUES (?, ?, ?, ?)`,
                [
                    roomId,
                    positionId,
                    candidateId,
                    studentUserId,
                ],
            );

            await connection.commit();
            transactionStarted = false;

            res.status(201).json({
                success: true,
                message: "Your vote was submitted successfully.",
                data: {
                    room_id: roomId,
                    position_id: positionId,
                    candidate_id: candidateId,
                    has_voted: true,
                },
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