
import { Router } from "express";
import type { Request, Response, NextFunction } from "express";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";

import { pool } from "../database/connection.js";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { requireRole } from "../middleware/requireRole.js";
import { resultsRateLimit } from "../middleware/rate-limit.middleware.js";
import { AppError } from "../core/errors/AppError.js";
import { getRoomResults } from "../services/results.service.js";
import { effectiveRoomStatusSql } from "../services/voting-room-status.js";

const router = Router();

router.use(authMiddleware);
router.use(requireRole("admin"));
router.use(resultsRateLimit);

function fail(
    reason: string,
    message: string,
    status = 400,
): AppError {
    return new AppError(reason, message, status);
}

function positiveId(value: string | string[] | undefined): number {
    if (
        typeof value !== "string" ||
        !/^[1-9]\d*$/.test(value)
    ) {
        throw fail(
            "VALIDATION_ERROR",
            "roomId must be a positive integer.",
        );
    }

    const id = Number(value);

    if (!Number.isSafeInteger(id)) {
        throw fail(
            "VALIDATION_ERROR",
            "roomId is outside the supported range.",
        );
    }

    return id;
}

interface RoomStatusRow extends RowDataPacket {
    id: number;
    status: string;
    results_published: number;
}

/**
 * GET /api/admin/results
 * List all rooms and their calculated results.
 */
router.get(
    "/",
    async (_req: Request, res: Response, next: NextFunction) => {
        try {
            const [rooms] = await pool.query<RowDataPacket[]>(
                `SELECT
                    id,
                    name,
                    description,
                    starts_at,
                    ends_at,
                    ${effectiveRoomStatusSql()} AS status,
                    results_published,
                    created_at
                 FROM voting_rooms
                 ORDER BY created_at DESC, id DESC`,
            );

            const data = await Promise.all(
                rooms.map(async (room) => {
                    const results = await getRoomResults(
                        Number(room.id),
                    );

                    return {
                        ...results,
                        room: {
                            ...results?.room,
                            results_published: Boolean(
                                Number(room.results_published),
                            ),
                        },
                    };
                }),
            );

            res.status(200).json({
                success: true,
                message: "Election results retrieved successfully.",
                data,
            });
        } catch (error) {
            next(error);
        }
    },
);

/**
 * GET /api/admin/results/:roomId
 * Inspect full results, including unpublished results.
 */
router.get(
    "/:roomId",
    async (req: Request, res: Response, next: NextFunction) => {
        try {
            const roomId = positiveId(req.params.roomId);
            const results = await getRoomResults(roomId);

            if (!results) {
                throw fail("NOT_FOUND", "Voting room not found.", 404);
            }

            res.status(200).json({
                success: true,
                message: "Election results retrieved successfully.",
                data: results,
            });
        } catch (error) {
            next(error);
        }
    },
);

/**
 * POST /api/admin/results/:roomId/publish
 * Publish results only after the voting room is CLOSED.
 */
router.post(
    "/:roomId/publish",
    async (req: Request, res: Response, next: NextFunction) => {
        let connection: Awaited<ReturnType<typeof pool.getConnection>> | undefined;
        let transactionStarted = false;
        try {
            const roomId = positiveId(req.params.roomId);
            connection = await pool.getConnection();
            await connection.beginTransaction();
            transactionStarted = true;

            // Serialize publication with the final vote and room status changes.
            const [locked] = await connection.query<RowDataPacket[]>(
                `SELECT id FROM voting_rooms WHERE id = ? FOR UPDATE`,
                [roomId],
            );

            if (!locked.length) {
                throw fail("NOT_FOUND", "Voting room not found.", 404);
            }

            // Read the current time only after acquiring the lock.
            const [rooms] = await connection.query<RoomStatusRow[]>(
                `SELECT id, ${effectiveRoomStatusSql()} AS status, results_published
                 FROM voting_rooms
                 WHERE id = ?
                 LIMIT 1`,
                [roomId],
            );

            const room = rooms[0];
            if (room?.status !== "CLOSED") {
                throw fail(
                    "VOTING_NOT_CLOSED",
                    "Results can only be published after the voting room is closed.",
                    409,
                );
            }

            // Persist scheduled closure and publication atomically, even
            // if nobody has opened the admin voting-room page.
            const [updated] = await connection.execute<ResultSetHeader>(
                `UPDATE voting_rooms
                 SET status = 'CLOSED', results_published = 1
                 WHERE id = ? AND (${effectiveRoomStatusSql()}) = 'CLOSED'`,
                [roomId],
            );
            if (updated.affectedRows === 0 && !Boolean(Number(room.results_published))) {
                throw fail(
                    "VOTING_NOT_CLOSED",
                    "The voting room status has changed. Refresh and try again.",
                    409,
                );
            }
            await connection.commit();
            transactionStarted = false;

            res.status(200).json({
                success: true,
                message: "Election results published successfully.",
                data: {
                    room_id: roomId,
                    results_published: true,
                },
            });
        } catch (error) {
            if (transactionStarted) {
                await connection?.rollback().catch(() => undefined);
            }
            next(error);
        } finally {
            connection?.release();
        }
    },
);

/**
 * POST /api/admin/results/:roomId/unpublish
 */
router.post(
    "/:roomId/unpublish",
    async (req: Request, res: Response, next: NextFunction) => {
        try {
            const roomId = positiveId(req.params.roomId);

            const [result] = await pool.execute<ResultSetHeader>(
                `UPDATE voting_rooms
                 SET results_published = 0
                 WHERE id = ?`,
                [roomId],
            );

            if (result.affectedRows === 0) {
                const [rooms] = await pool.query<RowDataPacket[]>(
                    `SELECT id
                     FROM voting_rooms
                     WHERE id = ?
                     LIMIT 1`,
                    [roomId],
                );

                if (!rooms.length) {
                    throw fail(
                        "NOT_FOUND",
                        "Voting room not found.",
                        404,
                    );
                }
            }

            res.status(200).json({
                success: true,
                message: "Election results unpublished successfully.",
                data: {
                    room_id: roomId,
                    results_published: false,
                },
            });
        } catch (error) {
            next(error);
        }
    },
);

export default router;
