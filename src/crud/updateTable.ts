import type {
    PoolConnection,
    ResultSetHeader,
} from "mysql2/promise";

import { pool } from "../database/connection.js";

import { quoteIdentifier } from "../query-builder/identifiers.js";
import { buildWhere } from "../query-builder/where.js";

import {
    validateQueryColumn,
    validateQueryTable,
} from "../query-builder/validation.js";

import {
    validateUpdateData,
} from "../database/schema-validator.js";

import type {
    PrimitiveValue,
    Where,
} from "./types.js";

export interface UpdateTableOptions {
    table: string;
    data: Record<string, PrimitiveValue>;
    where: Where;
    connection?: PoolConnection;
}

export interface UpdateTableResult {
    affectedRows: number;
    changedRows: number;
}

export async function updateTable(
    options: UpdateTableOptions,
): Promise<UpdateTableResult> {
    const {
        table,
        data,
        where,
        connection,
    } = options;

    validateQueryTable(table);

    validateUpdateData(
        table,
        data,
    );

    const entries = Object.entries(data);

    if (entries.length === 0) {
        throw new Error(
            "Cannot update with an empty data object.",
        );
    }

    const setParts: string[] = [];
    const values: PrimitiveValue[] = [];

    // Validate and build SET columns
    for (const [column, value] of entries) {
        validateQueryColumn(
            table,
            column,
        );

        setParts.push(
            `${quoteIdentifier(column)} = ?`,
        );

        values.push(value);
    }

    // Build and validate WHERE
    const whereResult = buildWhere(
        table,
        where,
    );

    if (!whereResult.sql) {
        throw new Error(
            "UPDATE requires at least one valid WHERE condition.",
        );
    }

    const sql = `
        UPDATE ${quoteIdentifier(table)}
        SET ${setParts.join(", ")}
        ${whereResult.sql}
    `
        .replace(/\s+/g, " ")
        .trim();

    values.push(
        ...whereResult.params,
    );

    const [result] =
        await (
            connection ?? pool
        ).execute<ResultSetHeader>(
            sql,
            values,
        );

    return {
        affectedRows: result.affectedRows,
        changedRows: result.changedRows,
    };
}