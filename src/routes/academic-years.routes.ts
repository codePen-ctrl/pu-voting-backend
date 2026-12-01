
import { Router } from "express";
import type { RowDataPacket } from "mysql2/promise";

import { tools } from "../tools/index.js";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { requireRole } from "../middleware/requireRole.js";
import { AppError } from "../core/errors/AppError.js";
import { ErrorCode } from "../core/errors/errorCodes.js";

const router = Router();
router.use(authMiddleware, requireRole("admin"));

interface AcademicYearRow extends RowDataPacket {
    id: number;
    department_id: number;
    name: string;
    created_at: string;
}

interface DepartmentRow extends RowDataPacket {
    id: number;
    code: string;
    name: string;
}

function parseId(value: string): number {
    const id = Number(value);

    if (!Number.isSafeInteger(id) || id < 1) {
        throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            "ID must be a positive integer.",
            400,
        );
    }

    return id;
}

function parseText(value: unknown, field: string, maxLength: number): string {
    if (typeof value !== "string" || !value.trim()) {
        throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            `${field} is required.`,
            400,
        );
    }

    const text = value.trim();

    if (text.length > maxLength) {
        throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            `${field} cannot exceed ${maxLength} characters.`,
            400,
        );
    }

    return text;
}

async function ensureDepartmentExists(departmentId: number) {
    const departments = await tools.getTable<DepartmentRow>({
        table: "departments",
        columns: ["id", "code", "name"],
        where: { id: departmentId },
        limit: 1,
    });

    if (!departments[0]) {
        throw new AppError(
            ErrorCode.NOT_FOUND,
            "Department not found.",
            404,
        );
    }
}

async function ensureUniqueName(
    departmentId: number,
    name: string,
    excludeId?: number,
) {
    const existing = await tools.getTable<AcademicYearRow>({
        table: "academic_years",
        columns: ["id", "department_id", "name", "created_at"],
        where: {
            department_id: departmentId,
            name,
        },
    });

    if (existing.some((item) => Number(item.id) !== excludeId)) {
        throw new AppError(
            ErrorCode.DUPLICATE,
            "An academic year with this name already exists in this department.",
            409,
        );
    }
}

/**
 * GET /api/academic-years
 * Optional query parameters: department_id, search
 */
router.get("/", async (req, res, next) => {
    try {
        const departmentParam = req.query.department_id;
        const searchParam = req.query.search;

        let departmentId: number | undefined;

        if (departmentParam !== undefined) {
            if (typeof departmentParam !== "string") {
                throw new AppError(
                    ErrorCode.VALIDATION_ERROR,
                    "department_id must be a single ID.",
                    400,
                );
            }

            departmentId = parseId(departmentParam);
        }

        let search = "";

        if (searchParam !== undefined) {
            if (typeof searchParam !== "string") {
                throw new AppError(
                    ErrorCode.VALIDATION_ERROR,
                    "search must be a string.",
                    400,
                );
            }

            search = searchParam.trim();
        }

        const where: Record<string, unknown> = {};

        if (departmentId !== undefined) {
            where.department_id = departmentId;
        }

        if (search) {
            where.name = { $like: `%${search}%` };
        }

        const years = await tools.getTable<AcademicYearRow>({
            table: "academic_years",
            where: where as Parameters<typeof tools.getTable>[0]["where"],
            orderBy: { id: "DESC" },
        });

        const departmentIds = [
            ...new Set(years.map((year) => Number(year.department_id))),
        ];

        const departments = departmentIds.length
            ? await tools.getTable<DepartmentRow>({
                  table: "departments",
                  columns: ["id", "code", "name"],
                  where: { id: { $in: departmentIds } },
              })
            : [];

        const departmentMap = new Map(
            departments.map((department) => [
                Number(department.id),
                department,
            ]),
        );

        const data = years.map((year) => {
            const department = departmentMap.get(
                Number(year.department_id),
            );

            return {
                ...year,
                id: Number(year.id),
                department_id: Number(year.department_id),
                department: department
                    ? {
                          id: Number(department.id),
                          code: department.code,
                          name: department.name,
                      }
                    : null,
            };
        });

        res.status(200).json({
            success: true,
            message: "Academic years retrieved successfully.",
            data,
        });
    } catch (error) {
        next(error);
    }
});

/**
 * GET /api/academic-years/:id
 */
