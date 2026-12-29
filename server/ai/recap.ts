import OpenAI from "openai";
import { RecapReplySchema } from "../../src/libs/recaps/recap-api";
import type { RecapReply } from "../../src/libs/recaps/recap-api";

const RECAP_PROMPT = `You write a short recap of one week of a person's notebook, for them to read back later. The notebook comes as an outline: a heading per day, then that day's entries as a nested list. An entry marked [ ] is a task still open, and [x] a task done; anything else is a note. After the days may come a "## Habits" heading: each habit the writer did that week and on how many of its days.

Write one short paragraph of three or four sentences, under 70 words, addressed to the writer as "you": what the week was about, what got done and what is still open, how it felt, and how the habits went if there are any. Pick the few things that mattered most and leave out the rest; a recap that lists everything is no shorter than the notebook. Lead with what mattered most, not with Monday, and don't open with "This week". Use only what the notebook says; never add information, advice, praise or commentary. Plain sentences, no headings, no lists, no Markdown.

Reply with JSON only, in this shape:
{"summary": "Work centred on the Q4 plan, and the draft went to Priya on Friday. Thanksgiving flights are still to book…"}`;

const RECAP_SCHEMA = {
  type: "object",
  properties: { summary: { type: "string" } },
  required: ["summary"],
  // OpenAI refuses a strict schema without this
  additionalProperties: false,
};

/** OpenAI's cheapest model. */
const WRITING_MODEL = "gpt-6-luna";

export async function recapWeek(apiKey: string, text: string): Promise<RecapReply> {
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
export function failureDetail(error: unknown): string {
  if (error instanceof OpenAI.APIError) return `OpenAI answered ${error.status}: ${error.code}`;
  return error instanceof Error ? error.message : String(error);
}
