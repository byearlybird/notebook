import { env } from "cloudflare:workers";
import { applyD1Migrations } from "cloudflare:test";
import type { D1Migration } from "cloudflare:test";

declare global {
  namespace Cloudflare {
    interface Env {
      ACCOUNTS_MIGRATIONS: D1Migration[];
    }
  }
}
await applyD1Migrations(env.ACCOUNTS, env.ACCOUNTS_MIGRATIONS);
