import { Button, SheetBar, SheetCloseButton, SheetHeader, useIsDesktop } from "@byearlybird/ui";
import { CaretLeftIcon } from "@phosphor-icons/react";

export function SheetTop({
  title,
  back,
}: {
  title: string;
  back?: { readonly label: string; readonly onClick: () => void };
}) {
  const isDesktop = useIsDesktop();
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
      {isDesktop ? <SheetCloseButton /> : null}
    </>
  );
}
