// ESLint (flat config) สำหรับทั้งโปรเจกต์: Cloud Functions (TS), PWA (Vue), ชุดทดสอบ, seed และสคริปต์
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import pluginVue from "eslint-plugin-vue";
import globals from "globals";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/dev-dist/**",
      "functions/lib/**",
      "web/public/**",
      "**/*.d.ts",
      ".firebase/**",
    ],
  },
  js.configs.recommended,

  // Cloud Functions (TypeScript)
  {
    files: ["functions/**/*.ts"],
    extends: [...tseslint.configs.recommended],
    languageOptions: { globals: globals.node },
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      "@typescript-eslint/no-explicit-any": "error",
    },
  },

  // PWA (Vue 3 + JS)
  ...pluginVue.configs["flat/recommended"].map((c) => ({ ...c, files: ["web/src/**/*.{js,vue}"] })),
  {
    files: ["web/src/**/*.{js,vue}"],
    languageOptions: { globals: { ...globals.browser, __RELEASE__: "readonly" }, ecmaVersion: 2022, sourceType: "module" },
    rules: {
      "vue/multi-word-component-names": "off",
      "vue/max-attributes-per-line": "off",
      "vue/singleline-html-element-content-newline": "off",
      "vue/multiline-html-element-content-newline": "off",
      "vue/html-self-closing": "off",
      "vue/html-closing-bracket-newline": "off",
      "vue/html-indent": "off",
      "vue/attributes-order": "off",
      "vue/first-attribute-linebreak": "off",
      "vue/no-v-html": "error",
      "no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
  {
    files: ["web/src/sw.js"],
    languageOptions: { globals: { ...globals.serviceworker } },
  },

  // Node: ชุดทดสอบ seed สคริปต์ และไฟล์ตั้งค่า
  {
    files: ["tests/**/*.js", "seed/**/*.mjs", "scripts/**/*.mjs", "web/scripts/**/*.mjs", "web/vite.config.js", "eslint.config.js", "tests/vitest.config.js"],
    languageOptions: { globals: { ...globals.node }, ecmaVersion: 2023, sourceType: "module" },
  },
);
