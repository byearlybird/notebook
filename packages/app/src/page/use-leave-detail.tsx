import { useIsDesktop } from "@studio/ui";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { BackButton } from "./page-header";
import { useGoBack } from "./use-go-back";

/**
 * How a screen opened from a `SplitView` list is left, e.g. after its item is
 * deleted, and the back button its header shows. On phones it pops back to the
 * list. On desktop the list is beside it, so there's no back button, and the
 * entry behind may be another item opened from the list rather than the list
 * itself, so leaving replaces the screen with `listHref`.
 *
 * `leaving` is set once `leave` is called: a screen deleting its item renders
 * nothing while it goes rather than "not found" once the item has gone.
 */
export function useLeaveDetail(listHref: string): {
  leave: () => void;
  leaving: boolean;
  backButton: ReactNode;
} {
  const isDesktop = useIsDesktop();
  const navigate = useNavigate();
  const goBack = useGoBack(listHref);
  const [leaving, setLeaving] = useState(false);

  const leave = () => {
    setLeaving(true);
    if (isDesktop) void navigate({ href: listHref, replace: true });
    else goBack();
  };
  return {
    leave,
    leaving,
    backButton: isDesktop ? undefined : <BackButton fallbackHref={listHref} />,
  };
}
