import {
  Combobox,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
} from "@studio/ui";

interface Tag {
  value: string;
  label: string;
}

const tags: Tag[] = [
  { value: "work", label: "Work" },
  { value: "home", label: "Home" },
  { value: "health", label: "Health" },
  { value: "reading", label: "Reading" },
  { value: "travel", label: "Travel" },
];

export function Default() {
  return (
    <div className="max-w-sm">
      <Combobox items={tags} itemToStringLabel={(tag: Tag) => tag.label}>
        <ComboboxInput aria-label="Tag" placeholder="Search tags" />
        <ComboboxPopup>
          <ComboboxEmpty>No matching tags.</ComboboxEmpty>
          <ComboboxList>
            {(tag: Tag) => (
              <ComboboxItem key={tag.value} value={tag}>
                {tag.label}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxPopup>
      </Combobox>
    </div>
  );
}
