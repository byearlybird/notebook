import { ChatCircleIcon, DotsThreeIcon, TrashIcon } from "@phosphor-icons/react";
import { save } from "@studio/app";
import { Button, Menu, MenuItem, MenuPopup, MenuTrigger, Textarea } from "@studio/ui";
import { formatCalendarDate } from "@studio/utils";
import { useState } from "react";
import { useComments, useTasksSpace } from "../queries";
import type { TaskID } from "../tasks/task";
import type { Comment } from "./comment";

/** A task's comments, oldest first, with a box to add one at the end. */
export function CommentThread({ taskId }: { taskId: TaskID }) {
  const space = useTasksSpace();
  const comments = useComments(taskId);
  const [body, setBody] = useState("");

  function submit() {
    const trimmed = body.trim();
    if (trimmed === "") return;
    save(space.insert("comments", { taskId, body: trimmed }));
    setBody("");
  }

  return (
    <section aria-labelledby="comments-heading" className="flex flex-col gap-3">
      <div className="flex items-baseline gap-2">
        <h2 id="comments-heading" className="font-display text-subhead">
          Comments
        </h2>
        {comments && comments.length > 0 && (
          <p className="text-caption font-medium text-text-muted tabular-nums">{comments.length}</p>
        )}
        <span className="h-px flex-1 self-center bg-border" aria-hidden="true" />
      </div>

      {comments && comments.length > 0 && (
        <ol className="flex flex-col gap-4">
          {comments.map((comment) => (
            <li key={comment.id}>
              <CommentItem
                comment={comment}
                onDelete={() => save(space.delete("comments", comment.id))}
              />
            </li>
          ))}
        </ol>
      )}

      <form
        className="flex flex-col items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Textarea
          aria-label="New comment"
          placeholder="Leave a comment"
          rows={3}
          value={body}
          onChange={(event) => setBody(event.currentTarget.value)}
          onKeyDown={(event) => {
            // ⌘/Ctrl-Enter sends, as in most trackers; Enter alone is a new line
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              submit();
            }
          }}
        />
        <Button type="submit" intent="secondary" size="sm" disabled={body.trim() === ""}>
          <ChatCircleIcon />
          Comment
        </Button>
      </form>
    </section>
  );
}

function CommentItem({ comment, onDelete }: { comment: Comment; onDelete: () => void }) {
  const createdAt = new Date(comment.createdAt);
  return (
    <article className="flex flex-col gap-1 rounded-content border border-border bg-surface px-4 py-3">
      <div className="flex items-center gap-2">
        <time
          dateTime={comment.createdAt}
          className="flex-1 text-caption text-text-muted"
          title={createdAt.toLocaleString()}
        >
          {formatCalendarDate(createdAt)},{" "}
          {createdAt.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
        </time>
        <Menu>
          <MenuTrigger
            render={<Button intent="ghost" size="icon-sm" aria-label="Comment options" />}
          >
            <DotsThreeIcon />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuItem intent="danger" onClick={onDelete}>
              <TrashIcon />
              Delete comment
            </MenuItem>
          </MenuPopup>
        </Menu>
      </div>
      <p className="whitespace-pre-line">{comment.body}</p>
    </article>
  );
}
