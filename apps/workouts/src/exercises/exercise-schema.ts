import {
  Err,
  isRecord,
  Ok,
  parseArray,
  parseNullable,
  parseID,
  parseOneOf,
  parseString,
} from "@studio/utils";
import type { Branded, ParseError, Result } from "@studio/utils";

const FORCES = ["pull", "push", "static"] as const;
const LEVELS = ["beginner", "intermediate", "expert"] as const;
const MECHANICS = ["compound", "isolation"] as const;

const EQUIPMENT = [
  "machine",
  "other",
  "foam roll",
  "kettlebells",
  "dumbbell",
  "cable",
  "barbell",
  "bands",
  "medicine ball",
  "exercise ball",
  "e-z curl bar",
] as const;

const MUSCLES = [
  "abdominals",
  "hamstrings",
  "calves",
  "shoulders",
  "adductors",
  "glutes",
  "quadriceps",
  "biceps",
  "forearms",
  "abductors",
  "triceps",
  "chest",
  "lower back",
  "traps",
  "middle back",
  "lats",
  "neck",
] as const;

const CATEGORIES = [
  "strength",
  "stretching",
  "plyometrics",
  "strongman",
  "powerlifting",
  "cardio",
  "olympic weightlifting",
] as const;

type Force = (typeof FORCES)[number];
type Level = (typeof LEVELS)[number];
type Mechanic = (typeof MECHANICS)[number];
type Equipment = (typeof EQUIPMENT)[number];
type Muscle = (typeof MUSCLES)[number];
type Category = (typeof CATEGORIES)[number];

/** A catalog exercise's ID, from the app's static data. */
type ExerciseID = Branded<string, "ExerciseID">;

type Exercise = {
  readonly id: ExerciseID;
  readonly name: string;
  readonly force: Force | null;
  readonly level: Level;
  readonly mechanic: Mechanic | null;
  readonly equipment: Equipment | null;
  readonly primaryMuscles: Muscle[];
  readonly secondaryMuscles: Muscle[];
  readonly instructions: string[];
  readonly category: Category;
};

/** A filter option: one of a field's values and how it reads. */
type Discrete<T> = { readonly label: string; readonly value: T };
type DiscreteEquipment = Discrete<Equipment>;
type DiscreteMuscle = Discrete<Muscle>;

const parseMuscles = (value: unknown, label: string) =>
  parseArray(value, (item) => parseOneOf(MUSCLES, item, "muscle"), label);

function parseExercise(value: unknown): Result<Exercise, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "exercise" });
  const id = parseID<ExerciseID>(value.id, "exercise ID");
  if (!id.ok) return id;
  const name = parseString(value.name, "exercise name");
  if (!name.ok) return name;
  const force = parseNullable(value.force, (item) => parseOneOf(FORCES, item, "force"));
  if (!force.ok) return force;
  const level = parseOneOf(LEVELS, value.level, "level");
  if (!level.ok) return level;
  const mechanic = parseNullable(value.mechanic, (item) => parseOneOf(MECHANICS, item, "mechanic"));
  if (!mechanic.ok) return mechanic;
  const equipment = parseNullable(value.equipment, (item) =>
    parseOneOf(EQUIPMENT, item, "equipment"),
  );
  if (!equipment.ok) return equipment;
  const primaryMuscles = parseMuscles(value.primaryMuscles, "primary muscles");
  if (!primaryMuscles.ok) return primaryMuscles;
  const secondaryMuscles = parseMuscles(value.secondaryMuscles, "secondary muscles");
  if (!secondaryMuscles.ok) return secondaryMuscles;
  const instructions = parseArray(
    value.instructions,
    (item) => parseString(item, "instruction"),
    "instructions",
  );
  if (!instructions.ok) return instructions;
  const category = parseOneOf(CATEGORIES, value.category, "category");
  if (!category.ok) return category;

  return Ok({
    id: id.value,
    name: name.value,
    force: force.value,
    level: level.value,
    mechanic: mechanic.value,
    equipment: equipment.value,
    primaryMuscles: primaryMuscles.value,
    secondaryMuscles: secondaryMuscles.value,
    instructions: instructions.value,
    category: category.value,
  });
}

/** Parses a filter option whose value is one of `values`. */
function discreteParser<const T extends readonly string[]>(values: T, label: string) {
  return (value: unknown): Result<Discrete<T[number]>, ParseError> => {
    if (!isRecord(value)) return Err({ kind: "invalid", label });
    const optionLabel = parseString(value.label, `${label} label`);
    if (!optionLabel.ok) return optionLabel;
    const optionValue = parseOneOf(values, value.value, label);
    if (!optionValue.ok) return optionValue;
    return Ok({ label: optionLabel.value, value: optionValue.value });
  };
}

const parseDiscreteEquipment = discreteParser(EQUIPMENT, "equipment");
const parseDiscreteMuscle = discreteParser(MUSCLES, "muscle");

export { parseDiscreteEquipment, parseDiscreteMuscle, parseExercise };
export type { DiscreteEquipment, DiscreteMuscle, Equipment, Exercise, ExerciseID, Muscle };
