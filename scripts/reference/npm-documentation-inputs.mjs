import { readdir } from "node:fs/promises";
import { URL } from "node:url";

const root = new URL("../../", import.meta.url);

export async function npmDocumentationFiles() {
  const snippets = await readdir(new URL("examples/site-snippets/", root));
  return [
    "README.md",
    "packages/client/README.md",
    "packages/text-transform/README.md",
    "packages/web-components/README.md",
    "docs/README.md",
    "docs/index.md",
    "docs/help/install-and-status.md",
    "docs/use-components/start-here.md",
    "docs/use-components/use-with-a-framework.md",
    "docs/data-and-text-tools/start-here.md",
    "docs/.vitepress/theme/README.md",
    "examples/site-snippets/ai-assistant-prompt.md",
    ...snippets
      .filter((file) => file.endsWith(".html"))
      .map((file) => `examples/site-snippets/${file}`),
  ];
}
