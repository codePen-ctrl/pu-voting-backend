export interface SignupInput {
  email: string;
  password: string;
}

export interface SignupResult {
  userId: number;
  email: string;
  status: "PENDING" | "ACTIVE";
  emailVerified: false;
}

export interface VerifyEmailInput {
  email: string;
  code: string;
}

export interface VerifyEmailResult {
  userId: number;
  email: string;
  status: "ACTIVE";
  emailVerified: true;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface LoginResult {
  userId: number;
  email: string;
  accessToken: string;
  refreshToken: string;
}

export interface RefreshTokenInput {
  refreshToken: string;
}

export interface RefreshTokenResult {
  accessToken: string;
  refreshToken: string;
}

export interface LogoutInput {
  refreshToken: string;
}

export interface LogoutResult {
  success: true;
}

export interface AdminSignupInput {
  email: string;
  password: string;
  adminCode: string;
}

export interface AdminSignupResult {
  userId: number;
  email: string;
  status: "PENDING" | "ACTIVE";
  emailVerified: boolean;
  role: "admin";
}

export interface ForgotPasswordInput {
  email: string;
}

export interface ForgotPasswordResult {
  email: string;
  message: string;
}

export interface VerifyResetCodeInput {
  email: string;
  code: string;
}

export interface VerifyResetCodeResult {
  email: string;
  verified: true;
}

export interface ResetPasswordInput {
  email: string;
  code: string;
  newPassword: string;
}

export interface ResetPasswordResult {
  email: string;
  passwordReset: true;
}

export interface ResendVerificationCodeInput {
  email: string;
}

export interface ResendVerificationCodeResult {
  userId: number;
  email: string;
  message: string;
}
