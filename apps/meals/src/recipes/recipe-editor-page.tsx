import { Button, Field, FieldDescription, FieldLabel, Input, Textarea } from "@studio/ui";
import { debounce } from "@studio/utils";
import { useEffect, useState } from "react";
import { NotFound } from "../page/not-found.tsx";
import { DoneButton, PageHeader } from "../page/page-header.tsx";
import { Page } from "../page/page.tsx";
import { useGoBack } from "../page/use-go-back.ts";
import { PhotoField } from "./photo-field.tsx";
import { useMealsSpace, useRecipe, useRecipes } from "./recipe-queries.ts";
import {
  changedContent,
  completeTag,
  itemsFromText,
  type Recipe,
  type RecipeContent,
  type RecipeID,
  tagsFromText,
  tagsInUse,
  tagSuggestions,
} from "./recipe.ts";

const SAVE_DELAY_MS = 400;

export function RecipeEditorPage({ recipeId }: { recipeId: RecipeID }) {
  const recipe = useRecipe(recipeId);
  if (recipe === undefined) return null;
  if (recipe === null) return <NotFound />;
  return <RecipeEditor recipe={recipe} />;
}

/** The text in each field, exactly as typed. */
type Draft = {
  title: string;
  description: string;
  ingredients: string;
  steps: string;
  tags: string;
};

const contentOf = (draft: Draft): RecipeContent => ({
  title: draft.title.trim(),
  description: draft.description.trim(),
  ingredients: itemsFromText(draft.ingredients),
  steps: itemsFromText(draft.steps),
  tags: tagsFromText(draft.tags),
});

/**
 * Saves as you type, debounced, and flushes when the screen closes or the app
 * goes to the background. The fields render from their own draft rather than
 * from storage, so blank lines and a half-typed line stay put while saves
 * strip them; an edit made on another device while this is open shows once it
 * closes, unless this screen changes the same field.
 */
function RecipeEditor({ recipe }: { recipe: Recipe }) {
  const space = useMealsSpace();
  const goBack = useGoBack(`/recipes/${recipe.id}`);
  const [draft, setDraft] = useState<Draft>(() => ({
    title: recipe.title,
    description: recipe.description,
    ingredients: recipe.ingredients.join("\n"),
    steps: recipe.steps.join("\n"),
    tags: recipe.tags.join(", "),
  }));
  const [saveFailed, setSaveFailed] = useState(false);

  // One debounced save for the screen's life. The router remounts the screen
  // for another recipe, and the space stays open for the page's life.
  const [save] = useState(() => {
    // What this screen last wrote, to write only what changed since
    let saved: RecipeContent = recipe;
    return debounce((content: RecipeContent) => {
      const changes = changedContent(saved, content);
      if (Object.keys(changes).length === 0) return;
      saved = content;
      space.update("recipes", recipe.id, changes).catch((error: unknown) => {
        console.error("Could not save the recipe", error);
        setSaveFailed(true);
      });
    }, SAVE_DELAY_MS);
  });

  useEffect(() => {
    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") save.flush();
    };
    document.addEventListener("visibilitychange", flushWhenHidden);
    return () => {
      document.removeEventListener("visibilitychange", flushWhenHidden);
      save.flush();
    };
  }, [save]);

  function change(field: keyof Draft, value: string) {
    const next = { ...draft, [field]: value };
    setDraft(next);
    save.call(contentOf(next));
  }

  return (
    <Page>
      <PageHeader title="Edit recipe" leading={<DoneButton onClick={goBack} />} />
      {saveFailed && (
        <p role="alert" className="text-danger">
          Couldn't save your changes. Copy anything you need, then reload to try again.
        </p>
      )}
      <Field>
        <FieldLabel>Title</FieldLabel>
        <Input
          value={draft.title}
          placeholder="e.g. Weeknight tomato pasta"
          onChange={(event) => change("title", event.currentTarget.value)}
        />
      </Field>
      <Field>
        <FieldLabel>Description</FieldLabel>
        <Textarea
          rows={rowsFor(draft.description)}
          value={draft.description}
          onChange={(event) => change("description", event.currentTarget.value)}
        />
      </Field>
      <PhotoField recipe={recipe} />
      <TagsField text={draft.tags} onChange={(text) => change("tags", text)} />
      <Field>
        <FieldLabel>Ingredients</FieldLabel>
        <FieldDescription>One per line, written however you like.</FieldDescription>
        <Textarea
          rows={rowsFor(draft.ingredients)}
          value={draft.ingredients}
          onChange={(event) => change("ingredients", event.currentTarget.value)}
        />
      </Field>
      <Field>
        <FieldLabel>Steps</FieldLabel>
        <FieldDescription>One step per line. They're numbered for you.</FieldDescription>
        <Textarea
          rows={rowsFor(draft.steps)}
          value={draft.steps}
          onChange={(event) => change("steps", event.currentTarget.value)}
        />
      </Field>
    </Page>
  );
}

/**
 * Tags typed comma-separated, with the tags other recipes use offered below as
 * buttons: tapping one finishes the tag being typed, so spellings stay
 * consistent without a list of tags to manage.
 */
function TagsField({ text, onChange }: { text: string; onChange: (text: string) => void }) {
  const recipes = useRecipes();
  const suggestions = tagSuggestions(tagsInUse(recipes ?? []), text);
  return (
    <Field>
      <FieldLabel>Tags</FieldLabel>
      <FieldDescription>Separated by commas, such as a cuisine, a diet or a meal.</FieldDescription>
      <Input
        value={text}
        placeholder="e.g. Italian, vegetarian, dinner"
        onChange={(event) => onChange(event.currentTarget.value)}
      />
      {suggestions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {suggestions.map((tag) => (
            <Button
              key={tag}
              intent="secondary"
              size="sm"
              onClick={() => onChange(completeTag(text, tag))}
            >
              {tag}
            </Button>
          ))}
        </div>
      )}
    </Field>
  );
}

/** Room for every line and one more, so a list grows as it's typed; long lines still wrap and scroll. */
const rowsFor = (text: string): number => Math.max(4, text.split("\n").length + 1);
