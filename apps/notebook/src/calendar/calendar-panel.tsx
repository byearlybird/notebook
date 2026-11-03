import { TrashIcon } from "@phosphor-icons/react";
import { save } from "@studio/app";
import {
  parseCalendarLink,
  parseCalendarName,
} from "@studio/notebook-core/calendars/calendar-schema";
import {
  Button,
  DrawerCloseButton,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  Sheet,
  useIsDesktop,
} from "@studio/ui";
import { absurd, describeParseError } from "@studio/utils";
import { useState } from "react";
import type { SubmitEvent } from "react";
import { useNotebookSpace } from "../entries/use-notebook";
import { useCalendarFeeds } from "./calendar-store";
import type { CalendarFeed, CalendarWithFeed } from "./calendar-store";

/**
 * Settings' calendars: each shown by its name and its link's host only, since
 * the link is a secret, and a form to add another.
 */
export function CalendarPanel() {
  const calendars = useCalendarFeeds();
  if (calendars === undefined) return null;

  return (
    <div className="flex flex-col gap-4">
      {calendars.length > 0 && (
        <ul className="flex flex-col gap-2">
          {calendars.map((item) => (
            <CalendarRow key={item.calendar.id} item={item} />
          ))}
        </ul>
      )}
      <AddCalendarForm first={calendars.length === 0} />
    </div>
  );
}

function CalendarRow({ item: { calendar, feed } }: { item: CalendarWithFeed }) {
  const space = useNotebookSpace();
  return (
    <li className="flex items-start gap-2">
      <div className="min-w-0 flex-1">
        <p className="truncate text-label">
          <span className="font-medium">{calendar.name}</span>{" "}
          {/* A record synced from elsewhere isn't parsed again, so a bad link mustn't take Settings down */}
          <span className="text-text-muted">{URL.parse(calendar.link)?.host}</span>
        </p>
        <FeedStatus feed={feed} />
      </div>
      <Button
        intent="ghost"
        size="icon-sm"
        aria-label={`Remove ${calendar.name}`}
        onClick={() => save(space.delete("calendars", calendar.id))}
      >
        <TrashIcon />
      </Button>
    </li>
  );
}

function FeedStatus({ feed }: { feed: CalendarFeed }) {
  switch (feed.kind) {
    case "loading":
      return <p className="text-caption text-text-muted">Loading…</p>;
    case "loaded":
      return null;
    case "failed":
      return <p className="text-caption text-danger">{feed.error}</p>;
    default:
      return absurd(feed);
  }
}

type FormErrors = { readonly name: string | null; readonly link: string | null };

const NO_ERRORS: FormErrors = { name: null, link: null };

function AddCalendarForm({ first }: { first: boolean }) {
  const space = useNotebookSpace();
  const [name, setName] = useState("");
  const [link, setLink] = useState("");
  const [errors, setErrors] = useState<FormErrors>(NO_ERRORS);
  const [helpOpen, setHelpOpen] = useState(false);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedName = parseCalendarName(name);
    const parsedLink = parseCalendarLink(link);
    if (!parsedName.ok || !parsedLink.ok) {
      setErrors({
        name: parsedName.ok ? null : describeParseError(parsedName.error),
        link: parsedLink.ok
          ? null
          : `${describeParseError(parsedLink.error)}. Paste the https or webcal link.`,
      });
      return;
    }
    // Cleared only once saved, so a failed write keeps what was typed.
    save(
      space.insert("calendars", { name: parsedName.value, link: parsedLink.value }).then(() => {
        setName("");
        setLink("");
      }),
    );
  }

  return (
    <>
      {/* Outside the form, so nothing in the sheet can submit it */}
      <LinkHelp open={helpOpen} onOpenChange={setHelpOpen} />
      <form className="flex flex-col items-start gap-3" onSubmit={submit}>
        <Field invalid={errors.name !== null} className="self-stretch">
          <FieldLabel>{first ? "Calendar name" : "Another calendar"}</FieldLabel>
          <Input
            placeholder={first ? "Personal" : "Work"}
            maxLength={60}
            autoComplete="off"
            required
            value={name}
            onChange={(event) => {
              setName(event.currentTarget.value);
              setErrors((current) => ({ ...current, name: null }));
            }}
          />
          {errors.name !== null && <FieldError match>{errors.name}</FieldError>}
        </Field>
        <Field invalid={errors.link !== null} className="self-stretch">
          <FieldLabel>Calendar link</FieldLabel>
          <FieldDescription>
            The calendar's private iCal link.{" "}
            <button
              type="button"
              aria-haspopup="dialog"
              className="rounded-control text-text underline underline-offset-2 outline-none hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              onClick={() => setHelpOpen(true)}
            >
              Where to find it
            </button>
          </FieldDescription>
          <Input
            type="url"
            inputMode="url"
            placeholder="https://"
            autoComplete="off"
            required
            value={link}
            onChange={(event) => {
              setLink(event.currentTarget.value);
              setErrors((current) => ({ ...current, link: null }));
            }}
          />
          {errors.link !== null && <FieldError match>{errors.link}</FieldError>}
        </Field>
        <Button type="submit" intent="secondary" size="sm">
          Add calendar
        </Button>
      </form>
    </>
  );
}

/** Where each calendar app keeps its iCal link, and what happens to the link once added. */
function LinkHelp({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const isDesktop = useIsDesktop();
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Calendar links">
      {isDesktop ? <DrawerCloseButton /> : null}
      <div className="flex flex-col gap-4 text-body">
        <p className="text-text-muted">
          A calendar's private iCal link shows its events under the month in Home.
        </p>
        <section className="flex flex-col gap-1">
          <h3 className="font-medium">Google Calendar</h3>
          <p className="text-text-muted">
            Open the calendar's settings and copy "Secret address in iCal format".
          </p>
        </section>
        <section className="flex flex-col gap-1">
          <h3 className="font-medium">iCloud</h3>
          <p className="text-text-muted">
            In the calendar's sharing settings, turn on Public Calendar and copy its link.
          </p>
        </section>
        <section className="flex flex-col gap-1">
          <h3 className="font-medium">Your link stays private</h3>
          <p className="text-text-muted">
            Anyone with the link can read the calendar. It syncs to your other devices encrypted,
            and is fetched through the notebook's ai service, which keeps nothing.
          </p>
        </section>
      </div>
    </Sheet>
  );
}
