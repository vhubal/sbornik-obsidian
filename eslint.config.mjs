import obsidianmd from "eslint-plugin-obsidianmd";

export default [
  ...obsidianmd.configs["recommended"],
  {
    files: ["main.js", "tests/*.js"],
    ignores: ["dist/**", "node_modules/**"],
    languageOptions: {
      globals: { module: "writable" },
    },
    rules: {
      // záměrně legacy imperativní settings API – podporujeme minAppVersion 1.16.0 < 1.13? ne, ale API je stabilní; deklarativní API je jen 1.13+
      "obsidianmd/settings-tab/prefer-setting-definitions": "off",
      "obsidianmd/settings-tab/prefer-update-over-display": "off",
      // catch proměnné a prázdné catch bloky jsou v pořádku (fallbacky)
      "@typescript-eslint/no-unused-vars": ["warn", { caughtErrors: "none" }],
      "no-empty": ["error", { allowEmptyCatch: true }],
    },
  },
];
