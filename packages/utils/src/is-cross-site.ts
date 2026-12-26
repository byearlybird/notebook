/**
 * Whether a page on another site sent this request, by the header browsers set and pages can't. A
 * request without it, as from outside a browser, passes.
 */
export function isCrossSite(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  return site !== null && site !== "same-origin" && site !== "none";
}
