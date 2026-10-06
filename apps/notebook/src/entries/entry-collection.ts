import { createCollection } from "@tanstack/db";
import { QueryClient } from "@tanstack/query-core";
import { queryCollectionOptions } from "@tanstack/query-db-collection";
import { liveQuery } from "dexie";
import { database } from "../db.ts";
import { createEntryRepository } from "./entry-repository.ts";
import { entrySchema } from "./entry-schema.ts";

const queryClient = new QueryClient();
const entryRepository = createEntryRepository(database);

/** The eager in-memory view of the entries stored in IndexedDB. */
export const entriesCollection = createCollection(
  queryCollectionOptions({
    id: "entries",
    syncMode: "eager",
    queryKey: ["entries"],
    queryClient,
    schema: entrySchema,
    getKey: (entry) => entry.id,
    queryFn: () => entryRepository.list(),
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,

    onInsert: async ({ transaction }) => {
      await entryRepository.insert(transaction.mutations.map((mutation) => mutation.modified));
    },
    onUpdate: async ({ transaction }) => {
      await entryRepository.update(
        transaction.mutations.map(({ key, changes }) => ({ key, changes })),
      );
    },
    onDelete: async ({ transaction }) => {
      await entryRepository.delete(transaction.mutations.map((mutation) => mutation.key));
    },
  }),
);

/** Feeds the view whenever the stored entries change, including from another tab. */
export function watchStoredEntries(): () => void {
  const subscription = liveQuery(() => entryRepository.list()).subscribe({
    next: (entries) => {
      queryClient.setQueryData(["entries"], entries);
    },
    error: (error: unknown) => {
      console.error("Stopped watching stored entries", error);
    },
  });
  return () => subscription.unsubscribe();
}
