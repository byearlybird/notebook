/**
 * 90% of Gemma 4's 256,000-token context on Workers AI, at a cautious 3 characters a token; the
 * rest is room for the prompt and the reply. It also bounds what one anonymous request can cost:
 * about $0.02.
 */
export const MAX_RECAP_CHARS = 690_000;

export const RECAP_PROMPT = `You write a short recap of one week of a person's notebook, for them to read back later. The notebook comes as an outline: a heading per day, then that day's entries as a nested list. An entry marked [ ] is a task still open, and [x] a task done; anything else is a note. After the days may come a "## Habits" heading: each habit the writer did that week and on how many of its days.

Write one short paragraph of three or four sentences, under 70 words, addressed to the writer as "you": what the week was about, what got done and what is still open, how it felt, and how the habits went if there are any. Pick the few things that mattered most and leave out the rest; a recap that lists everything is no shorter than the notebook. Lead with what mattered most, not with Monday, and don't open with "This week". Use only what the notebook says; never add information, advice, praise or commentary. Plain sentences, no headings, no lists, no Markdown.

Reply with JSON only, in this shape:
{"summary": "Work centred on the Q4 plan, and the draft went to Priya on Friday. Thanksgiving flights are still to book…"}`;

export const RECAP_SCHEMA = {
  type: "object",
  properties: { summary: { type: "string" } },
  required: ["summary"],
} as const;
