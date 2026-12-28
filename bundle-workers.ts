/**
 * Bun doesn't bundle a worker from the page's `new Worker(…)`, so they are built apart from it. The
 * page loads each from `/workers/<name>.js`. Without an `outdir`, the files stay in memory.
 */
export function bundleWorkers(options: {
  development: boolean;
  outdir?: string;
}): Promise<Bun.BuildOutput> {
  return Bun.build({
    entrypoints: [
      `${import.meta.dir}/src/db.worker.ts`,
      `${import.meta.dir}/src/libs/calendar/calendar-worker.ts`,
      // StarlingDB loads this from beside the worker that runs it
      Bun.fileURLToPath(import.meta.resolve("@byearlybird/starling-db/starlingdb_bg.wasm")),
    ],
    outdir: options.outdir,
    naming: "[name].[ext]",
    loader: { ".wasm": "copy" },
    development: options.development,
    minify: !options.development,
  });
}
