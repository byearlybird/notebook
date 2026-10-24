import { createContext, useCallback, use, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import type { Space, Client, ClientActions, SyncStatus } from "@byearlybird/starling-client";

const ClientContext = createContext<Client | null>(null);

/**
 * Makes an opened `Client` available to `useClient` below it. The app opens
 * it with `openClient` and closes it; the provider never does, so StrictMode
 * and remounts keep the same session.
 */
export function ClientProvider({ client, children }: { client: Client; children?: ReactNode }) {
  return <ClientContext value={client}>{children}</ClientContext>;
}

export type UseClient<T extends Client> = {
  /** The account's data, to read with `useQuery` and write directly. */
  space: T["space"];
  /** Who the device works as, and whether it syncs; the component rerenders when it changes. */
  session: T["session"];
  actions: ClientActions;
  /** The encryption provider's actions, such as `passphraseEncryption`'s `unlock`. */
  encryption: T["encryption"];
};

/** The provider's `Client`, typed as `T`, such as `useClient<typeof client>()`; rerenders when its session changes. */
export function useClient<T extends Client = Client>(): UseClient<T> {
  const client = use(ClientContext) as T | null;
  if (!client) throw new Error("useClient needs a ClientProvider above it");
  const session = useSyncExternalStore(client.subscribe, () => client.session);
  return {
    space: client.space,
    session,
    actions: client.actions,
    encryption: client.encryption,
  };
}

/** What the space's sync is doing, such as `update-required`, kept current. */
export function useSyncStatus(space: Pick<Space, "status" | "onStatus">): SyncStatus {
  const subscribe = useCallback((onChange: () => void) => space.onStatus(onChange), [space]);
  return useSyncExternalStore(subscribe, () => space.status);
}
