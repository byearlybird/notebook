import { CheckIcon, CaretDownIcon } from "@phosphor-icons/react";
import { Combobox as BaseCombobox } from "@base-ui/react/combobox";
import { cx } from "class-variance-authority";
import { useState } from "react";

import { Input, InputAction, InputGroup } from "./input";
import { optionVariants, popupVariants } from "./popup";

export const Combobox = BaseCombobox.Root;
export const ComboboxList = BaseCombobox.List;

export interface ComboboxInputProps extends Omit<BaseCombobox.Input.Props, "className"> {
  className?: string;
}

/**
 * The text field and its disclosure chevron, assembled from `InputGroup`,
 * `Input`, and `InputAction` so it is indistinguishable from any other
 * adorned input. Props go to the input itself.
 */
export function ComboboxInput(props: ComboboxInputProps) {
  return (
    <BaseCombobox.InputGroup render={<InputGroup />}>
      <BaseCombobox.Input {...props} render={<Input />} />
      <BaseCombobox.Trigger aria-label="Show options" render={<InputAction />}>
        <CaretDownIcon />
      </BaseCombobox.Trigger>
    </BaseCombobox.InputGroup>
  );
}

export interface ComboboxPopupProps extends Omit<BaseCombobox.Popup.Props, "className"> {
  className?: string;
  /** Where the list is portalled to. Defaults to `document.body`. */
  container?: BaseCombobox.Portal.Props["container"];
}

/** The floating panel. Put a `ComboboxEmpty` and a `ComboboxList` inside it. */
export function ComboboxPopup({ className, container, ...props }: ComboboxPopupProps) {
  return (
    <BaseCombobox.Portal container={container}>
      <BaseCombobox.Positioner className="z-50 outline-none" sideOffset={8}>
        <BaseCombobox.Popup {...props} className={popupVariants({ className })} />
      </BaseCombobox.Positioner>
    </BaseCombobox.Portal>
  );
}

export interface ComboboxEmptyProps extends Omit<BaseCombobox.Empty.Props, "className"> {
  className?: string;
}

/** Shown only while the filter matches nothing; collapses to nothing otherwise. */
export function ComboboxEmpty({ className, ...props }: ComboboxEmptyProps) {
  return (
    <BaseCombobox.Empty
      {...props}
      className={cx("px-3 py-2 text-control text-text-muted empty:hidden", className)}
    />
  );
}

export interface ComboboxItemProps extends Omit<BaseCombobox.Item.Props, "className"> {
  className?: string;
}

/** One option. Its children are the label; the check for the chosen one is drawn here. */
export function ComboboxItem({ children, className, ...props }: ComboboxItemProps) {
  return (
    <BaseCombobox.Item {...props} className={optionVariants({ className })}>
      {children}
      <BaseCombobox.ItemIndicator className="ms-auto inline-flex text-accent [&>svg]:size-4">
        <CheckIcon />
      </BaseCombobox.ItemIndicator>
    </BaseCombobox.Item>
  );
}

/** What a `CreatableCombobox` holds: one of its items, or a name typed that matches none of them. */
export type CreatableChoice<Item> =
  | { readonly kind: "item"; readonly item: Item }
  | { readonly kind: "new"; readonly label: string };

export interface CreatableComboboxProps<Item> {
  items: readonly Item[];
  /** What an item is called: shown, searched, and compared with what's typed */
  itemLabel: (item: Item) => string;
  /** Tells items apart; stable across renders */
  itemKey: (item: Item) => string;
  value: CreatableChoice<Item> | null;
  onValueChange: (value: CreatableChoice<Item> | null) => void;
  placeholder?: string;
  /** Names the input when no `FieldLabel` does */
  "aria-label"?: string;
}

/** Whether two names are the same one, whatever their case or spacing. */
const sameText = (left: string, right: string) => nameKey(left) === nameKey(right);
const nameKey = (name: string) => name.trim().replace(/\s+/g, " ").toLocaleLowerCase();

/**
 * A typeahead over `items` that also takes a name none of them has: typing one
 * offers "Create “…”" at the foot of the list. Choosing it creates nothing;
 * the value becomes `{ kind: "new", label }`, and the caller decides what a
 * new one means when it saves. Leaving the input keeps what was typed, as the
 * item of that name or a new one, rather than discarding it; clearing the
 * input clears the value.
 */
export function CreatableCombobox<Item>({
  items,
  itemLabel,
  itemKey,
  value,
  onValueChange,
  placeholder,
  "aria-label": ariaLabel,
}: CreatableComboboxProps<Item>) {
  const [query, setQuery] = useState(() => (value ? choiceLabel(value, itemLabel) : ""));
  /** What the input says, as a choice: the item it names, a new one, or nothing. */
  function choiceFor(text: string): CreatableChoice<Item> | null {
    const trimmed = text.trim();
    if (trimmed === "") return null;
    const item = items.find((candidate) => sameText(itemLabel(candidate), trimmed));
    return item === undefined ? { kind: "new", label: trimmed } : { kind: "item", item };
  }

  const typedChoice = choiceFor(query);
  const options: CreatableChoice<Item>[] = items.map((item) => ({ kind: "item", item }));
  // Offered only for a name no item has, so the same thing is never created twice
  if (typedChoice?.kind === "new") options.push(typedChoice);

  return (
    <Combobox<CreatableChoice<Item>>
      items={options}
      value={value}
      onValueChange={onValueChange}
      inputValue={query}
      onInputValueChange={(next, details) => {
        // Leaving resets the input to the value, which would discard a name not yet chosen; onBlur keeps it instead
        if (details.reason === "focus-out" || details.reason === "outside-press") return;
        setQuery(next);
        if (next.trim() === "") onValueChange(null);
      }}
      itemToStringLabel={(choice) => choiceLabel(choice, itemLabel)}
      isItemEqualToValue={(left, right) => choiceKey(left, itemKey) === choiceKey(right, itemKey)}
      // The new choice always shows: it is what was typed
      filter={(choice, search) =>
        choice.kind === "new" ||
        itemLabel(choice.item).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
      }
      autoHighlight
    >
      <ComboboxInput
        placeholder={placeholder}
        aria-label={ariaLabel}
        onBlur={() => {
          const unchanged =
            typedChoice !== null &&
            value !== null &&
            choiceKey(typedChoice, itemKey) === choiceKey(value, itemKey);
          if (!unchanged) onValueChange(typedChoice);
        }}
      />
      <ComboboxPopup>
        <ComboboxList>
          {(choice: CreatableChoice<Item>) => (
            <ComboboxItem key={choiceKey(choice, itemKey)} value={choice}>
              {choice.kind === "new" ? `Create “${choice.label}”` : itemLabel(choice.item)}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  );
}

function choiceLabel<Item>(choice: CreatableChoice<Item>, itemLabel: (item: Item) => string) {
  return choice.kind === "new" ? choice.label : itemLabel(choice.item);
}

function choiceKey<Item>(choice: CreatableChoice<Item>, itemKey: (item: Item) => string) {
  return choice.kind === "new" ? `new:${choice.label}` : `item:${itemKey(choice.item)}`;
}
