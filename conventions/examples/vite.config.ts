import { defineConfig } from "vite-plus"

export default defineConfig({
  fmt: { semi: false, printWidth: 100, trailingComma: "es5" },
  lint: {
    options: { typeAware: true },
    plugins: ["typescript", "import"],
    jsPlugins: ["./scripts/lint/plugin.js"],
    rules: {
      "import/no-cycle": "error",
      "typescript/consistent-type-assertions": ["error", { assertionStyle: "never" }],
      "typescript/no-non-null-assertion": "error",
      "typescript/switch-exhaustiveness-check": "error",
      "typescript/no-unnecessary-condition": "error",
      "typescript/no-deprecated": "error",
      "typescript/no-floating-promises": "error",
      "repo/no-comments": "error",
      "repo/no-silent-catch": "error",
      complexity: ["warn", { max: 10 }],
      "max-depth": ["warn", { max: 4 }],
      "max-params": ["warn", { max: 4 }],
    },
  },
})
