import { EmptyState } from "@studio/ui";
import { QuestionIcon } from "@phosphor-icons/react";
import { Page } from "./page.tsx";
import { BackButton, PageHeader } from "./page-header.tsx";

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
