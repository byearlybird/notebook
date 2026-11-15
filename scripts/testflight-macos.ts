// Builds the notebook for the Mac App Store and uploads it to TestFlight: `pnpm testflight-macos notebook`.
//
// Needs, in the keychain, the "Apple Distribution" certificate (signs the app) and the
// "3rd Party Mac Developer Installer" certificate (signs the .pkg). And in variables, which can sit
// in the root `.env` (gitignored) as absolute paths:
//   APPLE_API_KEY, APPLE_API_ISSUER, APPLE_API_KEY_PATH   the App Store Connect key, as in testflight.ts
//   APPLE_MACOS_PROVISIONING_PROFILE_PATH                  the app's Mac App Store .provisionprofile
//
// Unlike iOS, Tauri's macOS build doesn't provision automatically, so the profile is downloaded by
// hand and embedded. It stays out of the repo because it expires each year.
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const apps = ["notebook"];

const app = process.argv[2];
if (app === undefined || !apps.includes(app)) {
  throw new Error(`Usage: pnpm testflight-macos <${apps.join("|")}>`);
}

const apiKeyId = requireEnv("APPLE_API_KEY");
const apiIssuerId = requireEnv("APPLE_API_ISSUER");
const apiKeyPath = requireEnv("APPLE_API_KEY_PATH");
const provisioningProfilePath = requireEnv("APPLE_MACOS_PROVISIONING_PROFILE_PATH");

const appDir = join(import.meta.dirname, "..", "apps", app);
const tauriDir = join(appDir, "src-tauri");
const tauriConfig: { productName: string; bundle: { icon: string[] } } = JSON.parse(
  readFileSync(join(tauriDir, "tauri.conf.json"), "utf8"),
);
const productName: string = tauriConfig.productName;
const target = "universal-apple-darwin";
const bundleDir = join(tauriDir, "target", target, "release", "bundle");
const appPath = join(bundleDir, "macos", `${productName}.app`);
const pkgDir = join(bundleDir, "pkg");
const pkgPath = join(pkgDir, `${productName}.pkg`);

// The app's Icon Composer icon is compiled to Assets.car here and handed to Tauri, which copies a
// .car in its icon list instead of running actool itself. Tauri's own actool call fails with "Bad
// file descriptor" from actool's helper, ibtoold (seen with Xcode 27.0 and tauri-cli 2.12.4), while
// the same call with the same arguments and environment run directly succeeds. A helper left broken
// by an earlier Tauri build fails direct calls too, so any running one is stopped first. The
// arguments are Tauri's (tauri-bundler's src/bundle/macos/icon.rs), including the copy's name, since
// `--app-icon Icon` names the icon the app's Info.plist points at.
spawnSync("pkill", ["-x", "ibtoold"]);
const iconWorkDir = mkdtempSync(join(tmpdir(), "app-icon-"));
const assetsCarDir = join(tauriDir, "target", "app-store-icon");
mkdirSync(assetsCarDir, { recursive: true });
try {
  cpSync(join(tauriDir, "icons", "AppIcon.icon"), join(iconWorkDir, "Icon.icon"), {
    recursive: true,
  });
  execFileSync("xcrun", [
    "actool",
    join(iconWorkDir, "Icon.icon"),
    "--compile",
    assetsCarDir,
    "--output-format",
    "human-readable-text",
    "--output-partial-info-plist",
    join(iconWorkDir, "assetcatalog_generated_info.plist"),
    "--app-icon",
    "Icon",
    "--include-all-app-icons",
    "--accent-color",
    "AccentColor",
    "--enable-on-demand-resources",
    "NO",
    "--development-region",
    "en",
    "--target-device",
    "mac",
    "--minimum-deployment-target",
    "26.0",
    "--platform",
    "macosx",
  ]);
} finally {
  rmSync(iconWorkDir, { recursive: true });
}
const icons: string[] = [join(assetsCarDir, "Assets.car"), ...tauriConfig.bundle.icon];

const bundleVersion = buildNumberNow(new Date());
console.log(`Building ${app} ${bundleVersion} for the Mac App Store`);

// Tauri notarizes a macOS build whenever the App Store Connect key is in its environment, and App
// Store builds aren't notarized, so the key is kept from the build.
const buildEnv = { ...process.env };
delete buildEnv.APPLE_API_KEY;
delete buildEnv.APPLE_API_ISSUER;
delete buildEnv.APPLE_API_KEY_PATH;
execFileSync(
  "pnpm",
  [
    "exec",
    "tauri",
    "build",
    "--bundles",
    "app",
    "--target",
    target,
    "--config",
    join(tauriDir, "tauri.appstore.conf.json"),
    "--config",
    JSON.stringify({
      bundle: {
        icon: icons,
        macOS: {
          bundleVersion,
          files: { "embedded.provisionprofile": provisioningProfilePath },
        },
      },
    }),
  ],
  { cwd: appDir, stdio: "inherit", env: buildEnv },
);

console.log(`Packaging ${appPath}`);
mkdirSync(pkgDir, { recursive: true });
execFileSync(
  "xcrun",
  [
    "productbuild",
    "--sign",
    "3rd Party Mac Developer Installer",
    "--component",
    appPath,
    "/Applications",
    pkgPath,
  ],
  { stdio: "inherit" },
);

console.log(`Uploading ${pkgPath}`);
execFileSync(
  "xcrun",
  [
    "altool",
    "--upload-package",
    pkgPath,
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
    throw new Error(`${name} is not set; see the top of scripts/testflight-macos.ts`);
  }
  return value;
}

// UTC date and time as `YYYYMMDD.HHmm`, the same scheme as iOS uploads in testflight.ts
function buildNumberNow(now: Date): string {
  const iso = now.toISOString();
  return `${iso.slice(0, 10).replaceAll("-", "")}.${iso.slice(11, 16).replace(":", "")}`;
}
