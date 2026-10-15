import { parseWeightUnit, type WeightUnit } from "$lib/db/schema/common";

const KEY = "defaultWeightUnit";

/** The unit new sets start in; lbs until one is chosen, or if the stored value is not a unit. */
function getDefaultWeightUnit(): WeightUnit {
  const stored = parseWeightUnit(localStorage.getItem(KEY));
  return stored.ok ? stored.value : "lbs";
}

function setDefaultWeightUnit(unit: WeightUnit) {
  localStorage.setItem(KEY, unit);
}

export { getDefaultWeightUnit, setDefaultWeightUnit };
