import { pool } from "./connection.js";

export async function hasUsers(): Promise<boolean> {
  const [rows] = await pool.query("SELECT 1 FROM users LIMIT 1");

  return (rows as unknown[]).length > 0;
}
