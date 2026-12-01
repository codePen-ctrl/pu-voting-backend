import type { ErrorCode } from "../errors/errorCodes";

export interface SuccessResult<T> {
    success: true;
    data: T;
}

export interface FailureResult {
    success: false;
    reason: ErrorCode;
    message: string;
}

export type Result<T> =
    | SuccessResult<T>
    | FailureResult;

export function success<T>(
    data: T
): SuccessResult<T> {
    return {
        success: true,
        data
    };
}

export function failure(
    reason: ErrorCode,
    message: string
): FailureResult {
    return {
        success: false,
        reason,
        message
    };
}