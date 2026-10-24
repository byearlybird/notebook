import { expect, test, vi } from "vite-plus/test";
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { memoryDeviceKeys } from "@byearlybird/starling-client/testing";
import {
  fakeAccounts,
  fakeKeys,
  openTestClient,
  unusedRelay,
} from "@byearlybird/starling-client/test-utils";
import { ClientProvider, useClient, useSyncStatus } from "./client";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/** A signed-out session whose account has no key yet. */
async function openTest() {
  const accounts = fakeAccounts(null);
  return (
    await openTestClient({
      accounts,
      keys: fakeKeys(accounts.who, {}),
      relay: unusedRelay,
      deviceKeys: memoryDeviceKeys(),
    })
  ).client;
}

async function render(view: React.ReactNode) {
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => root.render(view));
  return { container, unmount: () => act(async () => root.unmount()) };
}

async function waitFor(condition: () => boolean) {
  for (let attempt = 0; attempt < 50 && !condition(); attempt++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
  expect(condition()).toBe(true);
}

test("useClient follows the session as its actions change it, under StrictMode, and never closes it", async () => {
  const client = await openTest();
  function Session() {
    const { session, space } = useClient<typeof client>();
    const status = useSyncStatus(space);
    return (
      <p>
        {session.kind}
        {session.kind === "signed-in" ? `/${session.encryption.kind}` : ""}{" "}
        {"account" in session ? session.account?.email : ""} {status.kind}
      </p>
    );
  }
  const { container, unmount } = await render(
    <StrictMode>
      <ClientProvider client={client}>
        <Session />
      </ClientProvider>
    </StrictMode>,
  );
  try {
    await waitFor(() => container.textContent === "signed-out  stopped");
    await act(() => client.actions.verifyCode("ada@example.com", "123456"));
    await waitFor(
      () => container.textContent === "signed-in/needs-passphrase ada@example.com stopped",
    );
  } finally {
    await unmount();
  }
  // The space stays open after the provider unmounts.
  await client.space.insert("notes", { id: "n", body: "" });
  await client.close();
});

test("useClient needs a provider", async () => {
  function Orphan() {
    useClient();
    return null;
  }
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await expect(render(<Orphan />)).rejects.toThrow("needs a ClientProvider");
  } finally {
    error.mockRestore();
  }
});
