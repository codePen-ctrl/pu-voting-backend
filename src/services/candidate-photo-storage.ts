
import {
    createClient,
    type SupabaseClient,
} from "@supabase/supabase-js";

import { env } from "../config/env.js";

const MAX_FILE_SIZE = 5 * 1024 * 1024;

const ALLOWED_MIME_TYPES = new Set([
    "image/jpeg",
    "image/png",
    "image/webp",
]);

export interface UploadCandidatePhotoInput {
    path: string;
    buffer: Buffer;
    contentType: string;
}

let client: SupabaseClient | null = null;

function getClient(): SupabaseClient {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
        throw new Error(
            "Supabase Storage is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
        );
    }

    if (!client) {
        client = createClient(
            env.SUPABASE_URL,
            env.SUPABASE_SERVICE_ROLE_KEY,
            {
                auth: {
                    autoRefreshToken: false,
                    persistSession: false,
                },
            },
        );
    }

    return client;
}

export function getCandidatePhotoBucket(): string {
    return env.SUPABASE_CANDIDATE_PHOTOS_BUCKET;
}

export function getCandidatePhotoUrl(
    path: string | null,
): string | null {
    if (!path || !env.SUPABASE_URL) {
        return null;
    }

    if (!env.SUPABASE_SERVICE_ROLE_KEY) {
        return null;
    }

    return getClient()
        .storage
        .from(getCandidatePhotoBucket())
        .getPublicUrl(path)
        .data.publicUrl;
}

export async function uploadCandidatePhoto({
    path,
    buffer,
    contentType,
}: UploadCandidatePhotoInput): Promise<void> {
    if (!path.trim()) {
        throw new Error("Candidate photo path is required.");
    }

    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        throw new Error(
            "The candidate photo is empty or invalid.",
        );
    }

    if (buffer.length > MAX_FILE_SIZE) {
        throw new Error(
            "Candidate photos must be 5 MB or smaller.",
        );
    }

    if (!ALLOWED_MIME_TYPES.has(contentType)) {
        throw new Error(
            "Only JPEG, PNG, and WebP images are allowed.",
        );
    }

    try {
        const bucket = getCandidatePhotoBucket();
        const supabase = getClient();

        const { data, error } = await supabase.storage
            .from(bucket)
            .upload(path, buffer, {
                contentType,
                cacheControl: "3600",
                upsert: false,
            });

        if (error) {
            console.error(
                "Supabase Storage returned an error:",
                {
                    name: error.name,
                    message: error.message,
                    status: error.status,
                    statusCode: error.statusCode,
                    cause:
                        error instanceof Error
                            ? error.cause
                            : undefined,
                },
            );

            throw new Error(
                `Unable to upload candidate photo: ${error.message}`,
            );
        }

    } catch (error: unknown) {
        if (
            error instanceof Error &&
            error.message.startsWith(
                "Unable to upload candidate photo:",
            )
        ) {
            throw error;
        }

        const cause =
            error instanceof Error ? error.cause : undefined;

        console.error("Candidate photo upload failed:", {
            name:
                error instanceof Error
                    ? error.name
                    : "UnknownError",
            message:
                error instanceof Error
                    ? error.message
                    : String(error),
            cause:
                cause instanceof Error
                    ? {
                          name: cause.name,
                          message: cause.message,
                          code: (
                              cause as NodeJS.ErrnoException
                          ).code,
                      }
                    : cause,
        });

        throw new Error(
            "Candidate photo upload failed. Check the backend console for diagnostic details.",
            { cause: error },
        );
    }
}

export async function removeCandidatePhoto(
    path: string | null,
): Promise<void> {
    if (!path) {
        return;
    }

    const { error } = await getClient()
        .storage
        .from(getCandidatePhotoBucket())
        .remove([path]);

    if (error) {
        throw new Error(
            `Unable to remove candidate photo: ${error.message}`,
        );
    }
}
