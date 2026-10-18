import type { FileRef } from "@byearlybird/starling-client";
import { useEffect, useState } from "react";
import { useMealsSpace } from "./recipe-queries.ts";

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
  const [url, setURL] = useState<string | null>(null);

  useEffect(() => {
    let requested = false;
    let objectURL: string | null = null;
    let unmounted = false;

    const stopWatching = space.files.watch(file, (status) => {
      if (requested || status.kind === "pending" || status.kind === "offline") return;
      requested = true;
      space.files.get(file).then(
        (blob) => {
          // Loaded: later statuses change nothing on screen
          stopWatching();
          if (unmounted) return;
          objectURL = URL.createObjectURL(blob);
          setURL(objectURL);
        },
        (error: unknown) => {
          // Watching goes on, so a later status (such as the upload finishing elsewhere) tries again
          requested = false;
          console.error("Could not load a recipe photo", error);
        },
      );
    });

    return () => {
      unmounted = true;
      stopWatching();
      if (objectURL) URL.revokeObjectURL(objectURL);
    };
  }, [space, file]);

  if (url === null) return null;
  return <img src={url} alt="" className="block size-full object-cover" />;
}
