import type { RequestHandler } from "express";

import { tools } from "../tools/index.js";

import { AppError } from "../core/errors/AppError.js";
import { ErrorCode } from "../core/errors/errorCodes.js";

export function requirePermission(
    permissionName: string
): RequestHandler {

    return async (req, _res, next) => {
        try {
            if (!req.user) {
                next(
                    new AppError(
                        ErrorCode.UNAUTHORIZED,
                        "Authentication is required.",
                        401,
                    ),
                );
                return;
            }

            if (!permissionName.trim()) {
                next(
                    new AppError(
                        ErrorCode.BAD_REQUEST,
                        "Permission name is required.",
                        400,
                    ),
                );
                return;
            }

            const userRoles = await tools.getTable({
                table: "user_roles",
                columns: ["role_id"],
                where: {
                    user_id: req.user.userId
                },
            });

            if (userRoles.length === 0) {
                next(
                    new AppError(
                        ErrorCode.FORBIDDEN,
                        "You do not have the required permission.",
                        403,
                    ),
                );
                return;
            }

            const roleIds =
                userRoles.map(
                    (item) => Number(item.role_id),
                );

            const rolePermissions =
                await tools.getTable({
                    table: "role_permissions",
                    columns: ["permission_id"],
                    where: {
                        role_id: {
                            $in: roleIds,
                        },
                    },
                });

            if (rolePermissions.length === 0) {
                next(
                    new AppError(
                        ErrorCode.FORBIDDEN,
                        "You do not have the required permission.",
                        403,
                    ),
                );
                return;
            }

            const permissionIds =
                rolePermissions.map(
                    (item) =>
                        Number(item.permission_id),
                );

            const permissions =
                await tools.getTable({
                    table: "permissions",
                    columns: ["id", "name"],
                    where: {
                        id: {
                            $in: permissionIds,
                        },
                    },
                });

            const hasPermission =
                permissions.some(
                    (permission) =>
                        permission.name ===
                        permissionName,
                );

            if (!hasPermission) {
                next(
                    new AppError(
                        ErrorCode.FORBIDDEN,
                        "You do not have the required permission.",
                        403,
                    ),
                );
                return;
            }

            next();
        } catch (error) {
            next(error);
        }
    };
}