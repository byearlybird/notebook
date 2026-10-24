// Benchmarks local database operations in headless Chromium with real
// IndexedDB: the working tree, Dexie and Dexie with the Dexie Cloud add-on, plus any --baseline refs to compare
// against earlier commits, which must have the same module layout and API as the working tree
// (packages/starling-client/src/db, so commits from before the flatten in 72779ed cannot be baselines).
//
//   pnpm bench [--seed 5000] [--single 500] [--rounds 3]
//     [--baseline ref:label,...] [--headed]
//
// Needs a Playwright Chromium: `pnpm exec playwright-core install chromium` once, or
// set CHROMIUM_PATH to an existing Chrome/Chromium binary.
import { execFileSync } from "node:child_process";
import { rmSync, mkdirSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { chromium } from "playwright-core";
import { createServer } from "vite";

/** Runs a command and returns its output, throwing if it fails. */
const run = (command: string, ...args: string[]) =>
  execFileSync(command, args, { encoding: "utf8" });

const { values: args } = parseArgs({
  options: {
    seed: { type: "string", default: "5000" },
    single: { type: "string", default: "500" },
    rounds: { type: "string", default: "3" },
    baseline: { type: "string", default: "" },
    headed: { type: "boolean", default: false },
  },
});

const root = new URL("..", import.meta.url).pathname;
const repo = run("git", "-C", root, "rev-parse", "--show-toplevel").trim();
const baselines = await Promise.all(
  args.baseline
    .split(",")
    .filter(Boolean)
    .map(async (spec, index) => {
      const [ref = spec, label = ref] = spec.split(":");
      const commit = run("git", "-C", root, "rev-parse", "--short", ref).trim();
      return { ref, label, commit, dir: `bench/.baselines/${index}-${commit}` };
    }),
);
rmSync(`${root}bench/.baselines`, { recursive: true, force: true });
for (const { ref, dir } of baselines) {
  mkdirSync(`${root}${dir}`, { recursive: true });
  run(
    "git",
    "-C",
    repo,
    "archive",
    "--format=tar",
    "-o",
    `${root}${dir}.tar`,
    ref,
    "packages/starling-client/src/db",
  );
  run("tar", "-x", "-f", `${root}${dir}.tar`, "-C", `${root}${dir}`, "--strip-components=4");
  rmSync(`${root}${dir}.tar`);
}
writeFileSync(
  `${root}bench/.subjects.ts`,
  [
    ...baselines.flatMap(({ dir }, i) => [
      `import * as database${i} from "../${dir}/database";`,
      `import { createIndexedDBStorage as storage${i} } from "../${dir}/storage-indexeddb";`,
    ]),
    `export const baselines = [`,
    ...baselines.map(
      ({ label }, i) =>
        `  { label: ${JSON.stringify(label)}, database: database${i}, storage: storage${i} },`,
    ),
    `];`,
    ``,
  ].join("\n"),
);
const currentCommit = run("git", "-C", root, "rev-parse", "--short", "HEAD").trim();
const dirty = run("git", "-C", root, "status", "--porcelain", "--", "src/db").trim()
  ? "+dirty"
  : "";

// Vite serves the page and compiles bench.client.ts and the subjects it imports.
const server = await createServer({
  root: `${root}bench`,
  configFile: false,
  logLevel: "warn",
  server: { host: "127.0.0.1", port: 0 },
});
await server.listen();
const browser = await chromium.launch({
  headless: !args.headed,
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const tab = await browser.newPage();
  tab.on("console", (message) => console.log(`[browser] ${message.text()}`));
  tab.on("pageerror", (error) => console.error(`[browser] ${error}`));
  await tab.goto(
    `${server.resolvedUrls!.local[0]}bench.html?seed=${args.seed}&single=${args.single}&rounds=${args.rounds}`,
  );
  await tab.waitForFunction(() => (window as { __bench?: unknown }).__bench, null, {
    timeout: 0,
    polling: 250,
  });
  const bench = (await tab.evaluate(() => (window as unknown as { __bench: unknown }).__bench)) as {
    error?: string;
    params: Record<string, number>;
    samples: Record<string, Record<string, number[]>>;
  };
  if (bench.error) throw new Error(bench.error);

  const names = [
    ...baselines.map(({ label }) => label),
    "current",
    "current-indexed",
    "dexie",
    "dexie-cloud",
  ];
  const ops = Object.keys(bench.samples[names[0]!]!);
  const fmt = (ms: number) => (ms >= 100 ? ms.toFixed(0) : ms.toFixed(1));
  const compared = names.filter((name) => name !== "current");
  const median = (values: number[]) =>
    values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!;
  // The fastest round is least affected by interference from the rest of the machine.
  const table = (title: string, stat: (values: number[]) => number) => [
    `## ${title}`,
    ``,
    `| Operation | ${names.join(" | ")} | ${compared.map((name) => `current ÷ ${name}`).join(" | ")} |`,
    `| --- | ${names.map(() => "---:").join(" | ")} | ${compared.map(() => "---:").join(" | ")} |`,
    ...ops.map((op) => {
      const ms = (name: string) => stat(bench.samples[name]![op]!);
      return `| ${op} | ${names.map((name) => fmt(ms(name))).join(" | ")} | ${compared.map((name) => `${(ms("current") / ms(name)).toFixed(2)}×`).join(" | ")} |`;
    }),
    ``,
  ];
  const lines = [
    `# Benchmark`,
    ``,
    `Chromium ${browser.version()}, real IndexedDB. ${bench.params.ROUNDS} rounds, milliseconds (lower is better).`,
    `${baselines.map(({ label, ref, commit }) => `${label} = \`${ref}\` @ ${commit}; `).join("")}Current @ ${currentCommit}${dirty}; ${new Date().toISOString()}.`,
    ``,
    ...table("Median", median),
    ...table("Fastest round", (values) => Math.min(...values)),
  ];
  const report = lines.join("\n");
  console.log(`\n${report}`);
  writeFileSync(`${root}bench/results.md`, report);
} finally {
  await browser.close();
  await server.close();
}
