import { tools } from "../tools/index";

import {
  validateEmail,
  validatePassword,
  hashPassword,
  hashOtp,
  generateOtp,
  sendEmailCode,
} from "../helpers/index";

import type { SignupInput, SignupResult } from "./auth.types";

import { AppError } from "../core/errors/AppError";
import { ErrorCode } from "../core/errors/errorCodes.js";

export async function signup(input: SignupInput): Promise<SignupResult> {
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

  const existionUsers = await tools.getTable({
    table: "users",
    columns: ["id"],
    where: {
      email,
    },
    limit: 1,
  });

  if (existionUsers.length > 0) {
    throw new AppError(ErrorCode.DUPLICATE, "Email is already registered", 409);
  }

  const passwordHash = await hashPassword(input.password);

  const user = await tools.setTable({
    table: "users",
    data: {
      email,
      password_hash: passwordHash,
      email_verified: false,
      status: "PENDING",
    },
  });

  const userId = Number(user.insertId);

  const otp = generateOtp({
    length: 6,
  });

  const otpHash = await hashOtp(otp);

  const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // OTP expires in 10 minutes

  await tools.setTable({
    table: "email_verifications",
    data: {
      user_id: userId,
      code_hash: otpHash,
      expires_at: expiresAt,
      verified_at: null,
      attempts: 0,
      used_at: null,
    },
  });

  //   await sendEmailCode({
  //     to: email,
  //     code: otp,
  //   });

  return {
    userId,
    email,
    status: "ACTIVE",
    emailVerified: false,
  };
}
