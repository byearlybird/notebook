import { ChartLineIcon, ListBulletsIcon } from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";

type View = "timeline" | "trends";

const VIEWS: readonly { view: View; label: string; icon: Icon }[] = [
  { view: "timeline", label: "Timeline", icon: ListBulletsIcon },
  { view: "trends", label: "Trends", icon: ChartLineIcon },
];

export { VIEWS };
export type { View };
