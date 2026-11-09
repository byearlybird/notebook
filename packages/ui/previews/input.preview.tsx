import { MagnifyingGlassIcon, XIcon } from "@phosphor-icons/react";
import { Input, InputAction, InputGroup, InputIcon, Textarea } from "@studio/ui";

export function Default() {
  return (
    <div className="grid max-w-sm gap-3">
      <Input aria-label="Title" placeholder="Untitled" />
      <Input aria-label="Title" defaultValue="Weekly review" />
    </div>
  );
}

export function WithIcon() {
  return (
    <div className="max-w-sm">
      <InputGroup>
        <InputIcon>
          <MagnifyingGlassIcon />
        </InputIcon>
        <Input aria-label="Search" placeholder="Search" type="search" />
      </InputGroup>
    </div>
  );
}

export function WithAction() {
  return (
    <div className="grid max-w-sm gap-3">
      <InputGroup>
        <InputIcon>
          <MagnifyingGlassIcon />
        </InputIcon>
        <Input aria-label="Search" defaultValue="meeting notes" />
        <InputAction aria-label="Clear search">
          <XIcon />
        </InputAction>
      </InputGroup>
      <InputGroup>
        <Input aria-label="Email" placeholder="you@example.com" type="email" />
        <InputAction intent="primary">Subscribe</InputAction>
      </InputGroup>
    </div>
  );
}

export function States() {
  return (
    <div className="grid max-w-sm gap-3">
      <Input aria-invalid aria-label="Invalid" defaultValue="Not quite right" />
      <Input aria-label="Disabled" disabled placeholder="Disabled" />
    </div>
  );
}

export function Multiline() {
  return (
    <div className="max-w-sm">
      <Textarea aria-label="Notes" placeholder="Anything else to add?" />
    </div>
  );
}
