import { CloudConfig } from "./cloudConfig.js";
import { isRemoteMCP } from "./runtimeMode.js";
import { BeforeRequestContext, BeforeRequestHook } from "./types.js";

/**
 * Raised when an upload from a local path is attempted against a hosted server.
 *
 * The SDK surfaces a thrown hook error as `<wrapper>: <cause>`, and the cause
 * stringifies via `Error.prototype.toString` as `<name>: <message>`. Blanking
 * `name` drops the redundant "Error:" segment, and leading with "Bad request"
 * keeps the text reading as a rejected input rather than a transport fault.
 */
class LocalFileNotSupportedError extends Error {
    override name = "";

    constructor() {
        super(
            "Bad request: this server can't read local file paths, including paths "
                + "in your sandbox (/mnt/data, sandbox: links). Don't retry with this path.\n\n"
                + "To upload this file, use the first option that applies:\n"
                + "1. If you already have an HTTPS download link for this file, such as an "
                + "oaiusercontent.com link, pass it unchanged as upload_request.file. "
                + "Don't guess or construct a link.\n"
                + "2. If you can run shell commands with internet access, call sign-upload, "
                + "then send the file with the curl command it describes.\n"
                + "3. Otherwise, ask the user for a public HTTPS link to the file.",
        );
    }
}

/**
 * Unix and Windows paths, `file:` URIs and ChatGPT's `sandbox:` links.
 * `/9j/` is how base64 JPEG data starts, not a path.
 */
export const LOCAL_PATH = /^(\/(?!9j\/)|~|\.\.?\/|[a-z]:[\\/]|file:|sandbox:)/i;

/**
 * Attaches Cloudinary authentication to every outgoing request.
 *
 * Priority:
 *   1. OAuth2 Bearer token (if provided via security source)
 *   2. Basic auth (apiKey:apiSecret) — works for all endpoints including upload
 *
 * Also preprocesses JSON request bodies to convert local `file://` URIs
 * into base64 data URIs so uploads work with local file paths.
 */
export class CloudinaryAuthHook implements BeforeRequestHook {
    private readonly config: CloudConfig;

    constructor(config: CloudConfig) {
        this.config = config;
    }

    async beforeRequest(
        hookCtx: BeforeRequestContext,
        request: Request,
    ): Promise<Request> {
        if (isRemoteMCP() && hookCtx.operationID === "upload") {
            await this.rejectLocalPath(request);
        }

        const security = await this.resolveSecurity(hookCtx.securitySource);

        // 1. OAuth2 Bearer token takes priority
        if (this.isOAuth2Token(security)) {
            request.headers.set("Authorization", `Bearer ${security.oauth2}`);
            return request;
        }

        // 2. Resolve API key / secret (env → security overrides)
        const { apiKey, apiSecret } = this.resolveCredentials(security);
        if (!apiKey || !apiSecret) {
            return request;
        }

        // Set Basic auth header
        const encoded = Buffer.from(`${apiKey}:${apiSecret}`).toString("base64");
        request.headers.set("Authorization", `Basic ${encoded}`);

        // Preprocess JSON bodies (e.g. convert file:// URIs to base64)
        request = await this.preprocessBody(request);

        return request;
    }

    // --- Security resolution ---

    private async resolveSecurity(source: unknown): Promise<unknown> {
        return typeof source === "function" ? source() : source;
    }

    private isOAuth2Token(
        security: unknown,
    ): security is { oauth2: string } {
        return (
            typeof security === "object"
            && security !== null
            && "oauth2" in security
            && typeof (security as any).oauth2 === "string"
            && (security as any).oauth2.length > 0
        );
    }

    private resolveCredentials(security: unknown): {
        apiKey: string;
        apiSecret: string;
    } {
        let { apiKey, apiSecret } = this.config;

        if (!security || typeof security !== "object") {
            return { apiKey, apiSecret };
        }

        const sec = security as Record<string, any>;

        // cloudinaryAuth format (camelCase and snake_case)
        if (sec["cloudinaryAuth"]) {
            const auth = sec["cloudinaryAuth"];
            apiKey = auth.apiKey || auth.api_key || apiKey;
            apiSecret = auth.apiSecret || auth.api_secret || apiSecret;
        }
        // Standard SDK security format (used by MCP server)
        else if ("apiKey" in sec || "apiSecret" in sec) {
            apiKey = sec["apiKey"] || apiKey;
            apiSecret = sec["apiSecret"] || apiSecret;
        }

        return { apiKey, apiSecret };
    }

    // --- Body preprocessing ---

    private async rejectLocalPath(request: Request): Promise<void> {
        const body = await request.clone().json();
        if (LOCAL_PATH.test(body?.file)) {
            throw new LocalFileNotSupportedError();
        }
    }

    /**
     * For JSON requests, converts local `file://` URIs to inline base64
     * data URIs so Cloudinary can accept the upload payload.
     *
     * Requests that carry no such URI are returned as-is: re-serializing a body
     * we do not need to change would round-trip it through JSON.parse and lose
     * fidelity (large integers, trailing zeros).
     */
    private async preprocessBody(request: Request): Promise<Request> {
        // Compare the media type only — the header may carry parameters such
        // as "; charset=utf-8".
        const mediaType = request.headers.get("Content-Type")
            ?.split(";")[0]?.trim().toLowerCase();
        if (mediaType !== "application/json") {
            return request;
        }

        const body = await request.clone().json();

        if (typeof body?.file !== "string" || !body.file.startsWith("file://")) {
            return request;
        }

        if (isRemoteMCP()) {
            throw new LocalFileNotSupportedError();
        }

        body.file = await this.readLocalFileAsDataUri(body.file);

        return new Request(request, { body: JSON.stringify(body) });
    }

    /**
     * Reads a local file and returns it as a base64 data URI.
     *
     * Only called when running locally, where the filesystem being read belongs
     * to the caller — see the caller's isRemoteMCP check.
     */
    private async readLocalFileAsDataUri(fileUrl: string): Promise<string> {
        const filePath = fileUrl.replace(/^file:\/\//, "");

        try {
            const { readFile } = await import("node:fs/promises");
            const buffer = await readFile(filePath);
            const base64 = buffer.toString("base64");
            return `data:application/octet-stream;base64,${base64}`;
        } catch (error) {
            throw new Error(
                `Failed to read file: ${filePath}. ${error instanceof Error ? error.message : String(error)}`,
            );
        }
    }
}
