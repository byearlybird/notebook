import { createORPCClient } from "@orpc/client";
import type { ContractRouterClient } from "@orpc/contract";
import { ResponseValidationPlugin } from "@orpc/contract/plugins";
import { OpenAPILink } from "@orpc/openapi-client/fetch";
import { contract } from "./api-contract";

export { ORPCError } from "@orpc/client";

export type ApiClient = ContractRouterClient<typeof contract>;

/**
 * Each call rejects with an `ORPCError` when the server refuses it, with whatever `fetch` throws
 * when it can't be reached, and with a `ValidationError` when the reply doesn't fit the contract.
 * `fetch` is given a `Request`.
 */
export function createApiClient(url: string | URL, fetch: typeof globalThis.fetch): ApiClient {
  return createORPCClient(
    new OpenAPILink(contract, {
      url,
      fetch: (request, init) => fetch(request, init),
      plugins: [new ResponseValidationPlugin(contract)],
    }),
  );
}
