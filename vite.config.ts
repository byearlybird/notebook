import { defineConfig } from "vite-plus";

export default defineConfig({
  staged: {
    "*": "vp check --fix",
  },
  fmt: {
    ignorePatterns: [
      ".agents/**",
      "apps/meals/src/routeTree.gen.ts",
      "apps/meals/worker-configuration.d.ts",
      "apps/notebook/worker-configuration.d.ts",
      "apps/ai/worker-configuration.d.ts",
      "apps/workouts/src/routeTree.gen.ts",
    ],
  },
  lint: {
    plugins: ["react", "typescript", "oxc"],
    categories: {
      correctness: "error",
    },
    rules: {
      "react/rules-of-hooks": "error",
      // Errors rather than warnings, since `vp check` passes on warnings
      "react/only-export-components": [
        "error",
        {
          allowConstantExport: true,
        },
      ],
      "vite-plus/prefer-vite-plus-imports": "error",
    },
    overrides: [
      {
        // Route files hold route definitions beside the components they mount
        files: ["apps/meals/src/routes/**", "apps/workouts/src/routes/**"],
        rules: {
          "react/only-export-components": "off",
        },
      },
    ],
    options: {
      typeAware: true,
      typeCheck: true,
    },
    jsPlugins: [
      {
        name: "vite-plus",
        specifier: "vite-plus/oxlint-plugin",
      },
    ],
  },
});
