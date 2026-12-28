import { serve } from "@byearlybird/starling-client/worker/serve";
import { databases } from "./db";
import { setFieldKey } from "./libs/encryption";

/** Posted by the page (`client.ts`) before it opens an account's database. */
export type FieldKeyMessage = { type: "field-key"; key: string };

// Listens before StarlingDB does, which would take the message for one of its own.
self.addEventListener("message", (event: MessageEvent<FieldKeyMessage | { type: "" }>) => {
  if (event.data.type !== "field-key") return;
  event.stopImmediatePropagation();
  setFieldKey(event.data.key);
});

serve(databases);
