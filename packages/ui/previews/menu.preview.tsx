import { CopyIcon, PencilSimpleIcon, PushPinIcon, TrashIcon } from "@phosphor-icons/react";
import { Button, Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "@studio/ui";

export function Default() {
  return (
    <Menu>
      <MenuTrigger render={<Button intent="secondary" />}>Actions</MenuTrigger>
      <MenuPopup>
        <MenuItem>
          <PencilSimpleIcon />
          Rename
        </MenuItem>
        <MenuItem>
          <CopyIcon />
          Duplicate
        </MenuItem>
        <MenuItem disabled>
          <PushPinIcon />
          Pin
        </MenuItem>
        <MenuSeparator />
        <MenuItem intent="danger">
          <TrashIcon />
          Delete
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}
