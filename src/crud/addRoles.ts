import { pool } from "../database/connection.js";

interface AddRowOptions {
  table: string;
  data: Record<string, unknown>;
}

interface AddRowsOptions {
  table: string;
  data: Record<string, unknown>[];
}

function quoteIdentifier(identifier: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(identifier)) {
    throw new Error(`Invalid SQL identifier: ${identifier}`);
  }

  return `\`${identifier}\``;
}

export async function addRow({
  table,
  data,
}: AddRowOptions): Promise<boolean> {
  const columns = Object.keys(data);

  if (columns.length === 0) {
    throw new Error("At least one column is required.");
  }

  const tableName = quoteIdentifier(table);
  const columnNames = columns.map(quoteIdentifier).join(", ");
  const placeholders = columns.map(() => "?").join(", ");
  const values = columns.map((column) => data[column]);

  const conditions = columns
    .map((column) =>
      data[column] === null
        ? `${quoteIdentifier(column)} IS NULL`
        : `${quoteIdentifier(column)} = ?`,
    )
    .join(" AND ");

  const checkValues = columns
    .filter((column) => data[column] !== null)
    .map((column) => data[column]);

  const [existing] = await pool.execute(
    `SELECT 1 FROM ${tableName} WHERE ${conditions} LIMIT 1`,
    checkValues as (string | number | boolean | Date | Buffer)[],
  );

  if ((existing as unknown[]).length > 0) {
    return false;
  }

  await pool.execute(
    `INSERT INTO ${tableName} (${columnNames}) VALUES (${placeholders})`,
    values as (string | number | boolean | null | Date | Buffer)[],
  );

  return true;
}

export async function addRows({
  table,
  data,
}: AddRowsOptions): Promise<number> {
  let insertedCount = 0;

  for (const row of data) {
    const inserted = await addRow({ table, data: row });

    if (inserted) {
      insertedCount++;
    }
  }

  return insertedCount;
}
