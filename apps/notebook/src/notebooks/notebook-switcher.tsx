import {
  CaretUpDownIcon,
  CheckIcon,
  GearSixIcon,
  NotebookIcon,
  PlusIcon,
} from "@phosphor-icons/react";
import {
  Button,
  Drawer,
  DrawerPopup,
  DrawerTitle,
  ListRow,
  Menu,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
  SidebarNavItem,
} from "@studio/ui";
import { useState } from "react";
import { openNotebook } from "./open-notebook";
import { $manageNotebooksOpen, $newNotebookOpen, useNotebooks } from "./use-notebooks";

/** At the head of the sidebar. */
export function NotebookMenu() {
  const { listed, open } = useNotebooks();
  return (
    <Menu>
      <MenuTrigger
        render={<SidebarNavItem render={<button type="button" />} />}
        aria-label={`Switch notebook, ${open.name}`}
      >
        <NotebookIcon />
        <span className="min-w-0 flex-1 truncate text-left font-semibold">{open.name}</span>
        <CaretUpDownIcon className="text-text-muted" />
      </MenuTrigger>
      <MenuPopup className="min-w-56">
        {listed.map((notebook) => (
          <MenuItem key={notebook.id} onClick={() => openNotebook(notebook.id)}>
            <span className="min-w-0 flex-1 truncate">{notebook.name}</span>
            {notebook.id === open.id && <CheckIcon aria-label="Open" />}
          </MenuItem>
        ))}
        <MenuSeparator />
        <MenuItem onClick={() => $newNotebookOpen.set(true)}>
          <PlusIcon />
          New notebook
        </MenuItem>
        <MenuItem onClick={() => $manageNotebooksOpen.set(true)}>
          <GearSixIcon />
          Manage notebooks
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

/** Leads the phone's top bar, where the sidebar is hidden. */
export function NotebookDrawerButton() {
  const { listed, open } = useNotebooks();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const then = (run: () => void) => () => {
    setDrawerOpen(false);
    run();
  };
  return (
    <>
      <Button
        intent="ghost"
        size="icon"
        aria-label={`Switch notebook, ${open.name}`}
        aria-haspopup="dialog"
        onClick={() => setDrawerOpen(true)}
      >
        {/* As big as the gear beside it, which the button's own icon size would shrink. */}
        <span className="flex [&>svg]:size-5">
          <NotebookIcon />
        </span>
      </Button>
      <Drawer side="bottom" open={drawerOpen} onOpenChange={setDrawerOpen}>
        <DrawerPopup>
          <DrawerTitle>Notebooks</DrawerTitle>
          <ul className="flex flex-col">
            {listed.map((notebook) => (
              <li key={notebook.id}>
                <ListRow
                  ground="surface"
                  aria-current={notebook.id === open.id ? "true" : undefined}
                  render={
                    <button
                      type="button"
                      className="w-full text-left"
                      onClick={then(() => openNotebook(notebook.id))}
                    />
                  }
                  leading={<NotebookIcon className="size-5 text-text-muted" />}
                  title={
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate">{notebook.name}</span>
                      {notebook.id === open.id && (
                        <CheckIcon aria-label="Open" className="size-4 text-accent" />
                      )}
                    </span>
                  }
                />
              </li>
            ))}
          </ul>
          <div className="mt-3 flex gap-2">
            <Button intent="secondary" size="sm" onClick={then(() => $newNotebookOpen.set(true))}>
              <PlusIcon aria-hidden="true" />
              New notebook
            </Button>
            <Button intent="ghost" size="sm" onClick={then(() => $manageNotebooksOpen.set(true))}>
              Manage notebooks
            </Button>
          </div>
        </DrawerPopup>
      </Drawer>
    </>
  );
}
