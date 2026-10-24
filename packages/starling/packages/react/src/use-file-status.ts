import { useEffect, useState } from "react";
import type { FileRef, FileStatus, Space } from "@byearlybird/starling-client";

/**
 * Where a file is, kept current: uploading from this device, on the relay, or
 * still waiting for another device. Undefined until the first answer.
 */
export function useFileStatus(space: Pick<Space, "files">, file: FileRef): FileStatus | undefined {
  const [state, setState] = useState<{ blobID: string; status: FileStatus }>();
  // Keyed by blob ID, since every read of the record makes a new reference object for the same file.
  useEffect(
    () => space.files.watch(file, (status) => setState({ blobID: file.blobID, status })),
    [space, file.blobID],
  );
  return state?.blobID === file.blobID ? state.status : undefined;
}
