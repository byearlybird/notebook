/** `build.ts` and `dev.ts` bundle these apart from the page, which loads each from `/workers/<name>.js`. */
export const WORKER_ENTRYPOINTS = [
  `${import.meta.dir}/src/db.worker.ts`,
  `${import.meta.dir}/src/libs/calendar/calendar-worker.ts`,
];
