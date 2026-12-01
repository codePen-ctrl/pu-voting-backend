import { Router } from "express";
import type { Request, Response, NextFunction } from "express";
import { randomBytes, randomInt } from "node:crypto";
import argon2 from "argon2";
import type {
    RowDataPacket,
    ResultSetHeader,
} from "mysql2/promise";
import { pool } from "../database/connection.js";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { requireRole } from "../middleware/requireRole.js";
import { AppError } from "../core/errors/AppError.js";
import { ErrorCode } from "../core/errors/errorCodes.js";
const router = Router();
router.use(authMiddleware);
router.use(requireRole("admin"));
interface StudentRow extends RowDataPacket {
    id: number;
    mub_id: string;
    name: string;
    email: string;
    status: string;
    email_verified: number;
    must_change_password: number;
    created_at: Date;
}
interface ScopeRow extends RowDataPacket {
    id: number;
    department_id?: number;
    academic_year_id?: number;
}
interface ImportStudent {
    id: string;
    name: string;
    email: string;
}
interface RoleRow extends RowDataPacket {
    id: number;
}
interface CountRow extends RowDataPacket {
    total: number;
}
function fail(
    reason: string,
    message: string,
    status = 400,
): AppError {
    return new AppError(reason, message, status);
}
function positiveIds(value: unknown, field: string): number[] {
    if (value === undefined) return [];
    if (
        !Array.isArray(value) ||
        value.some(
            (id) =>
                typeof id !== "number" ||
                !Number.isSafeInteger(id) ||
                id <= 0,
        )
    ) {
        throw fail(
            ErrorCode.VALIDATION_ERROR,
            `${field} must be an array of positive integer IDs.`,
        );
    }
    if (new Set(value).size !== value.length) {
        throw fail(
            ErrorCode.VALIDATION_ERROR,
            `${field} must not contain duplicate IDs.`,
        );
    }
    return value as number[];
}
function requiredString(
    value: unknown,
    field: string,
    maxLength = 255,
): string {
    if (typeof value !== "string") {
        throw fail(
            ErrorCode.VALIDATION_ERROR,
            `${field} must be a string.`,
        );
    }
    const result = value.trim();
    if (!result || result.length > maxLength) {
        throw fail(
            ErrorCode.VALIDATION_ERROR,
            `${field} is required and must not exceed ${maxLength} characters.`,
        );
    }
    return result;
}
function generateTemporaryPassword(): string {
    return (
        randomBytes(18).toString("base64url") +
        String.fromCharCode(65 + randomInt(26)) +
        String(randomInt(10)) +
        "!"
    );
}
function sendSuccess(
    res: Response,
    reason: string,
    message: string,
    data: unknown,
    status = 200,
): void {
    res.status(status).json({
        success: true,
        reason,
        message,
        data,
    });
}
/**
 * Generates safe SQL placeholders for a non-empty array.
 * Example: [1, 2, 3] -> "?, ?, ?"
 */
function placeholders(ids: number[]): string {
    if (ids.length === 0) {
        throw fail(
            ErrorCode.VALIDATION_ERROR,
            "At least one ID is required for this query.",
        );
    }
    return ids.map(() => "?").join(", ");
}
function sameIds(
    left: number[],
    right: number[],
): boolean {
    if (left.length !== right.length) {
        return false;
    }
    const sortedLeft = [...left].sort((a, b) => a - b);
    const sortedRight = [...right].sort((a, b) => a - b);
    return sortedLeft.every(
        (id, index) => id === sortedRight[index],
    );
}
/**
 * Validates departments, academic years, and sections together.
 * Years must belong to selected departments.
 * Sections must belong to selected years.
 */
