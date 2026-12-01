import {
    schema,
    type TableDefinition,
} from "./schema.js";

export function isTable(
    table: string,
): table is keyof typeof schema {
    return Object.prototype.hasOwnProperty.call(
        schema,
        table,
    );
}

export function getTableSchema(
    table: string,
): TableDefinition {
    if (!isTable(table)) {
        throw new Error(
            `Table does not exist in schema: ${table}`,
        );
    }

    return schema[table];
}

export function isColumn(
    table: string,
    column: string,
): boolean {
    const tableSchema = getTableSchema(table);

    return Object.prototype.hasOwnProperty.call(
        tableSchema,
        column,
    );
}

export function validateTable(
    table: string,
): void {
    if (!isTable(table)) {
        throw new Error(
            `Unknown table: ${table}`,
        );
    }
}

export function validateColumn(
    table: string,
    column: string,
): void {
    validateTable(table);

    if (!isColumn(table, column)) {
        throw new Error(
            `Unknown column '${column}' in table '${table}'.`,
        );
    }
}

export function validateColumns(
    table: string,
    columns: string[],
): void {
    for (const column of columns) {
        validateColumn(table, column);
    }
}