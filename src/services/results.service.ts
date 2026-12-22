
import type { RowDataPacket } from "mysql2/promise";
import { pool } from "../database/connection.js";
import { getCandidatePhotoUrl } from "./candidate-photo-storage.js";
import { effectiveRoomStatusSql } from "./voting-room-status.js";

interface RoomRow extends RowDataPacket {
    id: number;
    name: string;
    description: string | null;
    starts_at: Date | string | null;
    ends_at: Date | string | null;
    status: string;
    results_published: number;
    created_at: Date | string;
}

interface CandidateResultRow extends RowDataPacket {
    position_id: number;
    position_name: string;
    sort_order: number;
    candidate_id: number | null;
    student_user_id: number | null;
    student_name: string | null;
    mub_id: string | null;
    photo_path: string | null;
    vote_count: number | string;
}

export async function getRoomResults(roomId: number) {
    const [rooms] = await pool.query<RoomRow[]>(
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
         WHERE id = ?
         LIMIT 1`,
        [roomId],
    );

    const room = rooms[0];

    if (!room) {
        return null;
    }

    const [rows] = await pool.query<CandidateResultRow[]>(
        `SELECT
            p.id AS position_id,
            p.name AS position_name,
            p.sort_order,
            c.id AS candidate_id,
            c.student_user_id,
            sp.name AS student_name,
            sp.mub_id,
            c.photo_path,
            COUNT(v.id) AS vote_count
         FROM voting_room_positions p
         LEFT JOIN candidate_positions cp
            ON cp.position_id = p.id
         LEFT JOIN candidates c
            ON c.id = cp.candidate_id
           AND c.room_id = p.room_id
         LEFT JOIN student_profiles sp
            ON sp.user_id = c.student_user_id
         LEFT JOIN votes v
            ON v.room_id = p.room_id
           AND v.position_id = p.id
           AND v.candidate_id = c.id
         WHERE p.room_id = ?
         GROUP BY
            p.id,
            p.name,
            p.sort_order,
            c.id,
            c.student_user_id,
            sp.name,
            sp.mub_id,
            c.photo_path
         ORDER BY
            p.sort_order,
            p.id,
            sp.name,
            c.id`,
        [roomId],
    );

    const positionMap = new Map<
        number,
        {
            id: number;
            name: string;
            sort_order: number;
            total_votes: number;
            candidates: Array<{
                id: number;
                student_user_id: number;
                student_name: string;
                mub_id: string;
                photo_url: string | null;
                vote_count: number;
                percentage: number;
                is_winner: boolean;
            }>;
            winners: Array<{
                id: number;
                student_user_id: number;
                student_name: string;
                mub_id: string;
                photo_url: string | null;
                vote_count: number;
                percentage: number;
            }>;
        }
    >();

    for (const row of rows) {
        const positionId = Number(row.position_id);

        let position = positionMap.get(positionId);

        if (!position) {
            position = {
                id: positionId,
                name: row.position_name,
                sort_order: Number(row.sort_order),
                total_votes: 0,
                candidates: [],
                winners: [],
            };

            positionMap.set(positionId, position);
        }

        // A position without candidates still appears in the results.
        if (row.candidate_id === null) {
            continue;
        }

        const candidate = {
            id: Number(row.candidate_id),
            student_user_id: Number(row.student_user_id),
            student_name: row.student_name ?? "",
            mub_id: row.mub_id ?? "",
            photo_url: getCandidatePhotoUrl(row.photo_path),
            vote_count: Number(row.vote_count),
            percentage: 0,
            is_winner: false,
        };

        position.candidates.push(candidate);
        position.total_votes += candidate.vote_count;
    }

    for (const position of positionMap.values()) {
        for (const candidate of position.candidates) {
            candidate.percentage =
                position.total_votes > 0
                    ? Number(
                        (
                            candidate.vote_count /
                            position.total_votes *
                            100
                        ).toFixed(2),
                    )
                    : 0;
        }

        const highestVoteCount = Math.max(
            0,
            ...position.candidates.map(
                (candidate) => candidate.vote_count,
            ),
        );

        if (highestVoteCount > 0) {
            position.winners = position.candidates
                .filter(
                    (candidate) =>
                        candidate.vote_count === highestVoteCount,
                )
                .map((candidate) => ({
                    id: candidate.id,
                    student_user_id: candidate.student_user_id,
                    student_name: candidate.student_name,
                    mub_id: candidate.mub_id,
                    photo_url: candidate.photo_url,
                    vote_count: candidate.vote_count,
                    percentage: candidate.percentage,
                }));

            for (const candidate of position.candidates) {
                candidate.is_winner =
                    candidate.vote_count === highestVoteCount;
            }
        }
    }

    const positions = [...positionMap.values()];

    return {
        room: {
            ...room,
            id: Number(room.id),
            results_published:
                Boolean(Number(room.results_published)),
        },
        total_votes: positions.reduce(
            (total, position) => total + position.total_votes,
            0,
        ),
        positions,
    };
}