import { pool } from "./connection.js";

import {
    schema,
    type ColumnDefinition,
    type SchemaDefinition,
    type MySQLDataType,
} from "./schema.js";

const identifierPattern =
    /^[A-Za-z_][A-Za-z0-9_]*$/;

function quoteIdentifier(
    identifier: string,
): string {
    if (typeof identifier !== "string") {
        throw new Error(
            `SQL identifier must be a string. Received: ${typeof identifier}`,
        );
    }

    const trimmed =
        identifier.trim();

    if (trimmed.length === 0) {
        throw new Error(
            "SQL identifier cannot be empty.",
        );
    }

    if (!identifierPattern.test(trimmed)) {
        throw new Error(
            `Invalid SQL identifier: ${trimmed}`,
        );
    }

    return `\`${trimmed}\``;
}

function buildColumnType(
    column: ColumnDefinition,
): string {
    const type =
        column.type satisfies MySQLDataType;

    switch (type) {
        case "VARCHAR":
        case "CHAR": {
            const length =
                column.length;

            if (
                length === undefined ||
                !Number.isInteger(length) ||
                length < 1 ||
                length > 65535
            ) {
                throw new Error(
                    `Invalid length for ${type}`,
                );
            }

            return `${type}(${length})`;
        }

        case "DECIMAL": {
            const precision =
                column.precision ?? 10;

            const scale =
                column.scale ?? 0;

            if (
                !Number.isInteger(precision) ||
                !Number.isInteger(scale) ||
                precision < 1 ||
                precision > 65 ||
                scale < 0 ||
                scale > 30 ||
                scale > precision
            ) {
                throw new Error(
                    "Invalid DECIMAL precision or scale",
                );
            }

            return `DECIMAL(${precision}, ${scale})`;
        }

        default:
            return type;
    }
}

function buildDefault(
    column: ColumnDefinition,
): string {
    if (
        column.defaultExpression !== undefined
    ) {
        if (
            column.defaultExpression !==
            "CURRENT_TIMESTAMP"
        ) {
            throw new Error(
                "Unsupported default expression",
            );
        }

        if (
            column.type !== "TIMESTAMP" &&
            column.type !== "DATETIME"
        ) {
            throw new Error(
                "CURRENT_TIMESTAMP default requires TIMESTAMP or DATETIME.",
            );
        }

        return "DEFAULT CURRENT_TIMESTAMP";
    }

    if (column.default === undefined) {
        return "";
    }

    if (column.default === null) {
        if (column.nullable === false) {
            throw new Error(
                "A NOT NULL column cannot default to NULL",
            );
        }

        return "DEFAULT NULL";
    }

    if (
        typeof column.default === "boolean"
    ) {
        if (column.type !== "BOOLEAN") {
            throw new Error(
                `Boolean default is only allowed for BOOLEAN columns.`,
            );
        }

        return `DEFAULT ${
            column.default ? 1 : 0
        }`;
    }

    if (
        typeof column.default === "number"
    ) {
        if (
            !Number.isFinite(
                column.default,
            )
        ) {
            throw new Error(
                "Invalid numeric default",
            );
        }

        return `DEFAULT ${column.default}`;
    }

    const escaped =
        column.default.replace(
            /'/g,
            "''",
        );

    return `DEFAULT '${escaped}'`;
}