async function validateScopes(
    execute: {
        <T extends RowDataPacket[]>(
            sql: string,
            values?: unknown[],
        ): Promise<[T, unknown]>;
    },
    departmentIds: number[],
    academicYearIds: number[],
    sectionIds: number[],
    lock = false,
): Promise<void> {
    if (
        !departmentIds.length ||
        (academicYearIds.length > 0 && !departmentIds.length) ||
        (sectionIds.length > 0 && !academicYearIds.length)
    ) {
        throw fail(
            ErrorCode.VALIDATION_ERROR,
            "Select at least one department. Academic years require departments, and sections require academic years.",
        );
    }
    const lockClause = lock ? " FOR UPDATE" : "";
    const [departments] = await execute<ScopeRow[]>(
        `SELECT id
         FROM departments
         WHERE id IN (${placeholders(departmentIds)})${lockClause}`,
        departmentIds,
    );
    if (departments.length !== departmentIds.length) {
        throw fail(
            ErrorCode.VALIDATION_ERROR,
            "One or more selected departments do not exist.",
        );
    }
    if (academicYearIds.length) {
        const [years] = await execute<ScopeRow[]>(
            `SELECT id, department_id
             FROM academic_years
             WHERE id IN (${placeholders(academicYearIds)})${lockClause}`,
            academicYearIds,
        );
        if (
            years.length !== academicYearIds.length ||
            years.some(
                (year) =>
                    !departmentIds.includes(Number(year.department_id)),
            )
        ) {
            throw fail(
                ErrorCode.VALIDATION_ERROR,
                "Every selected academic year must belong to a selected department.",
            );
        }
    }
    if (sectionIds.length) {
        const [sections] = await execute<ScopeRow[]>(
            `SELECT id, academic_year_id
             FROM sections
             WHERE id IN (${placeholders(sectionIds)})${lockClause}`,
            sectionIds,
        );
        if (
            sections.length !== sectionIds.length ||
            sections.some(
                (section) =>
                    !academicYearIds.includes(
                        Number(section.academic_year_id),
                    ),
            )
        ) {
            throw fail(
                ErrorCode.VALIDATION_ERROR,
                "Every selected section must belong to a selected academic year.",
            );
        }
    }
}
/**
 * Inserts student scope assignments.
 *
 * Actual schema uses student_user_id, not user_id.
 */
async function insertAssignments(
    connection: Awaited<ReturnType<typeof pool.getConnection>>,
    userId: number,
    departmentIds: number[],
    academicYearIds: number[],
    sectionIds: number[],
): Promise<void> {
    for (const departmentId of departmentIds) {
        await connection.execute(
            `INSERT INTO student_departments
             (student_user_id, department_id)
             VALUES (?, ?)`,
            [userId, departmentId],
        );
    }
    for (const academicYearId of academicYearIds) {
        await connection.execute(
            `INSERT INTO student_academic_years
             (student_user_id, academic_year_id)
             VALUES (?, ?)`,
            [userId, academicYearId],
        );
    }
    for (const sectionId of sectionIds) {
        await connection.execute(
            `INSERT INTO student_sections
             (student_user_id, section_id)
             VALUES (?, ?)`,
            [userId, sectionId],
        );
    }
}
/**
 * POST /api/students/import
 *
 * Excel student ID maps to student_profiles.mub_id.
 * Passwords are hashed and returned only once in the response.
 */
