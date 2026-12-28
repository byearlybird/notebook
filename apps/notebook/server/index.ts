import { createAI } from "@studio/ai";
import { STARLING_URL } from "../src/starling-url";
import { serveAPI } from "./serve-api";
import { loadPage } from "./serve-page";

const openAIKey = process.env.OPENAI_API_KEY;
if (!openAIKey) throw new Error("Set OPENAI_API_KEY, which recaps need");

const services = {
  starlingURL: STARLING_URL,
  serveAI: createAI({
    openAIKey,
    // Railway's edge sets this header, over any the request came with
    requesterIP: (request) => request.headers.get("x-real-ip") ?? "unknown",
  }),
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
    "/api/*": (request) => serveAPI(request, services),
    "/*": servePage,
  },
});

console.log(`The notebook is at ${server.url}`);
