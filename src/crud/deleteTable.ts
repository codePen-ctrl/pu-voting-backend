import type {
    PoolConnection,
    ResultSetHeader,
} from "mysql2/promise";

import { pool } from "../database/connection.js";

import { quoteIdentifier } from "../query-builder/identifiers.js";
import { buildWhere } from "../query-builder/where.js";

import {
    validateQueryTable,
} from "../query-builder/validation.js";

import type { Where } from "./types.js";

export interface DeleteTableOptions {
    table: string;
    where: Where;
    connection?: PoolConnection;
}

export interface DeleteTableResult {
    affectedRows: number;
}

export async function deleteTable(
    options: DeleteTableOptions,
): Promise<DeleteTableResult> {
    const {
        table,
        where,
        connection,
    } = options;

    // Validate table
    validateQueryTable(table);

    // Build and validate WHERE
    const whereResult = buildWhere(
        table,
        where,
    );

    if (!whereResult.sql) {
        throw new Error(
            "DELETE requires at least one valid WHERE condition.",
        );
    }

    const sql = `
        DELETE FROM ${quoteIdentifier(table)}
        ${whereResult.sql}
    `
        .replace(/\s+/g, " ")
        .trim();

    const [result] =
        await (
            connection ?? pool
        ).execute<ResultSetHeader>(
            sql,
            whereResult.params,
        );

    return {
        affectedRows: result.affectedRows,
    };
}