router.post(
    "/import",
    async (req: Request, res: Response, next: NextFunction) => {
        const connection = await pool.getConnection();
        let transactionStarted = false;
        try {
            const departmentIds = positiveIds(
                req.body?.departmentIds,
                "departmentIds",
            );
            const academicYearIds = positiveIds(
                req.body?.academicYearIds,
                "academicYearIds",
            );
            const sectionIds = positiveIds(
                req.body?.sectionIds,
                "sectionIds",
            );
            const rawStudents = req.body?.students;
            if (
                !departmentIds.length ||
                !Array.isArray(rawStudents) ||
                rawStudents.length === 0 ||
                rawStudents.length > 500
            ) {
                throw fail(
                    ErrorCode.VALIDATION_ERROR,
                    "Select at least one department and provide 1–500 students.",
                );
            }
            const students: ImportStudent[] = rawStudents.map(
                (student: unknown) => {
                    if (!student || typeof student !== "object") {
                        throw fail(
                            ErrorCode.VALIDATION_ERROR,
                            "Each student must be an object.",
                        );
                    }
                    const row = student as Record<string, unknown>;
                    const id = requiredString(
                        row.id,
                        "Student ID",
                        50,
                    );
                    const name = requiredString(
                        row.name,
                        "Student name",
                        200,
                    );
                    const email = requiredString(
                        row.email,
                        "Student email",
                        255,
                    ).toLowerCase();
                    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                        throw fail(
                            ErrorCode.VALIDATION_ERROR,
                            `Invalid email: ${email}`,
                        );
                    }
                    return { id, name, email };
                },
            );
            const normalizedMubIds = students.map(
                (student) => student.id.toLowerCase(),
            );
            const normalizedEmails = students.map(
                (student) => student.email.toLowerCase(),
            );
            if (
                new Set(normalizedMubIds).size !== normalizedMubIds.length ||
                new Set(normalizedEmails).size !== normalizedEmails.length
            ) {
                throw fail(
                    ErrorCode.DUPLICATE,
                    "The uploaded file contains duplicate student IDs or emails.",
                );
            }
            await connection.beginTransaction();
            transactionStarted = true;
            await validateScopes(
                connection.execute.bind(connection) as never,
                departmentIds,
                academicYearIds,
                sectionIds,
                true,
            );
            const [existing] = await connection.execute<RowDataPacket[]>(
                `SELECT u.id
                 FROM users u
                 LEFT JOIN student_profiles sp ON sp.user_id = u.id
                 WHERE u.email IN (${placeholders(
                     students.map((_, index) => index + 1),
                 )})
                    OR sp.mub_id IN (${students.map(() => "?").join(", ")})
                 FOR UPDATE`,
                [
                    ...students.map((student) => student.email),
                    ...students.map((student) => student.id),
                ],
            );
            if (existing.length) {
                throw fail(
                    ErrorCode.DUPLICATE,
                    "One or more student IDs or emails already exist.",
                    409,
                );
            }
            const [roles] = await connection.execute<RoleRow[]>(
                "SELECT id FROM roles WHERE name = ? LIMIT 1 FOR UPDATE",
                ["student"],
            );
            if (!roles[0]) {
                throw fail(
                    ErrorCode.DATABASE_ERROR,
                    'The "student" role does not exist in the roles table.',
                    500,
                );
            }
            const credentials: Array<{
                id: string;
                name: string;
                email: string;
                temp_password: string;
            }> = [];
            for (const student of students) {
                const tempPassword = generateTemporaryPassword();
                const passwordHash = await argon2.hash(tempPassword);
                // users does NOT contain mub_id or name.
                const [userResult] =
                    await connection.execute<ResultSetHeader>(
                        `INSERT INTO users
                         (
                            email,
                            password_hash,
                            email_verified,
                            status,
                            must_change_password
                         )
                         VALUES (?, ?, 1, 'ACTIVE', 1)`,
                        [student.email, passwordHash],
                    );
                const userId = userResult.insertId;
                // Student identity belongs in student_profiles.
                await connection.execute(
                    `INSERT INTO student_profiles
                     (user_id, mub_id, name)
                     VALUES (?, ?, ?)`,
                    [userId, student.id, student.name],
                );
                await connection.execute(
                    `INSERT INTO user_roles (user_id, role_id)
                     VALUES (?, ?)`,
                    [userId, roles[0].id],
                );
                await insertAssignments(
                    connection,
                    userId,
                    departmentIds,
                    academicYearIds,
                    sectionIds,
                );
                credentials.push({
                    id: student.id,
                    name: student.name,
                    email: student.email,
                    temp_password: tempPassword,
                });
            }
            await connection.commit();
            transactionStarted = false;
            sendSuccess(
                res,
                "STUDENTS_IMPORTED",
                "Students imported successfully.",
                credentials,
                201,
            );
        } catch (error) {
            if (transactionStarted) {
                try {
                    await connection.rollback();
                } catch {
                    // Preserve the original error.
                }
            }
            next(error);
        } finally {
            connection.release();
        }
    },
);
/**
 * GET /api/students
 */
