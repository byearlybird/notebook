import { implement, ORPCError } from "@orpc/server";
import { contract, RecapReplySchema } from "@studio/contract";
import type { RecapReply } from "@studio/contract";
import OpenAI from "openai";
import { RECAP_PROMPT, RECAP_SCHEMA } from "./recap";

type Context = {
  request: Request;
  openAIKey: string;
  /** Counts each IP's recaps. */
  recapLimit: RateLimit;
};

const os = implement(contract).$context<Context>();

/** OpenAI's cheapest model. */
const WRITING_MODEL = "gpt-6-luna";

async function recapWeek(apiKey: string, text: string): Promise<RecapReply> {
  const openai = new OpenAI({ apiKey });
  const response = await openai.responses.create({
    model: WRITING_MODEL,
    instructions: RECAP_PROMPT,
    input: text,
    text: {
      format: { type: "json_schema", name: "recap", strict: true, schema: RECAP_SCHEMA },
    },
    // Thinking is on by default and bills its tokens as output; recapping doesn't need it
    reasoning: { effort: "none" },
    // OpenAI would otherwise keep the notebook's text and the recap for at least 30 days. Its
    // abuse-monitoring logs may still hold them for up to 30.
    store: false,
    // A cut-off reply is useless, so this must fit the longest one wanted; a 70-word paragraph is
    // about a hundred tokens.
    max_output_tokens: 512,
  });
  if (response.status !== "completed") {
    const reason = response.incomplete_details?.reason ?? response.error?.code;
    throw new Error(`The reply is ${response.status}: ${reason}`);
  }
  // As when the model refuses
  if (response.output_text === "") throw new Error("The reply had no text");
  return RecapReplySchema.parse(JSON.parse(response.output_text));
}

/** Never OpenAI's own message, which can name the account or part of its key. */
function failureDetail(error: unknown): string {
  if (error instanceof OpenAI.APIError) return `OpenAI answered ${error.status}: ${error.code}`;
  return error instanceof Error ? error.message : String(error);
}

/**
 * Nothing here reads the session, so anyone who can reach an app's page can ask. The cap on the
 * text bounds what one request costs, the limit on each IP how many it can send, and refusing
 * cross-site requests keeps other sites from spending the model on their visitors.
 */
export const ai = os.ai.router({
  recap: os.ai.recap.handler(async ({ input, context }) => {
    const requesterIP = context.request.headers.get("cf-connecting-ip") ?? "unknown";
    const { success: isAllowed } = await context.recapLimit.limit({ key: requesterIP });
    if (!isAllowed) {
      throw new ORPCError("TOO_MANY_REQUESTS", {
        message: "Too many recaps requested; try again in a minute",
      });
    }
    try {
      return await recapWeek(context.openAIKey, input.text);
    } catch (error) {
      // Never logged, as it may hold the text: it goes back to the sender, and nowhere else.
      throw new ORPCError("BAD_GATEWAY", {
        message: "Couldn't write a recap of that week",
        data: { detail: failureDetail(error).slice(0, 500) },
      });
    }
  }),
});
