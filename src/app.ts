import express from "express";
import cors from "cors";
import helmet from "helmet";

import { env } from "./config/env.js";
import routes from "./routes/index.js";
import { errorHandler } from "./middleware/error-handler.js";
import cookieParser from "cookie-parser";

const app = express();

app.disable("x-powered-by");

app.set("trust proxy", 1);

app.use(helmet());

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || env.CORS_ORIGIN.includes(origin)) {
        callback(null, true);
        return;
      }

      callback(new Error(`CORS blocked origin: ${origin}`));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  }),
);

app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

app.use("/api", (_req, res, next) => {
  // Authentication and election responses must never be shared-cacheable.
  res.setHeader("Cache-Control", "no-store");
  next();
});

app.use("/api", routes);

app.use((_req, res) => {
  res.status(404).json({
    success: false,
    reason: "ROUTE_NOT_FOUND",
    message: "The requested API route does not exist.",
  });
});

app.use(errorHandler);

export default app;
