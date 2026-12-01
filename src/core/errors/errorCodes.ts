export const ErrorCode = {
    VALIDATION_ERROR: "VALIDATION_ERROR",

    NOT_FOUND: "NOT_FOUND",

    DUPLICATE: "DUPLICATE",

    UNAUTHORIZED: "UNAUTHORIZED",

    FORBIDDEN: "FORBIDDEN",

    BAD_REQUEST: "BAD_REQUEST",

    DATABASE_ERROR: "DATABASE_ERROR",

    INTERNAL_ERROR: "INTERNAL_ERROR",
} as const;

export type ErrorCode =
    (typeof ErrorCode)[keyof typeof ErrorCode];