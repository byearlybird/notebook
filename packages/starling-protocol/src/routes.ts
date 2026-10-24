/**
 * Where every Starling route lives on the app's origin, with no base path:
 * sign-in, keys, sync, files and `me`, all below one prefix. A Worker serving
 * the app's own assets needs no routing rule for it, since browsers fetch
 * these paths rather than navigate to them.
 */
const RELAY_PATH = "/relay/";

/**
 * The prefix of every Starling route under `basePath`, such as `/sync/relay/`
 * for `/sync`: routes are always below `relay/`, and a base path only goes in
 * front. The server and the client must be given the same base path.
 */
export function relayPath(basePath = "/"): string {
  if (!basePath.startsWith("/"))
    throw new TypeError(`A basePath must start with "/", not ${JSON.stringify(basePath)}`);
  return `${basePath.replace(/\/+$/, "")}${RELAY_PATH}`;
}
