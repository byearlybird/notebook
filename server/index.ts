import { createAI } from "./ai/create-ai";
import { DEV_STARLING_URL } from "../src/starling-url";
import { serveAPI } from "./serve-api";
import { loadPage } from "./serve-page";

const openAIKey = process.env.OPENAI_API_KEY;
if (!openAIKey) throw new Error("Set OPENAI_API_KEY, which recaps need");

// The one the page was built with (build.ts)
const starlingURL = new URL(process.env.STARLING_URL ?? DEV_STARLING_URL).origin;

const services = {
  starlingURL,
  serveAI: createAI(openAIKey),
};
const servePage = await loadPage(`${import.meta.dir}/../dist`, starlingURL);

const server = Bun.serve({
  port: Number(process.env.PORT ?? 1420),
  development: false,
  // OpenAI and the calendar servers can take longer than Bun's 10 seconds to start answering
  idleTimeout: 120,
  // Room for the longest recap MAX_RECAP_CHARS allows
  maxRequestBodySize: 4 * 1024 * 1024,
  routes: {
    "/api/*": (request) => serveAPI(request, services),
    "/*": servePage,
  },
});

console.log(`The notebook is at ${server.url}`);
