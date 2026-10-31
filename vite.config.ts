import { defineConfig } from "vite-plus";

export default defineConfig({
  staged: {
    "*": "vp check --fix",
  },
  fmt: {
    ignorePatterns: [
      ".agents/**",
      "apps/*/src/routeTree.gen.ts",
      "apps/*/worker-configuration.d.ts",
      "packages/starling-server/worker-configuration.d.ts",
    ],
  },
  lint: {
    plugins: ["react", "typescript", "oxc", "import"],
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
      // Local imports carry no file extension; stylesheets keep theirs, since Vite tells them from modules by it
      "import/extensions": [
        "error",
        "never",
        { ignorePackages: true, checkTypeImports: true, pattern: { css: "always" } },
      ],
      // Types are imported on their own line: `import type { … }`, never `{ type … }`
      "typescript/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "separate-type-imports" },
      ],
      "import/consistent-type-specifier-style": ["error", "prefer-top-level"],
    },
    overrides: [
      {
        // Route files hold route definitions beside the components they mount
        files: ["apps/*/src/routes/**"],
        rules: {
          "react/only-export-components": "off",
        },
      },
      {
        // A library, so fast refresh doesn't apply; its hooks take caller-supplied deps (useQuery)
        // or key on a stable ID rather than a fresh object (useFileStatus) on purpose
        files: ["packages/starling-react/src/**"],
        rules: {
          "react/only-export-components": "off",
          "react-hooks/exhaustive-deps": "off",
        },
      },
      {
        // The notebook's data and rules, kept apart from any page so code outside the browser can share them
        files: ["packages/notebook-core/**"],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                {
                  group: [
                    "react",
                    "react-dom",
                    "@studio/app",
                    "@studio/app/*",
                    "@studio/ui",
                    "@byearlybird/starling-react",
                  ],
                  message: "notebook-core runs outside the browser; keep UI in apps/notebook",
                },
              ],
            },
          ],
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
