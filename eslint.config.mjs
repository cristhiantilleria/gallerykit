import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    ".next-e2e/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    ".data/**",
    "playwright-report/**",
    "test-results/**",
  ]),
  {
    rules: {
      // Gallery media is pre-generated and signed (ADR-0004); next/image's optimizer is never used.
      "@next/next/no-img-element": "off",
    },
  },
  {
    // Layering (AGENTS.md): services and integrations never depend on Next.js or the UI.
    files: ["src/server/**/*.ts", "src/integrations/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["next", "next/*"],
              message:
                "Server code must be transport-agnostic (ADR-0013). Put Next.js code in src/web or src/app.",
            },
            {
              group: ["@/ui/*", "@/app/*", "@/web/*"],
              message: "Services can't depend on presentation code.",
            },
          ],
        },
      ],
    },
  },
  {
    // Client components must never import server code or secrets (type-only imports are erased).
    files: ["src/ui/**/*.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/server/*", "@/integrations/*", "@/web/*"],
              allowTypeImports: true,
              message: "Client components can't import server code. Call a server action instead.",
            },
          ],
        },
      ],
    },
  },
]);
