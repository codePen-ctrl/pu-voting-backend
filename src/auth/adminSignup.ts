import { tools } from "../tools/index.js";

import {
  validateEmail,
  validatePassword,
  hashPassword,
  verifyTotp,
} from "../helpers/index.js";

import { AppError } from "../core/errors/AppError.js";
import { ErrorCode } from "../core/errors/errorCodes.js";

import type { AdminSignupInput, AdminSignupResult } from "./auth.types.js";

export async function adminSignup(
  input: AdminSignupInput,
): Promise<AdminSignupResult> {
  const email = input.email.trim().toLowerCase();

  if (!validateEmail(email)) {
    throw new AppError(
      ErrorCode.VALIDATION_ERROR,
      "Invalid email address.",
      400,
    );
  }

  const passwordValidation = validatePassword(input.password);

  if (!passwordValidation.valid) {
    throw new AppError(
      ErrorCode.VALIDATION_ERROR,
      passwordValidation.error,
      400,
    );
  }

  if (!input.adminCode?.trim()) {
    throw new AppError(
      ErrorCode.VALIDATION_ERROR,
      "Admin creation code is required.",
      400,
    );
  }

  const totpValid = verifyTotp(input.adminCode);

  if (!totpValid) {
    throw new AppError(
      ErrorCode.UNAUTHORIZED,
      "Invalid admin creation code.",
      401,
    );
  }

  const existingUsers = await tools.getTable({
    table: "users",
    columns: ["id", "email"],
    where: {
      email,
    },
    limit: 1,
  });

  if (existingUsers.length > 0) {
    throw new AppError(
      ErrorCode.DUPLICATE,
      "An account with this email already exists.",
      409,
    );
  }

  const passwordHash = await hashPassword(input.password);

  // Email verification is temporarily skipped.
  const user = await tools.setTable({
    table: "users",
    data: {
      email,
      password_hash: passwordHash,
      email_verified: true,
      status: "ACTIVE",
    },
  });

  const userId = Number(user.insertId);

  const adminRoles = await tools.getTable({
    table: "roles",
    columns: ["id", "name"],
    where: {
      name: "admin",
    },
    limit: 1,
  });

  if (adminRoles.length === 0) {
    throw new AppError(
      ErrorCode.INTERNAL_ERROR,
      "Admin role does not exist.",
      500,
    );
  }

  const roleId = Number(adminRoles[0]?.id);

  await tools.setTable({
    table: "user_roles",
    data: {
      user_id: userId,
      role_id: roleId,
    },
  });

  return {
    userId,
    email,
    status: "ACTIVE",
    emailVerified: true,
    role: "admin",
  };
}
