import mysql from "mysql2/promise";
import { env } from "../config/env";

export const pool = mysql.createPool({
  host: env.DB_HOST,
  port: env.DB_PORT,
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,

  waitForConnections: true,
  connectionLimit: 10,
  maxIdle: 5,
  idleTimeout: 90_000,
  queueLimit: 0,

  charset: "utf8mb4",
  timezone: "Z",
  enableKeepAlive: true,
});

export async function checkDatabaseConnection(): Promise<void> {
  const connection = await pool.getConnection();

  try {
    await connection.query("SELECT 1");
    console.log("MySQL connected successfully");
  } finally {
    connection.release();
  }
}
