import { EmptyState } from "@studio/ui";
import { QuestionIcon } from "@phosphor-icons/react";
import { Page } from "./page";
import { BackButton, PageHeader } from "./page-header";

export function NotFound() {
  return (
    <Page>
      <PageHeader title="Not found" leading={<BackButton fallbackHref="/" />} />
      <EmptyState
        icon={QuestionIcon}
        title="This page doesn't exist."
        detail="It may have been deleted."
      />
    </Page>
  );
}
