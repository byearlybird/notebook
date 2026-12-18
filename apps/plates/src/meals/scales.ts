/**
 * Fullness follows the Hunger-Satiety Scale from UC Berkeley's Be Well at Work program
 * (uhs.berkeley.edu/wellness), which suggests stopping at 6–7: satisfied or full, not
 * uncomfortable.
 *
 * Health is a plate check: each level is something you can see on the plate, so a rating means the
 * same thing next month. The levels come from NOVA's food-processing classes (Monteiro et al.) and
 * Harvard's Healthy Eating Plate. For snacks, 1–2 are ultra-processed (NOVA group 4), 3 is
 * processed (group 3) and 4–5 are unprocessed (group 1), split on whether they bring protein or
 * fat.
 */

type Level = { name: string; detail: string };
type Tone = "success" | "info" | "danger" | "neutral";

const FULLNESS_LEVELS: readonly Level[] = [
  { name: "Starving", detail: "No energy, very weak" },
  { name: "Very hungry", detail: "Low energy, weak and dizzy" },
  { name: "Uncomfortably hungry", detail: "Distracted, irritable" },
  { name: "Hungry", detail: "Stomach growling" },
  { name: "Starting to feel hungry", detail: "" },
  { name: "Satisfied", detail: "But could eat a little more" },
  { name: "Full", detail: "But not uncomfortable" },
  { name: "Overfull", detail: "Somewhat uncomfortable" },
  { name: "Stuffed", detail: "Very uncomfortable" },
  { name: "Extremely stuffed", detail: "Nauseous" },
];

const HEALTH_LEVELS: readonly Level[] = [
  { name: "Treat", detail: "Fried, sugary or ultra-processed" },
  { name: "Mostly processed", detail: "A little real food in there" },
  { name: "Mixed", detail: "Real food, but no veg or no protein" },
  { name: "Good", detail: "Whole foods with protein and veg" },
  { name: "Ideal", detail: "Half the plate veg, plus protein, little processed" },
];

const SNACK_HEALTH_LEVELS: readonly Level[] = [
  { name: "Treat", detail: "Sweet, salty or fried, like sweets, crisps or biscuits" },
  { name: "Packaged", detail: "Sold as healthy, like a cereal bar or flavoured yogurt" },
  { name: "Refined", detail: "Real food, but refined or sweetened, like granola or juice" },
  { name: "Whole", detail: "Fruit or veg as it grew, like an apple or carrots" },
  {
    name: "Whole + protein",
    detail: "Whole food with protein or fat, like nuts or plain Greek yogurt",
  },
];

const FULLNESS = {
  min: 1,
  max: FULLNESS_LEVELS.length,
  target: [6, 7],
  start: 6,
} as const;
const HEALTH = {
  min: 1,
  max: HEALTH_LEVELS.length,
  target: [4, 5],
  mixed: 3,
  start: 3,
} as const;

const onFullnessTarget = (fullness: number) =>
  fullness >= FULLNESS.target[0] && fullness <= FULLNESS.target[1];
const onHealthTarget = (health: number) => health >= HEALTH.target[0];

function levelOf(levels: readonly Level[], value: number): Level {
  return levels[value - 1] ?? { name: String(value), detail: "" };
}

const fullnessLevel = (fullness: number) => levelOf(FULLNESS_LEVELS, fullness);
const healthLevel = (kind: "meal" | "snack", health: number) =>
  levelOf(kind === "meal" ? HEALTH_LEVELS : SNACK_HEALTH_LEVELS, health);

function fullnessTone(fullness: number): Tone {
  if (onFullnessTarget(fullness)) return "success";
  return fullness > FULLNESS.target[1] ? "danger" : "info";
}

function healthTone(health: number): Tone {
  if (onHealthTarget(health)) return "success";
  return health === HEALTH.mixed ? "neutral" : "danger";
}

export {
  FULLNESS,
  fullnessLevel,
  fullnessTone,
  HEALTH,
  healthLevel,
  healthTone,
  onFullnessTarget,
  onHealthTarget,
};
