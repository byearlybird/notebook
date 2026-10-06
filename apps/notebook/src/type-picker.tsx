import { CircleIcon } from "@phosphor-icons/react";
import { cva } from "class-variance-authority";
import { TYPE_LABEL } from "./entries.ts";
import type { EntryType } from "./entries.ts";

const TYPES: EntryType[] = ["note", "task"];
export type TypePickerPlacement = "floating" | "inline";

const typeButton = cva(
  "flex size-6 items-center justify-center rounded-content transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring",
  {
    variants: {
      selected: {
        true: "bg-surface text-text",
        false: "text-text-disabled hover:text-text-muted",
      },
    },
  },
);

const picker = cva("z-10 flex items-center gap-0.5", {
  variants: {
    placement: {
      floating: "absolute top-0 left-full ml-1 flex-col",
      inline: "flex-row",
    },
  },
  defaultVariants: { placement: "floating" },
});

/**
 * Shown only beside the row being edited; placement adapts to the available
 * horizontal space without changing the type-picking behavior.
 */
export function TypePicker({
  onChange,
  placement = "floating",
  value,
}: {
  onChange: (type: EntryType) => void;
  placement?: TypePickerPlacement;
  value: EntryType;
}) {
  return (
    <span role="group" aria-label="Entry type" className={picker({ placement })}>
      {TYPES.map((type) => (
        <button
          key={type}
          type="button"
          aria-label={TYPE_LABEL[type]}
          aria-pressed={type === value}
          className={typeButton({ selected: type === value })}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onChange(type)}
        >
          {type === "task" ? (
            <CircleIcon />
          ) : (
            <span aria-hidden className="size-1 rounded-full bg-current" />
          )}
        </button>
      ))}
    </span>
  );
}
