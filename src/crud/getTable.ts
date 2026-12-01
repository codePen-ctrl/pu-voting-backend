import type {
    PoolConnection,
    RowDataPacket,
} from "mysql2/promise";

import { pool } from "../database/connection.js";

import { quoteIdentifier } from "../query-builder/identifiers.js";
import { buildWhere } from "../query-builder/where.js";

import {
    validateQueryColumn,
    validateQueryTable,
} from "../query-builder/validation.js";

import type {
    GetTableOptions,
    PrimitiveValue,
} from "./types.js";

export async function getTable<
    T extends RowDataPacket = RowDataPacket,
>(
    options: GetTableOptions & {
        connection?: PoolConnection;
    },
): Promise<T[]> {
    const {
        table,
        columns,
        where,
        orderBy,
        limit,
        offset,
        first,
        connection,
        lock
    } = options;

    // Validate table
    validateQueryTable(table);

    // Validate selected columns
    if (columns) {
        for (const column of columns) {
            validateQueryColumn(
                table,
                column,
            );
        }
    }

    const selectedColumns =
        columns && columns.length > 0
            ? columns
                .map(quoteIdentifier)
                .join(", ")
            : "*";

    let sql = `
        SELECT ${selectedColumns}
        FROM ${quoteIdentifier(table)}
    `;

    const params: PrimitiveValue[] = [];

    // WHERE
    if (where) {
        const result = buildWhere(
            table,
            where,
        );

        sql += result.sql;
        params.push(...result.params);
    }

    // ORDER BY
    if (orderBy) {
        const orderParts: string[] = [];

        if (Array.isArray(orderBy)) {
            for (const item of orderBy) {
                validateQueryColumn(
                    table,
                    item.column,
                );

                orderParts.push(
                    `${quoteIdentifier(item.column)} ${
                        item.direction ?? "ASC"
                    }`,
                );
            }
        } else {
            for (
                const [column, direction]
                of Object.entries(orderBy)
            ) {
                validateQueryColumn(
                    table,
                    column,
                );

                orderParts.push(
                    `${quoteIdentifier(column)} ${direction}`,
                );
            }
        }

        if (orderParts.length > 0) {
            sql += ` ORDER BY ${orderParts.join(", ")}`;
        }
    }

    // LIMIT
    if (first) {
        sql += " LIMIT 1";
    } else if (limit !== undefined) {
        if (
            !Number.isInteger(limit) ||
            limit < 1
        ) {
            throw new Error(
                "limit must be a positive integer.",
            );
        }

        sql += " LIMIT ?";
        params.push(limit);
    }

    // OFFSET
    if (offset !== undefined) {
        if (
            !Number.isInteger(offset) ||
            offset < 0
        ) {
            throw new Error(
                "offset must be a non-negative integer.",
            );
        }

        sql += " OFFSET ?";
        params.push(offset);
    }

    if (lock === "UPDATE") {
        if (!connection) {
            throw new Error(
                'lock: "UPDATE" requires a transaction connection.',
            );
        }

        sql += " FOR UPDATE";
    }

    const [rows] =
        await (
            connection ?? pool
        ).execute<T[]>(
            sql.replace(/\s+/g, " ").trim(),
            params,
        );

    return rows;
}