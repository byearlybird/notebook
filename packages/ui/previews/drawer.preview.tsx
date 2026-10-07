import {
  Button,
  Drawer,
  DrawerCloseButton,
  DrawerDescription,
  DrawerPopup,
  DrawerTitle,
  DrawerTrigger,
  Switch,
} from "@studio/ui";

export function Sides() {
  return (
    <div className="flex flex-wrap gap-3">
      <Drawer side="left">
        <DrawerTrigger render={<Button intent="secondary" />}>Left</DrawerTrigger>
        <DrawerPopup>
          <DrawerCloseButton />
          <DrawerTitle>Navigation</DrawerTitle>
          <DrawerDescription>Slides in from the left; swipe left to close.</DrawerDescription>
        </DrawerPopup>
      </Drawer>
      <Drawer>
        <DrawerTrigger render={<Button intent="secondary" />}>Right</DrawerTrigger>
        <DrawerPopup>
          <DrawerCloseButton />
          <DrawerTitle>Settings</DrawerTitle>
          <DrawerDescription>Adjust how the notebook behaves.</DrawerDescription>
          <label className="flex items-center gap-2">
            <Switch />
            Compact mode
          </label>
        </DrawerPopup>
      </Drawer>
      <Drawer side="bottom">
        <DrawerTrigger render={<Button intent="secondary" />}>Bottom</DrawerTrigger>
        <DrawerPopup>
          <DrawerTitle>Share</DrawerTitle>
          <DrawerDescription>A bottom sheet; swipe down to close.</DrawerDescription>
        </DrawerPopup>
      </Drawer>
    </div>
  );
}
