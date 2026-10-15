import { Page } from "$lib/components/page/Page";
import { PageHeader } from "$lib/components/page/PageHeader";
import { WeightUnitSelect } from "$lib/components/shared/WeightUnitSelect";
import { getDefaultWeightUnit, setDefaultWeightUnit } from "$lib/utils/settings";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

export const Route = createFileRoute("/_tabs/settings")({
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
    </Page>
  );
}
