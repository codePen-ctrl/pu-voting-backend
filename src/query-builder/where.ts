import type {
    PrimitiveValue,
    Where,
} from "../crud/types.js";

import { quoteIdentifier } from "./identifiers.js";
import { validateQueryColumn } from "./validation.js";

import {
    validateWhere,
} from "../database/schema-validator.js";

export interface WhereQuery {
    sql: string;
    params: PrimitiveValue[];
}

export function buildWhere(
    table: string,
    where: Where,
): WhereQuery {

    validateWhere(
        table,
        where,
    );

    const conditions: string[] = [];
    const params: PrimitiveValue[] = [];

    for (const [column, value] of Object.entries(where)) {
        // Check that the column exists in the schema
        validateQueryColumn(
            table,
            column,
        );

        const quotedColumn =
            quoteIdentifier(column);

        if (
            value === null ||
            typeof value !== "object" ||
            value instanceof Date
        ) {
            if (value === null) {
                conditions.push(
                    `${quotedColumn} IS NULL`,
                );
            } else {
                conditions.push(
                    `${quotedColumn} = ?`,
                );

                params.push(value);
            }

            continue;
        }

        if (value.$gt !== undefined) {
            conditions.push(
                `${quotedColumn} > ?`,
            );

            params.push(value.$gt);
        }

        if (value.$gte !== undefined) {
            conditions.push(
                `${quotedColumn} >= ?`,
            );

            params.push(value.$gte);
        }

        if (value.$lt !== undefined) {
            conditions.push(
                `${quotedColumn} < ?`,
            );

            params.push(value.$lt);
        }

        if (value.$lte !== undefined) {
            conditions.push(
                `${quotedColumn} <= ?`,
            );

            params.push(value.$lte);
        }

        if (value.$ne !== undefined) {
            if (value.$ne === null) {
                conditions.push(
                    `${quotedColumn} IS NOT NULL`,
                );
            } else {
                conditions.push(
                    `${quotedColumn} <> ?`,
                );

                params.push(value.$ne);
            }
        }

        if (value.$like !== undefined) {
            conditions.push(
                `${quotedColumn} LIKE ?`,
            );

            params.push(value.$like);
        }

        if (value.$in !== undefined) {
            if (value.$in.length === 0) {
                conditions.push("1 = 0");
            } else {
                const placeholders =
                    value.$in
                        .map(() => "?")
                        .join(", ");

                conditions.push(
                    `${quotedColumn} IN (${placeholders})`,
                );

                params.push(...value.$in);
            }
        }

        if (value.$isNull !== undefined) {
            conditions.push(
                value.$isNull
                    ? `${quotedColumn} IS NULL`
                    : `${quotedColumn} IS NOT NULL`,
            );
        }
    }

    if (conditions.length === 0) {
        return {
            sql: "",
            params,
        };
    }

    return {
        sql: ` WHERE ${conditions.join(" AND ")}`,
        params,
    };
}