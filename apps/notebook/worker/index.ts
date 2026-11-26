// The notebook on the web, at notebook.byearlybird.com. Cloudflare serves the page from `dist-web`;
// `/api/` reaches this Worker, which hands it to earlybird-sync (apps/sync), so sign-in and sync are
// same-origin for the page. It names the request as the notebook's, whatever the browser sent.
// Builds of the macOS and iOS apps from before 2026-11-13 still call this origin's `/api/` too.

type Env = { SYNC: { fetch(request: Request): Promise<Response> } };

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    const forwarded = new Request(request);
    forwarded.headers.set("earlybird-app", "notebook");
    return env.SYNC.fetch(forwarded);
  },
};
