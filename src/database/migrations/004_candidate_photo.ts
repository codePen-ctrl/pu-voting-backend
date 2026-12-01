import type { Migration } from "./types.js";

const migration: Migration = {
    name: "004_candidate_photo",

    async up(connection) {
        await connection.execute(`
            ALTER TABLE candidates
            ADD COLUMN photo_path VARCHAR(500) NULL
        `);
    },

    async down(connection) {
        await connection.execute(`
            ALTER TABLE candidates
            DROP COLUMN photo_path
        `);
    },
};

export default migration;