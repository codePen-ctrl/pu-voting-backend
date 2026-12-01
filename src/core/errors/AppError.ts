export class AppError extends Error {
    public readonly success = false;

    constructor(
        public readonly reason: string,
        message: string,
        public readonly statusCode = 400,
    ) {
        super(message);

        this.name = "AppError",
        Object.setPrototypeOf(this, new.target.prototype);
    }
}