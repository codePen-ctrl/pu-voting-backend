
import { Router } from "express";

import { authMiddleware } from "../middleware/authMiddleware.js";
import { requireRole } from "../middleware/requireRole.js";

import { tools } from "../tools/index.js";

import { AppError } from "../core/errors/AppError.js";
import { ErrorCode } from "../core/errors/errorCodes.js";

import type { RowDataPacket } from "mysql2/promise";
import { Where } from "../crud/types.js";

const router = Router();

router.use(authMiddleware, requireRole("admin"));

const SECTION_COLUMNS = [
    "id",
    "academic_year_id",
    "name",
    "created_at",
] as const;

type SectionRow = RowDataPacket & {
    id: number;
    academic_year_id: number;
    name: string;
    created_at: Date | string;
};

type AcademicYearRow = RowDataPacket & {
    id: number;
};

function parsePositiveInteger(
    value: unknown,
    fieldName: string,
): number {
    const parsed =
        typeof value === "number"
            ? value
            : typeof value === "string" &&
                value.trim() !== ""
              ? Number(value)
              : NaN;

    if (
        !Number.isSafeInteger(parsed) ||
        parsed <= 0
    ) {
        throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            `${fieldName} must be a positive integer.`,
            400,
        );
    }

    return parsed;
}

function parseSectionName(value: unknown): string {
    if (typeof value !== "string") {
        throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            "Section name is required.",
            400,
        );
    }

    const name = value.trim();

    if (!name) {
        throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            "Section name cannot be empty.",
            400,
        );
    }

    if (name.length > 100) {
        throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            "Section name cannot exceed 100 characters.",
            400,
        );
    }

    return name;
}

async function ensureAcademicYearExists(
    academicYearId: number,
): Promise<void> {
    const academicYears =
        await tools.getTable<AcademicYearRow>({
            table: "academic_years",
            columns: ["id"],
            where: {
                id: academicYearId,
            },
            first: true,
        });

    if (academicYears.length === 0) {
        throw new AppError(
            ErrorCode.NOT_FOUND,
            "Academic year was not found.",
            404,
        );
    }
}

async function findDuplicateSection(
    academicYearId: number,
    name: string,
    excludedSectionId?: number,
): Promise<boolean> {
    const matches =
        await tools.getTable<SectionRow>({
            table: "sections",
            columns: [...SECTION_COLUMNS],
            where: {
                academic_year_id: academicYearId,
                name,
            },
        });

    return matches.some(
        (section) =>
            Number(section.id) !== excludedSectionId,
    );
}

function handleDatabaseConstraintError(
    error: unknown,
    next: (error?: unknown) => void,
): void {
    if (
        typeof error === "object" &&
        error !== null &&
        "code" in error
    ) {
        const code = (error as { code?: unknown }).code;

        if (code === "ER_DUP_ENTRY") {
            next(
                new AppError(
                    ErrorCode.DUPLICATE,
                    "A section with this name already exists in this academic year.",
                    409,
                ),
            );
            return;
        }

        if (code === "ER_ROW_IS_REFERENCED_2") {
            next(
                new AppError(
                    ErrorCode.BAD_REQUEST,
                    "This section is being used by other records and cannot be deleted.",
                    409,
                ),
            );
            return;
        }
    }

    next(error);
}

/**
 * GET /api/sections
 *
 * Optional query:
 *   ?academic_year_id=1
 */
router.get("/", async (req, res, next) => {
    try {
        const filterValue = req.query.academic_year_id;

        let where: Record<string, unknown> | undefined;

        if (filterValue !== undefined) {
            if (typeof filterValue !== "string") {
                throw new AppError(
                    ErrorCode.VALIDATION_ERROR,
                    "academic_year_id must be a single positive integer.",
                    400,
                );
            }

            const academicYearId =
                parsePositiveInteger(
                    filterValue,
                    "academic_year_id",
                );

            where = {
                academic_year_id: academicYearId,
            };
        }

        const sections =
            await tools.getTable<SectionRow>({
                table: "sections",
                columns: [...SECTION_COLUMNS],
                where: where as Where,
            });

        res.status(200).json({
            success: true,
            reason: "SECTIONS_FETCHED",
            message: "Sections retrieved successfully.",
            data: sections,
        });
    } catch (error) {
        next(error);
    }
});

/**
 * GET /api/sections/:id
 */
router.get("/:id", async (req, res, next) => {
    try {
        const id = parsePositiveInteger(
            req.params.id,
            "Section ID",
        );

        const sections =
            await tools.getTable<SectionRow>({
                table: "sections",
                columns: [...SECTION_COLUMNS],
                where: { id },
                first: true,
            });

        const section = sections[0];

        if (!section) {
            throw new AppError(
                ErrorCode.NOT_FOUND,
                "Section was not found.",
                404,
            );
        }

        res.status(200).json({
            success: true,
            reason: "SECTION_FETCHED",
            message: "Section retrieved successfully.",
            data: section,
        });
    } catch (error) {
        next(error);
    }
});

