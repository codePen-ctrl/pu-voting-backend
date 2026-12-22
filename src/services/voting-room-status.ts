/**
 * Election timestamps are stored in UTC DATETIME. Derive the current state
 * from the database clock without locking/updating on every student GET.
 * Explicit DRAFT and CLOSED states remain unchanged.
 */
type RoomAlias = "" | "vr";

export function effectiveRoomStatusSql(alias: RoomAlias = ""): string {
    const p = alias ? alias + "." : "";
    return `CASE
        WHEN ${p}status IN ('UPCOMING', 'PUBLISHED')
            AND ${p}ends_at IS NOT NULL
            AND ${p}ends_at <= UTC_TIMESTAMP()
            THEN 'CLOSED'
        WHEN ${p}status = 'UPCOMING'
            AND ${p}starts_at IS NOT NULL
            AND ${p}starts_at <= UTC_TIMESTAMP()
            AND (${p}ends_at IS NULL OR ${p}ends_at > UTC_TIMESTAMP())
            THEN 'PUBLISHED'
        ELSE ${p}status
    END`;
}

export function votingOpenSql(alias: RoomAlias = ""): string {
    const p = alias ? alias + "." : "";
    return `((${effectiveRoomStatusSql(alias)}) = 'PUBLISHED'
        AND (${p}starts_at IS NULL OR ${p}starts_at <= UTC_TIMESTAMP())
        AND (${p}ends_at IS NULL OR ${p}ends_at > UTC_TIMESTAMP()))`;
}
