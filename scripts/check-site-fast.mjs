import { spawnSync } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { isMainModule } from "./check.mjs";
import { PROSE_DIRECTORIES, PROSE_FILES } from "./check-prose.mjs";
import { npmDocumentationFiles } from "./reference/npm-documentation-inputs.mjs";

const root = path.resolve(import.meta.dirname, "..");
export async function selectSiteFastCommands(changed) {
  const files = (changed ?? []).map((file) => file.replaceAll("\\", "/"));
  const selectAll =
    changed === undefined ||
    files.some((file) =>
      /^(scripts\/(?:check|build|node-tool|setup-agent|generate-package-metadata)|tests\/(?:check-|test-execution-groups\.)|(?:vitest|vite)\.config\.|package\.json$|pnpm-workspace\.yaml$|tsconfig[^/]*\.json$|\.github\/|\.oxlintrc|\.prettier|\.npmrc$)/u.test(
        file,
      ),
    );
  if (!selectAll && files.length === 0) return [];

  const site =
    selectAll ||
    files.some(
      (file) =>
        file.startsWith("examples/") ||
        (file.startsWith("docs/") &&
          !file.startsWith("docs/contributor/") &&
          file !== "docs/README.md" &&
          file !== "docs/.vitepress/theme/README.md"),
    );
  const npmInputs = new Set(await npmDocumentationFiles());
  const reference =
    selectAll ||
    files.some(
      (file) =>
        npmInputs.has(file) ||
        /^(docs\/reference\/|packages\/|scripts\/reference\/|tests\/reference-docs\/|pnpm-lock\.yaml$|scripts\/npm-documentation-release\.json$)/u.test(
          file,
        ) ||
        /^examples\/site-snippets\/.*\.html$/u.test(file),
    );
  const api =
    selectAll ||
    files.some((file) =>
      /^(docs\/reference\/|packages\/|pnpm-lock\.yaml$)/u.test(file),
    );
  const prose =
    selectAll ||
    files.some(
      (file) =>
        PROSE_FILES.some((page) => file === `docs/${page}`) ||
        PROSE_DIRECTORIES.some((directory) =>
          file.startsWith(`docs/${directory}/`),
        ),
    );

  const commands = [["format:check"], ["lint"]];
  if (
    selectAll ||
    site ||
    reference ||
    files.some(
      (file) =>
        file === "AGENTS.md" ||
        file === "scripts/markdown-links.mjs" ||
        /^tests\/documentation-(?:site|links)\.test\.ts$/u.test(file),
    ) ||
    files.some((file) => file.startsWith("docs/"))
  ) {
    commands.push([
      "test",
      "--project",
      "node-source",
      "tests/documentation-site.test.ts",
      "tests/documentation-links.test.ts",
    ]);
  }
  if (site) commands.push(["build:site"]);
  else if (reference || api) commands.push(["build"]);
  if (api) commands.push(["check:api-docs"]);
  if (reference) commands.push(["metadata:check"], ["reference:check"]);
  if (prose) commands.push(["prose:check"]);
  return commands;
}

export async function runSiteFast({ changed, run = runPnpm }) {
  for (const args of await selectSiteFastCommands(changed)) {
    const exitCode = await run(args);
    if (exitCode !== 0) return exitCode;
  }
  return 0;
}

if (isMainModule(import.meta.url, process.argv[1])) {
  process.exitCode = await runSiteFast({
    changed: process.argv.includes("--all") ? undefined : getChangedFiles(),
  });
}

function getChangedFiles() {
  const base =
    git(["merge-base", "HEAD", "origin/main"]) ??
    git(["merge-base", "HEAD", "main"]);
  if (base === undefined) return undefined;
  const tracked = git(["diff", "--name-only", base, "--"]);
  const untracked = git(["ls-files", "--others", "--exclude-standard"]);
  if (tracked === undefined || untracked === undefined) return undefined;
  return [...tracked.split(/\r?\n/u), ...untracked.split(/\r?\n/u)]
    .filter(Boolean)
    .map((file) => file.replaceAll("\\", "/"));
}

function git(args) {
  const result = spawnSync("git", args, {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  return result.status === 0 ? result.stdout.trim() : undefined;
}

function runPnpm(args) {
  const windows = process.platform === "win32";
  const executable = windows ? (process.env.ComSpec ?? "cmd.exe") : "pnpm";
  const executableArgs = windows
    ? ["/d", "/s", "/c", `pnpm ${args.map(quoteArgument).join(" ")}`]
    : args;
  const result = spawnSync(executable, executableArgs, {
    cwd: root,
    stdio: "inherit",
    windowsHide: true,
  });
  return result.status ?? 1;
}

function quoteArgument(value) {
  return /[\s"]/u.test(value) ? `"${value.replaceAll('"', '\\"')}"` : value;
}
