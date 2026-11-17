/** `1 day`, `3 days`: the count and the noun, plural for any count but 1. nouns is for an irregular plural. */
export function plural(count: number, noun: string, nouns = `${noun}s`): string {
  return `${count} ${count === 1 ? noun : nouns}`;
}
