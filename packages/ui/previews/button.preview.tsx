import { ArrowRightIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react";
import { Button } from "@studio/ui";

export function Intents() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button>Primary</Button>
      <Button intent="secondary">Secondary</Button>
      <Button intent="ghost">Ghost</Button>
      <Button intent="outline-danger">Outline danger</Button>
      <Button intent="danger">Danger</Button>
    </div>
  );
}

export function Sizes() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button intent="secondary">Default</Button>
      <Button intent="secondary" size="sm">
        Small
      </Button>
      <Button aria-label="Add" intent="secondary" size="icon">
        <PlusIcon />
      </Button>
      <Button aria-label="Add" intent="secondary" size="icon-sm">
        <PlusIcon />
      </Button>
      <Button aria-label="Add" size="fab">
        <PlusIcon />
      </Button>
    </div>
  );
}

export function WithIcons() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button>
        Continue
        <ArrowRightIcon />
      </Button>
      <Button intent="secondary">
        <PlusIcon />
        New entry
      </Button>
      <Button intent="outline-danger">
        <TrashIcon />
        Delete
      </Button>
    </div>
  );
}

export function Disabled() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button disabled>Primary</Button>
      <Button disabled intent="secondary">
        Secondary
      </Button>
      <Button disabled intent="ghost">
        Ghost
      </Button>
      <Button disabled intent="danger">
        Danger
      </Button>
    </div>
  );
}
