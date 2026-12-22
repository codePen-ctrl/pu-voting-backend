
import { Router } from "express";
import type { Request, Response, NextFunction } from "express";
import type { RowDataPacket } from "mysql2/promise";

import { pool } from "../database/connection.js";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { requireRole } from "../middleware/requireRole.js";
import { resultsRateLimit } from "../middleware/rate-limit.middleware.js";
import { AppError } from "../core/errors/AppError.js";
import { getRoomResults } from "../services/results.service.js";

const router = Router();

router.use(authMiddleware);
router.use(requireRole("student"));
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

function getStudentUserId(req: Request): number {
    const user = (
        req as Request & { user?: { userId: number } }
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

async function ensurePublishedRoomAccess(
    roomId: number,
    studentUserId: number,
): Promise<void> {
    const [rooms] = await pool.query<RowDataPacket[]>(
        `SELECT id
         FROM voting_rooms
         WHERE id = ?
           AND status = 'CLOSED'
           AND results_published = 1
         LIMIT 1`,
        [roomId],
    );

    // Do not disclose unpublished election results.
    if (!rooms.length) {
        throw fail(
            "NOT_FOUND",
            "Published election results not found.",
            404,
        );
    }

    const [students] = await pool.query<RowDataPacket[]>(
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
            "An active student account is required.",
            403,
        );
    }

    const [eligibility] = await pool.query<RowDataPacket[]>(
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
            "You are not eligible to access this election's results.",
            403,
        );
    }
}

/**
 * GET /api/student/results
 * List published results for rooms the student can access.
 */
router.get(
    "/",
    async (req: Request, res: Response, next: NextFunction) => {
        try {
            const studentUserId = getStudentUserId(req);

            const [rooms] = await pool.query<RowDataPacket[]>(
                `SELECT vr.id
                 FROM voting_rooms vr
                 WHERE vr.status = 'CLOSED'
                   AND vr.results_published = 1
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
                [studentUserId, studentUserId, studentUserId],
            );

            const data = await Promise.all(
                rooms.map(async (room) =>
                    getRoomResults(Number(room.id)),
                ),
            );

            res.status(200).json({
                success: true,
                message: "Published election results retrieved successfully.",
                data: data.filter((item) => item !== null),
            });
        } catch (error) {
            next(error);
        }
    },
);

/**
 * GET /api/student/results/:roomId
 */
router.get(
    "/:roomId",
    async (req: Request, res: Response, next: NextFunction) => {
        try {
            const roomId = positiveId(req.params.roomId);
            const studentUserId = getStudentUserId(req);

            await ensurePublishedRoomAccess(roomId, studentUserId);

            const results = await getRoomResults(roomId);

            if (!results) {
                throw fail(
                    "NOT_FOUND",
                    "Published election results not found.",
                    404,
                );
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

export default router;
