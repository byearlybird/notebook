import { Button, SheetBar, SheetCloseButton, SheetHeader } from "@byearlybird/ui";
import { CaretLeftIcon } from "@phosphor-icons/react";

export function SheetTop({
  title,
  back,
}: {
  title: string;
  back?: { readonly label: string; readonly onClick: () => void };
}) {
  return (
    <>
      {back ? (
        <SheetBar title={title}>
          <Button intent="ghost" size="icon-sm" aria-label={back.label} onClick={back.onClick}>
            <CaretLeftIcon />
          </Button>
        </SheetBar>
      ) : (
        <SheetHeader title={title} />
      )}
      <SheetCloseButton />
    </>
  );
}
