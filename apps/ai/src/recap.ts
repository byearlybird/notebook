/**
 * The longest week's outline `parseTextRequest` accepts for a recap: as much
 * as the model takes, less a margin, so no week is too long. Gemma 4's
 * context on Workers AI is 256,000 tokens; 90% of that is 230,000, which also
 * leaves room for the prompt and the reply, at a cautious 3 characters a token
 * (English runs nearer 4). Text that tokenizes denser fails at the model with
 * a 502 rather than here. The cap also bounds what one anonymous request can
 * cost, since nothing identifies a caller to meter: about $0.02, or 2,100
 * neurons, at the most.
 */
export const MAX_RECAP_CHARS = 690_000;

export const RECAP_PROMPT = `You write a short recap of one week of a person's notebook, for them to read back later. The notebook comes as an outline: a heading per day, then that day's entries as a nested list. An entry marked [ ] is a task still open, [x] a task done, [-] a task cancelled, and "Mood:" how the writer felt; anything else is a note. After the days may come a "## Habits" heading: each habit the writer keeps and on how many of the week's days they did it.

Write one short paragraph of three or four sentences, under 70 words, addressed to the writer as "you": what the week was about, what got done and what is still open, how it felt, and how the habits went if there are any. Pick the few things that mattered most and leave out the rest; a recap that lists everything is no shorter than the notebook. Lead with what mattered most, not with Monday, and don't open with "This week". Use only what the notebook says; never add information, advice, praise or commentary. Plain sentences, no headings, no lists, no Markdown.

Reply with JSON only, in this shape:
{"summary": "Work centred on the Q4 plan, and the draft went to Priya on Friday. Thanksgiving flights are still to book…"}`;

/**
 * The JSON Schema the model's reply is held to. The client parses the reply
 * again anyway, reading only `summary`.
 */
export const RECAP_SCHEMA = {
  type: "object",
  properties: { summary: { type: "string" } },
  required: ["summary"],
} as const;
