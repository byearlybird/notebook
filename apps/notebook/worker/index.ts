// Hands `/api/` to earlybird-sync so sign-in and sync are same-origin for the web page. Builds of
// the macOS and iOS apps from before 2026-11-13 still call this origin's `/api/` too.

type Env = { SYNC: { fetch(request: Request): Promise<Response> } };

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    const forwarded = new Request(request);
    forwarded.headers.set("earlybird-app", "notebook");
    return env.SYNC.fetch(forwarded);
  },
};
