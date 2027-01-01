import { isCoarsePointer } from "@byearlybird/ui";
import { useStore } from "@nanostores/react";
import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { KeyedEntry } from "../libs/entries/entry-keys";
import { KIND_LABEL } from "../libs/entries/entry-model";
import { platform } from "../platform/platform";
import { $keyboardInsetPx } from "../shared/keyboard-inset";
import { mountEntryField } from "./entry-field";
import type { EntryField } from "./entry-field";
import { LinkToolbar } from "./link-toolbar";
import { StyleTools } from "./style-tools";
import type { EntryEditor } from "./use-entry-editor";

export function EntryInput({
  entry: { id, kind },
  isEmpty,
  editor,
  toolbar,
  className,
}: {
  entry: KeyedEntry;
  isEmpty: boolean;
  editor: EntryEditor;
  toolbar: (styleTools: ReactNode) => ReactNode;
  className: string;
}) {
  const elementRef = useRef<HTMLDivElement>(null);
  const [field, setField] = useState<EntryField | null>(null);

  // Before paint, so a row never shows empty as it opens.
  useLayoutEffect(() => {
    if (!elementRef.current) return;
    const { openURL } = platform;
    const mounted = mountEntryField(elementRef.current, id, editor, {
      openURL,
      isCoarsePointer,
      keyboardInsetPx: $keyboardInsetPx,
    });
    setField(mounted);
    return () => mounted.destroy();
  }, [id, editor]);

  return (
    <>
      <div
        ref={elementRef}
        role="textbox"
        aria-multiline="true"
        aria-label={KIND_LABEL[kind]}
        data-placeholder={isEmpty ? KIND_LABEL[kind] : undefined}
        autoCapitalize="sentences"
        autoCorrect="on"
        spellCheck
        className={className}
      />
      {field ? <FieldTools field={field} toolbar={toolbar} /> : null}
    </>
  );
}

function FieldTools({
  field,
  toolbar,
}: {
  field: EntryField;
  toolbar: (styleTools: ReactNode) => ReactNode;
}) {
  const { styles, linkURL } = useStore(field.tools);
  return (
    <>
      {toolbar(<StyleTools active={styles} onToggle={field.toggleStyle} />)}
      {linkURL === null ? null : <LinkToolbar linkURL={linkURL} />}
    </>
  );
}
