import { mkdtemp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  markdownAnchors,
  validateMarkdownLinks,
} from "../scripts/markdown-links.mjs";

const root = path.resolve(import.meta.dirname, "..");
const journey = [
  "README.md",
  "docs/README.md",
  "docs/contributor/archive/README.md",
  "docs/contributor/design.md",
  "docs/contributor/development.md",
  "docs/contributor/evidence.md",
  "docs/contributor/review.md",
  "docs/contributor/release-administration.md",
  "docs/contributor/specs/client.md",
  "docs/contributor/specs/components.md",
  "docs/contributor/specs/distribution.md",
  "docs/contributor/specs/integrations.md",
  "docs/contributor/specs/text-processing.md",
  "AGENTS.md",
  ".github/instructions/text-processing.instructions.md",
  "examples/README.md",
  "examples/react-vite/README.md",
];

describe("GitHub Markdown file and anchor parity", () => {
  it("keeps the maintained learning journey on real repository targets", async () => {
    const contributorFiles = (
      await readdir(path.join(root, "docs", "contributor"), {
        recursive: true,
      })
    )
      .map((file) => file.replaceAll("\\", "/"))
      .filter((file) => file.endsWith(".md") && !file.startsWith("archive/"))
      .map((file) => `docs/contributor/${file}`);
    expect(
      await validateMarkdownLinks(root, [
        ...new Set([...journey, ...contributorFiles]),
      ]),
    ).toEqual([]);
  });

  it.each([
    {
      file: "packages/text-transform/src/html.ts",
      anchor: "parsing-and-serialization",
    },
    {
      file: "packages/text-transform/src/normalize.ts",
      anchor: "normalization",
    },
  ])(
    "keeps $file algorithm links in the owning specification",
    async ({ file, anchor }) => {
      const source = await readFile(path.join(root, file), "utf8");
      const target = /@see \[[^\]]+\]\(([^)]+)\)/u.exec(source)?.[1];
      expect(target).toBe(
        `../../../docs/contributor/specs/text-processing.md#${anchor}`,
      );
      expect(await validateMarkdownLinks(root, [file])).toEqual([]);
    },
  );

  it("rejects broken files and anchors but ignores code-fence examples", async () => {
    const fixtureRoot = await mkdtemp(path.join(tmpdir(), "markdown-links-"));
    await mkdir(path.join(fixtureRoot, "docs"));
    await writeFile(
      path.join(fixtureRoot, "README.md"),
      [
        "[Good](docs/guide.md#try-it)",
        "[Missing file](docs/missing.md)",
        "[Missing anchor](docs/guide.md#not-there)",
        '<a href="docs/html-missing.md">HTML missing</a>',
        "[Reference missing][missing]",
        "[missing]: docs/reference-missing.md",
        "```markdown",
        "[Illustrative only](docs/not-a-real-file.md)",
        "```",
      ].join("\n"),
    );
    await writeFile(
      path.join(fixtureRoot, "docs", "guide.md"),
      "# Guide\n\n## Try it\n",
    );

    expect(await validateMarkdownLinks(fixtureRoot, ["README.md"])).toEqual([
      "README.md: missing target docs/missing.md",
      "README.md: missing anchor docs/guide.md#not-there",
      "README.md: missing target docs/reference-missing.md",
      "README.md: missing target docs/html-missing.md",
    ]);
  });

  it("matches GitHub-style duplicate heading suffixes", () => {
    expect(markdownAnchors("# Guide\n\n## Try it\n\n## Try it\n")).toEqual(
      new Set(["guide", "try-it", "try-it-1"]),
    );
    expect(markdownAnchors("## <sefaria-reader>\n")).toContain(
      "sefaria-reader",
    );
  });
});
