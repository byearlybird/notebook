import type { DiscreteEquipment, DiscreteMuscle, Exercise } from "$lib/db";
import { useExerciseSearch } from "$lib/state";
import { Input } from "@studio/ui";
import { useMemo, useState } from "react";
import {
  EmptyMessage,
  ExerciseSelectFilters,
  ExerciseSelectList,
  InstructionsDrawerSelect,
  Sheet,
} from "../../shared";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  exercises: Exercise[];
  muscles: DiscreteMuscle[];
  equipment: DiscreteEquipment[];
  /** Catalog ids already in the routine */
  selectedIds: string[];
  onAdd: (exerciseId: string) => void;
  onRemove: (exerciseId: string) => void;
};

/** The searchable exercise catalog, toggling exercises in and out of a routine. */
export function ExerciseCatalogSheet({
  open,
  onOpenChange,
  exercises,
  muscles,
  equipment,
  selectedIds,
  onAdd,
  onRemove,
}: Props) {
  const search = useExerciseSearch(exercises);
  const [infoId, setInfoId] = useState<string | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);

  const options = useMemo(
    () => search.filteredOptions.map((e) => ({ value: e.id, label: e.name })),
    [search.filteredOptions],
  );

  // Kept after close so the drawer can animate out
  const infoExercise = exercises.find((e) => e.id === infoId);

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange} title="Add exercises" className="h-[85dvh]">
        {/* Search stays put while the results scroll; -top-8 offsets the drawer padding */}
        <div className="sticky -top-8 z-1 -mx-8 flex items-center gap-2 bg-surface px-8 py-2">
          <Input
            className="min-w-0 flex-1"
            type="search"
            aria-label="Search exercises"
            placeholder="Search exercises"
            value={search.term}
            onChange={(event) => search.setTerm(event.currentTarget.value)}
          />
          <ExerciseSelectFilters
            muscleOptions={muscles}
            equipmentOptions={equipment}
            selectedMuscles={search.muscleIds}
            selectedEquipment={search.equipmentIds}
            onMusclesChange={search.setMuscleIds}
            onEquipmentChange={search.setEquipmentIds}
          />
        </div>
        {options.length === 0 && (
          <EmptyMessage header="No matches." message="Try another search or clear the filters." />
        )}
        <ExerciseSelectList
          options={options}
          selected={selectedIds}
          onAdd={onAdd}
          onRemove={onRemove}
          onSelectInfo={(id) => {
            setInfoId(id);
            setInfoOpen(true);
          }}
        />
      </Sheet>

      {infoExercise && (
        <InstructionsDrawerSelect
          open={infoOpen}
          onOpenChange={setInfoOpen}
          name={infoExercise.name}
          exerciseId={infoExercise.id}
          instructions={infoExercise.instructions}
          isSelected={selectedIds.includes(infoExercise.id)}
          onAddExercise={onAdd}
          onRemoveExercise={onRemove}
        />
      )}
    </>
  );
}
