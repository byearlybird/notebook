import type { DiscreteEquipment, DiscreteMuscle, Exercise } from "../exercises/exercise-schema.ts";
import { useExerciseSearch } from "../exercises/use-exercise-search.ts";
import { useSheetSelection } from "../page/use-sheet-selection.ts";
import { EmptyState, Input } from "@studio/ui";
import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { useMemo } from "react";
import { ExerciseSelectFilters } from "../exercises/exercise-select-filters.tsx";
import { ExerciseSelectList } from "../exercises/exercise-select-list.tsx";
import { InstructionsDrawerSelect } from "../exercises/instructions-drawer-select.tsx";
import { Sheet } from "../page/sheet.tsx";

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
  const info = useSheetSelection((id) => exercises.find((e) => e.id === id));

  const options = useMemo(
    () => search.filteredOptions.map((e) => ({ value: e.id, label: e.name })),
    [search.filteredOptions],
  );

  return (
    <>
      {/* Full height from the start, so filtering doesn't resize it; a desktop drawer already is */}
      <Sheet
        open={open}
        onOpenChange={onOpenChange}
        title="Add exercises"
        className="max-lg:h-[85dvh]"
      >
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
          <EmptyState
            icon={MagnifyingGlassIcon}
            title="No matches."
            detail="Try another search or clear the filters."
          />
        )}
        <ExerciseSelectList
          options={options}
          selected={selectedIds}
          onAdd={onAdd}
          onRemove={onRemove}
          onSelectInfo={info.select}
        />
      </Sheet>

      {info.item && (
        <InstructionsDrawerSelect
          open={info.open}
          onOpenChange={info.onOpenChange}
          name={info.item.name}
          exerciseId={info.item.id}
          instructions={info.item.instructions}
          isSelected={selectedIds.includes(info.item.id)}
          onAddExercise={onAdd}
          onRemoveExercise={onRemove}
        />
      )}
    </>
  );
}
