import { Working } from "@studio/ui";

export function WithLabel() {
  return <Working>Reading this week's notes</Working>;
}

export function Alone() {
  return <Working />;
}

export function Sizes() {
  return (
    <div className="flex flex-col items-start gap-4">
      <Working className="text-caption">Caption</Working>
      <Working className="text-body">Body</Working>
      <Working className="text-heading">Heading</Working>
    </div>
  );
}
