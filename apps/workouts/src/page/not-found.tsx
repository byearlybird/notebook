import { EmptyMessage } from "./empty-message.tsx";
import { Page } from "./page.tsx";
import { BackButton, PageHeader } from "./page-header.tsx";

export function NotFound() {
  return (
    <Page>
      <PageHeader title="Not found" leading={<BackButton fallbackHref="/" />} />
      <EmptyMessage header="This page doesn't exist." message="It may have been deleted." />
    </Page>
  );
}
