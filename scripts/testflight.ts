// Builds an iOS app for the App Store and uploads it to TestFlight: `pnpm testflight <app>`.
//
// Needs an App Store Connect API key (App Manager role) in three variables, the names Tauri reads
// to sign with automatic provisioning, so the same key signs here and in CI. Locally they can sit in
// the root `.env` (gitignored), which `pnpm testflight` loads; Node doesn't expand `~` or `$HOME`
// there, so the path is absolute:
//   APPLE_API_KEY       the key's ID
//   APPLE_API_ISSUER    the issuer ID
//   APPLE_API_KEY_PATH  path to the key's AuthKey_<id>.p8
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const apps = ["notebook", "plates"];

const app = process.argv[2];
if (app === undefined || !apps.includes(app)) {
  throw new Error(`Usage: pnpm testflight <${apps.join("|")}>`);
}

const apiKeyId = requireEnv("APPLE_API_KEY");
const apiIssuerId = requireEnv("APPLE_API_ISSUER");
const apiKeyPath = requireEnv("APPLE_API_KEY_PATH");

const appDir = join(import.meta.dirname, "..", "apps", app);
const appleDir = join(appDir, "src-tauri", "gen", "apple");
const ipaDir = join(appleDir, "build", "arm64");
const infoPlistPath = join(appleDir, `${app}_iOS`, "Info.plist");

// Swift packages in Tauri plugins only build with Xcode's own toolchain, so it goes ahead of any
// other `swift` on PATH (swiftly's can't target the iOS SDK).
const xcodeDeveloperDir = execFileSync("xcode-select", ["-p"], { encoding: "utf8" }).trim();
const xcodeToolchainBin = join(xcodeDeveloperDir, "Toolchains/XcodeDefault.xctoolchain/usr/bin");

const bundleVersion = buildNumberNow(new Date());
console.log(`Building ${app} ${bundleVersion} for App Store Connect`);

// The build number is set as `bundleVersion` rather than with `--build-number`, which appends it
// to the app version, and App Store Connect takes at most three numbers in CFBundleVersion.
// Tauri writes it into the committed Info.plist, which is put back afterwards so a release leaves
// no change to commit.
const committedInfoPlist = readFileSync(infoPlistPath, "utf8");
try {
  execFileSync(
    "pnpm",
    [
      "exec",
      "tauri",
      "ios",
      "build",
      "--export-method",
      "app-store-connect",
      "--config",
      JSON.stringify({ bundle: { iOS: { bundleVersion } } }),
    ],
    {
      cwd: appDir,
      stdio: "inherit",
      env: { ...process.env, PATH: `${xcodeToolchainBin}:${process.env.PATH}` },
    },
  );
} finally {
  writeFileSync(infoPlistPath, committedInfoPlist);
}

const ipaNames = readdirSync(ipaDir).filter((name) => name.endsWith(".ipa"));
const [ipaName] = ipaNames;
if (ipaName === undefined || ipaNames.length > 1) {
  throw new Error(`Expected one .ipa in ${ipaDir}, found ${ipaNames.length}`);
}
const ipaPath = join(ipaDir, ipaName);

console.log(`Uploading ${ipaPath}`);
execFileSync(
  "xcrun",
  [
    "altool",
    "--upload-package",
    ipaPath,
    "--api-key",
    apiKeyId,
    "--api-issuer",
    apiIssuerId,
    "--p8-file-path",
    apiKeyPath,
  ],
  { stdio: "inherit" },
);

function requireEnv(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") {
    throw new Error(`${name} is not set; see the top of scripts/testflight.ts`);
  }
  return value;
}

// UTC date and time as `YYYYMMDD.HHmm`: always higher than the last upload, without keeping a
// counter, whether the build runs here or in CI.
function buildNumberNow(now: Date): string {
  const iso = now.toISOString();
  return `${iso.slice(0, 10).replaceAll("-", "")}.${iso.slice(11, 16).replace(":", "")}`;
}
