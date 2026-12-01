import type {
    PoolConnection,
    ResultSetHeader,
} from "mysql2/promise";

import { pool } from "../database/connection.js";

import { quoteIdentifier } from "../query-builder/identifiers.js";

import {
    validateQueryColumn,
    validateQueryTable,
} from "../query-builder/validation.js";

import {
    validateInsertData,
} from "../database/schema-validator.js";

import type { PrimitiveValue } from "./types.js";

export interface SetTableOptions {
    table: string;
    data: Record<string, PrimitiveValue>;
    connection?: PoolConnection;
}

export interface SetTableResult {
    insertId: number;
    affectedRows: number;
}

export async function setTable(
    options: SetTableOptions,
): Promise<SetTableResult> {
    const {
        table,
        data,
        connection,
    } = options;

    validateQueryTable(table);

    validateInsertData(
        table,
        data,
    );

    const entries = Object.entries(data);

    if (entries.length === 0) {
        throw new Error(
            "Cannot insert an empty data object.",
        );
    }

    const columns = entries.map(
        ([column]) => {
            validateQueryColumn(
                table,
                column,
            );

            return quoteIdentifier(column);
        },
    );

    const placeholders = entries
        .map(() => "?")
        .join(", ");

    const values = entries.map(
        ([, value]) => value,
    );

    const sql = `
        INSERT INTO ${quoteIdentifier(table)}
        (${columns.join(", ")})
        VALUES (${placeholders})
    `
        .replace(/\s+/g, " ")
        .trim();

    const [result] =
        await (
            connection ?? pool
        ).execute<ResultSetHeader>(
            sql,
            values,
        );

    return {
        insertId: result.insertId,
        affectedRows: result.affectedRows,
    };
}