router.get(
    "/",
    async (req: Request, res: Response, next: NextFunction) => {
        try {
            const page = Number(req.query.page ?? 1);
            const limit = Number(req.query.limit ?? 20);
            if (
                !Number.isSafeInteger(page) ||
                page < 1 ||
                !Number.isSafeInteger(limit) ||
                limit < 1 ||
                limit > 100
            ) {
                throw fail(
                    ErrorCode.VALIDATION_ERROR,
                    "page must be positive and limit must be between 1 and 100.",
                );
            }
            const search =
                typeof req.query.search === "string"
                    ? req.query.search.trim()
                    : "";
            const offset = (page - 1) * limit;
            const searchPattern = `%${search}%`;
            const [students] = await pool.execute<StudentRow[]>(
                `SELECT
                    u.id,
                    sp.mub_id,
                    sp.name,
                    u.email,
                    u.status,
                    u.email_verified,
                    u.must_change_password,
                    u.created_at
                 FROM users u
                 INNER JOIN student_profiles sp
                    ON sp.user_id = u.id
                 WHERE (
                    ? = ''
                    OR sp.name LIKE ?
                    OR u.email LIKE ?
                    OR sp.mub_id LIKE ?
                 )
                 AND EXISTS (
                    SELECT 1
                    FROM user_roles ur
                    INNER JOIN roles r ON r.id = ur.role_id
                    WHERE ur.user_id = u.id
                      AND r.name = 'student'
                 )
                 ORDER BY u.id DESC
                 LIMIT ? OFFSET ?`,
                [
                    search,
                    searchPattern,
                    searchPattern,
                    searchPattern,
                    limit,
                    offset,
                ],
            );
            const [countRows] = await pool.execute<CountRow[]>(
                `SELECT COUNT(*) AS total
                 FROM users u
                 INNER JOIN student_profiles sp
                    ON sp.user_id = u.id
                 WHERE (
                    ? = ''
                    OR sp.name LIKE ?
                    OR u.email LIKE ?
                    OR sp.mub_id LIKE ?
                 )
                 AND EXISTS (
                    SELECT 1
                    FROM user_roles ur
                    INNER JOIN roles r ON r.id = ur.role_id
                    WHERE ur.user_id = u.id
                      AND r.name = 'student'
                 )`,
                [
                    search,
                    searchPattern,
                    searchPattern,
                    searchPattern,
                ],
            );
            sendSuccess(
                res,
                "STUDENTS_FETCHED",
                "Students retrieved successfully.",
                {
                    students,
                    pagination: {
                        page,
                        limit,
                        total: Number(countRows[0]?.total ?? 0),
                    },
                },
            );
        } catch (error) {
            next(error);
        }
    },
);
/**
 * GET /api/students/:id
 * :id is users.id, not the Excel/MUB student ID.
 */
router.get(
    "/:id",
    async (req: Request, res: Response, next: NextFunction) => {
        try {
            const id = Number(req.params.id);
            if (!Number.isSafeInteger(id) || id <= 0) {
                throw fail(
                    ErrorCode.VALIDATION_ERROR,
                    "Student database ID must be a positive integer.",
                );
            }
            const [students] = await pool.execute<StudentRow[]>(
                `SELECT
                    u.id,
                    sp.mub_id,
                    sp.name,
                    u.email,
                    u.status,
                    u.email_verified,
                    u.must_change_password,
                    u.created_at
                 FROM users u
                 INNER JOIN student_profiles sp ON sp.user_id = u.id
                 WHERE u.id = ?
                   AND EXISTS (
                      SELECT 1
                      FROM user_roles ur
                      INNER JOIN roles r ON r.id = ur.role_id
                      WHERE ur.user_id = u.id
                        AND r.name = 'student'
                   )
                 LIMIT 1`,
                [id],
            );
            if (!students[0]) {
                throw fail(ErrorCode.NOT_FOUND, "Student not found.", 404);
            }
            const [departments] = await pool.execute<RowDataPacket[]>(
                `SELECT d.id, d.code, d.name
                 FROM student_departments sd
                 INNER JOIN departments d ON d.id = sd.department_id
                 WHERE sd.student_user_id = ?`,
                [id],
            );
            const [years] = await pool.execute<RowDataPacket[]>(
                `SELECT ay.id, ay.name, ay.department_id
                 FROM student_academic_years say
                 INNER JOIN academic_years ay
                    ON ay.id = say.academic_year_id
                 WHERE say.student_user_id = ?`,
                [id],
            );
            const [sections] = await pool.execute<RowDataPacket[]>(
                `SELECT s.id, s.name, s.academic_year_id
                 FROM student_sections ss
                 INNER JOIN sections s ON s.id = ss.section_id
                 WHERE ss.student_user_id = ?`,
                [id],
            );
            sendSuccess(
                res,
                "STUDENT_FETCHED",
                "Student retrieved successfully.",
                {
                    ...students[0],
                    departments,
                    academicYears: years,
                    sections,
                },
            );
        } catch (error) {
            next(error);
        }
    },
);

