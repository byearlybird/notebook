import { BackButton, PageHeader } from "./page-header.tsx";
import { Page } from "./page.tsx";

/** A screen whose recipe is gone, such as one reached by swiping forward after a delete. */
export function NotFound() {
  return (
    <Page>
      <PageHeader title="Not found" leading={<BackButton fallbackHref="/" />} />
      <p className="text-text-muted">This recipe doesn't exist. It may have been deleted.</p>
    </Page>
  );
}
