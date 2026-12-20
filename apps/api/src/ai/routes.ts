import { ORPCError } from "@orpc/server";
import { RecapReplySchema } from "@studio/contract";
import type { RecapReply } from "@studio/contract";
import { os } from "../orpc";
import { RECAP_PROMPT, RECAP_SCHEMA } from "./recap";

/**
 * Supports JSON mode, which holds the reply to the output schema. Chosen for cost: about a fifth of
 * Llama 3.3 70B's price per request.
 */
const WRITING_MODEL = "@cf/google/gemma-4-26b-a4b-it";

async function recapWeek(ai: Ai, text: string): Promise<RecapReply> {
  const result = await ai.run(WRITING_MODEL, {
    messages: [
      { role: "system", content: RECAP_PROMPT },
      { role: "user", content: text },
    ],
    response_format: { type: "json_schema", json_schema: { name: "recap", schema: RECAP_SCHEMA } },
    // Thinking is on by default and bills its tokens as output; recapping doesn't need it
    chat_template_kwargs: { enable_thinking: false },
    // At the default temperature, replies come back cut short, repeated or looping until
    // max_tokens.
    temperature: 0.3,
    // A cut-off reply is useless, so this must fit the longest one wanted; a 70-word paragraph is
    // about a hundred tokens.
    max_tokens: 512,
  });
  const choice = result.choices[0];
  if (choice?.finish_reason === "length") throw new Error("The reply ran past max_tokens");
  const content = choice?.message.content;
  if (typeof content !== "string") throw new Error("The reply had no content");
  return RecapReplySchema.parse(JSON.parse(content));
}

/**
 * Nothing here reads the session, so anyone who can reach an app's page can ask; the cap on the
 * text bounds what one request costs, and refusing cross-site requests keeps other sites from
 * spending the model on their visitors.
 */
export const ai = os.ai.router({
  recap: os.ai.recap.handler(async ({ input, context }) => {
    try {
      return await recapWeek(context.ai, input.text);
    } catch (error) {
      // Never logged, as it may hold the text: it goes back to the sender, and nowhere else.
      const detail = error instanceof Error ? error.message : String(error);
      throw new ORPCError("BAD_GATEWAY", {
        message: "Couldn't write a recap of that week",
        data: { detail: detail.slice(0, 500) },
      });
    }
  }),
});