/**
 * PATCH /api/students/:id
 */
router.patch(
    "/:id",
    async (req: Request, res: Response, next: NextFunction) => {
        const connection = await pool.getConnection();
        let transactionStarted = false;

        try {
            const id = Number(req.params.id);

            if (!Number.isSafeInteger(id) || id <= 0) {
                throw fail(
                    ErrorCode.VALIDATION_ERROR,
                    "Student database ID must be a positive integer.",
                );
            }

            // Detect fields supplied by the request.
            const hasName = req.body?.name !== undefined;
            const hasEmail = req.body?.email !== undefined;
            const hasStatus = req.body?.status !== undefined;
            const hasDepartments =
                req.body?.departmentIds !== undefined;
            const hasYears =
                req.body?.academicYearIds !== undefined;
            const hasSections =
                req.body?.sectionIds !== undefined;

            // Require at least one field to update.
            if (
                !hasName &&
                !hasEmail &&
                !hasStatus &&
                !hasDepartments &&
                !hasYears &&
                !hasSections
            ) {
                throw fail(
                    ErrorCode.VALIDATION_ERROR,
                    "Provide at least one field to update.",
                );
            }

            // Validate basic profile fields.
            const name = hasName
                ? requiredString(req.body.name, "name", 200)
                : undefined;

            const email = hasEmail
                ? requiredString(
                      req.body.email,
                      "email",
                      255,
                  ).toLowerCase()
                : undefined;

            // Only ACTIVE and SUSPENDED are accepted.
            let status: "ACTIVE" | "SUSPENDED" | undefined;

            if (hasStatus) {
                if (typeof req.body.status !== "string") {
                    throw fail(
                        ErrorCode.VALIDATION_ERROR,
                        "Status must be ACTIVE or SUSPENDED.",
                    );
                }

                const normalizedStatus =
                    req.body.status.trim().toUpperCase();

                if (
                    normalizedStatus !== "ACTIVE" &&
                    normalizedStatus !== "SUSPENDED"
                ) {
                    throw fail(
                        ErrorCode.VALIDATION_ERROR,
                        "Status must be ACTIVE or SUSPENDED.",
                    );
                }

                status = normalizedStatus;
            }

            if (
                email !== undefined &&
                !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
            ) {
                throw fail(
                    ErrorCode.VALIDATION_ERROR,
                    "Invalid email.",
                );
            }

            // Validate scope IDs.
            const departmentIds = hasDepartments
                ? positiveIds(
                      req.body.departmentIds,
                      "departmentIds",
                  )
                : undefined;

            const academicYearIds = hasYears
                ? positiveIds(
                      req.body.academicYearIds,
                      "academicYearIds",
                  )
                : undefined;

            const sectionIds = hasSections
                ? positiveIds(
                      req.body.sectionIds,
                      "sectionIds",
                  )
                : undefined;

            await connection.beginTransaction();
            transactionStarted = true;

            // Lock and confirm that the requested account is a student.
            const [studentRows] =
                await connection.execute<StudentRow[]>(
                    `
                    SELECT
                        u.id,
                        sp.mub_id,
                        sp.name,
                        u.email,
                        u.status,
                        u.email_verified,
                        u.must_change_password,
                        u.created_at
                    FROM users u
                    INNER JOIN student_profiles sp
                        ON sp.user_id = u.id
                    WHERE u.id = ?
                      AND EXISTS (
                          SELECT 1
                          FROM user_roles ur
                          INNER JOIN roles r
                              ON r.id = ur.role_id
                          WHERE ur.user_id = u.id
                            AND r.name = 'student'
                      )
                    FOR UPDATE
                    `,
                    [id],
                );

            const currentStudent = studentRows[0];

            if (!currentStudent) {
                throw fail(
                    ErrorCode.NOT_FOUND,
                    "Student not found.",
                    404,
                );
            }

            // Check for duplicate email addresses.
            if (
                email !== undefined &&
                email !== currentStudent.email
            ) {
                const [duplicates] =
                    await connection.execute<RowDataPacket[]>(
                        `
                        SELECT id
                        FROM users
                        WHERE email = ?
                          AND id <> ?
                        LIMIT 1
                        `,
                        [email, id],
                    );

                if (duplicates.length > 0) {
                    throw fail(
                        ErrorCode.DUPLICATE,
                        "Email is already in use.",
                        409,
                    );
                }
            }

            // Update email when supplied.
            if (email !== undefined) {
                await connection.execute(
                    "UPDATE users SET email = ? WHERE id = ?",
                    [email, id],
                );
            }

            // Update student name when supplied.
            if (name !== undefined) {
                await connection.execute(
                    `
                    UPDATE student_profiles
                    SET name = ?
                    WHERE user_id = ?
                    `,
                    [name, id],
                );
            }

            // Update account status when supplied.
            if (status !== undefined) {
                await connection.execute(
                    "UPDATE users SET status = ? WHERE id = ?",
                    [status, id],
                );
            }

            // Update department, academic-year, and section assignments.
            if (
                departmentIds !== undefined ||
                academicYearIds !== undefined ||
                sectionIds !== undefined
            ) {
                const [currentDepartments] =
                    await connection.execute<ScopeRow[]>(
                        `
                        SELECT department_id AS id
                        FROM student_departments
                        WHERE student_user_id = ?
                        `,
                        [id],
                    );

                const [currentYears] =
                    await connection.execute<ScopeRow[]>(
                        `
                        SELECT academic_year_id AS id
                        FROM student_academic_years
                        WHERE student_user_id = ?
                        `,
                        [id],
                    );

                const [currentSections] =
                    await connection.execute<ScopeRow[]>(
                        `
                        SELECT section_id AS id
                        FROM student_sections
                        WHERE student_user_id = ?
                        `,
                        [id],
                    );

                const nextDepartments =
                    departmentIds ??
                    currentDepartments.map((row) => Number(row.id));

                const nextYears =
                    academicYearIds ??
                    currentYears.map((row) => Number(row.id));

                const nextSections =
                    sectionIds ??
                    currentSections.map((row) => Number(row.id));

                // Preserve existing hierarchy/scope validation.
                await validateScopes(
                    connection.execute.bind(connection) as never,
                    nextDepartments,
                    nextYears,
                    nextSections,
                    true,
                );

                const currentDepartmentIds =
                    currentDepartments.map((row) => Number(row.id));

                const currentYearIds =
                    currentYears.map((row) => Number(row.id));

                const currentSectionIds =
                    currentSections.map((row) => Number(row.id));

                const scopeChanged =
                    !sameIds(
                        currentDepartmentIds,
                        nextDepartments,
                    ) ||
                    !sameIds(currentYearIds, nextYears) ||
                    !sameIds(currentSectionIds, nextSections);

                // Remove this student's votes only when their
                // scope assignments actually change.
                if (scopeChanged) {
                    await connection.execute(
                        "DELETE FROM votes WHERE voter_user_id = ?",
                        [id],
                    );
                }

                if (departmentIds !== undefined) {
                    await connection.execute(
                        `
                        DELETE FROM student_departments
                        WHERE student_user_id = ?
                        `,
                        [id],
                    );

                    for (const departmentId of nextDepartments) {
                        await connection.execute(
                            `
                            INSERT INTO student_departments
                                (student_user_id, department_id)
                            VALUES (?, ?)
                            `,
                            [id, departmentId],
                        );
                    }
                }

                if (academicYearIds !== undefined) {
                    await connection.execute(
                        `
                        DELETE FROM student_academic_years
                        WHERE student_user_id = ?
                        `,
                        [id],
                    );

                    for (const yearId of nextYears) {
                        await connection.execute(
                            `
                            INSERT INTO student_academic_years
                                (student_user_id, academic_year_id)
                            VALUES (?, ?)
                            `,
                            [id, yearId],
                        );
                    }
                }

                if (sectionIds !== undefined) {
                    await connection.execute(
                        `
                        DELETE FROM student_sections
                        WHERE student_user_id = ?
                        `,
                        [id],
                    );

                    for (const sectionId of nextSections) {
                        await connection.execute(
                            `
                            INSERT INTO student_sections
                                (student_user_id, section_id)
                            VALUES (?, ?)
                            `,
                            [id, sectionId],
                        );
                    }
                }
            }

            await connection.commit();
            transactionStarted = false;

            sendSuccess(
                res,
                "STUDENT_UPDATED",
                "Student updated successfully.",
                { id },
            );
        } catch (error) {
            if (transactionStarted) {
                try {
                    await connection.rollback();
                } catch {
                    // Preserve the original error.
                }
            }

            next(error);
        } finally {
            connection.release();
        }
    },
);

