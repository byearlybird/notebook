/** The longest name `parseTextRequest` accepts for an icon: a dish, not a recipe. */
export const MAX_MEAL_NAME_CHARS = 200;

/**
 * The icons Plates can show for a meal, each with the food it stands for. The
 * keys are Phosphor's icon names; Plates maps them to the components
 * (apps/plates/src/meals/meal-icons.ts) and shows its fork and knife for a key it
 * doesn't know, so an icon added here first is safe, though an older Plates
 * asks about that name again each time it opens. Phosphor has no chicken,
 * sandwich or burrito, so the nearest icon stands in for each.
 */
const MEAL_ICONS = {
  fish: "fish: salmon, tuna, cod, fish and chips, fish tacos",
  shrimp: "shellfish: shrimp, prawns, crab, lobster, scallops",
  onigiri: "sushi, rice balls, poke and other Japanese rice dishes",
  bird: "chicken, turkey, duck and other poultry, however cooked",
  cow: "beef: steak, roast beef, brisket, meatballs",
  bone: "other meat: pork, lamb, ribs, chops, bacon, sausages",
  hamburger: "burgers, hot dogs, sliders",
  bread: "sandwiches, toast, bagels, wraps, bread, anything between bread",
  pepper: "burritos, tacos, quesadillas, fajitas, chili and other spicy or Mexican dishes",
  pizza: "pizza, calzone, flatbread",
  leaf: "salads and leafy greens",
  carrot: "vegetables and vegetable dishes: roast veg, crudités, veggie stir-fry",
  avocado: "avocado, guacamole, avocado toast",
  "bowl-steam": "hot bowls: soup, stew, ramen, pho, noodles, pasta, curry",
  "bowl-food": "rice bowls, grain bowls, burrito bowls, fried rice, stir-fry",
  "cooking-pot": "casseroles, roasts, bakes and other home-cooked dishes of many parts",
  egg: "eggs: omelette, scrambled, fried, frittata, breakfast scramble",
  cheese: "cheese, cheese boards, mac and cheese, yogurt and other dairy",
  grains: "cereal, oatmeal, porridge, granola, muesli",
  orange: "fruit: orange, apple, banana, melon, fruit salad",
  cherries: "berries, cherries, grapes",
  nut: "nuts, trail mix, peanut butter, seeds",
  cookie: "cookies, biscuits, crackers, granola bars, protein bars",
  cake: "cake, pastries, muffins, donuts, pancakes, waffles, pie",
  "ice-cream": "ice cream, frozen yogurt, popsicles, chocolate, candy",
  popcorn: "popcorn, chips, crisps, pretzels and other salty snacks",
  coffee: "coffee, latte, espresso, hot chocolate",
  "tea-bag": "tea, matcha, chai",
  "pint-glass": "smoothies, juice, milk, shakes, protein shakes, soda",
  "beer-stein": "beer, cider",
  wine: "wine, champagne",
  martini: "cocktails and spirits",
  "fork-knife": "anything that fits none of the others",
} as const;

type MealIconKey = keyof typeof MEAL_ICONS;

const ICON_LINES = Object.entries(MEAL_ICONS)
  .map(([key, covers]) => `- "${key}": ${covers}`)
  .join("\n");

export const MEAL_ICON_PROMPT = `You pick the icon for a food journal entry from the name the person gave what they ate. The name is short and may be misspelled, a brand, or several foods at once. Pick the one icon that best stands for the main thing eaten: the protein or the dish's form over its sides and sauces, so "chicken caesar salad" is a salad and "salmon with rice" is fish. The icons:
${ICON_LINES}

Reply with JSON only, in this shape:
{"icon": "fish"}`;

/**
 * The JSON Schema the model's reply is held to: one of the keys. Plates parses
 * the reply again anyway.
 */
export const MEAL_ICON_SCHEMA = {
  type: "object",
  properties: {
    icon: { type: "string", enum: Object.keys(MEAL_ICONS) as MealIconKey[] },
  },
  required: ["icon"],
} as const;
