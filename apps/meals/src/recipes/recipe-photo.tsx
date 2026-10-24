import type { FileRef } from "@byearlybird/starling-client";
import { useFileStatus } from "@byearlybird/starling-react";
import { useEffect, useState } from "react";
import { useMealsSpace } from "./recipe-queries";

/**
 * A recipe's photo, filling its parent, which sets its shape. Until the file is
 * on this device (another device may still be uploading it, or this one is
 * offline), the parent's background stands in.
 */
export function RecipePhoto({ photo }: { photo: FileRef }) {
  // A new file is a new mount, so a replaced photo never shows the old one's URL
  return <PhotoImage key={photo.blobID} photo={photo} />;
}

function PhotoImage({ photo }: { photo: FileRef }) {
  const space = useMealsSpace();
  // Records are read anew after every change, so their FileRefs are new objects
  // each time; this keeps the one this mount loads.
  const [file] = useState(photo);
  // Keyed on the kind alone, so upload progress doesn't restart a load
  const statusKind = useFileStatus(space, file)?.kind;
  const [url, setURL] = useState<string | null>(null);

  useEffect(() => {
    // Loaded: later statuses change nothing on screen
    if (url !== null) return;
    if (statusKind === undefined || statusKind === "pending" || statusKind === "offline") return;
    let cancelled = false;
    space.files.get(file).then(
      (blob) => {
        if (!cancelled) setURL(URL.createObjectURL(blob));
      },
      (error: unknown) => {
        // A later status (such as the upload finishing elsewhere) tries again
        console.error("Could not load a recipe photo", error);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [space, file, statusKind, url]);

  useEffect(() => {
    if (url === null) return;
    return () => URL.revokeObjectURL(url);
  }, [url]);

  if (url === null) return null;
  return <img src={url} alt="" className="block size-full object-cover" />;
}
