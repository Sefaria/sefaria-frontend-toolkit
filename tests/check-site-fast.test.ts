import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { expect, test, vi } from "vitest";
import {
  runSiteFast,
  selectSiteFastCommands,
} from "../scripts/check-site-fast.mjs";

const sourceChecks = [
  ["format:check"],
  ["lint"],
  [
    "test",
    "--project",
    "node-source",
    "tests/documentation-site.test.ts",
    "tests/documentation-links.test.ts",
  ],
];

test.each([
  "docs/contributor/development.md",
  "docs\\contributor\\specs\\client.md",
])(
  "checks contributor source and links without preparing artifacts: %s",
  async (file) => {
    expect(await selectSiteFastCommands([file])).toEqual(sourceChecks);
  },
);

test.each([
  "AGENTS.md",
  "scripts/markdown-links.mjs",
  "tests/documentation-site.test.ts",
  "tests/documentation-links.test.ts",
])("checks documentation instructions and test inputs: %s", async (file) => {
  expect(await selectSiteFastCommands([file])).toEqual(sourceChecks);
});

test.each(["docs/README.md", "docs/.vitepress/theme/README.md", "README.md"])(
  "checks excluded synchronized recommendations: %s",
  async (file) => {
    const commands = await selectSiteFastCommands([file]);
    expect(commands).toContainEqual(["reference:check"]);
    expect(commands).toContainEqual(["build"]);
    expect(commands).not.toContainEqual(["build:site"]);
    expect(
      commands.indexOf(commands.find(([command]) => command === "build")!),
    ).toBeLessThan(
      commands.indexOf(
        commands.find(([command]) => command === "reference:check")!,
      ),
    );
  },
);

test.each([
  ["docs/help/install-and-status.md"],
  ["examples/reader/src/app.ts"],
  ["docs/.vitepress/config.ts"],
  ["docs/contributor/development.md", "docs/concepts/clean-text-and-safety.md"],
])("preserves real site preparation for %j", async (...files) => {
  const commands = await selectSiteFastCommands(files);
  expect(commands).toContainEqual(["build:site"]);
  expect(commands.slice(0, sourceChecks.length)).toEqual(sourceChecks);
});

test.each([
  "scripts/reference/component-catalog.json",
  "scripts/npm-documentation-release.json",
  "packages/public-exports.json",
  "packages/client/src/index.ts",
  "tests/reference-docs/entries/client.ts",
  "pnpm-lock.yaml",
  "examples/site-snippets/deleted.html",
])(
  "recognizes reference inputs, including deleted snippets: %s",
  async (file) => {
    expect(await selectSiteFastCommands([file])).toContainEqual([
      "reference:check",
    ]);
  },
);

test("does not pretend the public prose policy covers contributor guides or READMEs", async () => {
  expect(
    await selectSiteFastCommands(["docs/contributor/development.md"]),
  ).not.toContainEqual(["prose:check"]);
  expect(await selectSiteFastCommands(["README.md"])).not.toContainEqual([
    "prose:check",
  ]);
  expect(
    await selectSiteFastCommands(["docs/help/install-and-status.md"]),
  ).toContainEqual(["prose:check"]);
});

test("checks nothing for no changes and the complete fast set for unavailable Git or tool inputs", async () => {
  expect(await selectSiteFastCommands([])).toEqual([]);
  const all = await selectSiteFastCommands(undefined);
  for (const file of [
    "scripts/check-site-fast.mjs",
    "vitest.config.ts",
    "package.json",
  ]) {
    expect(await selectSiteFastCommands([file])).toEqual(all);
  }
  for (const command of [
    "build:site",
    "check:api-docs",
    "metadata:check",
    "reference:check",
    "prose:check",
  ]) {
    expect(all).toContainEqual([command]);
  }
});

test("propagates the first command failure without running later work", async () => {
  const run = vi.fn().mockReturnValueOnce(0).mockReturnValueOnce(7);
  expect(
    await runSiteFast({ changed: ["docs/contributor/development.md"], run }),
  ).toBe(7);
  expect(run.mock.calls.map(([args]) => args)).toEqual(
    sourceChecks.slice(0, 2),
  );
});

test("executes the CLI and propagates its first failed command", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "sefaria-fast-cli-"));
  const calls = path.join(directory, "calls.txt");
  const windows = process.platform === "win32";
  try {
    await writeFile(
      path.join(directory, windows ? "pnpm.cmd" : "pnpm"),
      windows
        ? '@echo off\r\necho %*>> "%SEFARIA_FAST_CHECK_CALLS%"\r\nexit /b 7\r\n'
        : '#!/bin/sh\nprintf "%s\\n" "$*" >> "$SEFARIA_FAST_CHECK_CALLS"\nexit 7\n',
      { mode: 0o755 },
    );
    const result = spawnSync(
      process.execPath,
      [
        path.resolve(import.meta.dirname, "../scripts/check-site-fast.mjs"),
        "--all",
      ],
      {
        cwd: path.resolve(import.meta.dirname, ".."),
        encoding: "utf8",
        timeout: 20_000,
        env: {
          ...process.env,
          PATH: `${directory}${path.delimiter}${process.env.PATH ?? ""}`,
          SEFARIA_FAST_CHECK_CALLS: calls,
        },
      },
    );
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(7);
    expect((await readFile(calls, "utf8")).trim()).toBe("format:check");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
