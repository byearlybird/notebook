import type {
  DiscreteEquipment,
  DiscreteMuscle,
  Exercise,
  ExerciseID,
} from "../exercises/exercise-schema";
import { useExerciseSearch } from "../exercises/use-exercise-search";
import { useSheetSelection } from "../page/use-sheet-selection";
import { Button, EmptyState, Input, Sheet } from "@studio/ui";
import { CheckIcon, MagnifyingGlassIcon, MinusIcon } from "@phosphor-icons/react";
import { ExerciseSelectFilters } from "../exercises/exercise-select-filters";
import { ExerciseSelectList } from "../exercises/exercise-select-list";
import { InstructionsDrawer } from "../exercises/instructions-drawer";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  exercises: Exercise[];
  muscles: DiscreteMuscle[];
  equipment: DiscreteEquipment[];
  /** Catalog ids already in the routine */
  selectedIds: ReadonlySet<ExerciseID>;
  onAdd: (exerciseId: ExerciseID) => void;
  onRemove: (exerciseId: ExerciseID) => void;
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
  const info = useSheetSelection((id: ExerciseID) => exercises.find((e) => e.id === id));

  const shown = info.item;
  return (
    <>
      {/* Full height from the start, so filtering doesn't resize it; a desktop drawer already is */}
      <Sheet
        open={open}
        onOpenChange={onOpenChange}
        title="Add exercises"
        className="max-lg:h-[85dvh]"
      >
        {/* Search stays put while the results scroll; -top-8 offsets the drawer's top padding */}
        <div className="sticky -top-8 z-1 -mx-(--drawer-padding) flex items-center gap-2 bg-vellum-opaque px-(--drawer-padding) py-2">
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
        {search.filteredOptions.length === 0 && (
          <EmptyState
            icon={MagnifyingGlassIcon}
            title="No matches."
            detail="Try another search or clear the filters."
          />
        )}
        <ExerciseSelectList
          exercises={search.filteredOptions}
          selected={selectedIds}
          onAdd={onAdd}
          onRemove={onRemove}
          onSelectInfo={info.select}
        />
      </Sheet>

      {shown && (
        <InstructionsDrawer
          open={info.open}
          onOpenChange={info.onOpenChange}
          name={shown.name}
          instructions={shown.instructions}
          footer={
            selectedIds.has(shown.id) ? (
              <Button
                className="flex-1"
                intent="secondary"
                onClick={() => {
                  onRemove(shown.id);
                  info.onOpenChange(false);
                }}
              >
                <MinusIcon />
                Remove exercise
              </Button>
            ) : (
              <Button
                className="flex-1"
                onClick={() => {
                  onAdd(shown.id);
                  info.onOpenChange(false);
                }}
              >
                <CheckIcon />
                Add exercise
              </Button>
            )
          }
        />
      )}
    </>
  );
}
