/** Whether a value is an object that is not an array: the shape of a JSON object, before its fields are checked. */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
