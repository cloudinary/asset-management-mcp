import { BeforeRequestContext, BeforeRequestHook } from "./types.js";

/**
 * Sends the folder search sort order as `sort_by[][field]=direction`.
 */
export class FolderSortHook implements BeforeRequestHook {
    beforeRequest(
        hookCtx: BeforeRequestContext,
        request: Request,
    ): Request {
        if (hookCtx.operationID !== "searchFolders") {
            return request;
        }

        const url = new URL(request.url);
        const values = url.searchParams.getAll("sort_by");
        if (values.length === 0) {
            return request;
        }

        url.searchParams.delete("sort_by");
        for (const value of values) {
            const parts = value.split(",");
            for (let i = 0; i + 1 < parts.length; i += 2) {
                url.searchParams.append(`sort_by[][${parts[i]}]`, parts[i + 1]!);
            }
        }

        return new Request(url, request);
    }
}
