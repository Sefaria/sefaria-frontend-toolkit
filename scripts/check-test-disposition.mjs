import { spawnSync } from "node:child_process";
import { access } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

import {
  BASELINE_TEST_INVENTORY,
  dispositionFor,
  EXPECTED_BASELINE_TEST_COUNT,
  EXPECTED_PRE_RETIREMENT_SHOWCASE_TEST_COUNT,
  EXPECTED_RETIRED_TEST_COUNT,
  PRE_RETIREMENT_SHOWCASE_INVENTORY,
  NPM_RELEASE_TEST_DISPOSITION,
} from "./test-disposition.mjs";

const root = path.resolve(import.meta.dirname, "..");
const baselineTests = BASELINE_TEST_INVENTORY;
if (baselineTests.length !== EXPECTED_BASELINE_TEST_COUNT) {
  throw new Error(
    `Baseline test inventory changed: expected ${EXPECTED_BASELINE_TEST_COUNT}, found ${baselineTests.length}.`,
  );
}

const showcaseTests = PRE_RETIREMENT_SHOWCASE_INVENTORY;
if (showcaseTests.length !== EXPECTED_PRE_RETIREMENT_SHOWCASE_TEST_COUNT) {
  throw new Error(
    `Pre-retirement showcase inventory changed: expected ${EXPECTED_PRE_RETIREMENT_SHOWCASE_TEST_COUNT}, found ${showcaseTests.length}.`,
  );
}

const discovered = new Set(
  capture("pnpm", ["exec", "vitest", "list", "--filesOnly", "--staticParse"])
    .split(/\r?\n/u)
    .map((line) => line.replace(/^\[[^\]]+\]\s+/u, "").trim())
    .filter(Boolean),
);
for (const disposition of NPM_RELEASE_TEST_DISPOSITION) {
  if (!disposition.reason.trim() || !disposition.destinations.length)
    throw new Error(`Missing npm release disposition: ${disposition.source}.`);
  for (const destination of disposition.destinations) {
    await access(path.join(root, destination));
    if (!discovered.has(destination))
      throw new Error(
        `npm release replacement is not discovered: ${destination}.`,
      );
  }
}

let retired = 0;
for (const baselinePath of baselineTests) {
  const disposition = dispositionFor(baselinePath);
  if (disposition.status === "retired") {
    retired += 1;
    if (!disposition.reason.trim()) {
      throw new Error(`Retired test lacks a reason: ${baselinePath}`);
    }
    continue;
  }
  if (disposition.destinations.length === 0) {
    throw new Error(`Retained test lacks a destination: ${baselinePath}`);
  }
  for (const destination of disposition.destinations) {
    await access(path.join(root, destination));
    if (!discovered.has(destination)) {
      throw new Error(
        `Retained test is not discovered by Vitest: ${baselinePath} -> ${destination}`,
      );
    }
  }
}

if (retired !== EXPECTED_RETIRED_TEST_COUNT) {
  throw new Error(
    `Retired test disposition changed: expected ${EXPECTED_RETIRED_TEST_COUNT}, found ${retired}.`,
  );
}

process.stdout.write(
  `Test disposition: ${baselineTests.length - retired} retained baseline tests are discovered; ${retired} presentation or superseded tests have explicit reasons; ${showcaseTests.length} pre-retirement showcase tests were reconciled.\n`,
);

function capture(command, args) {
  const windowsPnpm = process.platform === "win32" && command === "pnpm";
  const executable = windowsPnpm ? (process.env.ComSpec ?? "cmd.exe") : command;
  const commandArgs = windowsPnpm
    ? ["/d", "/s", "/c", `pnpm ${args.join(" ")}`]
    : args;
  const result = spawnSync(executable, commandArgs, {
    windowsHide: true,
    cwd: root,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(" ")} failed.\n${result.error?.message ?? result.stderr ?? result.stdout}`,
    );
  }
  return result.stdout;
}
