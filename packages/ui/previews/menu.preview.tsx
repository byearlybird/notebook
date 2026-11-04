import { CopyIcon, PencilIcon, PinIcon, Trash2Icon } from "lucide-react";
import { Button, Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "@studio/ui";

export function Default() {
  return (
    <Menu>
      <MenuTrigger render={<Button intent="secondary" />}>Actions</MenuTrigger>
      <MenuPopup>
        <MenuItem>
          <PencilIcon />
          Rename
        </MenuItem>
        <MenuItem>
          <CopyIcon />
          Duplicate
        </MenuItem>
        <MenuItem disabled>
          <PinIcon />
          Pin
        </MenuItem>
        <MenuSeparator />
        <MenuItem intent="danger">
          <Trash2Icon />
          Delete
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}
