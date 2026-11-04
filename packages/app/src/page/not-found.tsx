import { CircleQuestionMarkIcon } from "lucide-react";
import { EmptyState } from "@studio/ui";
import { Page } from "./page";
import { BackButton, PageHeader } from "./page-header";

/**
 * A route that doesn't exist, or a screen whose item is gone, such as one
 * reached by swiping forward after a delete.
 */
export function NotFound() {
  return (
    <Page>
      <PageHeader title="Not found" leading={<BackButton fallbackHref="/" />} />
      <EmptyState
        icon={CircleQuestionMarkIcon}
        title="This page doesn't exist."
        detail="It may have been deleted."
      />
    </Page>
  );
}
