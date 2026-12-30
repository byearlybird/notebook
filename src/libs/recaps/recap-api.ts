import * as z from "zod/mini";

// `POST /api/ai/recap`, as the page sends it and the server reads it.

/**
 * About 230,000 tokens at a cautious 3 characters a token, as GPT-6 Luna's price doubles past
 * 272,000. It bounds what one anonymous request can cost: about $0.02.
 */
export const MAX_RECAP_CHARS = 690_000;

export const RecapRequestSchema = z.object({
  text: z.string().check(z.trim(), z.minLength(1), z.maxLength(MAX_RECAP_CHARS)),
});
export type RecapRequest = z.infer<typeof RecapRequestSchema>;

export const RecapReplySchema = z.object({ summary: z.string().check(z.trim(), z.minLength(1)) });
export type RecapReply = z.infer<typeof RecapReplySchema>;
