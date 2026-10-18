import { AccountPanel } from "$lib/components/account/account-panel";
import { Page } from "$lib/components/page/page";
import { PageHeader } from "$lib/components/page/page-header";
import { WeightUnitSelect } from "$lib/components/shared/weight-unit-select";
import { getDefaultWeightUnit, setDefaultWeightUnit } from "$lib/utils/settings";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

export const Route = createFileRoute("/_app/settings")({
  component: Settings,
});

function Settings() {
  const [defaultUnit, setDefaultUnit] = useState(getDefaultWeightUnit);

  return (
    <Page>
      <PageHeader title="Settings" />
      <WeightUnitSelect
        label="Default weight unit"
        value={defaultUnit}
        onValueChange={(unit) => {
          setDefaultWeightUnit(unit);
          setDefaultUnit(unit);
        }}
      />
      <h2 className="font-display text-label font-medium text-text-muted">Sync</h2>
      <AccountPanel />
    </Page>
  );
}
