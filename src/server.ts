import app from "./app.js";
import { env } from "./config/env.js";
import { hasUsers } from "./database/check-users.js";
import { pool } from "./database/connection.js";
import { createTables } from "./database/createTables.js";
import { InitializeRows } from "./database/initialize-rows.js";
import { runMigrations } from "./database/migration-runner.js";
import { migrations } from "./database/migrations/index.js";
import { generateTotp } from "./helpers/index.js";

async function startServer(): Promise<void> {
  try {
    await createTables();

    await runMigrations(migrations);

    await InitializeRows();

    if (!(await hasUsers())) {
      console.log(generateTotp());
    }

    const server = app.listen(env.PORT, "0.0.0.0", () => {
      console.log(
        env.NODE_ENV === "development"
          ? `Backend Framework running on port:${env.PORT}`
          : `Backend Framework running at service port:${env.PORT}`,
      );
    });

    const shutdown = (signal: string): void => {
      console.log(`${signal} received. Shutting down...`);

      server.close(() => {
        void pool.end().then(
          () => {
            process.exitCode = 0;
          },
          (error: unknown) => {
            console.error("Failed to close MySQL pool: ", error);
            process.exitCode = 1;
          },
        );
      });
    };

    process.once("SIGINT", () => shutdown("SIGINT"));
    process.once("SIGTERM", () => shutdown("SIGTERM"));
  } catch (error) {
    console.error("Failed to initialize the backend:", error);

    await pool.end().catch(() => undefined);

    process.exitCode = 1;
  }
}

void startServer();
