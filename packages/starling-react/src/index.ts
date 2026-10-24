// React bindings for a Starling app: the provider for an opened `Client`, and hooks that watch its session,
// its sync status, live reads and files. `@byearlybird/starling-client` itself has no React dependency.
export { ClientProvider, useClient, useSyncStatus, type UseClient } from "./client";
export { useQuery, type QueryState } from "./use-query";
export { useFileStatus } from "./use-file-status";
