import { pool } from "./connection";
import type { Migration } from "./migrations/types";

const MIGRATION_TABLE = "_migrations";

async function createMigrationTable(): Promise<void> {
    await pool.query(`
        CREATE TABLE IF NOT EXISTS \`${MIGRATION_TABLE}\` (
            id INT NOT NULL AUTO_INCREMENT,
            name VARCHAR(255) NOT NULL,
            executedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

            PRIMARY KEY (id),
            UNIQUE KEY unique_migration_name (name)
        ) ENGINE=InnoDB
    `);
}

async function getExecutedMigrations(): Promise<string[]> {
    
    const [rows] = await pool.query(
        `SELECT name FROM \`${MIGRATION_TABLE}\` ORDER BY id ASC`
    );

    return (rows as Array<{ name : string }>).map(
        (row) => row.name
    );
}

async function recordMigration(
    connection: Awaited<ReturnType<typeof pool.getConnection>>,
    name: string
): Promise<void> {
    
    await connection.execute(
       `INSERT INTO \`${MIGRATION_TABLE}\` (name) VALUES (?)`,
        [name],
    );
}

async function removeMigration(
    connection: Awaited<ReturnType<typeof pool.getConnection>>,
    name: string,
): Promise<void> {
    await connection.execute(
        `DELETE FROM \`${MIGRATION_TABLE}\` WHERE name = ?`,
        [name],
    );
}

export async function runMigrations(
    migrations: Migration[]
): Promise<void> {
    
    await createMigrationTable();

    const executedMigrations = await getExecutedMigrations();

    for (const migration of migrations) {
        if (executedMigrations.includes(migration.name)) {
            continue;
        }

        const connection = await pool.getConnection();

        try {
            await connection.beginTransaction();

            await migration.up(connection);

            await recordMigration(connection, migration.name);

            await connection.commit();

            console.log(`Migration applied: ${migration.name}`);
        } catch (error) {
            await connection.rollback();

            console.error(
                `Migration failed: ${migration.name}`
            );

            throw error;
        } finally {
            connection.release();
        }
    }
}

export async function rollbackLastMigration(
    migrations: Migration[]
): Promise<void> {
    
    await createMigrationTable();

    const executedMigrations = await getExecutedMigrations();

    if (executedMigrations.length === 0) {
        console.log("No migrations to rollback.");
        return;
    }

    const lastMigrationName = executedMigrations[executedMigrations.length - 1];

    if (!lastMigrationName) return;

    const migration = migrations.find(
        (item) => item.name === lastMigrationName
    );

    if (!migration) {
        throw new Error(
            `Migration file not found: ${lastMigrationName}`,
        );
    }

    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        await migration.down(connection);

        await removeMigration(
            connection,
            lastMigrationName
        );

        await connection.commit();

        console.log(
            `Migration rolled back: ${lastMigrationName}`
        );
    } catch (error) {
        await connection.rollback();

        console.log(
            `Migration rollback failed: ${lastMigrationName}`
        );

        throw error;
    } finally {
        connection.release();
    }
}