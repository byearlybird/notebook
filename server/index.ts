import { createStarling } from "@byearlybird/starling-server";
import { createAI } from "./ai/create-ai";
import { serveAPI } from "./serve-api";
import { loadPage } from "./serve-page";

const openAIKey = process.env.OPENAI_API_KEY;
if (!openAIKey) throw new Error("Set OPENAI_API_KEY, which recaps need");
const adminPassword = process.env.ADMIN_PASSWORD;
if (!adminPassword) throw new Error("Set ADMIN_PASSWORD, which signs in to Starling's dashboard");

// Accounts and sync, at /starling, with its dashboard at /starling/admin
const starling = createStarling({
  // Every account, and all it synced, so on a disk that lasts (.railway/railway.ts)
  dataDir: process.env.DATA_DIR ?? "data",
  adminPassword,
  // The header that Railway's proxy puts the client's address in
  trustProxy: process.env.RAILWAY_ENVIRONMENT_NAME ? "x-real-ip" : null,
  dashboardName: "Notebook",
});

const services = {
  authenticate: starling.authenticate,
  serveAI: createAI(openAIKey),
};
const servePage = await loadPage(`${import.meta.dir}/../dist`);

const server = Bun.serve({
  port: Number(process.env.PORT ?? 1420),
  development: false,
  // OpenAI and the calendar servers can take longer than Bun's 10 seconds to start answering
  idleTimeout: 120,
  // Room for the longest recap MAX_RECAP_CHARS allows
  maxRequestBodySize: 4 * 1024 * 1024,
  routes: {
    "/starling/*": starling.handle,
    "/api/*": (request) => serveAPI(request, services),
    "/*": servePage,
  },
});

console.log(`The notebook is at ${server.url}`);

// Without this, a container ignores being stopped, and is killed after a delay
process.once("SIGTERM", () => {
  starling.close();
  process.exit();
});
