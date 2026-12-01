import type { Migration } from "./types.js";

const migration: Migration = {
    name: "001_initial",

    async up(_connection) {
        // Initial migration.
        //
        // Tables are currently created from schema.ts
        // by createTables.ts.
        //
        // Future database changes should be added
        // as new migrations.
    },

    async down(_connection) {
        // Nothing to rollback for the initial baseline.
    },
};

export default migration;