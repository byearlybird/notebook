import * as z from "zod/mini";

/** Any ID made outside the app, such as one read from a backup file. */
export const IDSchema = z.string().check(z.minLength(1), z.maxLength(128));
