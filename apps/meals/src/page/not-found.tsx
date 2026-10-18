import type { ReactNode } from "react";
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

/** A screen whose recipe couldn't be read from this device's storage; the error is logged where it was read. */
export function RecipeReadError({ title, leading }: { title: string; leading?: ReactNode }) {
  return (
    <Page>
      <PageHeader title={title} leading={leading} />
      <p role="alert" className="text-danger">
        Couldn't read this recipe. Reload to try again.
      </p>
    </Page>
  );
}
