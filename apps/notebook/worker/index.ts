// Hands `/api/` to earlybird-sync so sign-in and sync are same-origin for the page: its own
// `fetch` carries the session cookie and passes the server's cross-site check, with no CORS.

type Env = { SYNC: { fetch(request: Request): Promise<Response> } };

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    const forwarded = new Request(request);
    forwarded.headers.set("earlybird-app", "notebook");
    return env.SYNC.fetch(forwarded);
  },
};
