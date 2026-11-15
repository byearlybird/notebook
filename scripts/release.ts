// Releases an app to TestFlight: `pnpm release <app> <version>`, such as `pnpm release plates 0.2.0`.
// Sets the version in the app's tauri.conf.json, commits it, tags the commit `<app>-v<version>` and
// pushes both, which starts .github/workflows/testflight.yml. The tag and the file always agree,
// and CI never writes to the repo.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const apps = ["notebook", "plates"];

const [app, version] = process.argv.slice(2);
if (app === undefined || !apps.includes(app) || version === undefined) {
  throw new Error(`Usage: pnpm release <${apps.join("|")}> <major.minor.patch>`);
}
// App Store Connect takes at most three numbers in CFBundleShortVersionString
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  throw new Error(`${version} isn't a version like 0.2.0`);
}

const repoDir = join(import.meta.dirname, "..");
const configPath = join(repoDir, "apps", app, "src-tauri", "tauri.conf.json");
const tag = `${app}-v${version}`;

// A release ships main as it is on this machine, so it must be main with nothing left uncommitted
const branch = git("rev-parse", "--abbrev-ref", "HEAD");
if (branch !== "main") {
  throw new Error(`Releases are made from main, and this is ${branch}`);
}
if (git("status", "--porcelain") !== "") {
  throw new Error("Commit or stash your changes first; the release tags HEAD");
}

const config = readFileSync(configPath, "utf8");
const configVersion = JSON.parse(config).version;
// The first release of an app may tag the version it already has
if (configVersion !== version) {
  // Only the version line changes, so the file keeps its formatting
  writeFileSync(
    configPath,
    config.replace(`"version": "${configVersion}"`, `"version": "${version}"`),
  );
  git("add", relative(repoDir, configPath));
  git("commit", "--message", `chore(${app}): release ${version}`);
}

git("tag", tag);
// Atomic, so the tag never reaches GitHub without the commit it points at
git("push", "--atomic", "origin", "main", tag);
console.log(`Pushed ${tag}; the TestFlight workflow builds and uploads it`);

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: repoDir, encoding: "utf8" }).trim();
}
