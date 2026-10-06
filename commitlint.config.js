/** @type {import("@commitlint/types").UserConfig} */
export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    // config-conventional defaults to 100; keep subjects scannable in `git log --oneline`.
    "header-max-length": [2, "always", 72],
  },
};
