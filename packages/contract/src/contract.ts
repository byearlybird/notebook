import { oc } from "@orpc/contract";
import * as z from "zod/mini";

/**
 * Every path below is under this one. An installed page can run an old client for a while, so a
 * change here has to keep answering what that client sends.
 */
export const API_PATH = "/api/";

/**
 * About 230,000 tokens at a cautious 3 characters a token, as GPT-6 Luna's price doubles past
 * 272,000. It bounds what one anonymous request can cost: about $0.02.
 */
export const MAX_RECAP_CHARS = 690_000;

export const RecapReplySchema = z.object({ summary: z.string().check(z.trim(), z.minLength(1)) });
export type RecapReply = z.infer<typeof RecapReplySchema>;

export const contract = {
  ai: {
    recap: oc
      .route({ method: "POST", path: "/ai/recap" })
      .input(
        z.object({
          text: z.string().check(z.trim(), z.minLength(1), z.maxLength(MAX_RECAP_CHARS)),
        }),
      )
      .output(RecapReplySchema),
  },
};
