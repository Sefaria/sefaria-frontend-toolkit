import { readFile, writeFile } from "node:fs/promises";
import release from "../npm-documentation-release.json";
import { npmDocumentationFiles as listNpmDocumentationFiles } from "./npm-documentation-inputs.mjs";

const root = new URL("../../", import.meta.url);
const stamp =
  /<!-- npm-release-version: ([0-9]+\.[0-9]+\.[0-9]+(?:-[\w.-]+)?) -->/u;
const elementsImport =
  /src="https:\/\/cdn\.jsdelivr\.net\/npm\/@sefaria\/web-components@([0-9]+\.[0-9]+\.[0-9]+(?:-[\w.-]+)?)\/dist\/browser\/sefaria-elements\.js"/u;

export function renderNpmDocumentation(
  source: string,
  version: string = release.version,
): string {
  const previous = source.startsWith("<script")
    ? elementsImport.exec(source)?.[1]
    : stamp.exec(source)?.[1];
  if (previous === undefined) {
    throw new Error(
      "Missing npm-release-version stamp or exact elements import.",
    );
  }
  return source.replaceAll(previous, version);
}

export async function npmDocumentationFiles(): Promise<readonly string[]> {
  return listNpmDocumentationFiles();
}

export async function synchronizeNpmDocumentation(
  check: boolean,
): Promise<readonly string[]> {
  const stale: string[] = [];
  for (const file of await npmDocumentationFiles()) {
    const url = new URL(file, root);
    const source = await readFile(url, "utf8");
    const expected = renderNpmDocumentation(source);
    if (check) {
      if (source !== expected) stale.push(file);
    } else if (source !== expected) {
      await writeFile(url, expected);
    }
  }
  return stale;
}
