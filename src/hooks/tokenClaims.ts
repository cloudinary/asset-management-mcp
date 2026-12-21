/**
 * Reads one claim of an OAuth access token.
 *
 * The token is a JWT, and the claims this server needs sit under `ext` in its
 * payload. The payload is read without checking the signature: the API checks
 * the token on every request, so use a value only where a wrong one does no
 * harm. Never log the token or what this returns for it.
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
