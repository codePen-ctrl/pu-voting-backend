import {
    getTableSchema,
    validateTable,
} from "./schema-utils.js";

import type {
    ColumnDefinition,
    MySQLDataType,
} from "./schema.js";

import type {
    PrimitiveValue,
    Where,
    WhereValue,
} from "../crud/types.js";

function isValidNumber(
    value: PrimitiveValue,
): value is number {
    return (
        typeof value === "number" &&
        Number.isFinite(value)
    );
}

function validateType(
    column: string,
    definition: ColumnDefinition,
    value: PrimitiveValue,
): void {
    if (value === null) {
        return;
    }

    const type: MySQLDataType =
        definition.type;

    switch (type) {
        case "INT":
        case "BIGINT":
        case "SMALLINT":
        case "TINYINT":
        case "FLOAT":
        case "DOUBLE":
        case "DECIMAL":
            if (!isValidNumber(value)) {
                throw new Error(
                    `Column '${column}' requires a number.`,
                );
            }
            break;

        case "BOOLEAN":
            if (
                typeof value !== "boolean" &&
                !isValidNumber(value)
            ) {
                throw new Error(
                    `Column '${column}' requires a boolean or number.`,
                );
            }
            break;

        case "VARCHAR":
        case "CHAR":
            if (typeof value !== "string") {
                throw new Error(
                    `Column '${column}' requires a string.`,
                );
            }

            if (
                definition.length !== undefined &&
                value.length > definition.length
            ) {
                throw new Error(
                    `Column '${column}' exceeds maximum length of ${definition.length}.`,
                );
            }
            break;

        case "TEXT":
        case "MEDIUMTEXT":
        case "LONGTEXT":
        case "DATE":
        case "DATETIME":
        case "TIMESTAMP":
        case "TIME":
            if (
                typeof value !== "string" &&
                !(value instanceof Date)
            ) {
                throw new Error(
                    `Column '${column}' requires a string or Date.`,
                );
            }
            break;

        case "JSON":
            if (typeof value !== "string") {
                throw new Error(
                    `Column '${column}' requires a JSON string.`,
                );
            }

            try {
                JSON.parse(value);
            } catch {
                throw new Error(
                    `Column '${column}' contains invalid JSON.`,
                );
            }
            break;

        default:
            throw new Error(
                `Unsupported MySQL type: ${type}`,
            );
    }
}

export function validateInsertData(
    table: string,
    data: Record<string, PrimitiveValue>,
): void {
    validateTable(table);

    const tableSchema =
        getTableSchema(table);

    for (
        const [column, value]
        of Object.entries(data)
    ) {
        const definition =
            tableSchema[column];

        if (!definition) {
            throw new Error(
                `Unknown column '${column}' in table '${table}'.`,
            );
        }

        if (
            value === null &&
            definition.nullable === false
        ) {
            throw new Error(
                `Column '${column}' cannot be NULL.`,
            );
        }

        validateType(
            column,
            definition,
            value,
        );
    }

    for (
        const [column, definition]
        of Object.entries(tableSchema)
    ) {
        if (data[column] !== undefined) {
            continue;
        }

        if (
            definition.primaryKey &&
            definition.autoIncrement
        ) {
            continue;
        }

        if (
            definition.default !== undefined ||
            definition.defaultExpression !== undefined
        ) {
            continue;
        }

        if (definition.nullable === false) {
            throw new Error(
                `Required column '${column}' is missing.`,
            );
        }
    }
}

export function validateUpdateData(
    table: string,
    data: Record<string, PrimitiveValue>,
): void {
    validateTable(table);

    const tableSchema =
        getTableSchema(table);

    const entries =
        Object.entries(data);

    if (entries.length === 0) {
        throw new Error(
            "Cannot update with an empty data object.",
        );
    }

    for (
        const [column, value]
        of entries
    ) {
        const definition =
            tableSchema[column];

        if (!definition) {
            throw new Error(
                `Unknown column '${column}' in table '${table}'.`,
            );
        }

        if (
            value === null &&
            definition.nullable === false
        ) {
            throw new Error(
                `Column '${column}' cannot be NULL.`,
            );
        }

        if (
            definition.primaryKey &&
            definition.autoIncrement
        ) {
            throw new Error(
                `Auto-increment column '${column}' cannot be updated.`,
            );
        }

        validateType(
            column,
            definition,
            value,
        );
    }
}

function validateWhereValue(
    column: string,
    definition: ColumnDefinition,
    value: WhereValue,
): void {
    if (
        value === null ||
        typeof value !== "object" ||
        value instanceof Date
    ) {
        if (value !== null) {
            validateType(
                column,
                definition,
                value,
            );
        }

        return;
    }

    if (value.$gt !== undefined) {
        validateType(
            column,
            definition,
            value.$gt,
        );
    }

    if (value.$gte !== undefined) {
        validateType(
            column,
            definition,
            value.$gte,
        );
    }

    if (value.$lt !== undefined) {
        validateType(
            column,
            definition,
            value.$lt,
        );
    }

    if (value.$lte !== undefined) {
        validateType(
            column,
            definition,
            value.$lte,
        );
    }

    if (value.$ne !== undefined) {
        validateType(
            column,
            definition,
            value.$ne,
        );
    }

    if (value.$like !== undefined) {
        if (
            definition.type !== "VARCHAR" &&
            definition.type !== "CHAR" &&
            definition.type !== "TEXT" &&
            definition.type !== "MEDIUMTEXT" &&
            definition.type !== "LONGTEXT"
        ) {
            throw new Error(
                `Operator $like cannot be used with column '${column}'.`,
            );
        }
    }

    if (value.$in !== undefined) {
        for (const item of value.$in) {
            validateType(
                column,
                definition,
                item,
            );
        }
    }

    if (value.$isNull !== undefined) {
        if (
            typeof value.$isNull !== "boolean"
        ) {
            throw new Error(
                `Operator $isNull for column '${column}' must be boolean.`,
            );
        }
    }
}

export function validateWhere(
    table: string,
    where: Where,
): void {
    validateTable(table);

    const tableSchema =
        getTableSchema(table);

    for (
        const [column, value]
        of Object.entries(where)
    ) {
        const definition =
            tableSchema[column];

        if (!definition) {
            throw new Error(
                `Unknown column '${column}' in table '${table}'.`,
            );
        }

        validateWhereValue(
            column,
            definition,
            value,
        );
    }
}