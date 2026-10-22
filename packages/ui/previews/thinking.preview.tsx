import { Thinking } from "@studio/ui";

export function WithLabel() {
  return <Thinking>Planning your week</Thinking>;
}

export function Alone() {
  return <Thinking />;
}

export function Sizes() {
  return (
    <div className="flex flex-col items-start gap-4">
      <Thinking className="text-caption">Caption</Thinking>
      <Thinking className="text-body">Body</Thinking>
      <Thinking className="text-heading">Heading</Thinking>
    </div>
  );
}
