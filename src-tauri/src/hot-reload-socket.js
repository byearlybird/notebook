// Tauri serves the dev server's page at tauri://localhost, where Bun's hot reloading builds an
// address no WebSocket accepts and throws before the page starts. Send it to dev.ts instead.
window.WebSocket = class extends WebSocket {
  constructor(url, protocols) {
    const { pathname } = new URL(url, window.location.href);
    super(pathname.startsWith("/_bun/") ? `ws://localhost:1430${pathname}` : url, protocols);
  }
};
