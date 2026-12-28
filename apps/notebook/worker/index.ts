import { STARLING_URL } from "../src/starling-url";
import { serveAPI } from "./serve-api";
import type { Services } from "./serve-api";

type Env = Pick<Services, "AI">;

export default {
  fetch: (request: Request, { AI }: Env): Promise<Response> =>
    serveAPI(request, { AI, starlingURL: STARLING_URL }),
};