/**
 * POST /api/sections
 *
 * Body:
 * {
 *   "academic_year_id": 1,
 *   "name": "Section A"
 * }
 */
router.post("/", async (req, res, next) => {
    try {
        const academicYearId =
            parsePositiveInteger(
                req.body?.academic_year_id,
                "academic_year_id",
            );

        const name = parseSectionName(req.body?.name);

        await ensureAcademicYearExists(academicYearId);

        const duplicate =
            await findDuplicateSection(
                academicYearId,
                name,
            );

        if (duplicate) {
            throw new AppError(
                ErrorCode.DUPLICATE,
                "A section with this name already exists in this academic year.",
                409,
            );
        }

        const result = await tools.setTable({
            table: "sections",
            data: {
                academic_year_id: academicYearId,
                name,
            },
        });

        const sections =
            await tools.getTable<SectionRow>({
                table: "sections",
                columns: [...SECTION_COLUMNS],
                where: {
                    id: result.insertId,
                },
                first: true,
            });

        res.status(201).json({
            success: true,
            reason: "SECTION_CREATED",
            message: "Section created successfully.",
            data: sections[0] ?? {
                id: result.insertId,
                academic_year_id: academicYearId,
                name,
            },
        });
    } catch (error) {
        handleDatabaseConstraintError(error, next);
    }
});

/**
 * PATCH /api/sections/:id
 *
 * Body may contain:
 * {
 *   "academic_year_id": 1,
 *   "name": "Section B"
 * }
 *
 * At least one field is required.
 */
router.patch("/:id", async (req, res, next) => {
    try {
        const id = parsePositiveInteger(
            req.params.id,
            "Section ID",
        );

        const existingSections =
            await tools.getTable<SectionRow>({
                table: "sections",
                columns: [...SECTION_COLUMNS],
                where: { id },
                first: true,
            });

        const existing = existingSections[0];

        if (!existing) {
            throw new AppError(
                ErrorCode.NOT_FOUND,
                "Section was not found.",
                404,
            );
        }

        const data: {
            academic_year_id?: number;
            name?: string;
        } = {};

        let academicYearId =
            Number(existing.academic_year_id);

        let name = existing.name;

        if (
            Object.prototype.hasOwnProperty.call(
                req.body ?? {},
                "academic_year_id",
            )
        ) {
            academicYearId =
                parsePositiveInteger(
                    req.body.academic_year_id,
                    "academic_year_id",
                );

            data.academic_year_id = academicYearId;
        }

        if (
            Object.prototype.hasOwnProperty.call(
                req.body ?? {},
                "name",
            )
        ) {
            name = parseSectionName(req.body.name);
            data.name = name;
        }

        if (Object.keys(data).length === 0) {
            throw new AppError(
                ErrorCode.VALIDATION_ERROR,
                "Provide academic_year_id or name to update.",
                400,
            );
        }

        if (data.academic_year_id !== undefined) {
            await ensureAcademicYearExists(academicYearId);
        }

        const duplicate =
            await findDuplicateSection(
                academicYearId,
                name,
                id,
            );

        if (duplicate) {
            throw new AppError(
                ErrorCode.DUPLICATE,
                "A section with this name already exists in this academic year.",
                409,
            );
        }

        await tools.updateTable({
            table: "sections",
            data,
            where: { id },
        });

        const updatedSections =
            await tools.getTable<SectionRow>({
                table: "sections",
                columns: [...SECTION_COLUMNS],
                where: { id },
                first: true,
            });

        res.status(200).json({
            success: true,
            reason: "SECTION_UPDATED",
            message: "Section updated successfully.",
            data: updatedSections[0],
        });
    } catch (error) {
        handleDatabaseConstraintError(error, next);
    }
});

/**
 * DELETE /api/sections/:id
 */
router.delete("/:id", async (req, res, next) => {
    try {
        const id = parsePositiveInteger(
            req.params.id,
            "Section ID",
        );

        const existingSections =
            await tools.getTable<SectionRow>({
                table: "sections",
                columns: [...SECTION_COLUMNS],
                where: { id },
                first: true,
            });

        if (existingSections.length === 0) {
            throw new AppError(
                ErrorCode.NOT_FOUND,
                "Section was not found.",
                404,
            );
        }

        await tools.deleteTable({
            table: "sections",
            where: { id },
        });

        res.status(200).json({
            success: true,
            reason: "SECTION_DELETED",
            message: "Section deleted successfully.",
            data: { id },
        });
    } catch (error) {
        handleDatabaseConstraintError(error, next);
    }
});

export default router;