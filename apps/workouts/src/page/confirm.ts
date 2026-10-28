import { atom } from "@studio/utils";

type ConfirmOptions = {
  title: string;
  okLabel?: string;
};

type ConfirmRequest = ConfirmOptions & {
  message: string;
  resolve: (confirmed: boolean) => void;
};

type ConfirmSnapshot =
  /** `last` is kept after closing so the dialog can animate out with its content */
  { kind: "closed"; last?: ConfirmRequest } | { kind: "open"; request: ConfirmRequest };

/** The confirm dialog's state, rendered by ConfirmHost. */
const $confirm = atom<ConfirmSnapshot>({ kind: "closed" });

/**
 * Asks the user to confirm in an in-app dialog (rendered by ConfirmHost).
 * Used instead of the browser's native confirm() to keep the app's look.
 */
function confirm(message: string, options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    // A newer request cancels one still open
    const current = $confirm.get();
    if (current.kind === "open") current.request.resolve(false);
    $confirm.set({ kind: "open", request: { ...options, message, resolve } });
  });
}

function answerConfirm(confirmed: boolean) {
  const current = $confirm.get();
  if (current.kind !== "open") return;
  current.request.resolve(confirmed);
  $confirm.set({ kind: "closed", last: current.request });
}

export { $confirm, answerConfirm, confirm };
export type { ConfirmOptions };
