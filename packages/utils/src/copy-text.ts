/** Resolves to whether it was copied, as a browser can refuse. */
export function copyText(text: string): Promise<boolean> {
  return navigator.clipboard.writeText(text).then(
    () => true,
    (error: unknown) => {
      console.error("Failed to copy text", error);
      return false;
    },
  );
}
