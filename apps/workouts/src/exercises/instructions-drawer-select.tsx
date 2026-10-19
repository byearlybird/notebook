import { Button } from "@studio/ui";
import { CheckIcon, MinusIcon } from "@phosphor-icons/react";
import type { ComponentProps } from "react";
import { InstructionsDrawer } from "./instructions-drawer.tsx";

type Props = Omit<ComponentProps<typeof InstructionsDrawer>, "footer"> & {
  isSelected: boolean;
  exerciseId: string;
  onAddExercise: (id: string) => void;
  onRemoveExercise: (id: string) => void;
};

export function InstructionsDrawerSelect({
  isSelected,
  exerciseId,
  onAddExercise,
  onRemoveExercise,
  ...props
}: Props) {
  return (
    <InstructionsDrawer
      {...props}
      footer={
        <Button
          className="flex-1"
          intent={isSelected ? "secondary" : "primary"}
          onClick={() => {
            if (isSelected) {
              onRemoveExercise(exerciseId);
            } else {
              onAddExercise(exerciseId);
            }
            props.onOpenChange(false);
          }}
        >
          {isSelected ? <MinusIcon /> : <CheckIcon />}
          {isSelected ? "Remove exercise" : "Add exercise"}
        </Button>
      }
    />
  );
}
