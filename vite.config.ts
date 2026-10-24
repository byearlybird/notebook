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
      "packages/starling/packages/server/worker-configuration.d.ts",
      // Rewritten by `pnpm bench`
      "packages/starling/packages/client/bench/results.md",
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
      {
        // A library, so fast refresh doesn't apply; its hooks take caller-supplied deps (useQuery)
        // or key on a stable ID rather than a fresh object (useFileStatus) on purpose
        files: ["packages/starling/packages/react/src/**"],
        rules: {
          "react/only-export-components": "off",
          "react-hooks/exhaustive-deps": "off",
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
