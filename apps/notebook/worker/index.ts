// Sign-in, key bundles and sync, all under /api/ on the app's own origin, are earlybird-sync's
// (apps/sync), which keeps the accounts every app shares. Everything that reaches this Worker past
// the assets goes there, named as Notebook's; this sets the header whatever the browser sent.
export default {
  fetch(request, env) {
    const forwarded = new Request(request);
    forwarded.headers.set("earlybird-app", "notebook");
    return env.SYNC.fetch(forwarded);
  },
} satisfies ExportedHandler<Env>;