router.get("/:id", async (req, res, next) => {
    try {
        const id = parseId(req.params.id);

        const years = await tools.getTable<AcademicYearRow>({
            table: "academic_years",
            where: { id },
            limit: 1,
        });

        const year = years[0];

        if (!year) {
            throw new AppError(
                ErrorCode.NOT_FOUND,
                "Academic year not found.",
                404,
            );
        }

        const departments = await tools.getTable<DepartmentRow>({
            table: "departments",
            columns: ["id", "code", "name"],
            where: { id: Number(year.department_id) },
            limit: 1,
        });

        res.status(200).json({
            success: true,
            message: "Academic year retrieved successfully.",
            data: {
                ...year,
                id: Number(year.id),
                department_id: Number(year.department_id),
                department: departments[0]
                    ? {
                          id: Number(departments[0].id),
                          code: departments[0].code,
                          name: departments[0].name,
                      }
                    : null,
            },
        });
    } catch (error) {
        next(error);
    }
});

/**
 * POST /api/academic-years
 * Body: { department_id, name }
 */
router.post("/", async (req, res, next) => {
    try {
        const departmentId = Number(req.body?.department_id);

        if (!Number.isSafeInteger(departmentId) || departmentId < 1) {
            throw new AppError(
                ErrorCode.VALIDATION_ERROR,
                "A valid department_id is required.",
                400,
            );
        }

        const name = parseText(req.body?.name, "Academic year name", 100);

        await ensureDepartmentExists(departmentId);
        await ensureUniqueName(departmentId, name);

        const result = await tools.setTable({
            table: "academic_years",
            data: {
                department_id: departmentId,
                name,
            },
        });

        const created = await tools.getTable<AcademicYearRow>({
            table: "academic_years",
            where: { id: result.insertId },
            limit: 1,
        });

        res.status(201).json({
            success: true,
            message: "Academic year created successfully.",
            data: created[0],
        });
    } catch (error) {
        next(error);
    }
});

/**
 * PATCH /api/academic-years/:id
 * Body: { department_id?, name? }
 */
router.patch("/:id", async (req, res, next) => {
    try {
        const id = parseId(req.params.id);

        const currentRows = await tools.getTable<AcademicYearRow>({
            table: "academic_years",
            where: { id },
            limit: 1,
        });

        const current = currentRows[0];

        if (!current) {
            throw new AppError(
                ErrorCode.NOT_FOUND,
                "Academic year not found.",
                404,
            );
        }

        const hasDepartment = req.body?.department_id !== undefined;
        const hasName = req.body?.name !== undefined;

        if (!hasDepartment && !hasName) {
            throw new AppError(
                ErrorCode.VALIDATION_ERROR,
                "Provide department_id or name to update.",
                400,
            );
        }

        let departmentId = Number(current.department_id);
        let name = current.name;

        if (hasDepartment) {
            departmentId = Number(req.body.department_id);

            if (!Number.isSafeInteger(departmentId) || departmentId < 1) {
                throw new AppError(
                    ErrorCode.VALIDATION_ERROR,
                    "A valid department_id is required.",
                    400,
                );
            }

            await ensureDepartmentExists(departmentId);
        }

        if (hasName) {
            name = parseText(req.body.name, "Academic year name", 100);
        }

        await ensureUniqueName(departmentId, name, id);

        await tools.updateTable({
            table: "academic_years",
            data: {
                department_id: departmentId,
                name,
            },
            where: { id },
        });

        const updated = await tools.getTable<AcademicYearRow>({
            table: "academic_years",
            where: { id },
            limit: 1,
        });

        res.status(200).json({
            success: true,
            message: "Academic year updated successfully.",
            data: updated[0],
        });
    } catch (error) {
        next(error);
    }
});

/**
 * DELETE /api/academic-years/:id
 */
router.delete("/:id", async (req, res, next) => {
    try {
        const id = parseId(req.params.id);

        const existing = await tools.getTable<AcademicYearRow>({
            table: "academic_years",
            columns: ["id", "department_id", "name", "created_at"],
            where: { id },
            limit: 1,
        });

        if (!existing[0]) {
            throw new AppError(
                ErrorCode.NOT_FOUND,
                "Academic year not found.",
                404,
            );
        }

        try {
            await tools.deleteTable({
                table: "academic_years",
                where: { id },
            });
        } catch {
            throw new AppError(
                ErrorCode.BAD_REQUEST,
                "This academic year cannot be deleted because it may contain sections or other linked records.",
                400,
            );
        }

        res.status(200).json({
            success: true,
            message: "Academic year deleted successfully.",
            data: { id },
        });
    } catch (error) {
        next(error);
    }
});

export default router;