/**
 * DELETE /api/students/:id
 */
router.delete(
    "/:id",
    async (req: Request, res: Response, next: NextFunction) => {
        const connection = await pool.getConnection();
        let transactionStarted = false;
        try {
            const id = Number(req.params.id);
            if (!Number.isSafeInteger(id) || id <= 0) {
                throw fail(
                    ErrorCode.VALIDATION_ERROR,
                    "Student database ID must be a positive integer.",
                );
            }
            await connection.beginTransaction();
            transactionStarted = true;
            const [students] = await connection.execute<StudentRow[]>(
                `SELECT
                    u.id,
                    sp.mub_id,
                    sp.name,
                    u.email,
                    u.status,
                    u.email_verified,
                    u.must_change_password,
                    u.created_at
                 FROM users u
                 INNER JOIN student_profiles sp ON sp.user_id = u.id
                 WHERE u.id = ?
                   AND EXISTS (
                      SELECT 1
                      FROM user_roles ur
                      INNER JOIN roles r ON r.id = ur.role_id
                      WHERE ur.user_id = u.id
                        AND r.name = 'student'
                   )
                 FOR UPDATE`,
                [id],
            );
            if (!students[0]) {
                throw fail(ErrorCode.NOT_FOUND, "Student not found.", 404);
            }
            // Delete all votes cast by this student before deleting their account.
            await connection.execute(
                "DELETE FROM votes WHERE voter_user_id = ?",
                [id],
            );
            // Delete relation rows using the actual schema column names.
            await connection.execute(
                "DELETE FROM student_sections WHERE student_user_id = ?",
                [id],
            );
            await connection.execute(
                "DELETE FROM student_academic_years WHERE student_user_id = ?",
                [id],
            );
            await connection.execute(
                "DELETE FROM student_departments WHERE student_user_id = ?",
                [id],
            );
            await connection.execute(
                "DELETE FROM user_roles WHERE user_id = ?",
                [id],
            );
            // student_profiles references users with ON DELETE CASCADE.
            await connection.execute(
                "DELETE FROM users WHERE id = ?",
                [id],
            );
            await connection.commit();
            transactionStarted = false;
            sendSuccess(
                res,
                "STUDENT_DELETED",
                "Student deleted successfully.",
                { id },
            );
        } catch (error) {
            if (transactionStarted) {
                try {
                    await connection.rollback();
                } catch {
                    // Preserve the original error.
                }
            }
            next(error);
        } finally {
            connection.release();
        }
    },
);
export default router;