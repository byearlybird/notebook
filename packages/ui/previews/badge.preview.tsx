import { Badge } from "@studio/ui";

export function Tags() {
  return (
    <ul aria-label="Tags" className="flex max-w-64 flex-wrap gap-2">
      <Badge render={<li />}>Italian</Badge>
      <Badge render={<li />}>vegetarian</Badge>
      <Badge render={<li />}>A tag too long to fit on one line truncates</Badge>
    </ul>
  );
}
