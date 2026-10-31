import { s } from "@byearlybird/starling-client";
import type { Infer } from "@byearlybird/starling-client";
import { parseID } from "@studio/utils";
import type { Branded, ParseError, Result } from "@studio/utils";

/** A project's ID, made by the device that created the project. */
export type ProjectID = Branded<string, "ProjectID">;

const newProjectID = (): ProjectID => crypto.randomUUID() as ProjectID;

/**
 * A way to group tasks. The name is never blank, since every screen that names
 * a project refuses blank text. The description is free text, line breaks and all.
 */
export const projectSchema = s.object({
  id: s.default(s.string<ProjectID>(), newProjectID),
  createdAt: s.default(s.string(), () => new Date().toISOString()),
  name: s.string(),
  description: s.default(s.string(), () => ""),
});
export type Project = Infer<typeof projectSchema>;

export function parseProjectID(value: unknown): Result<ProjectID, ParseError> {
  return parseID<ProjectID>(value, "project ID");
}

/** Projects by name, ignoring case. */
export function sortProjects(projects: readonly Project[]): Project[] {
  return projects.toSorted((left, right) =>
    left.name.localeCompare(right.name, undefined, { sensitivity: "base" }),
  );
}
