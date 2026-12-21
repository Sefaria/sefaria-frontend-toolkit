import { execFileSync } from "node:child_process";
import path from "node:path";
import { beforeAll, expect, test } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
let discovered: { project: string; file: string }[];

beforeAll(() => {
  const output = execFileSync(
    process.execPath,
    ["node_modules/vitest/vitest.mjs", "list", "--filesOnly", "--staticParse"],
    { cwd: root, encoding: "utf8", timeout: 30_000 },
  );
  discovered = output
    .trim()
    .split(/\r?\n/u)
    .map((line) => {
      const match = /^\[([^\]]+)\] (.+)$/u.exec(line);
      if (!match) throw new Error(`Unexpected discovery output: ${line}`);
      return { project: match[1]!, file: match[2]! };
    });
}, 30_000);

test("discovers every maintained test exactly once across execution groups", () => {
  const files = execFileSync(
    "git",
    [
      "ls-files",
      "--cached",
      "--others",
      "--exclude-standard",
      "--",
      "*.test.ts",
      "*.test.tsx",
    ],
    { cwd: root, encoding: "utf8" },
  )
    .trim()
    .split(/\r?\n/u);
  expect(discovered.map(({ file }) => file).sort()).toEqual(files.sort());
});

test("separates real hosts and built artifacts from source documentation", () => {
  for (const [file, project] of [
    ["tests/documentation-links.test.ts", "node-source"],
    ["tests/node-tool.test.ts", "node-host"],
    ["packages/web-components/src/source-card-export.test.ts", "node-artifact"],
    [
      "packages/web-components/src/text-segment.browser.test.ts",
      "browser (chromium)",
    ],
  ]) {
    expect(discovered.find((entry) => entry.file === file)?.project, file).toBe(
      project,
    );
  }
});
