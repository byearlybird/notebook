import { ImageIcon } from "@phosphor-icons/react";
import { Button } from "@studio/ui";
import { useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { RecipePhoto } from "./recipe-photo";
import { useMealsSpace } from "./recipe-queries";
import { shrinkPhoto } from "./shrink-photo";
import type { Recipe } from "./recipe";

type Attach = "idle" | "busy" | "failed";

/**
 * The edit screen's photo: add, replace or remove. Each saves at once rather
 * than with the text's debounce, since it's one deliberate act. A replaced or
 * removed photo is left to Starling, which drops files no record names.
 */
export function PhotoField({ recipe }: { recipe: Recipe }) {
  const space = useMealsSpace();
  const inputRef = useRef<HTMLInputElement>(null);
  const [attach, setAttach] = useState<Attach>("idle");

  async function attachPhoto(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const image = input.files?.[0];
    // Cleared so picking the same image again still fires a change
    input.value = "";
    if (!image) return;
    setAttach("busy");
    try {
      const photo = await space.files.put(await shrinkPhoto(image), { type: "image/jpeg" });
      await space.update("recipes", recipe.id, { photo });
      setAttach("idle");
    } catch (error) {
      console.error("Could not attach the photo", error);
      setAttach("failed");
    }
  }

  function removePhoto() {
    space.update("recipes", recipe.id, { photo: null }).catch((error: unknown) => {
      console.error("Could not remove the photo", error);
      setAttach("failed");
    });
  }

  const busy = attach === "busy";
  const chooseLabel = recipe.photo ? "Replace photo" : "Add photo";

  return (
    <section aria-label="Photo" className="flex flex-col gap-3">
      <span className="font-display text-label font-medium">Photo</span>
      {recipe.photo && (
        <div className="aspect-16/10 overflow-hidden rounded-content bg-surface-hover">
          <RecipePhoto photo={recipe.photo} />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          intent="secondary"
          size="sm"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          <ImageIcon />
          {busy ? "Adding photo…" : chooseLabel}
        </Button>
        {recipe.photo && (
          <Button intent="ghost-danger" size="sm" disabled={busy} onClick={removePhoto}>
            Remove photo
          </Button>
        )}
      </div>
      {attach === "failed" && (
        <p role="alert" className="text-caption text-danger">
          Couldn't save that photo. Try another image.
        </p>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label={chooseLabel}
        onChange={(event) => void attachPhoto(event)}
      />
    </section>
  );
}
