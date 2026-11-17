import {
  Button,
  Drawer,
  DrawerCloseButton,
  DrawerDescription,
  DrawerFooter,
  DrawerPopup,
  DrawerTitle,
  DrawerTrigger,
  Input,
  Slider,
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

// For trying by hand on a phone: the list scrolls on its own, and a drag down
// from its top carries on into the sheet.
export function LongContent() {
  return (
    <Drawer side="bottom">
      <DrawerTrigger render={<Button intent="secondary" />}>Long content</DrawerTrigger>
      <DrawerPopup
        size="large"
        header={<DrawerTitle>Eaten before</DrawerTitle>}
        bar={{ title: "Eaten before", titleDisplay: "large" }}
      >
        {Array.from({ length: 40 }, (_, index) => (
          <label key={index} className="flex shrink-0 items-center gap-2">
            <Switch />
            Meal {index + 1}
          </label>
        ))}
      </DrawerPopup>
    </Drawer>
  );
}

// For trying by hand on a phone: the keyboard must not cover the field, and
// dragging the slider must not move the sheet.
export function WithFields() {
  const [fullness, setFullness] = useState(6);

  return (
    <Drawer side="bottom">
      <DrawerTrigger render={<Button intent="secondary" />}>With fields</DrawerTrigger>
      <DrawerPopup header={<DrawerTitle>Log food</DrawerTitle>}>
        <Slider
          aria-label="Fullness"
          min={1}
          max={10}
          value={fullness}
          onValueChange={setFullness}
        />
        <Input aria-label="Name" placeholder="What did you eat?" />
      </DrawerPopup>
    </Drawer>
  );
}

// For trying by hand on a phone: Save stays above the keyboard while the name
// is typed, and the list scrolls under it.
export function WithFooter() {
  return (
    <Drawer side="bottom">
      <DrawerTrigger render={<Button intent="secondary" />}>With footer</DrawerTrigger>
      <DrawerPopup size="large" header={<DrawerTitle>Log food</DrawerTitle>}>
        <Input aria-label="Name" placeholder="What did you eat?" />
        {["Breakfast", "Lunch", "Dinner", "Snacks"].map((meal) => (
          <label key={meal} className="flex items-center gap-2">
            <Switch />
            {meal}
          </label>
        ))}
        <DrawerFooter>
          <Button>Save</Button>
        </DrawerFooter>
      </DrawerPopup>
    </Drawer>
  );
}
