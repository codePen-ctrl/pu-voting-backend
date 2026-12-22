import { readFileSync } from "node:fs";
import mysql from "mysql2/promise";
import { env } from "../config/env";

if (!env.DB_SSL && !["127.0.0.1", "localhost", "::1"].includes(env.DB_HOST)) {
  throw new Error("DB_SSL=false is only allowed for a local MySQL server.");
}

export const pool = mysql.createPool({
  host: env.DB_HOST,
  port: env.DB_PORT,
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,

  ssl: env.DB_SSL
    ? {
        rejectUnauthorized: true,
        ca: env.DB_SSL_CA_FILE ? readFileSync(env.DB_SSL_CA_FILE) : undefined,
      }
    : undefined,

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
