// Tags as Meals types them (apps/meals/src/recipes/recipe.ts): this is the
// second copy, so a third app wanting tags should move these into a package.

/**
 * Tags typed as a comma-separated list, as tags: each trimmed, blanks left out,
 * and a repeat that differs only in case dropped for the first spelling.
 */
export function tagsFromText(text: string): string[] {
  const tags: string[] = [];
  for (const part of text.split(",")) {
    const tag = part.trim();
    if (tag !== "" && !hasTag(tags, tag)) tags.push(tag);
  }
  return tags;
}

/** Whether `tags` holds `tag`, ignoring case. */
export const hasTag = (tags: readonly string[], tag: string): boolean =>
  tags.some((existing) => existing.toLocaleLowerCase() === tag.toLocaleLowerCase());

/** Every tag on any of the items, once each in its first spelling, alphabetically. */
export function tagsInUse(items: readonly { readonly tags: readonly string[] }[]): string[] {
  const tags: string[] = [];
  for (const item of items) {
    for (const tag of item.tags) if (!hasTag(tags, tag)) tags.push(tag);
  }
  return tags.sort((left, right) => left.localeCompare(right));
}

/**
 * The tags in use worth offering while `text` is typed into the tags field:
 * those not already in it that contain what's typed after the last comma, so
 * "fro" offers "Frontend" and an empty field offers them all.
 */
export function tagSuggestions(inUse: readonly string[], text: string): string[] {
  const parts = text.split(",");
  const typing = (parts.at(-1) ?? "").trim().toLocaleLowerCase();
  const chosen = tagsFromText(parts.slice(0, -1).join(","));
  return inUse.filter((tag) => !hasTag(chosen, tag) && tag.toLocaleLowerCase().includes(typing));
}

/**
 * `text` with the tag being typed after the last comma replaced by `tag`, and
 * a comma after it so the next one can be typed straight away.
 */
export function completeTag(text: string, tag: string): string {
  const lastComma = text.lastIndexOf(",");
  if (lastComma === -1) return `${tag}, `;
  return `${text.slice(0, lastComma)}, ${tag}, `;
}

/** Whether two tag lists hold the same tags in the same order and spelling. */
export const sameTags = (left: readonly string[], right: readonly string[]): boolean =>
  left.length === right.length && left.every((tag, index) => tag === right[index]);
