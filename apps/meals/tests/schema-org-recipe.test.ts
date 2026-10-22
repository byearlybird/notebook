import { expect, test } from "vite-plus/test";
import { parseSchemaOrgRecipe } from "../src/recipes/schema-org-recipe.ts";

const hash = {
  "@context": "https://schema.org",
  "@type": "Recipe",
  name: "Sweet Potato and Tempeh Hash with Fried Egg",
  description: "A skillet hash of crisp sweet potato, browned tempeh, and green pepper.",
  recipeCategory: "Dinner",
  recipeCuisine: "American",
  keywords: "hash, sweet potato, tempeh, vegetarian, skillet",
  suitableForDiet: "https://schema.org/VegetarianDiet",
  recipeYield: "2 servings",
  prepTime: "PT15M",
  recipeIngredient: ["1 large sweet potato, diced into 1/2-inch cubes", "2 eggs"],
  recipeInstructions: [
    {
      "@type": "HowToSection",
      name: "Prep",
      itemListElement: [
        { "@type": "HowToStep", text: "Dice the sweet potato into 1/2-inch cubes." },
        { "@type": "HowToStep", text: "Crack the eggs into a small bowl." },
      ],
    },
    {
      "@type": "HowToSection",
      name: "Cook",
      itemListElement: [
        { "@type": "HowToStep", text: "Brown the sweet potato." },
        { "@type": "HowToStep", text: "Fry the eggs sunny-side up." },
      ],
    },
  ],
};

test("a recipe keeps its name, description, ingredients, steps and tags, sections flattened in order", () => {
  expect(parseSchemaOrgRecipe(JSON.stringify(hash))).toEqual({
    ok: true,
    value: {
      title: "Sweet Potato and Tempeh Hash with Fried Egg",
      description: "A skillet hash of crisp sweet potato, browned tempeh, and green pepper.",
      ingredients: ["1 large sweet potato, diced into 1/2-inch cubes", "2 eggs"],
      steps: [
        "Dice the sweet potato into 1/2-inch cubes.",
        "Crack the eggs into a small bowl.",
        "Brown the sweet potato.",
        "Fry the eggs sunny-side up.",
      ],
      tags: ["Dinner", "American", "Vegetarian"],
    },
  });
});

test("the recipe is found among a site's other nodes in an @graph", () => {
  const page = { "@context": "https://schema.org", "@graph": [{ "@type": "WebPage" }, hash] };
  const parsed = parseSchemaOrgRecipe(JSON.stringify(page));
  expect(parsed.ok && parsed.value.title).toBe(hash.name);
});

test("the recipe is found among a page's several blocks, one an @graph", () => {
  const blocks = [
    { "@type": "Organization", name: "Some Blog" },
    { "@context": "https://schema.org", "@graph": [{ "@type": "WebPage" }, hash] },
  ];
  const parsed = parseSchemaOrgRecipe(JSON.stringify(blocks));
  expect(parsed.ok && parsed.value.title).toBe(hash.name);
});

test("no blocks, no recipe", () => {
  expect(parseSchemaOrgRecipe("[]").ok).toBe(false);
});

test("instructions may be one text, a step per line, or a list of texts", () => {
  const asText = { "@type": "Recipe", recipeInstructions: "Boil the water.\n\nMake the sauce." };
  const asList = { "@type": "Recipe", recipeInstructions: ["Boil the water.", "Make the sauce."] };
  for (const recipe of [asText, asList]) {
    const parsed = parseSchemaOrgRecipe(JSON.stringify(recipe));
    expect(parsed.ok && parsed.value.steps).toEqual(["Boil the water.", "Make the sauce."]);
  }
});

test("text a site published HTML-encoded, tags and all, reads as plain text", () => {
  const recipe = {
    "@type": "Recipe",
    name: "Mom&#039;s Lentil Soup",
    recipeIngredient: ["&frac12; cup green lentils", "salt &amp; pepper"],
    recipeInstructions: [
      { "@type": "HowToStep", text: "<p>Simmer for &lt;30 minutes.<br/>Season to taste.</p>" },
    ],
  };
  const parsed = parseSchemaOrgRecipe(JSON.stringify(recipe));
  expect(parsed.ok && parsed.value).toMatchObject({
    title: "Mom's Lentil Soup",
    ingredients: ["\u00bd cup green lentils", "salt & pepper"],
    steps: ["Simmer for <30 minutes.", "Season to taste."],
  });
});

test("steps published as one HTML list or run of paragraphs stay separate steps", () => {
  for (const html of [
    "<ol><li>Chop the onions.</li><li>Fry them.</li></ol>",
    "<p>Chop the onions.</p><p>Fry them.</p>",
  ]) {
    const parsed = parseSchemaOrgRecipe(
      JSON.stringify({ "@type": "Recipe", recipeInstructions: html }),
    );
    expect(parsed.ok && parsed.value.steps).toEqual(["Chop the onions.", "Fry them."]);
  }
});

test("tags come from categories, cuisines and diets, in any of the shapes sites use", () => {
  const recipe = {
    "@type": "Recipe",
    recipeCategory: "Breakfast, Brunch, Main course",
    recipeCuisine: ["British", "british"],
    suitableForDiet: ["https://schema.org/VegetarianDiet", "schema:GlutenFreeDiet", "toString"],
    keywords: "Cassie Best, easy pancakes, How to make pancakes",
  };
  const parsed = parseSchemaOrgRecipe(JSON.stringify(recipe));
  expect(parsed.ok && parsed.value.tags).toEqual([
    "Breakfast",
    "Brunch",
    "Main course",
    "British",
    "Vegetarian",
    "Gluten-free",
  ]);
});

test("an odd tag field is skipped rather than refusing the recipe", () => {
  const recipe = {
    "@type": "Recipe",
    name: "Pancakes",
    recipeCategory: { "@type": "DefinedTerm", name: "Breakfast" },
    recipeCuisine: [42, "French"],
  };
  const parsed = parseSchemaOrgRecipe(JSON.stringify(recipe));
  expect(parsed.ok && parsed.value).toMatchObject({ title: "Pancakes", tags: ["French"] });
});

test("a recipe with only a type reads back empty", () => {
  expect(parseSchemaOrgRecipe('{"@type": ["Recipe", "Thing"]}')).toEqual({
    ok: true,
    value: { title: "", description: "", ingredients: [], steps: [], tags: [] },
  });
});

test("a field set to null reads as left out", () => {
  const recipe = {
    "@type": "Recipe",
    name: "Soup",
    description: null,
    recipeIngredient: ["1 onion"],
    recipeInstructions: null,
    recipeCategory: null,
  };
  expect(parseSchemaOrgRecipe(JSON.stringify(recipe))).toEqual({
    ok: true,
    value: { title: "Soup", description: "", ingredients: ["1 onion"], steps: [], tags: [] },
  });
});

test("anything that isn't a schema.org recipe is refused whole", () => {
  expect(parseSchemaOrgRecipe("not json")).toEqual({
    ok: false,
    error: { kind: "invalid", label: "JSON" },
  });
  expect(parseSchemaOrgRecipe('{"@type": "Article"}')).toEqual({
    ok: false,
    error: { kind: "invalid", label: "schema.org recipe" },
  });
  const oddStep = {
    ...hash,
    recipeInstructions: [{ "@type": "HowToTip", text: "Use a cast-iron pan." }],
  };
  expect(parseSchemaOrgRecipe(JSON.stringify(oddStep))).toEqual({
    ok: false,
    error: { kind: "invalid", label: "recipe instructions" },
  });
});
