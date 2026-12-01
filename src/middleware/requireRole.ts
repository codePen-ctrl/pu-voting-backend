import type { RequestHandler } from "express";

import { tools } from "../tools/index.js";

import { AppError } from "../core/errors/AppError.js";
import { ErrorCode } from "../core/errors/errorCodes.js";

export function requireRole(
    roleName: string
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
                        "You do not have the required role.",
                        403,
                    ),
                );
                return;
            }

            const roleIds = userRoles.map(
                (item) => Number(item?.role_id)
            );

            const roles = await tools.getTable({
                table: "roles",
                columns: ["id", "name"],
                where: {
                    id: {
                        $in: roleIds
                    },
                },
            });

            const hasRole = roles.some(
                (role) => role?.name === roleName
            );

            if (!hasRole) {
                next(
                    new AppError(
                        ErrorCode.FORBIDDEN,
                        "You do not have the required role.",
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