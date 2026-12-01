
import { Router } from "express";
import type { RowDataPacket } from "mysql2/promise";

import { pool } from "../database/connection.js";
import { generateTotp } from "../helpers/index.js";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { requireRole } from "../middleware/requireRole.js";

const router = Router();

const TOTP_PERIOD_MS = 5 * 60 * 1000;
const NEAR_TIMEOUT_MS = 24 * 60 * 60 * 1000;

interface IdRow extends RowDataPacket {
    id: number;
}

interface RoleRow extends RowDataPacket {
    id: number;
    name: string;
}

interface UserRoleRow extends RowDataPacket {
    user_id: number;
    role_id: number;
}

interface NearTimeoutRoomRow extends RowDataPacket {
    id: number;
    name: string;
    description: string | null;
    starts_at: Date | string | null;
    ends_at: Date | string | null;
    status: string;
}

interface RecentUserRow extends RowDataPacket {
    id: number;
    created_at: Date | string;
}

interface RecentRoomRow extends RowDataPacket {
    id: number;
    name: string;
    created_at: Date | string;
}

interface RecentCandidateRow extends RowDataPacket {
    id: number;
    room_id: number;
    created_at: Date | string;
}

function toMySQLDateTime(date: Date): string {
    const pad = (value: number) =>
        String(value).padStart(2, "0");

    return (
        `${date.getFullYear()}-${pad(date.getMonth() + 1)}-` +
        `${pad(date.getDate())} ${pad(date.getHours())}:` +
        `${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    );
}

function getCreationCodeExpiry(now: number): Date {
    return new Date(
        (Math.floor(now / TOTP_PERIOD_MS) + 1) *
            TOTP_PERIOD_MS,
    );
}

// GET /api/admin/dashboard
router.get(
    "/dashboard",
    authMiddleware,
    requireRole("admin"),
    async (_req, res, next) => {
        try {
            const [
                [users],
                [roles],
                [userRoles],
                [votingRooms],
                [candidates],
            ] = await Promise.all([
                pool.query<IdRow[]>(
                    "SELECT id FROM users",
                ),
                pool.query<RoleRow[]>(
                    "SELECT id, name FROM roles",
                ),
                pool.query<UserRoleRow[]>(
                    "SELECT user_id, role_id FROM user_roles",
                ),
                pool.query<IdRow[]>(
                    "SELECT id FROM voting_rooms",
                ),
                pool.query<IdRow[]>(
                    "SELECT id FROM candidates",
                ),
            ]);

            const roleIdByName = new Map(
                roles.map((role) => [
                    String(role.name).toLowerCase(),
                    Number(role.id),
                ]),
            );

            const studentRoleId =
                roleIdByName.get("student");

            const adminRoleId =
                roleIdByName.get("admin");

            const studentIds = new Set<number>();
            const adminIds = new Set<number>();

            const existingUserIds = new Set(
                users.map((user) => Number(user.id)),
            );

            for (const assignment of userRoles) {
                const userId = Number(assignment.user_id);
                const roleId = Number(assignment.role_id);

                if (!existingUserIds.has(userId)) {
                    continue;
                }

                if (roleId === studentRoleId) {
                    studentIds.add(userId);
                }

                if (roleId === adminRoleId) {
                    adminIds.add(userId);
                }
            }

            res.status(200).json({
                success: true,
                reason: "ADMIN_DASHBOARD_RETRIEVED",
                message: "Dashboard statistics retrieved successfully.",
                data: {
                    totalStudents: studentIds.size,
                    totalVotingRooms: votingRooms.length,
                    totalCandidates: candidates.length,
                    totalAdmins: adminIds.size,
                },
            });
        } catch (error) {
            next(error);
        }
    },
);

// GET /api/admin/creation-code
router.get(
    "/creation-code",
    authMiddleware,
    requireRole("admin"),
    (_req, res, next) => {
        try {
            const now = Date.now();
            const expiresAt = getCreationCodeExpiry(now);
            const code = generateTotp();

            res.set({
                "Cache-Control":
                    "no-store, no-cache, must-revalidate, private",
                Pragma: "no-cache",
            });

            res.status(200).json({
                success: true,
                reason: "ADMIN_CREATION_CODE_RETRIEVED",
                message: "Admin creation code retrieved successfully.",
                data: {
                    code,
                    expiresAt: expiresAt.toISOString(),
                    expiresInSeconds: Math.max(
                        0,
                        Math.ceil(
                            (expiresAt.getTime() - Date.now()) / 1000,
                        ),
                    ),
                },
            });
        } catch (error) {
            next(error);
        }
    },
);

// GET /api/admin/dashboard/near-timeout-rooms
router.get(
    "/dashboard/near-timeout-rooms",
    authMiddleware,
    requireRole("admin"),
    async (_req, res, next) => {
        try {
            const now = new Date();
            const deadline = new Date(
                now.getTime() + NEAR_TIMEOUT_MS,
            );

            const [rooms] = await pool.query<NearTimeoutRoomRow[]>(
                `SELECT id, name, description, starts_at, ends_at, status
                 FROM voting_rooms
                 WHERE status = ?
                   AND ends_at >= ?
                   AND ends_at <= ?
                 ORDER BY ends_at ASC
                 LIMIT 20`,
                [
                    "PUBLISHED",
                    toMySQLDateTime(now),
                    toMySQLDateTime(deadline),
                ],
            );

            res.status(200).json({
                success: true,
                reason: "NEAR_TIMEOUT_ROOMS_RETRIEVED",
                message: "Near-timeout voting rooms retrieved successfully.",
                data: {
                    thresholdHours: 24,
                    rooms,
                },
            });
        } catch (error) {
            next(error);
        }
    },
);

// GET /api/admin/dashboard/recent-activity
router.get(
    "/dashboard/recent-activity",
    authMiddleware,
    requireRole("admin"),
    async (_req, res, next) => {
        try {
            const [[users], [rooms], [candidates]] =
                await Promise.all([
                    pool.query<RecentUserRow[]>(
                        `SELECT id, created_at
                         FROM users
                         ORDER BY created_at DESC
                         LIMIT 10`,
                    ),
                    pool.query<RecentRoomRow[]>(
                        `SELECT id, name, created_at
                         FROM voting_rooms
                         ORDER BY created_at DESC
                         LIMIT 10`,
                    ),
                    pool.query<RecentCandidateRow[]>(
                        `SELECT id, room_id, created_at
                         FROM candidates
                         ORDER BY created_at DESC
                         LIMIT 10`,
                    ),
                ]);

            const activity = [
                ...users.map((user) => ({
                    type: "USER_CREATED",
                    id: Number(user.id),
                    title: "User account created",
                    entityId: Number(user.id),
                    createdAt: user.created_at,
                })),

                ...rooms.map((room) => ({
                    type: "VOTING_ROOM_CREATED",
                    id: Number(room.id),
                    title: `Voting room created: ${room.name}`,
                    entityId: Number(room.id),
                    createdAt: room.created_at,
                })),

                ...candidates.map((candidate) => ({
                    type: "CANDIDATE_CREATED",
                    id: Number(candidate.id),
                    title:
                        `Candidate added to voting room #${candidate.room_id}`,
                    entityId: Number(candidate.id),
                    createdAt: candidate.created_at,
                })),
            ]
                .sort((a, b) => {
                    const timeA = new Date(a.createdAt).getTime();
                    const timeB = new Date(b.createdAt).getTime();

                    return timeB - timeA;
                })
                .slice(0, 10);

            res.status(200).json({
                success: true,
                reason: "RECENT_ACTIVITY_RETRIEVED",
                message: "Recent activity retrieved successfully.",
                data: {
                    activities: activity,
                    source: "record_creation_timestamps",
                },
            });
        } catch (error) {
            next(error);
        }
    },
);

export default router;