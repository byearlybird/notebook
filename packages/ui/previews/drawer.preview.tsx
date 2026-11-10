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
import { useState } from "react";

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

export function ChangingContent() {
  const [expanded, setExpanded] = useState(false);

  return (
    <Drawer side="bottom">
      <DrawerTrigger render={<Button intent="secondary" />}>Changing content</DrawerTrigger>
      <DrawerPopup>
        <DrawerTitle>Filters</DrawerTitle>
        <DrawerDescription>The sheet eases to its new height as content changes.</DrawerDescription>
        <Button intent="secondary" onClick={() => setExpanded(!expanded)}>
          {expanded ? "Fewer options" : "More options"}
        </Button>
        {expanded &&
          ["Breakfast", "Lunch", "Dinner", "Snacks"].map((meal) => (
            <label key={meal} className="flex items-center gap-2">
              <Switch />
              {meal}
            </label>
          ))}
      </DrawerPopup>
    </Drawer>
  );
}
