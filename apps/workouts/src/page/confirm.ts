import { atom } from "nanostores";

type ConfirmOptions = {
  title: string;
  okLabel?: string;
};

type ConfirmRequest = ConfirmOptions & {
  message: string;
  resolve: (confirmed: boolean) => void;
};

type ConfirmSnapshot = {
  open: boolean;
  /** Kept after closing so the dialog can animate out with its content */
  request?: ConfirmRequest;
};

/** The confirm dialog's state, rendered by ConfirmHost. */
const $confirm = atom<ConfirmSnapshot>({ open: false });

/**
 * Asks the user to confirm in an in-app dialog (rendered by ConfirmHost).
 * Used instead of the browser's native confirm() to keep the app's look.
 */
function confirm(message: string, options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    // A newer request cancels one still open
    $confirm.get().request?.resolve(false);
    $confirm.set({ open: true, request: { ...options, message, resolve } });
  });
}

function answerConfirm(confirmed: boolean) {
  const { open, request } = $confirm.get();
  if (!open) return;
  request?.resolve(confirmed);
  $confirm.set({ open: false, request });
}

export { $confirm, answerConfirm, confirm };
export type { ConfirmOptions };
