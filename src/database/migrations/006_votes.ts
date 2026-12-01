
import type { Migration } from "./types.js";

const migration: Migration = {
    name: "006_votes",

    async up(connection) {
        await connection.execute(`
            CREATE TABLE IF NOT EXISTS votes (
                id INT NOT NULL AUTO_INCREMENT,
                room_id INT NOT NULL,
                position_id INT NOT NULL,
                candidate_id INT NOT NULL,
                voter_user_id INT NOT NULL,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

                PRIMARY KEY (id),

                UNIQUE KEY uq_votes_room_position_voter
                    (room_id, position_id, voter_user_id),

                UNIQUE KEY uq_votes_room_candidate_voter
                    (room_id, candidate_id, voter_user_id),

                INDEX idx_votes_candidate_position
                    (candidate_id, position_id),

                CONSTRAINT fk_votes_room
                    FOREIGN KEY (room_id)
                    REFERENCES voting_rooms(id)
                    ON DELETE RESTRICT
                    ON UPDATE CASCADE,

                CONSTRAINT fk_votes_position
                    FOREIGN KEY (position_id)
                    REFERENCES voting_room_positions(id)
                    ON DELETE RESTRICT
                    ON UPDATE CASCADE,

                CONSTRAINT fk_votes_candidate
                    FOREIGN KEY (candidate_id)
                    REFERENCES candidates(id)
                    ON DELETE RESTRICT
                    ON UPDATE CASCADE,

                CONSTRAINT fk_votes_voter
                    FOREIGN KEY (voter_user_id)
                    REFERENCES users(id)
                    ON DELETE RESTRICT
                    ON UPDATE CASCADE
            ) ENGINE=InnoDB
        `);
    },

    async down(connection) {
        await connection.execute(
            "DROP TABLE IF EXISTS votes",
        );
    },
};

export default migration;
