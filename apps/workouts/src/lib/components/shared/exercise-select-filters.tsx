import type {
  DiscreteEquipment,
  DiscreteMuscle,
  Equipment,
  Muscle,
} from "$lib/db/schema/exercises";
import { Button, Checkbox } from "@studio/ui";
import { FunnelIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Sheet } from "./sheet";

type Props = {
  muscleOptions: DiscreteMuscle[];
  equipmentOptions: DiscreteEquipment[];
  selectedMuscles: Muscle[];
  selectedEquipment: Equipment[];
  onMusclesChange: (muscles: Muscle[]) => void;
  onEquipmentChange: (equipment: Equipment[]) => void;
};

function toggle<T>(list: T[], value: T, checked: boolean) {
  return checked ? [...list, value] : list.filter((item) => item !== value);
}

export function ExerciseSelectFilters({
  muscleOptions,
  equipmentOptions,
  selectedMuscles,
  selectedEquipment,
  onMusclesChange,
  onEquipmentChange,
}: Props) {
  const [open, setOpen] = useState(false);
  const count = selectedMuscles.length + selectedEquipment.length;

  return (
    <>
      <Button
        intent="secondary"
        size="icon"
        aria-label={count > 0 ? `Filters (${count})` : "Filter exercises"}
        onClick={() => setOpen(true)}
      >
        <FunnelIcon weight={count > 0 ? "fill" : "bold"} />
      </Button>

      <Sheet
        open={open}
        onOpenChange={setOpen}
        title="Filter exercises"
        footer={
          <>
            <Button
              className="flex-1"
              intent="secondary"
              disabled={count === 0}
              onClick={() => {
                onMusclesChange([]);
                onEquipmentChange([]);
              }}
            >
              Clear filters
            </Button>
            <Button className="flex-1" onClick={() => setOpen(false)}>
              Show exercises
            </Button>
          </>
        }
      >
        <FilterGroup title="Muscles">
          {muscleOptions.map((muscle) => (
            <FilterOption
              key={muscle.value}
              label={muscle.label}
              checked={selectedMuscles.includes(muscle.value)}
              onCheckedChange={(checked) =>
                onMusclesChange(toggle(selectedMuscles, muscle.value, checked))
              }
            />
          ))}
        </FilterGroup>
        <FilterGroup title="Equipment">
          {equipmentOptions.map((equipment) => (
            <FilterOption
              key={equipment.value}
              label={equipment.label}
              checked={selectedEquipment.includes(equipment.value)}
              onCheckedChange={(checked) =>
                onEquipmentChange(toggle(selectedEquipment, equipment.value, checked))
              }
            />
          ))}
        </FilterGroup>
      </Sheet>
    </>
  );
}

function FilterGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-3 font-display text-subhead text-accent">{title}</legend>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3">{children}</div>
    </fieldset>
  );
}

function FilterOption({
  label,
  checked,
  onCheckedChange,
}: {
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-3 text-body">
      <Checkbox checked={checked} onCheckedChange={onCheckedChange} />
      {label}
    </label>
  );
}
