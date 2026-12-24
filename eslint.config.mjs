import { hostImport, resolveHostDir } from "./scripts/resolve-host.mjs"

const hostDir = resolveHostDir()

const [
  { default: js },
  { default: tseslint },
  { default: reactHooks },
  { default: reactRefresh },
  { default: prettier },
  { default: globals },
] = await Promise.all([
  hostImport("@eslint/js", hostDir),
  hostImport("typescript-eslint", hostDir),
  hostImport("eslint-plugin-react-hooks", hostDir),
  hostImport("eslint-plugin-react-refresh", hostDir),
  hostImport("eslint-config-prettier", hostDir),
  hostImport("globals", hostDir),
])

export default tseslint.config(
  {
    ignores: ["dist", "node_modules", "*.config.js", "*.config.mjs", "*.config.ts"],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: { ...globals.browser },
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  {
    // Enter that confirms an IME composition must not fire actions (WebKit sends it
    // with isComposing=false, keyCode 229). Use isEnterKey() from @amby/plugin-api.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "BinaryExpression[operator=/^[!=]==?$/]:has(MemberExpression[property.name=/^(key|code)$/]):has(Literal[value='Enter'])",
          message:
            'Do not compare event.key/code with "Enter" directly: it fires during IME composition. Use isEnterKey(event) from "@amby/plugin-api".',
        },
        {
          selector:
            "BinaryExpression[operator=/^[!=]==?$/]:matches([left.type='Identifier'][left.name=/^(key|code)$/][right.value='Enter'], [right.type='Identifier'][right.name=/^(key|code)$/][left.value='Enter'])",
          message:
            'Do not compare key/code with "Enter" directly: it fires during IME composition. Use isEnterKey(event) from "@amby/plugin-api".',
        },
        {
          selector: "SwitchCase[test.value='Enter']",
          message:
            'Do not switch on "Enter" directly: it fires during IME composition. Test isEnterKey(event) from "@amby/plugin-api" before the switch.',
        },
      ],
    },
  },
  {
    // Plugin boundary: no @/... app-internal imports; only @amby/plugin-api
    // (and @amby/plugin-api/testing in tests), React, third-party packages, and local files.
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/*", "@/**"],
              message:
                "Plugin code may not import app internals (@/...). Import from @amby/plugin-api (or @amby/plugin-api/testing in tests).",
            },
          ],
        },
      ],
    },
  },
  prettier,
)
