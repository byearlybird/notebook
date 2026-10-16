import { EmptyMessage } from "../shared/empty-message";
import { Page } from "./page";
import { PageHeader } from "./page-header";

export function NotFound() {
  return (
    <Page>
      <PageHeader title="Not found" backHref="/" />
      <EmptyMessage header="This page doesn't exist." message="It may have been deleted." />
    </Page>
  );
}
