import type { Migration } from "./types.js";

const migration: Migration = {
    name: "003_candidates",

    async up(connection) {
        await connection.execute(`
            CREATE TABLE IF NOT EXISTS candidates (
                id INT NOT NULL AUTO_INCREMENT,
                room_id INT NOT NULL,
                student_user_id INT NOT NULL,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
                    ON UPDATE CURRENT_TIMESTAMP,

                PRIMARY KEY (id),
                UNIQUE KEY uq_candidate_room_student
                    (room_id, student_user_id),
                INDEX idx_candidates_student (student_user_id),

                CONSTRAINT fk_candidates_room
                    FOREIGN KEY (room_id)
                    REFERENCES voting_rooms(id)
                    ON DELETE CASCADE
                    ON UPDATE CASCADE,

                CONSTRAINT fk_candidates_student
                    FOREIGN KEY (student_user_id)
                    REFERENCES users(id)
                    ON DELETE RESTRICT
                    ON UPDATE CASCADE
            ) ENGINE=InnoDB
        `);

        await connection.execute(`
            CREATE TABLE IF NOT EXISTS candidate_positions (
                candidate_id INT NOT NULL,
                position_id INT NOT NULL,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

                PRIMARY KEY (candidate_id, position_id),
                INDEX idx_candidate_positions_position (position_id),

                CONSTRAINT fk_candidate_positions_candidate
                    FOREIGN KEY (candidate_id)
                    REFERENCES candidates(id)
                    ON DELETE CASCADE
                    ON UPDATE CASCADE,

                CONSTRAINT fk_candidate_positions_position
                    FOREIGN KEY (position_id)
                    REFERENCES voting_room_positions(id)
                    ON DELETE CASCADE
                    ON UPDATE CASCADE
            ) ENGINE=InnoDB
        `);
    },

    async down(connection) {
        await connection.execute(
            "DROP TABLE IF EXISTS candidate_positions",
        );

        await connection.execute(
            "DROP TABLE IF EXISTS candidates",
        );
    },
};

export default migration;