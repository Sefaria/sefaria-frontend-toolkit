import { availableParallelism } from "node:os";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

const mcpAppPackage = new URL("./examples/mcp-app/", import.meta.url);
const mcpAppFromNodeModules = relative(
  fileURLToPath(new URL("./node_modules/", import.meta.url)),
  fileURLToPath(mcpAppPackage),
);

const nodeIncludes = [
  "packages/**/*.test.ts",
  "examples/**/*.test.ts",
  "examples/**/*.test.tsx",
  "demos/**/*.test.ts",
  "demos/**/*.test.tsx",
  "tests/**/*.test.ts",
];
const excludes = [
  "**/*.browser.test.ts",
  "**/*.browser.test.tsx",
  "**/dist/**",
  "**/node_modules/**",
];
const hostTests = [
  "tests/check-site-fast.test.ts",
  "tests/node-tool.test.ts",
  "tests/npm-release.test.ts",
  "tests/toolchain-compatibility.test.ts",
  "tests/pages-promotion.test.ts",
  "tests/site-data-tools.test.ts",
  "tests/site-reference-entry-points.test.ts",
  "tests/package-browser-navigation.test.ts",
  "tests/test-execution-groups.test.ts",
  "examples/linked-article/src/native-navigation.test.ts",
  "examples/mcp-app/scripts/vscode-capture-layout.test.ts",
  "examples/mcp-app/scripts/vscode-process.test.ts",
  "examples/mcp-app/src/server/server.test.ts",
];
const artifactTests = [
  "tests/script-source.test.ts",
  "tests/distribution-simplification.test.ts",
  "tests/site-preview-server.test.ts",
  "packages/web-components/src/connections-panel-export.test.ts",
  "packages/web-components/src/data-source-export.test.ts",
  "packages/web-components/src/reader-export.test.ts",
  "packages/web-components/src/reader-session-export.test.ts",
  "packages/web-components/src/source-card-export.test.ts",
  "packages/web-components/src/text-segment-export.test.ts",
];

export default defineConfig({
  test: {
    // Git, filesystem and browser work contend well before all logical CPUs are busy.
    maxWorkers: Math.min(4, availableParallelism()),
    projects: [
      {
        test: {
          name: "node-source",
          environment: "node",
          include: nodeIncludes,
          exclude: [...excludes, ...hostTests, ...artifactTests],
        },
      },
      ...[
        { name: "node-host", include: hostTests },
        { name: "node-artifact", include: artifactTests },
      ].map(({ name, include }) => ({
        test: { name, environment: "node", include, exclude: excludes },
      })),
      {
        optimizeDeps: {
          include: [
            `${mcpAppFromNodeModules} > @modelcontextprotocol/ext-apps`,
          ],
        },
        test: {
          name: "browser",
          include: ["**/*.browser.test.ts", "**/*.browser.test.tsx"],
          exclude: ["**/dist/**", "**/node_modules/**"],
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            // Keep this below Windows' dynamic port range, where reserved ports fail with EACCES.
            api: 6338,
            instances: [{ browser: "chromium" }],
          },
        },
      },
    ],
  },
});
