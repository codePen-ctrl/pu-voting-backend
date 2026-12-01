import type { Migration } from "./types.js";

const migration: Migration = {
    name: "002_voting_rooms",

    async up(connection) {
        await connection.execute(`
            CREATE TABLE IF NOT EXISTS voting_rooms (
                id INT NOT NULL AUTO_INCREMENT,
                name VARCHAR(200) NOT NULL,
                description TEXT NULL,
                starts_at DATETIME NULL,
                ends_at DATETIME NULL,
                status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
                created_by INT NOT NULL,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
                    ON UPDATE CURRENT_TIMESTAMP,

                PRIMARY KEY (id),
                INDEX idx_voting_rooms_status (status),
                INDEX idx_voting_rooms_created_by (created_by),

                CONSTRAINT fk_voting_rooms_created_by
                    FOREIGN KEY (created_by)
                    REFERENCES users(id)
                    ON DELETE RESTRICT
                    ON UPDATE CASCADE
            ) ENGINE=InnoDB
        `);

        await connection.execute(`
            CREATE TABLE IF NOT EXISTS voting_room_departments (
                room_id INT NOT NULL,
                department_id INT NOT NULL,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

                PRIMARY KEY (room_id, department_id),
                INDEX idx_voting_room_departments_department
                    (department_id),

                CONSTRAINT fk_vrd_room
                    FOREIGN KEY (room_id)
                    REFERENCES voting_rooms(id)
                    ON DELETE CASCADE
                    ON UPDATE CASCADE,

                CONSTRAINT fk_vrd_department
                    FOREIGN KEY (department_id)
                    REFERENCES departments(id)
                    ON DELETE RESTRICT
                    ON UPDATE CASCADE
            ) ENGINE=InnoDB
        `);

        await connection.execute(`
            CREATE TABLE IF NOT EXISTS voting_room_academic_years (
                room_id INT NOT NULL,
                academic_year_id INT NOT NULL,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

                PRIMARY KEY (room_id, academic_year_id),
                INDEX idx_vray_academic_year (academic_year_id),

                CONSTRAINT fk_vray_room
                    FOREIGN KEY (room_id)
                    REFERENCES voting_rooms(id)
                    ON DELETE CASCADE
                    ON UPDATE CASCADE,

                CONSTRAINT fk_vray_academic_year
                    FOREIGN KEY (academic_year_id)
                    REFERENCES academic_years(id)
                    ON DELETE RESTRICT
                    ON UPDATE CASCADE
            ) ENGINE=InnoDB
        `);

        await connection.execute(`
            CREATE TABLE IF NOT EXISTS voting_room_sections (
                room_id INT NOT NULL,
                section_id INT NOT NULL,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

                PRIMARY KEY (room_id, section_id),
                INDEX idx_vrs_section (section_id),

                CONSTRAINT fk_vrs_room
                    FOREIGN KEY (room_id)
                    REFERENCES voting_rooms(id)
                    ON DELETE CASCADE
                    ON UPDATE CASCADE,

                CONSTRAINT fk_vrs_section
                    FOREIGN KEY (section_id)
                    REFERENCES sections(id)
                    ON DELETE RESTRICT
                    ON UPDATE CASCADE
            ) ENGINE=InnoDB
        `);

        await connection.execute(`
            CREATE TABLE IF NOT EXISTS voting_room_positions (
                id INT NOT NULL AUTO_INCREMENT,
                room_id INT NOT NULL,
                name VARCHAR(100) NOT NULL,
                sort_order INT NOT NULL DEFAULT 0,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

                PRIMARY KEY (id),
                UNIQUE KEY uq_voting_room_position_name (room_id, name),
                INDEX idx_voting_room_positions_room (room_id),

                CONSTRAINT fk_voting_room_positions_room
                    FOREIGN KEY (room_id)
                    REFERENCES voting_rooms(id)
                    ON DELETE CASCADE
                    ON UPDATE CASCADE
            ) ENGINE=InnoDB
        `);
    },

    async down(connection) {
        await connection.execute(
            "DROP TABLE IF EXISTS voting_room_positions",
        );
        await connection.execute(
            "DROP TABLE IF EXISTS voting_room_sections",
        );
        await connection.execute(
            "DROP TABLE IF EXISTS voting_room_academic_years",
        );
        await connection.execute(
            "DROP TABLE IF EXISTS voting_room_departments",
        );
        await connection.execute(
            "DROP TABLE IF EXISTS voting_rooms",
        );
    },
};

export default migration;