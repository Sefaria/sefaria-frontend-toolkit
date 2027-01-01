import { writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

import { format } from "prettier";

import { validateGetV3Texts200 } from "../packages/client/dist/index.js";

// Usage: node scripts/capture-site-fixture.mjs ["Micah 6"]
const ref = process.argv[2] ?? "Micah 6:8";
const url = `https://www.sefaria.org/api/v3/texts/${encodeURIComponent(ref)}?return_format=default&version=primary&version=translation`;
const response = await globalThis.fetch(url);
if (!response.ok) throw new Error(`Sefaria returned HTTP ${response.status}.`);
const payload = await response.json();
if (!validateGetV3Texts200(payload)) {
  throw new Error("The captured response failed the client's validator.");
}
const capturedAt = new Date().toISOString();
const target = path.resolve(
  import.meta.dirname,
  "..",
  "tests",
  "site-fixtures",
  `${ref.toLowerCase().replaceAll(/[^a-z0-9]+/gu, "-")}-${capturedAt.slice(0, 10)}.json`,
);
await writeFile(
  target,
  await format(JSON.stringify({ url, capturedAt, payload }), {
    parser: "json",
  }),
);
globalThis.console.log(`Captured ${url} to ${target}.`);
