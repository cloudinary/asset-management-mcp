/*
 * Reads one claim of an OAuth token without checking its signature: never use it to grant access, never log it.
 */
export function readExtClaim(token: string, name: string): string | undefined {
    const payload = token.split(".")[1];
    if (!payload) {
        return undefined;
    }

    try {
        const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
        const value = claims?.ext?.[name];
        return typeof value === "string" && value.length > 0 ? value : undefined;
    } catch {
        return undefined;
    }
}
