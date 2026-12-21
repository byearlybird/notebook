import { defineConfig } from "vite-plus";
import type { OxlintOverride } from "vite-plus/lint";

// The notebook's libs (apps/notebook/src/libs) hold its queries and mutators, which the database's
// worker runs, and logic the page shares. So they import nothing of React or the page, and each
// imports only the libs listed here.
const NOTEBOOK_LIBS = {
  entries: [],
  habits: [],
  recaps: ["entries", "habits"],
  calendar: [],
} as const satisfies Record<string, readonly string[]>;

type LibName = keyof typeof NOTEBOOK_LIBS;

const PAGE_ONLY = {
  regex:
    "^(react|react-dom|nanostores|@nanostores/.+|@byearlybird/ui|@phosphor-icons/.+|@studio/app)(/.+)?$",
  message: "A lib imports nothing of React or the page.",
};

function libImports(outsideLib: string, otherLibs: readonly string[]): OxlintOverride["rules"] {
  const patterns = [
    PAGE_ONLY,
    { regex: outsideLib, message: "A lib imports nothing from the page." },
  ];
  if (otherLibs.length > 0) {
    patterns.push({
      regex: `^\\.\\./(${otherLibs.join("|")})/`,
      message:
        "This lib may not import that one. List it in NOTEBOOK_LIBS in vite.config.ts if it should.",
    });
  }
  return { "no-restricted-imports": ["error", { patterns }] };
}

function notebookLibOverrides(): OxlintOverride[] {
  const names = Object.keys(NOTEBOOK_LIBS) as LibName[];
  return [
    // collections.ts and actions.ts, which every lib shares, import no other file here.
    { files: ["apps/notebook/src/libs/*.ts"], rules: libImports("^\\.", []) },
    ...names.map((name) => {
      const allowed: readonly string[] = NOTEBOOK_LIBS[name];
      const forbidden = names.filter((other) => other !== name && !allowed.includes(other));
      return {
        files: [`apps/notebook/src/libs/${name}/**`],
        rules: libImports("^\\.\\./\\.\\./", forbidden),
      };
    }),
  ];
}

export default defineConfig({
  staged: {
    "*": "vp check --fix",
  },
  fmt: {
    ignorePatterns: [".agents/**", "apps/*/worker-configuration.d.ts"],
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
      // Stylesheets keep their extension, since Vite tells them from modules by it
      "import/extensions": [
        "error",
        "never",
        { ignorePackages: true, checkTypeImports: true, pattern: { css: "always" } },
      ],
      "typescript/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "separate-type-imports" },
      ],
      "import/consistent-type-specifier-style": ["error", "prefer-top-level"],
    },
    overrides: notebookLibOverrides(),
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
