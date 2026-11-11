/**
 * Where every Starling route lives on the app's origin: sign-in, keys, sync
 * and `me`, all below one prefix, which the server serves and the client
 * calls. A Worker serving the app's own assets needs no routing rule for it,
 * since browsers fetch these paths rather than navigate to them.
 */
export const RELAY_PATH = "/relay/";
