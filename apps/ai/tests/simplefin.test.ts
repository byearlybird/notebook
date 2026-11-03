import { expect, test } from "vite-plus/test";
import {
  isAccountSet,
  parseAccessURL,
  parseAccountsRequest,
  parseClaimRequest,
} from "../src/simplefin";

test("a setup token is the claim URL in Base64", () => {
  // The protocol page's demo token (https://www.simplefin.org/protocol.html)
  const claim = parseClaimRequest({
    token: "aHR0cHM6Ly9icmlkZ2Uuc2ltcGxlZmluLm9yZy9zaW1wbGVmaW4vY2xhaW0vZGVtbw==",
  });
  expect(claim.ok && claim.value.href).toBe("https://bridge.simplefin.org/simplefin/claim/demo");
});

test("a token that points anywhere but Bridge is refused, so the route is no proxy", () => {
  for (const url of [
    "https://example.com/simplefin/claim/demo",
    "http://bridge.simplefin.org/simplefin/claim/demo",
    "https://bridge.simplefin.org:8443/simplefin/claim/demo",
    "https://bridge.simplefin.org.example.com/claim",
    "https://user:pass@bridge.simplefin.org/simplefin/claim/demo",
  ]) {
    expect(parseClaimRequest({ token: btoa(url) }).ok).toBe(false);
  }
  expect(parseClaimRequest({ token: "not base64!" }).ok).toBe(false);
  expect(parseClaimRequest({}).ok).toBe(false);
});

test("an access URL must carry credentials", () => {
  expect(parseAccessURL("https://user:pass@beta-bridge.simplefin.org/simplefin").ok).toBe(true);
  expect(parseAccessURL("https://beta-bridge.simplefin.org/simplefin").ok).toBe(false);
  expect(parseAccessURL("https://user:pass@example.com/simplefin").ok).toBe(false);
});

test("an accounts request moves the credentials into the Authorization header", () => {
  const request = parseAccountsRequest({
    accessUrl: "https://demo:secret@bridge.simplefin.org/simplefin",
    startDate: 1_790_000_000,
  });
  expect(request.ok).toBe(true);
  if (!request.ok) return;
  expect(request.value.url.href).toBe(
    "https://bridge.simplefin.org/simplefin/accounts?version=2&start-date=1790000000",
  );
  expect(request.value.authorization).toBe(`Basic ${btoa("demo:secret")}`);
});

test("an accounts request needs a start date in whole seconds", () => {
  const accessUrl = "https://demo:secret@bridge.simplefin.org/simplefin";
  expect(parseAccountsRequest({ accessUrl }).ok).toBe(false);
  expect(parseAccountsRequest({ accessUrl, startDate: 1.5 }).ok).toBe(false);
  expect(parseAccountsRequest({ accessUrl, startDate: -1 }).ok).toBe(false);
});

test("only an account set goes back", () => {
  expect(isAccountSet('{"errlist":[],"connections":[],"accounts":[]}')).toBe(true);
  expect(isAccountSet("<html>Sign in</html>")).toBe(false);
  expect(isAccountSet('{"accounts":{}}')).toBe(false);
});