function buildColumn(
    name: string,
    column: ColumnDefinition,
): string {
    const parts: string[] = [
        quoteIdentifier(name),
        buildColumnType(column),
        (
            column.primaryKey ||
            column.nullable === false
        )
            ? "NOT NULL"
            : "NULL",
    ];

    if (column.autoIncrement) {
        if (
            column.type !== "INT" &&
            column.type !== "BIGINT"
        ) {
            throw new Error(
                `AUTO_INCREMENT requires INT or BIGINT: ${name}`,
            );
        }

        if (!column.primaryKey) {
            throw new Error(
                `AUTO_INCREMENT column must be a primary key: ${name}`,
            );
        }

        if (column.default !== undefined) {
            throw new Error(
                `AUTO_INCREMENT column cannot have a default value: ${name}`,
            );
        }

        if (
            column.defaultExpression !== undefined
        ) {
            throw new Error(
                `AUTO_INCREMENT column cannot have a default expression: ${name}`,
            );
        }

        if (
            column.onUpdateExpression !== undefined
        ) {
            throw new Error(
                `AUTO_INCREMENT column cannot have an ON UPDATE expression: ${name}`,
            );
        }

        parts.push(
            "AUTO_INCREMENT",
        );
    }

    if (column.unique) {
        parts.push("UNIQUE");
    }

    if (!column.autoIncrement) {
        const defaultSql =
            buildDefault(column);

        if (defaultSql) {
            parts.push(defaultSql);
        }
    }

    if (
        column.onUpdateExpression !==
        undefined
    ) {
        if (
            column.onUpdateExpression !==
            "CURRENT_TIMESTAMP"
        ) {
            throw new Error(
                "Unsupported ON UPDATE expression",
            );
        }

        if (
            column.type !== "TIMESTAMP" &&
            column.type !== "DATETIME"
        ) {
            throw new Error(
                "CURRENT_TIMESTAMP ON UPDATE requires TIMESTAMP or DATETIME.",
            );
        }

        parts.push(
            "ON UPDATE CURRENT_TIMESTAMP",
        );
    }

    return parts.join(" ");
}

function buildCreateTableSQL(
    tableName: string,
    columns: Record<
        string,
        ColumnDefinition
    >,
    definitions: SchemaDefinition,
): string {
    const parts: string[] = [];

    const primaryKeys =
        Object.entries(columns)
            .filter(
                ([, column]) =>
                    column.primaryKey,
            )
            .map(
                ([name]) =>
                    quoteIdentifier(name),
            );

    if (primaryKeys.length > 0) {
        parts.push(
            `PRIMARY KEY (${primaryKeys.join(", ")})`,
        );
    }

    for (
        const [columnName, column]
        of Object.entries(columns)
    ) {
        parts.push(
            buildColumn(
                columnName,
                column,
            ),
        );

        if (column.references) {
            const targetTable =
                definitions[
                    column.references.table
                ];

            if (!targetTable) {
                throw new Error(
                    `Foreign key target table does not exist in schema: ${column.references.table}`,
                );
            }

            const targetColumn =
                targetTable[
                    column.references.column
                ];

            if (
                !targetColumn ||
                (
                    !targetColumn.primaryKey &&
                    !targetColumn.unique
                )
            ) {
                throw new Error(
                    `Foreign key target must exist and be primary or unique: ` +
                    `${column.references.table}.${column.references.column}`,
                );
            }

            if (
                column.nullable === false &&
                (
                    column.references.onDelete ===
                        "SET NULL" ||
                    column.references.onUpdate ===
                        "SET NULL"
                )
            ) {
                throw new Error(
                    `SET NULL requires a nullable column: ${columnName}`,
                );
            }

            const onDelete =
                column.references.onDelete ??
                "RESTRICT";

            const onUpdate =
                column.references.onUpdate ??
                "RESTRICT";

            parts.push(
                `CONSTRAINT ${quoteIdentifier(
                    `fk_${tableName}_${columnName}`,
                )} FOREIGN KEY (${quoteIdentifier(
                    columnName,
                )}) ` +
                `REFERENCES ${quoteIdentifier(
                    column.references.table,
                )} ` +
                `(${quoteIdentifier(
                    column.references.column,
                )}) ` +
                `ON DELETE ${onDelete} ` +
                `ON UPDATE ${onUpdate}`,
            );
        }

        if (column.index) {
            parts.push(
                `INDEX ${quoteIdentifier(
                    `idx_${tableName}_${columnName}`,
                )} (${quoteIdentifier(
                    columnName,
                )})`,
            );
        }
    }

    return (
        `CREATE TABLE IF NOT EXISTS ` +
        `${quoteIdentifier(tableName)} ` +
        `(${parts.join(", ")}) ` +
        `ENGINE=InnoDB`
    );
}

export async function createTables(): Promise<void> {
    const definitions:
        SchemaDefinition = schema;

    for (
        const [tableName, columns]
        of Object.entries(definitions)
    ) {
        const sql =
            buildCreateTableSQL(
                tableName,
                columns,
                definitions,
            );

        await pool.query(sql);

        console.log(
            `=> Table ready: ${tableName}`,
        );
    }
}