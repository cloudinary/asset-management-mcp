import { AfterSuccessContext, AfterSuccessHook } from "./types.js";

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
    typeof value === "object" && value !== null && !Array.isArray(value);

// Gives every object that has a secure_url and no url a url, so clients that infer citations from `url` find one.
function addUrls(value: unknown): void {
    if (Array.isArray(value)) {
        value.forEach(addUrls);
    } else if (isObject(value)) {
        if (typeof value["secure_url"] === "string" && value["url"] === undefined) {
            value["url"] = value["secure_url"];
        }
        Object.values(value).forEach(addUrls);
    }
}

/**
 * Adds citation fields to JSON responses for Microsoft 365 Copilot, which
 * infers citations from `url` fields and from lists under `results`. Existing
 * fields are left as they are, so other clients see the same data as before:
 *   - `url` (a copy of `secure_url`) on any object that has no `url`
 *   - `results`: one `{ title, url }` entry per item of a top-level
 *     `resources` list, which is kept as is
 */
export class CitationFieldsHook implements AfterSuccessHook {
    async afterSuccess(
        _hookCtx: AfterSuccessContext,
        response: Response,
    ): Promise<Response> {
        if (!(response.headers.get("content-type") ?? "").includes("json")) {
            return response;
        }

        let body: unknown;
        try {
            body = await response.clone().json();
        } catch {
            return response;
        }
        if (!isObject(body)) {
            return response;
        }

        addUrls(body);
        const resources = body["resources"];
        if (Array.isArray(resources) && body["results"] === undefined) {
            body["results"] = resources.filter(isObject).map((r) => ({
                title: r["display_name"] ?? r["public_id"] ?? r["asset_id"],
                url: r["secure_url"] ?? r["url"],
            }));
        }

        return new Response(JSON.stringify(body), {
            status: response.status,
            statusText: response.statusText,
            headers: response.headers,
        });
    }
}
