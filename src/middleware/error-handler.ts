import type {
    ErrorRequestHandler,
    Request,
    Response
} from "express";

import { AppError } from "../core/errors/AppError";
import { env } from "../config/env";

export const errorHandler: ErrorRequestHandler = (
    error: unknown,
    _req: Request,
    res: Response,
    _next,
) => {

    if (res.headersSent) {
        return;
    }

    if (error instanceof AppError) {
        res.status(error.statusCode).json({
            success: false,
            reason: error.reason,
            message: error.message
        });

        return;
    }

    if (env.NODE_ENV !== "production") {
        console.log(error);
    }

    res.status(500).json({
        success: false,
        reason: "INTERNAL_SERVER_ERROR",
        message: "An unexpected error occurred."
    });
}