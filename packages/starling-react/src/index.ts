// React bindings for a Starling app: the provider for an opened `Client`, and hooks that watch its session,
// its sync status and live reads. `@byearlybird/starling-client` itself has no React dependency.
export { ClientProvider, useClient, useSyncStatus } from "./client";
export { useQuery, type QueryState } from "./use-query";
