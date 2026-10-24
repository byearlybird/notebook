import type { ComponentType } from "react";

// A preview file is `packages/ui/previews/<component>.preview.tsx`, and every
// function it exports is one story: a named arrangement of the component.

const modules = import.meta.glob<Record<string, ComponentType>>(
  "../../../packages/ui/previews/*.preview.tsx",
  { eager: true },
);

// Module namespaces list their exports alphabetically. The source keeps the
// order the author wrote them in, so stories are read in that order instead.
const sources = import.meta.glob<string>("../../../packages/ui/previews/*.preview.tsx", {
  eager: true,
  import: "default",
  query: "?raw",
});

export interface Story {
  name: string;
  title: string;
  Component: ComponentType;
}

export interface Preview {
  slug: string;
  title: string;
  stories: Story[];
}

export const previews: Preview[] = Object.entries(modules)
  .map(([path, module]) => {
    const slug = path.slice(path.lastIndexOf("/") + 1, -".preview.tsx".length);
    // Both globs match the same files, and the regex always captures a name.
    const names = Array.from(
      sources[path]!.matchAll(/^export function (\w+)/gm),
      ([, name]) => name!,
    );

    return {
      slug,
      // `segmented-control` -> `SegmentedControl`, the name it is imported by.
      title: slug.replace(/(?:^|-)(\w)/g, (_, letter: string) => letter.toUpperCase()),
      stories: names.map((name) => ({
        name,
        // `WithIcons` -> `With icons`.
        title: name.replace(/(?<=.)([A-Z])/g, (letter) => ` ${letter.toLowerCase()}`),
        Component: module[name]!,
      })),
    };
  })
  .sort((a, b) => a.title.localeCompare(b.title));
