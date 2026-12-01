import {
    validateColumn,
    validateTable,
} from "../database/schema-utils.js";

export function validateQueryTable(
    table: string,
): void {
    validateTable(table);
}

export function validateQueryColumn(
    table: string,
    column: string,
): void {
    validateColumn(table, column);
}