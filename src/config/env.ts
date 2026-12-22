import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),

  PORT: z.coerce.number().int().min(1).max(65535).default(3000),

  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().min(1).max(65535).default(3306),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string(),
  DB_NAME: z.string().min(1),
  DB_SSL: z.enum(["true", "false"]).default("true").transform((value) => value === "true"),
  DB_SSL_CA_FILE: z.string().min(1).optional(),
  HOST: z.string().default("0.0.0.0"),

  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),

  ADMIN_CREATION_SECRET: z.string().min(16),

  // -----------------------------------------
  // Resend Email
  // -----------------------------------------
  RESEND_API_KEY: z.string().min(1),
  RESEND_FROM_NAME: z.string().min(1),
  RESEND_FROM_EMAIL: z.string().email(),

  CORS_ORIGIN: z
    .string()
    .default("http://localhost:5173")
    .transform((value) =>
      value
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.string().url()).min(1)),

  SUPABASE_URL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().url().optional(),
  ),

  SUPABASE_SERVICE_ROLE_KEY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),

  SUPABASE_CANDIDATE_PHOTOS_BUCKET: z
    .string()
    .min(1)
    .default("candidate-photos"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error(
    "Invalid environment configuration: ",
    parsed.error.flatten().fieldErrors,
  );

  throw new Error("Environment configuration is invalid.");
}

export const env = parsed.data;
