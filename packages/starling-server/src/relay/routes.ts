import type { RelayContext } from "../routes/context";
import type { Route } from "../routes/serve";
import { blobRoute } from "./files";
import { syncRoutes } from "./http";

// Its own module, so the blob routes can share `http.ts`'s space check without `http.ts` importing them back.

/** The relay's route for a path below `relay/`: a sync route, a blob route, or undefined for neither. */
export function relayRoute(name: string): Route<RelayContext> | undefined {
  return Object.hasOwn(syncRoutes, name) ? syncRoutes[name] : blobRoute(name);
}
