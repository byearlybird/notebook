import { s } from "@byearlybird/starling-client";
import type { Infer } from "@byearlybird/starling-client";
import type { Branded } from "@studio/utils";
import type { TaskID } from "../tasks/task";

/** A comment's ID, made by the device that wrote the comment. */
export type CommentID = Branded<string, "CommentID">;

const newCommentID = (): CommentID => crypto.randomUUID() as CommentID;

/**
 * A comment on a task, kept as plain text with its line breaks. Comments aren't
 * edited, only deleted, so a thread reads as it was written.
 */
export const commentSchema = s.object({
  id: s.default(s.string<CommentID>(), newCommentID),
  createdAt: s.default(s.string(), () => new Date().toISOString()),
  taskId: s.string<TaskID>(),
  body: s.string(),
});
export type Comment = Infer<typeof commentSchema>;
