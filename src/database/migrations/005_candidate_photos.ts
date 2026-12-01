
import type { Migration } from "./types.js";

const migration: Migration = {
    name: "005_candidate_photos",

    async up(connection) {
        await connection.execute(`
            CREATE TABLE IF NOT EXISTS candidate_photos (
                id INT NOT NULL AUTO_INCREMENT,
                candidate_id INT NOT NULL,
                storage_path VARCHAR(500) NOT NULL,
                sort_order INT NOT NULL DEFAULT 0,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

                PRIMARY KEY (id),

                INDEX idx_candidate_photos_candidate_sort
                    (candidate_id, sort_order, id),

                CONSTRAINT fk_candidate_photos_candidate
                    FOREIGN KEY (candidate_id)
                    REFERENCES candidates(id)
                    ON DELETE CASCADE
                    ON UPDATE CASCADE
            ) ENGINE=InnoDB
        `);

        // Preserve existing single-photo records.
        // The same path is reused; the image is not uploaded again.
        await connection.execute(`
            INSERT INTO candidate_photos (
                candidate_id,
                storage_path,
                sort_order
            )
            SELECT
                c.id,
                c.photo_path,
                0
            FROM candidates AS c
            WHERE c.photo_path IS NOT NULL
                AND TRIM(c.photo_path) <> ''
                AND NOT EXISTS (
                    SELECT 1
                    FROM candidate_photos AS cp
                    WHERE cp.candidate_id = c.id
                        AND cp.storage_path = c.photo_path
                )
        `);
    },

    async down(connection) {
        await connection.execute(`
            DROP TABLE IF EXISTS candidate_photos
        `);
    },
};

export default migration;