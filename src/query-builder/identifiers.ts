const identifierPattern =
    /^[A-Za-z_][A-Za-z0-9_]*$/;

export function quoteIdentifier(
    identifier: string,
): string {
    const trimmed = identifier.trim();

    if (!identifierPattern.test(trimmed)) {
        throw new Error(
            `Invalid SQL identifier: ${identifier}`,
        );
    }

    return `\`${trimmed}\``;
}