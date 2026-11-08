import eslint from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/.next/**",
      "**/dist/**",
      "**/coverage/**",
      "packages/api-contract/src/generated.ts",
      "packages/api-contract/src/outfit-library-schema.ts",
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["apps/backend/**/*.ts", "apps/miniprogram/scripts/**/*.mjs", "scripts/**/*.mjs"],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    files: ["apps/web/**/*.{ts,tsx}"],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
      parserOptions: {
        ecmaFeatures: {
          jsx: true,
        },
      },
    },
  },
  {
    files: ["apps/miniprogram/src/**/*.ts"],
    languageOptions: {
      globals: {
        wx: "readonly",
        App: "readonly",
        Page: "readonly",
        Component: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
      },
    },
  },
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  {
    files: ["apps/miniprogram/src/jido/**/*.js"],
    languageOptions: {
      sourceType: "commonjs",
      globals: {
        wx: "readonly",
        Page: "readonly",
        Component: "readonly",
        getCurrentPages: "readonly",
        console: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
        setInterval: "readonly",
        clearInterval: "readonly",
      },
    },
    rules: {
      // The imported native subpackage keeps shared CommonJS module state.
      "@typescript-eslint/no-require-imports": "off",
    },
  },
);
