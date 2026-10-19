import { useCanGoBack, useNavigate, useRouter } from "@tanstack/react-router";

/**
 * Leaves a pushed screen the way iOS's edge swipe does: by popping the history
 * entry, so the back button and the gesture always land in the same place.
 * Screens are only pushed from their parent, so the entry behind is the parent;
 * with nothing behind (a cold launch), it replaces the screen with `fallbackHref`.
 */
function useGoBack(fallbackHref: string) {
  const router = useRouter();
  const navigate = useNavigate();
  const canGoBack = useCanGoBack();

  return () => {
    if (canGoBack) {
      router.history.back();
    } else {
      void navigate({ href: fallbackHref, replace: true });
    }
  };
}

export { useGoBack };
