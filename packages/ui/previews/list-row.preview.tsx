import { CheckCircleIcon } from "@phosphor-icons/react";
import { ListRow } from "@studio/ui";

export function Default() {
  return (
    <ul className="flex max-w-sm flex-col">
      <li>
        <ListRow
          href="#upper"
          title="Upper body"
          meta="5 exercises"
          detail="Bench press, Overhead press, Barbell row, Pull-up, Dumbbell curl"
        />
      </li>
      <li>
        <ListRow
          href="#lower"
          aria-current="page"
          leading={<CheckCircleIcon weight="fill" className="text-accent" aria-label="Complete" />}
          title="Lower body"
          meta="9 of 9 sets"
          detail="Back squat, Romanian deadlift, Walking lunge"
        />
      </li>
      <li>
        <ListRow
          href="#soup"
          leading={<div className="size-24 rounded-content bg-surface-hover" />}
          title="A recipe whose long title wraps onto a second line"
          detail="Its description fills two lines at most, at any width, before it is clipped."
          detailLines={2}
        />
      </li>
    </ul>
  );
}
