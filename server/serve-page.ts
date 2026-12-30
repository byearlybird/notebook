/**
 * Scripts, styles and fonts load only from this origin, so an injected script could not load code
 * from elsewhere, and the page connects only to its own /api/ and to Starling. Not to Starling
 * through /api/: its sign-in limits count by IP address, and there every user would come from this
 * server's. 'wasm-unsafe-eval' lets it compile StarlingDB.
 */
const contentSecurityPolicy = (starlingURL: string) =>
  [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "worker-src 'self'",
    `connect-src 'self' ${starlingURL}`,
    "style-src 'self' 'unsafe-inline'",
    "frame-ancestors 'none'",
  ].join("; ");

const COMPRESSIBLE = /\.(js|css|html|wasm|webmanifest)$/;

type PageFile = {
  content: Uint8Array<ArrayBuffer>;
  /** Null for images and fonts, which are compressed already. */
  gzipped: Uint8Array<ArrayBuffer> | null;
  type: string;
  etag: string;
};

/**
 * Reads the build in `directory` into memory, and answers requests for it. A path that names no
 * file gets the page, which shows the route, unless it looks like a file: a device updating while a
 * deploy lands would otherwise keep the page's HTML in place of a script.
 */
export async function loadPage(
  directory: string,
  starlingURL: string,
): Promise<(request: Request) => Response> {
  const policy = contentSecurityPolicy(starlingURL);
  const files = new Map<string, PageFile>();
  for await (const path of new Bun.Glob("**/*").scan(directory)) {
    const file = Bun.file(`${directory}/${path}`);
    const content = await file.bytes();
    files.set(`/${path}`, {
      content,
      gzipped: COMPRESSIBLE.test(path) ? Bun.gzipSync(content) : null,
      type: file.type,
      // Weak, as the gzipped file shares it
      etag: `W/"${Bun.hash(content).toString(36)}"`,
    });
  }
  const page = files.get("/index.html");
  if (page === undefined) throw new Error(`${directory} has no index.html. Run the build first.`);

  return (request) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
    }
    const { pathname } = new URL(request.url);
    const namesFile = pathname.slice(pathname.lastIndexOf("/")).includes(".");
    const file = files.get(pathname) ?? (namesFile ? undefined : page);
    if (file === undefined) return new Response("Not found", { status: 404 });
    return answerWith(file, request, cacheControl(pathname), policy);
  };
}

/** The names of the files in /assets/ hold a hash, so they never change. Any other may, `sw.js` too. */
function cacheControl(pathname: string): string {
  return pathname.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache";
}

function answerWith(file: PageFile, request: Request, caching: string, policy: string): Response {
  const headers = new Headers({
    "content-type": file.type,
    "cache-control": caching,
    etag: file.etag,
    vary: "accept-encoding",
    "content-security-policy": policy,
    "x-content-type-options": "nosniff",
    "referrer-policy": "same-origin",
  });
  if (request.headers.get("if-none-match") === file.etag) {
    return new Response(null, { status: 304, headers });
  }
  const acceptsGzip = request.headers.get("accept-encoding")?.includes("gzip") ?? false;
  if (file.gzipped === null || !acceptsGzip) return new Response(file.content, { headers });
  headers.set("content-encoding", "gzip");
  return new Response(file.gzipped, { headers });
}
