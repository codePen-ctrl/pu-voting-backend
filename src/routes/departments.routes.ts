
import { Router, type Request, type Response, type NextFunction } from "express";

import { tools } from "../tools/index.js";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { requireRole } from "../middleware/requireRole.js";
import { AppError } from "../core/errors/AppError.js";
import { schema } from "../database/schema.js";

const router = Router();

router.use(authMiddleware);
router.use(requireRole("admin"));

interface DepartmentBody {
    code?: unknown;
    name?: unknown;
}

function parseId(
    value: string | string[] | undefined,
): number {
    if (typeof value !== "string" || !value.trim()) {
        throw new AppError(
            "VALIDATION_ERROR",
            "Department ID must be a positive integer.",
            400,
        );
    }

    const id = Number(value);

    if (!Number.isSafeInteger(id) || id < 1) {
        throw new AppError(
            "VALIDATION_ERROR",
            "Department ID must be a positive integer.",
            400,
        );
    }

    return id;
}

function validateDepartmentBody(
    body: DepartmentBody,
    partial = false,
): { code?: string; name?: string } {
    const result: { code?: string; name?: string } = {};

    if (!partial || body.code !== undefined) {
        if (typeof body.code !== "string" || !body.code.trim()) {
            throw new AppError(
                "VALIDATION_ERROR",
                "Department code is required.",
                400,
            );
        }

        const code = body.code.trim();

        if (code.length > 100) {
            throw new AppError(
                "VALIDATION_ERROR",
                "Department code cannot exceed 100 characters.",
                400,
            );
        }

        result.code = code;
    }

    if (!partial || body.name !== undefined) {
        if (typeof body.name !== "string" || !body.name.trim()) {
            throw new AppError(
                "VALIDATION_ERROR",
                "Department name is required.",
                400,
            );
        }

        const name = body.name.trim();

        if (name.length > 200) {
            throw new AppError(
                "VALIDATION_ERROR",
                "Department name cannot exceed 200 characters.",
                400,
            );
        }

        result.name = name;
    }

    if (partial && Object.keys(result).length === 0) {
        throw new AppError(
            "VALIDATION_ERROR",
            "Provide a department code or name to update.",
            400,
        );
    }

    return result;
}

function handleDepartmentError(error: unknown): never {
    if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "ER_DUP_ENTRY"
    ) {
        throw new AppError(
            "DUPLICATE",
            "A department with this code already exists.",
            409,
        );
    }

    throw error;
}

// GET /api/departments?search=computer
router.get(
    "/",
    async (req: Request, res: Response, next: NextFunction) => {
        try {
            const departments = await tools.getTable({
                table: "departments",
                orderBy: { name: "ASC" },
            });

            const search =
                typeof req.query.search === "string"
                    ? req.query.search.trim().toLowerCase()
                    : "";

            const filtered = search
                ? departments.filter((department) => {
                    const row = department as unknown as {
                        code: string;
                        name: string;
                    };

                    return (
                        row.code.toLowerCase().includes(search) ||
                        row.name.toLowerCase().includes(search)
                    );
                })
                : departments;

            res.status(200).json({
                success: true,
                message: "Departments retrieved successfully.",
                data: filtered,
            });
        } catch (error) {
            next(error);
        }
    },
);

// GET /api/departments/:id
router.get(
    "/:id",
    async (req: Request, res: Response, next: NextFunction) => {
        try {
            const id = parseId(req.params.id);

            const rows = await tools.getTable({
                table: "departments",
                where: { id },
                first: true,
            });

            const department = rows[0];

            if (!department) {
                throw new AppError(
                    "NOT_FOUND",
                    "Department not found.",
                    404,
                );
            }

            res.status(200).json({
                success: true,
                message: "Department retrieved successfully.",
                data: department,
            });
        } catch (error) {
            next(error);
        }
    },
);

// POST /api/departments
router.post(
    "/",
    async (req: Request, res: Response, next: NextFunction) => {
        try {
            const body = validateDepartmentBody(
                req.body as DepartmentBody,
            );

            const result = await tools.setTable({
                table: "departments",
                data: {
                    code: body.code!,
                    name: body.name!,
                },
            });

            const rows = await tools.getTable({
                table: "departments",
                where: { id: result.insertId },
                first: true,
            });

            res.status(201).json({
                success: true,
                message: "Department created successfully.",
                data: rows[0],
            });
        } catch (error) {
            try {
                handleDepartmentError(error);
            } catch (handledError) {
                next(handledError);
            }
        }
    },
);

// PATCH /api/departments/:id
router.patch(
    "/:id",
    async (req: Request, res: Response, next: NextFunction) => {
        try {
            const id = parseId(req.params.id);
            const body = validateDepartmentBody(
                req.body as DepartmentBody,
                true,
            );

            const existing = await tools.getTable({
                table: "departments",
                where: { id },
                first: true,
            });

            if (!existing[0]) {
                throw new AppError(
                    "NOT_FOUND",
                    "Department not found.",
                    404,
                );
            }

            await tools.updateTable({
                table: "departments",
                data: body,
                where: { id },
            });

            const updated = await tools.getTable({
                table: "departments",
                where: { id },
                first: true,
            });

            res.status(200).json({
                success: true,
                message: "Department updated successfully.",
                data: updated[0],
            });
        } catch (error) {
            try {
                handleDepartmentError(error);
            } catch (handledError) {
                next(handledError);
            }
        }
    },
);

// DELETE /api/departments/:id
router.delete(
    "/:id",
    async (req: Request, res: Response, next: NextFunction) => {
        try {
            const id = parseId(req.params.id);

            const existing = await tools.getTable({
                table: "departments",
                where: { id },
                first: true,
            });

            if (!existing[0]) {
                throw new AppError(
                    "NOT_FOUND",
                    "Department not found.",
                    404,
                );
            }

            // Check dependencies when the academic_years table
            // has been added to the framework schema.
            if ("academic_years" in schema) {
                const academicYears = await tools.getTable({
                    table: "academic_years",
                    where: { department_id: id },
                    first: true,
                });

                if (academicYears.length > 0) {
                    throw new AppError(
                        "BAD_REQUEST",
                        "This department cannot be deleted because it has academic years.",
                        409,
                    );
                }
            }

            await tools.deleteTable({
                table: "departments",
                where: { id },
            });

            res.status(200).json({
                success: true,
                message: "Department deleted successfully.",
                data: { id },
            });
        } catch (error) {
            next(error);
        }
    },
);

export default router;
