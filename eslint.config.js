// Flat ESLint config (ESLint v10+) — ported from SellfileCreator, trimmed to
// what this project actually has: a Tauri front-end (src/), the build-gate
// scripts (scripts/), and the mocked-Tauri Playwright suite (tests/).
//
// Division of labour with the bespoke gates: `tsc` owns types, and
// check-ssot / check-ui-tokens / check-manifests own the game-constant and
// design-token rules (a linter cannot see those). ESLint's job here is the
// React-specific correctness `tsc` can't reach — stale hook deps, effects that
// should not exist, misused refs — plus dead exports.
import js from "@eslint/js";
import tsParser from "@typescript-eslint/parser";
import tsPlugin from "@typescript-eslint/eslint-plugin";
import eslintReact from "@eslint-react/eslint-plugin";
import reactHooksPlugin from "eslint-plugin-react-hooks";
import reactYouMightNotNeedAnEffectPlugin from "eslint-plugin-react-you-might-not-need-an-effect";
import importPlugin from "eslint-plugin-import-x";
import globals from "globals";

export default [
  // Generated output, vendored code, and the nested SellfileCreator and
  // plaCast checkouts (their own repos, with their own checks — linting it from here would
  // double-report and use the wrong ruleset).
  {
    ignores: [
      "dist/**",
      "node_modules/**",
      "target/**",
      // Built installers (gitignored, but flat config does not read .gitignore).
      "releases/**",
      "vendor/**",
      "SellfileCreator/**",
      "plaCast/**",
      "hero-icons/**",
      // Playwright artifacts: traces/reports embed minified vendor bundles.
      // Gitignored, but flat config does not read .gitignore.
      "test-results/**",
      "playwright-report/**",
      "blob-report/**",
      // Agent worktrees: whole checkouts of their own (vite ignores them too).
      ".claude/**",
    ],
  },

  // Base JS recommended
  js.configs.recommended,

  // App source, tests, and build scripts
  {
    files: [
      "src/**/*.{ts,tsx,js,jsx}",
      "tests/**/*.{ts,tsx,js,jsx}",
      "examples/**/*.{ts,tsx}",
      "scripts/**/*.{ts,js,mjs,cjs}",
      // Standalone visual harnesses (their own vite entry points + a
      // screenshot driver) — real code, linted like the rest.
      "dev/**/*.{ts,tsx,js,mjs}",
      "vite.config.ts",
      "playwright.config.ts",
    ],
    languageOptions: {
      parser: tsParser,
      ecmaVersion: 2022,
      sourceType: "module",
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: {
      "@typescript-eslint": tsPlugin,
      // ESLint React (replaces eslint-plugin-react) — register all sub-plugins.
      ...eslintReact.configs["recommended-typescript"].plugins,
      "react-hooks": reactHooksPlugin,
      "react-you-might-not-need-an-effect": reactYouMightNotNeedAnEffectPlugin,
      import: importPlugin,
    },
    // No `import/resolver` setting: eslint-plugin-import-x v4 resolves
    // TypeScript natively (it bundles unrs-resolver), so the separate
    // eslint-import-resolver-typescript package is redundant — and it drags in
    // a peer dependency on the OLD eslint-plugin-import, which breaks `npm ci`.
    rules: {
      // Defer unused-var checks to the TS-aware rule; allow underscore-prefixed.
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/no-explicit-any": "error",
      // The codebase swallows errors deliberately in several UI spots.
      "no-empty": ["error", { allowEmptyCatch: true }],

      // ── ESLint React recommended-typescript + disable RSC (client-only app) ──
      ...eslintReact.configs["recommended-typescript"].rules,
      ...eslintReact.configs["disable-rsc"].rules,

      // ── React Hooks v7 full recommended (includes React Compiler rules) ──
      ...reactHooksPlugin.configs["recommended-latest"].rules,

      // Both plugins ship these checks; react-hooks (the React team's own,
      // compiler-backed) is the one we keep, so the @eslint-react twins are
      // off — otherwise every such defect is reported twice at two severities.
      "@eslint-react/set-state-in-effect": "off",
      "@eslint-react/exhaustive-deps": "off",
      "@eslint-react/purity": "off",

      // An index key is a bug when a list REORDERS or has items inserted, so
      // React reuses the wrong element's state. This app's index-keyed lists
      // are the other kind, where the position IS the identity: stat axes and
      // grid slots (axis 3 is SPD, slot 5 is the weapon), tooltip bullets and
      // gesture legends built from a literal array, append-only run logs, and
      // MenuItems whose `value` is the index itself. Keying those by a
      // synthesized id would add noise and prevent nothing. Lists with a real
      // identity use it — see the effect chips and skill rows in BattlePage.
      "@eslint-react/no-array-index-key": "off",

      // ── "You Might Not Need an Effect" ──
      // The genuinely mechanical ones stay on: state derived from other state,
      // state reset from a prop, one setState chained off another.
      ...reactYouMightNotNeedAnEffectPlugin.configs.recommended.rules,
      "react-you-might-not-need-an-effect/no-initialize-state": "warn",

      // `no-event-handler` is off. It fires wherever an effect reacts to a
      // value rather than to a click, and advises "call it in the handler
      // instead" — but this app's cases have NO handler to move into: the
      // trigger is the GAME switching accounts, or a champion selection that
      // must resynchronize a module-level cache, the Rust store and
      // localStorage together. Those are effects synchronizing with an
      // external system, which is what effects are for. Each site says so at
      // the call site; 14 identical suppressions would say it worse.
      "react-you-might-not-need-an-effect/no-event-handler": "off",

      // `no-external-store-subscription` (new in 1.3) is off. Every site it
      // finds is a poll of the bridge (`setInterval` around an async api call)
      // or a `ResizeObserver` measure. `useSyncExternalStore` needs a
      // SYNCHRONOUS snapshot; a backend answer that arrives as a promise has
      // none, and a measure that writes a count from the DOM is layout, not a
      // store. 13 suppressions saying that would say it worse.
      "react-you-might-not-need-an-effect/no-external-store-subscription": "off",
    },
  },

  // A caught error reaches the user through `uiMsgFromError` (appMessages),
  // never `String(e)`: a command that rejects with a translatable message
  // sends json, and `String` prints it raw. A console-only line says why.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/appMessages.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.name='String'][arguments.0.name=/^(e|err)$/]",
          message:
            "Show a caught error with uiMsgFromError(t, e) — String(e) prints a backend message as raw json.",
        },
      ],
    },
  },

  // TYPE-AWARE rules, app source only (it costs ~20 s of lint: the program
  // `tsc` builds). An object turned into text prints "[object Object]": a
  // React node (`nameMarks`, a filter chip) in a template literal, a `+`,
  // `String()` or a `.join()` showed exactly that on screen, and `tsc`
  // allows all four. Pass the marked STRING and draw it where it renders.
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      "@typescript-eslint/no-base-to-string": "error",
      "@typescript-eslint/restrict-template-expressions": "error",
      // A promise nobody awaits loses its error; one handed where a
      // callback's answer is read (an `onClick`, a `forEach`) is never awaited.
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": [
        "error",
        // A handler that returns a promise is how React event props are
        // written here; what is checked is a promise used as a CONDITION.
        { checksVoidReturn: { attributes: false } },
      ],
      "@typescript-eslint/await-thenable": "error",
      "@typescript-eslint/only-throw-error": "error",
      "@typescript-eslint/prefer-promise-reject-errors": "error",
      // A new member of a union must be handled wherever it is switched on;
      // a `default` says the rest is handled on purpose.
      "@typescript-eslint/switch-exhaustiveness-check": [
        "error",
        { considerDefaultExhaustiveForUnions: true },
      ],
      "@typescript-eslint/no-unsafe-enum-comparison": "error",
      "@typescript-eslint/no-deprecated": "error",
      // A bare `sort()` orders numbers as text: 10 before 9.
      "@typescript-eslint/require-array-sort-compare": ["error", { ignoreStringArrays: true }],
      "@typescript-eslint/no-redundant-type-constituents": "error",
      "@typescript-eslint/no-meaningless-void-operator": "error",
      "@typescript-eslint/unbound-method": "error",
      "@typescript-eslint/prefer-string-starts-ends-with": "error",
      // NOT `no-unnecessary-boolean-literal-compare`: a stored document's
      // field is typed `boolean` yet missing in an older shape, so
      // `x !== false` (missing reads as on) is not `x`, and its autofix
      // silently flips that.
      "@typescript-eslint/no-unnecessary-type-arguments": "error",
      "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "inline-type-imports" }],
    },
  },

  // Plain-JavaScript correctness, everywhere ESLint looks.
  {
    rules: {
      // `== null` is the one loose comparison worth keeping: null or undefined.
      eqeqeq: ["error", "smart"],
      "prefer-const": "error",
      "no-var": "error",
      "no-self-compare": "error",
      // NOT `no-unmodified-loop-condition`: it cannot see a flag a callback
      // or an `await` changes, which is every loop of that shape here.
      "no-promise-executor-return": "error",
      "array-callback-return": "error",
      "no-template-curly-in-string": "error",
      "no-unreachable-loop": "error",
      "no-useless-concat": "error",
      "no-useless-return": "error",
      "default-case-last": "error",
      radix: "error",
    },
  },

  // A bin is `BinIcon` (components.tsx), which carries the class that
  // paints it red; a raw MUI delete icon would render grey.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/components.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: ["DeleteOutlineRounded", "DeleteSweepRounded"].map((n) => ({
            name: `@mui/icons-material/${n}`,
            message: "Use BinIcon from components.tsx — it is what makes a bin red.",
          })),
        },
      ],
    },
  },

  // Dead-export detection for app code only. Scripts are CLI entry points and
  // tests are collected by the runner — neither is imported from the graph.
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      // FileEnumerator was removed in ESLint 10; import-x will implement an
      // alternative. The suppress flag silences the interim deprecation notice.
      "import/no-unused-modules": [
        "error",
        {
          unusedExports: true,
          missingExports: false,
          ignoreExports: [
            "src/main.tsx", // bundler entry
            "src/vite-env.d.ts", // ambient types
          ],
          suppressMissingFileEnumeratorAPIWarning: true,
        },
      ],
    },
  },

  {
    files: ["tests/**/*.{ts,tsx,js,jsx}"],
    rules: {
      "import/no-unused-modules": "off",
      // Playwright's `use()` fixture callback is not a React hook.
      "react-hooks/rules-of-hooks": "off",
      "react-hooks/exhaustive-deps": "off",
      "@eslint-react/rules-of-hooks": "off",

      // ── Timeout discipline (SFC's rule, adopted before the debt exists) ──
      // A longer timeout never makes a correct test pass faster and never fixes
      // a broken one — it only makes failures slower. Budgets are named tokens
      // in tests/playwright/timeouts.ts so they are reviewable in one place.
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.object.name='test'][callee.property.name='setTimeout'] > Literal",
          message:
            "Do not pass a raw number to test.setTimeout(). Use a named PLAYWRIGHT_TIMEOUTS.* token (add one to tests/playwright/timeouts.ts if none fits). Bumping a numeric ceiling hides wrong waits — diagnose the slowness instead.",
        },
      ],
    },
  },

  // TypeScript-specific tweaks
  {
    files: ["**/*.ts", "**/*.tsx"],
    rules: {
      // TS already resolves symbols; this rule false-positives on JSX/TS types.
      "no-undef": "off",
    },
  },
];
