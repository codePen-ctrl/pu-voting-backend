
import type { Migration } from "./types.js";

const migration: Migration = {
    name: "007_results_publication",

    async up(connection) {
        await connection.execute(`
            ALTER TABLE voting_rooms
            ADD COLUMN results_published TINYINT(1)
                NOT NULL DEFAULT 0
        `);
    },

    async down(connection) {
        await connection.execute(`
            ALTER TABLE voting_rooms
            DROP COLUMN results_published
        `);
    },
};

export default migration;