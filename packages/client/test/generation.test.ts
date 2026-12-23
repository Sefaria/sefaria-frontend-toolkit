import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import ts from "typescript";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { ZodType } from "zod";

import {
  applyFormalOverlay,
  collectApiOperations,
  collectNamespaceOperations,
  extractApiDocument,
  findStaleArtifacts,
  generateArtifacts,
  loadCommittedInputs,
  loadOverlayInputs,
  sha256,
  validateOpenApi30NullSemantics,
  validateOverlayDocument,
  validatePreconditions,
  verifyChecksum,
  type JsonObject,
  type OpenApiSource,
  type OverlayDocument,
} from "../scripts/generate-openapi.js";
import {
  parseCommit,
  pinnedOpenApiUrl,
  refreshOpenApi,
} from "../scripts/refresh-openapi.js";
import { zSearchPostData } from "../src/index.js";

const packageRoot = resolve(import.meta.dirname, "..");
const require = createRequire(import.meta.url);
const { resolveJsonPath } = require("openapi-format") as {
  resolveJsonPath(
    document: JsonObject,
    path: string,
  ): {
    readonly value: unknown;
    readonly parent: Record<string, unknown> | unknown[] | undefined;
    readonly key: string | number | undefined;
  }[];
};

let source: OpenApiSource;
let upstream: Uint8Array;
let overlay: OverlayDocument;
let artifacts: ReadonlyMap<string, string>;
let core: JsonObject;

function mutateGuardedTarget(document: JsonObject, target: string): void {
  const nodes = resolveJsonPath(document, target);
  if (nodes.length === 1) {
    const node = nodes[0];
    if (node?.parent === undefined || node.key === undefined) {
      throw new Error(`Cannot mutate root precondition target ${target}.`);
    }
    if (Array.isArray(node.parent)) {
      if (typeof node.key !== "number") {
        throw new Error(`Array precondition key is not numeric at ${target}.`);
      }
      node.parent[node.key] = "__unexpected__";
    } else {
      node.parent[String(node.key)] = "__unexpected__";
    }
    return;
  }
  if (nodes.length > 1) {
    throw new Error(`Precondition target is not singular: ${target}.`);
  }

  const bracket = target.match(/^(.*)\['([^']+)'\]$/);
  const dot = target.match(/^(.*)\.([A-Za-z0-9_-]+)$/);
  const parentTarget = bracket?.[1] ?? dot?.[1];
  const key = bracket?.[2] ?? dot?.[2];
  if (parentTarget === undefined || key === undefined) {
    throw new Error(`Cannot insert absent precondition target ${target}.`);
  }
  const parentNodes = resolveJsonPath(document, parentTarget);
  if (parentNodes.length !== 1 || !parentNodes[0]?.value) {
    throw new Error(`Cannot resolve parent for precondition target ${target}.`);
  }
  const parent = parentNodes[0].value;
  if (typeof parent !== "object" || Array.isArray(parent)) {
    throw new Error(`Precondition parent is not an object at ${target}.`);
  }
  (parent as Record<string, unknown>)[key] = "__unexpected__";
}

function loadGeneratedResponseContracts(
  generated: ReadonlyMap<string, string>,
): readonly {
  readonly operationId: string;
  readonly status: number;
  readonly schema?: ZodType;
}[] {
  const load = (path: string, moduleRequire: (id: string) => unknown) => {
    const moduleSource = generated.get(path);
    if (moduleSource === undefined) {
      throw new Error(`Missing generated module ${path}.`);
    }
    const compiled = ts.transpileModule(moduleSource, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    const moduleExports: Record<string, unknown> = {};
    new Function("require", "exports", compiled)(moduleRequire, moduleExports);
    return moduleExports;
  };
  const schemas = load("src/generated/zod.gen.ts", require);
  const registry = load("src/generated/response-contracts.gen.ts", (id) =>
    id === "./zod.gen.js" ? schemas : require(id),
  );
  return registry.responseContracts as readonly {
    readonly operationId: string;
    readonly status: number;
    readonly schema?: ZodType;
  }[];
}

async function snapshotRefreshOutputs(
  root: string,
): Promise<readonly (readonly [string, string])[]> {
  const entries: [string, string][] = [];
  const targets = [
    "openapi/source.json",
    "openapi/upstream.json",
    "src/generated",
  ];

  async function visit(path: string, relativePath: string): Promise<void> {
    const children = await readdir(path, { withFileTypes: true });
    for (const child of children.sort((left, right) =>
      left.name.localeCompare(right.name),
    )) {
      const childPath = resolve(path, child.name);
      const childRelativePath = `${relativePath}/${child.name}`;
      if (child.isDirectory()) {
        await visit(childPath, childRelativePath);
      } else if (child.isFile()) {
        entries.push([
          childRelativePath,
          (await readFile(childPath)).toString("base64"),
        ]);
      }
    }
  }

  for (const target of targets) {
    const path = resolve(root, target);
    const children = await readdir(path, { withFileTypes: true }).catch(
      () => undefined,
    );
    if (children === undefined) {
      entries.push([target, (await readFile(path)).toString("base64")]);
    } else {
      await visit(path, target);
    }
  }
  return entries;
}

beforeAll(async () => {
  const inputs = await loadCommittedInputs(packageRoot);
  source = inputs.source;
  upstream = inputs.upstreamBytes;
  overlay = inputs.overlay;
  artifacts = await generateArtifacts(source, upstream, overlay);
  core = extractApiDocument(
    await applyFormalOverlay(
      JSON.parse(new TextDecoder().decode(upstream)) as JsonObject,
      overlay,
    ),
  );
}, 30_000);

describe("OpenAPI generation", () => {
  it("generates precise validators for incompatible inline error statuses", async () => {
    const document = JSON.parse(
      new TextDecoder().decode(upstream),
    ) as JsonObject;
    const operation = (
      (document.paths as JsonObject)["/api/words/{word}"] as JsonObject
    ).get as JsonObject;
    const responses = operation.responses as JsonObject;
    for (const [status, schema] of [
      [
        "404",
        {
          type: "object",
          required: ["missing"],
          properties: { missing: { type: "string" } },
        },
      ],
      [
        "409",
        {
          type: "object",
          required: ["matches"],
          properties: { matches: { type: "integer" } },
        },
      ],
    ] satisfies [string, JsonObject][]) {
      responses[status] = {
        description: "Status-specific generation regression",
        content: { "application/json": { schema } },
      };
    }
    const bytes = JSON.stringify(document);
    const generated = await generateArtifacts(
      { ...source, sha256: sha256(bytes) },
      bytes,
      overlay,
    );
    const contracts = loadGeneratedResponseContracts(generated);
    const schemaFor = (status: number): ZodType => {
      const matches = contracts.filter(
        (entry) => entry.operationId === "get-words" && entry.status === status,
      );
      expect(matches).toHaveLength(1);
      expect(matches[0]?.schema).toBeDefined();
      return matches[0]!.schema!;
    };
    const missing = schemaFor(404);
    const duplicate = schemaFor(409);
    expect(missing.safeParse({ missing: "headword" }).success).toBe(true);
    expect(duplicate.safeParse({ matches: 2 }).success).toBe(true);
    expect(missing.safeParse({ matches: 2 }).success).toBe(false);
    expect(duplicate.safeParse({ missing: "headword" }).success).toBe(false);
    expect(missing.safeParse({ missing: 2 }).success).toBe(false);
    expect(duplicate.safeParse({ matches: "2" }).success).toBe(false);
  }, 15_000);

  it("rejects a generated inline response component name collision", async () => {
    const document = JSON.parse(
      new TextDecoder().decode(upstream),
    ) as JsonObject;
    const schemas = (document.components as JsonObject).schemas as JsonObject;
    schemas.GetLexiconEntryResponse404 = { type: "string" };
    const bytes = JSON.stringify(document);
    await expect(
      generateArtifacts({ ...source, sha256: sha256(bytes) }, bytes, overlay),
    ).rejects.toThrow(
      "Generated response schema component collision: GetLexiconEntryResponse404",
    );
  });

  it("rejects a generated inline response component that collides only after validator export normalization", async () => {
    const document = JSON.parse(
      new TextDecoder().decode(upstream),
    ) as JsonObject;
    const schemas = (document.components as JsonObject).schemas as JsonObject;
    schemas.getLexiconEntryResponse404 = { type: "integer" };
    const responses = (
      (document.paths as JsonObject)[
        "/api/lexicon-entry/{lexicon}/{headword}"
      ] as JsonObject
    ).get as JsonObject;
    (responses.responses as JsonObject)["409"] = {
      description: "Lower-camel component alias regression",
      content: {
        "application/json": {
          schema: { $ref: "#/components/schemas/getLexiconEntryResponse404" },
        },
      },
    };
    const bytes = JSON.stringify(document);
    await expect(
      generateArtifacts({ ...source, sha256: sha256(bytes) }, bytes, overlay),
    ).rejects.toThrow(
      "Generated response schema component collision: GetLexiconEntryResponse404 and getLexiconEntryResponse404 both export zGetLexiconEntryResponse404.",
    );
  });

  it("retains an exact operation-count guard after refresh", () => {
    const document = structuredClone(core);
    delete (document.paths as JsonObject)[
      "/api/lexicon-entry/{lexicon}/{headword}"
    ];
    expect(() => extractApiDocument(document)).toThrow(
      "Expected 62 generated OpenAPI operations, received 61.",
    );
  });

  it("models the source-backed parasha diaspora choice without changing its response", () => {
    const operation = (
      (core.paths as JsonObject)["/api/calendars/topics/parasha"] as JsonObject
    ).get as JsonObject;
    const parameters = operation.parameters as JsonObject[];
    expect(parameters).toEqual([
      expect.objectContaining({
        name: "diaspora",
        in: "query",
        required: false,
        schema: { type: "string", enum: ["0", "1"], default: "1" },
      }),
    ]);
    expect(artifacts.get("src/generated/types.gen.ts")).toMatch(
      /export type GetCalendarParashaTopicData = \{[\s\S]*?query\?: \{[\s\S]*?diaspora\?: "0" \| "1";[\s\S]*?url: "\/api\/calendars\/topics\/parasha";/,
    );
  });

  it("does not promise score weighting when search sort_fields is omitted", () => {
    const schema = (core.components as JsonObject).schemas as JsonObject;
    const search = schema.SearchPOSTData as JsonObject;
    const fields = (search.properties as JsonObject).sort_fields as JsonObject;
    expect(fields).not.toHaveProperty("default");
    expect(search.required ?? []).not.toContain("sort_fields");
    expect(
      zSearchPostData.parse({ query: "Micah", sort_method: "score" }),
    ).not.toHaveProperty("sort_fields");
    expect(
      zSearchPostData.parse({
        query: "Micah",
        sort_method: "score",
        sort_fields: ["pagesheetrank"],
      }),
    ).toHaveProperty("sort_fields", ["pagesheetrank"]);
  });

  it("rejects a checksum mismatch before generation", () => {
    expect(() =>
      verifyChecksum({ sha256: "0".repeat(64) }, '{"openapi":"3.0.2"}'),
    ).toThrow(/checksum mismatch/);
  });

  it("rejects a mutation at every co-located overlay guard", () => {
    for (const guard of overlay["x-sefaria-guards"]) {
      for (const precondition of guard.preconditions) {
        const document = JSON.parse(
          new TextDecoder().decode(upstream),
        ) as JsonObject;
        mutateGuardedTarget(document, precondition.target);
        expect(
          () => validatePreconditions(document, overlay["x-sefaria-guards"]),
          `${guard.id}: ${precondition.target}`,
        ).toThrow();
      }
    }
  });

  it("rejects overlay guards without non-empty titles and descriptions", () => {
    const testOverlay: OverlayDocument = {
      overlay: "1.1.0",
      info: { title: "test", version: "1" },
      extends: "./upstream.json",
      "x-sefaria-guards": [
        {
          id: "missing-title",
          title: "",
          description: "Describes the correction.",
          preconditions: [{ target: "$.target", expected: { absent: true } }],
        },
      ],
      actions: [
        {
          "x-action-id": "update",
          "x-correction-id": "missing-title",
          target: "$.target",
          update: true,
        },
      ],
    };

    expect(() => validateOverlayDocument(testOverlay)).toThrow(
      /Overlay guard missing-title title/,
    );
    expect(() =>
      validateOverlayDocument({
        ...testOverlay,
        "x-sefaria-guards": [
          {
            id: "missing-title",
            title: "Test correction",
            description: "",
            preconditions: [{ target: "$.target", expected: { absent: true } }],
          },
        ],
      }),
    ).toThrow(/Overlay guard missing-title description/);
  });

  it("rejects OpenAPI 3.0 nullable schemas without an explicit type", () => {
    expect(() =>
      validateOpenApi30NullSemantics({
        openapi: "3.0.3",
        info: { title: "test", version: "1" },
        paths: {},
        components: {
          schemas: {
            Invalid: {
              nullable: true,
              oneOf: [{ type: "string" }, { type: "array" }],
            },
          },
        },
      }),
    ).toThrow(/must declare an explicit non-null type/);
  });

  it("uses a formal Overlay 1.1 document with update, copy, and remove actions", async () => {
    const loaded = await loadOverlayInputs(packageRoot);
    expect(loaded.overlay).toMatchObject({
      overlay: "1.1.0",
      extends: "./upstream.json",
      info: {
        title: expect.any(String),
        version: expect.any(String),
      },
    });
    expect(
      new Set(
        loaded.overlay.actions.flatMap((action) =>
          ["update", "copy", "remove"].filter((key) =>
            Object.hasOwn(action, key),
          ),
        ),
      ),
    ).toEqual(new Set(["update", "copy", "remove"]));

    const testOverlay: OverlayDocument = {
      overlay: "1.1.0",
      info: { title: "test", version: "1" },
      extends: "./upstream.json",
      "x-sefaria-guards": [
        {
          id: "test",
          title: "Test correction",
          description: "Describes the test correction.",
          preconditions: [
            {
              target: "$.target",
              expected: { value: { nested: true } },
            },
          ],
        },
      ],
      actions: [
        {
          "x-action-id": "update",
          "x-correction-id": "test",
          target: "$.target",
          update: { added: true },
        },
        {
          "x-action-id": "copy",
          "x-correction-id": "test",
          target: "$.target",
          copy: "$.source",
        },
        {
          "x-action-id": "remove",
          "x-correction-id": "test",
          target: "$.obsolete",
          remove: true,
        },
      ],
    };
    await expect(
      applyFormalOverlay(
        {
          source: { copied: true },
          target: {},
          obsolete: true,
        },
        testOverlay,
      ),
    ).resolves.toEqual({
      source: { copied: true },
      target: { added: true, copied: true },
    });
  });

  it("retains all operations and preserves their namespace tags", () => {
    const operations = collectApiOperations(core);
    const namespaces = collectNamespaceOperations(operations);

    expect(operations).toHaveLength(62);
    expect(Object.keys(core.paths as object)).toHaveLength(62);
    expect(Object.keys(namespaces)).toEqual([
      "text",
      "index",
      "related",
      "calendars",
      "lexicon",
      "topic",
      "term",
      "sheets",
      "collections",
      "misc",
      "ref",
      "ai",
    ]);
    expect(Object.values(namespaces).map((items) => items.length)).toEqual([
      9, 10, 5, 5, 3, 6, 2, 11, 3, 6, 1, 1,
    ]);
    expect(namespaces.ai.map(({ operationId }) => operationId)).toEqual([
      "post-knn-search",
    ]);
  });

  it("leaves the documented key header to the client instead of per-operation auth", () => {
    const sdk = artifacts.get("src/generated/sdk.gen.ts") ?? "";
    const scheme = (
      (core.components as JsonObject).securitySchemes as JsonObject
    ).ApiKeyAuth as JsonObject;

    expect(scheme).toMatchObject({
      type: "apiKey",
      in: "header",
      name: "x-api-key",
    });
    expect(sdk).not.toMatch(/security:/);
  });

  it("selects shared API-key error validators through response references", () => {
    const contracts = artifacts.get("src/generated/response-contracts.gen.ts");
    const sharedReferences = Object.values(core.paths as JsonObject)
      .flatMap((pathItem) =>
        ["get", "post"].map(
          (method) =>
            (pathItem as JsonObject)[method] as JsonObject | undefined,
        ),
      )
      .filter(
        (operation) =>
          (
            (operation?.responses as JsonObject | undefined)?.["403"] as
              JsonObject | undefined
          )?.$ref === "#/components/responses/ApiKeyOriginNotAllowed",
      );

    expect(sharedReferences).toHaveLength(61);
    expect(contracts?.match(/schema: zApiKeyError,/g)).toHaveLength(61);
    expect(contracts).toMatch(
      /path: "\/api\/img-gen\/\{tref\}",\s*status: 403,\s*contentTypes: \["application\/json"\],\s*schemaPath:\s*"\/components\/responses\/ApiKeyOriginNotAllowed\/content\/application~1json\/schema",\s*bodyType: "json",\s*validatorName: "validateGetImgGen403",\s*schema: zApiKeyError,/,
    );
  });

  it("copies each semantic-search error schema to its own validator component", () => {
    const operation = (
      (core.paths as JsonObject)["/api/knn-search"] as JsonObject
    ).post as JsonObject;
    const responses = operation.responses as JsonObject;
    const contracts = artifacts.get("src/generated/response-contracts.gen.ts");

    expect(operation.security).toEqual([{ ApiKeyAuth: [] }]);
    expect(Object.keys(responses)).toEqual([
      "200",
      "400",
      "401",
      "403",
      "429",
      "502",
      "503",
    ]);
    for (const status of ["400", "401", "403", "429", "502", "503"]) {
      const schema = (
        ((responses[status] as JsonObject).content as JsonObject)[
          "application/json"
        ] as JsonObject
      ).schema as JsonObject;
      expect(contracts).toContain(`schema: zPostKnnSearchResponse${status},`);
      expect(schema).not.toHaveProperty("$ref");
    }
  });

  it("fails when a retained schema has an unresolved reference", () => {
    expect(() =>
      extractApiDocument({
        openapi: "3.0.2",
        info: { title: "test", version: "1" },
        paths: {
          "/test": {
            get: {
              operationId: "get-test",
              tags: ["Misc"],
              responses: {
                "200": {
                  content: {
                    "application/json": {
                      schema: { $ref: "#/components/schemas/Missing" },
                    },
                  },
                },
              },
            },
          },
        },
        components: { schemas: {} },
      }),
    ).toThrow("Unresolved OpenAPI reference: #/components/schemas/Missing.");
  });

  it("generates deterministically and offline from the corrected Core document", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("network disabled"));

    try {
      const first = await generateArtifacts(source, upstream, overlay);
      const second = await generateArtifacts(source, upstream, overlay);

      expect([...first]).toEqual([...second]);
      expect(
        [...first.keys()].every((path) => path.startsWith("src/generated/")),
      ).toBe(true);
      expect(first.has("src/generated/namespaces.gen.ts")).toBe(true);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(first.get("src/generated/sdk.gen.ts")).toContain(
        "export const getTextVersions",
      );
      expect(first.get("src/generated/types.gen.ts")).toContain(
        "tref: string;",
      );
      expect(first.get("src/generated/types.gen.ts")).not.toContain(
        '"/api/texts/versions/{index}"',
      );
    } finally {
      fetchSpy.mockRestore();
    }
  }, 15_000);

  it("identifies changed, missing, and unexpected generated output", () => {
    expect(
      findStaleArtifacts(
        new Map([
          ["same", "value"],
          ["changed", "new"],
          ["missing", "new"],
        ]),
        new Map([
          ["same", "value"],
          ["changed", "old"],
          ["unexpected", "old"],
        ]),
      ),
    ).toEqual(["changed", "missing", "unexpected"]);
  });

  it("uses the exact pinned upstream checksum", () => {
    expect(sha256(upstream)).toBe(source.sha256);
    expect(source).toMatchObject({
      commit: "ea376605e7d9bf636dd76bd0e6a0a952101f2b0c",
      sha256:
        "ac88b0b55f64cbbdb50376246cba4e980092a26232bb99f326d06c741bcbc955",
    });
  });

  it("requires a complete refresh SHA and addresses only its pinned file", () => {
    expect(() => parseCommit(["--commit", "1f7d0844"])).toThrow(
      /complete 40-character SHA/,
    );
    const commit = parseCommit([
      "--commit",
      "898FEDA78D1BD6B24F66305081A54C8CF36406BE",
    ]);
    expect(commit).toBe("898feda78d1bd6b24f66305081a54c8cf36406be");
    expect(pinnedOpenApiUrl(commit)).toBe(
      "https://raw.githubusercontent.com/Sefaria/Sefaria-Project/898feda78d1bd6b24f66305081a54c8cf36406be/docs/openAPI.json",
    );
  });

  it("does not change committed inputs when refresh networking fails", async () => {
    const sourcePath = resolve(packageRoot, "openapi/source.json");
    const before = await readFile(sourcePath, "utf8");
    const failure = new TypeError("network unavailable");

    await expect(
      refreshOpenApi(
        "898feda78d1bd6b24f66305081a54c8cf36406be",
        async () => {
          throw failure;
        },
        packageRoot,
      ),
    ).rejects.toBe(failure);
    expect(await readFile(sourcePath, "utf8")).toBe(before);
  });

  it("rolls back every published output when refresh publication fails", async () => {
    const temporaryParent = await mkdtemp(
      resolve(tmpdir(), "sefaria-refresh-test-"),
    );
    const temporaryRoot = resolve(temporaryParent, "client");
    await mkdir(temporaryRoot, { recursive: true });
    try {
      await Promise.all([
        cp(resolve(packageRoot, "openapi"), resolve(temporaryRoot, "openapi"), {
          recursive: true,
        }),
        cp(
          resolve(packageRoot, "src/generated"),
          resolve(temporaryRoot, "src/generated"),
          { recursive: true },
        ),
      ]);
      const before = await snapshotRefreshOutputs(temporaryRoot);
      const failure = new Error("simulated publication failure");
      let renameCount = 0;

      await expect(
        refreshOpenApi(
          "a".repeat(40),
          async () =>
            new Response(upstream.slice(), {
              status: 200,
              headers: { "content-type": "application/json" },
            }),
          temporaryRoot,
          {
            renamePath: async (oldPath, newPath) => {
              renameCount += 1;
              if (renameCount === 4) {
                throw failure;
              }
              await rename(oldPath, newPath);
            },
          },
        ),
      ).rejects.toBe(failure);

      expect(renameCount).toBe(4);
      expect(await snapshotRefreshOutputs(temporaryRoot)).toEqual(before);
      expect(
        (await readdir(temporaryParent)).filter((name) =>
          name.startsWith(".sefaria-client-refresh-"),
        ),
      ).toEqual([]);
    } finally {
      await rm(temporaryParent, { recursive: true, force: true });
    }
  }, 15_000);

  it("retains recovery files when refresh rollback fails", async () => {
    const temporaryParent = await mkdtemp(
      resolve(tmpdir(), "sefaria-refresh-test-"),
    );
    const temporaryRoot = resolve(temporaryParent, "client");
    await mkdir(temporaryRoot, { recursive: true });
    try {
      await Promise.all([
        cp(resolve(packageRoot, "openapi"), resolve(temporaryRoot, "openapi"), {
          recursive: true,
        }),
        cp(
          resolve(packageRoot, "src/generated"),
          resolve(temporaryRoot, "src/generated"),
          { recursive: true },
        ),
      ]);
      let renameCount = 0;
      const publicationFailure = new Error("simulated publication failure");
      const restorationFailure = new Error("simulated restoration failure");

      const refresh = refreshOpenApi(
        "a".repeat(40),
        async () =>
          new Response(upstream.slice(), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        temporaryRoot,
        {
          renamePath: async (oldPath, newPath) => {
            renameCount += 1;
            if (renameCount === 4) {
              throw publicationFailure;
            }
            await rename(oldPath, newPath);
          },
          restorePath: async () => {
            throw restorationFailure;
          },
        },
      );

      await expect(refresh).rejects.toSatisfy(
        (error: unknown) =>
          error instanceof AggregateError &&
          error.errors.includes(publicationFailure) &&
          error.errors.includes(restorationFailure) &&
          error.message.includes(".sefaria-client-refresh-backup-"),
      );

      const recoveryDirectories = (await readdir(temporaryParent)).filter(
        (name) => name.startsWith(".sefaria-client-refresh-backup-"),
      );
      expect(recoveryDirectories).toHaveLength(1);
      expect(
        await readdir(resolve(temporaryParent, recoveryDirectories[0]!)),
      ).not.toHaveLength(0);
    } finally {
      await rm(temporaryParent, { recursive: true, force: true });
    }
  }, 15_000);
});

describe("reviewed Core corrections", () => {
  function correctedCore(): JsonObject {
    return core;
  }

  it("lets null match at most one branch of every oneOf", () => {
    const schemas = (core.components as JsonObject).schemas as JsonObject;
    const schemaPrefix = "#/components/schemas/";
    const acceptsNull = (branch: JsonObject): boolean => {
      const target =
        typeof branch.$ref === "string" && branch.$ref.startsWith(schemaPrefix)
          ? (schemas[branch.$ref.slice(schemaPrefix.length)] as JsonObject)
          : branch;
      return target.nullable === true;
    };
    const ambiguous: string[] = [];
    const visit = (value: unknown, path: string): void => {
      if (Array.isArray(value)) {
        value.forEach((item, index) => visit(item, `${path}/${index}`));
        return;
      }
      if (value === null || typeof value !== "object") {
        return;
      }
      const record = value as JsonObject;
      if (
        Array.isArray(record.oneOf) &&
        (record.oneOf as JsonObject[]).filter(acceptsNull).length > 1
      ) {
        ambiguous.push(path);
      }
      for (const [key, child] of Object.entries(record)) {
        visit(child, `${path}/${key}`);
      }
    };

    visit(core, "");

    expect(ambiguous).toEqual([]);
  });

  it("generates no union branch that accepts any value", () => {
    const zod = artifacts.get("src/generated/zod.gen.ts") ?? "";
    const anyValueBranches = [
      ...zod.matchAll(/(?:\[|, |^ +)z\.unknown\(\)(?=,|\])/gm),
    ].map(({ index }) => zod.slice(0, index).split("\n").length);

    expect(anyValueBranches).toEqual([]);
  });

  it("renames the versions route parameter and JSON content type", () => {
    const core = correctedCore();
    const versions = (core.paths as JsonObject)[
      "/api/texts/versions/{tref}"
    ] as JsonObject;
    expect((versions.parameters as JsonObject[])[0]?.name).toBe("tref");
    const responses = ((versions.get as JsonObject).responses as JsonObject)[
      "200"
    ] as JsonObject;
    expect(Object.keys(responses.content as object)).toEqual([
      "application/json",
    ]);
    expect(
      JSON.stringify(
        ((responses.content as JsonObject)["application/json"] as JsonObject)
          .schema,
      ),
    ).toContain("#/components/schemas/CoreErrorResponse");
    const schemas = (core.components as JsonObject).schemas as JsonObject;
    expect(
      (schemas.CoreVersionMetadata as JsonObject).properties,
    ).toMatchObject({
      versionSource: { type: "string", nullable: true },
      status: { type: "string", nullable: true },
    });
    expect((schemas.VersionJSON as JsonObject).allOf).toEqual([
      { $ref: "#/components/schemas/CoreVersionMetadata" },
    ]);
    expect((schemas.versionData as JsonObject).allOf).toEqual([
      { $ref: "#/components/schemas/CoreVersionMetadata" },
    ]);
  });

  it("reuses sheet topic fields without adding count to every topic", () => {
    const schemas = (correctedCore().components as JsonObject)
      .schemas as JsonObject;
    expect((schemas.SheetTopicJSON as JsonObject).allOf).toEqual([
      { $ref: "#/components/schemas/CoreSheetTopic" },
    ]);
    expect((schemas.UserSheetTagJSON as JsonObject).allOf).toEqual([
      { $ref: "#/components/schemas/CoreSheetTopic" },
      {
        type: "object",
        properties: { count: { type: "integer" } },
      },
    ]);
  });

  it("models stored sheet summary variants used by documented examples", () => {
    const schemas = (correctedCore().components as JsonObject)
      .schemas as JsonObject;
    const sheet = schemas.SheetsJSON as JsonObject;
    const properties = sheet.properties as JsonObject;
    expect((properties.id as JsonObject).oneOf).toEqual([
      { type: "integer" },
      { type: "string" },
    ]);
    expect(properties.via).toEqual({
      description: expect.any(String),
      oneOf: [
        { type: "integer" },
        { type: "string" },
        { type: "string", nullable: true, enum: [null] },
      ],
    });
    expect(properties.options).toMatchObject({
      nullable: true,
      oneOf: [
        { type: "object" },
        {
          type: "array",
          maxItems: 0,
        },
      ],
    });

    const allSheets = schemas.AllSheetsJSON as JsonObject;
    const items = (
      ((allSheets.properties as JsonObject).sheets as JsonObject)
        .items as JsonObject
    ).properties as JsonObject;
    expect(items.created).not.toHaveProperty("format");
    expect(items.published).not.toHaveProperty("format");
  });

  it("requires related links and sheets and reuses the corrected link objects", () => {
    const core = correctedCore();
    const schemas = (core.components as JsonObject).schemas as JsonObject;
    const response = (
      (
        ((core.paths as JsonObject)["/api/related/{tref}"] as JsonObject)
          .get as JsonObject
      ).responses as JsonObject
    )["200"] as JsonObject;
    const related = schemas.RelatedJSON as JsonObject;
    const properties = related.properties as JsonObject;

    expect(
      ((response.content as JsonObject)["application/json"] as JsonObject)
        .schema,
    ).toEqual({ $ref: "#/components/schemas/CoreRelatedResponse" });
    expect(schemas.CoreRelatedResponse).toEqual({
      oneOf: [
        { $ref: "#/components/schemas/RelatedJSON" },
        { $ref: "#/components/schemas/CoreErrorResponse" },
      ],
    });
    expect(related.required).toEqual(["links", "sheets"]);
    expect((properties.links as JsonObject).items).toEqual({
      oneOf: [
        { $ref: "#/components/schemas/CoreLinkObject" },
        { $ref: "#/components/schemas/CoreSheetLinkObject" },
      ],
    });
    expect((properties.sheets as JsonObject).items).toEqual({
      $ref: "#/components/schemas/SheetsJSON",
    });
  });

  it("documents v3 repeatable versions, errors, and nullable recursive text values", () => {
    const core = correctedCore();
    const pathItem = (core.paths as JsonObject)[
      "/api/v3/texts/{tref}"
    ] as JsonObject;
    const operation = pathItem.get as JsonObject;
    expect(Object.keys(operation.responses as object)).toEqual([
      "200",
      "400",
      "403",
      "404",
    ]);
    expect((pathItem.parameters as JsonObject[])[0]).toMatchObject({
      name: "version",
      schema: { type: "array", items: { type: "string" } },
      style: "form",
      explode: true,
    });
    const schemas = (core.components as JsonObject).schemas as JsonObject;
    const textValue = schemas.CoreV3TextValue as JsonObject;
    expect(textValue).not.toHaveProperty("nullable");
    expect(
      (textValue.oneOf as JsonObject[]).find(
        ({ nullable }) => nullable === true,
      ),
    ).toEqual({
      type: "string",
      nullable: true,
      enum: [null],
    });
    expect(artifacts.get("src/generated/zod.gen.ts")).toContain(
      "zCoreV3TextValue",
    );
    expect(artifacts.get("src/generated/types.gen.ts")).toContain(
      "string | Array<CoreV3TextValue> | null",
    );
    expect(artifacts.get("src/generated/zod.gen.ts")).toContain(
      "versionTitle: z.string()",
    );
    expect(
      artifacts.get("src/generated/zod.gen.ts")?.match(/\.strict\(\)/g)?.length,
    ).toBe(9);
  });

  it("models asynchronous citation detection and its nullable failed matches", () => {
    const core = correctedCore();
    const paths = core.paths as JsonObject;
    const findRefs = (paths["/api/find-refs"] as JsonObject).post as JsonObject;
    const responses = findRefs.responses as JsonObject;
    const schemas = (core.components as JsonObject).schemas as JsonObject;
    const match = schemas.CoreFindRefsMatch as JsonObject;
    const refs = (match.properties as JsonObject).refs as JsonObject;
    const section = schemas.CoreFindRefsSection as JsonObject;
    const refData = (section.properties as JsonObject).refData as JsonObject;

    expect(responses).not.toHaveProperty("200");
    expect(responses).toHaveProperty("202");
    expect(findRefs.parameters).toEqual([
      expect.objectContaining({ name: "with_text", in: "query" }),
      expect.objectContaining({ name: "debug", in: "query" }),
      expect.objectContaining({ name: "max_segments", in: "query" }),
    ]);
    expect(refs).toMatchObject({ type: "array", nullable: true });
    expect(refData).toHaveProperty(
      "additionalProperties.$ref",
      "#/components/schemas/CoreFindRefsReferenceData",
    );
    expect(artifacts.get("src/generated/types.gen.ts")).toContain(
      "refs: Array<Ref> | null",
    );
  });

  it("models ref parse failure and conditional success fields", () => {
    const core = correctedCore();
    const schemas = (core.components as JsonObject).schemas as JsonObject;
    const response = schemas.CoreRefResponse as JsonObject;
    const failure = (response.oneOf as JsonObject[])[0] as JsonObject;
    expect(
      ((failure.properties as JsonObject).is_ref as JsonObject).enum,
    ).toEqual([false]);
    expect(JSON.stringify(schemas.CoreRefNavigation)).toContain("first_subref");
    const description = (
      ((core.paths as JsonObject)["/api/ref/{tref}"] as JsonObject)
        .get as JsonObject
    ).description;
    expect(description).toContain(
      "Navigation fields depend on node type and reference depth.",
    );
    expect(description).toContain(
      "`SheetNode` responses omit `first_available_section_ref` and previous/next navigation",
    );
    expect(description).toContain("include `first_subref` and `last_subref`");
    expect(description).not.toContain(
      "All types include `navigation_refs` with `shortest_path_to_root`",
    );
  });

  it("adds index query options and the HTTP 200 error union", () => {
    const core = correctedCore();
    const operation = (
      (core.paths as JsonObject)["/api/v2/index/{title}"] as JsonObject
    ).get as JsonObject;
    expect(
      (operation.parameters as JsonObject[]).map(({ name }) => name),
    ).toEqual(["title", "with_content_counts", "with_related_topics"]);
    const schemas = (core.components as JsonObject).schemas as JsonObject;
    const index = schemas.CoreIndexResponse as JsonObject;
    expect(JSON.stringify(index)).toContain(
      '"$ref":"#/components/schemas/CoreErrorResponse"',
    );
    const indexSchema = schemas.IndexJSON as JsonObject;
    expect(JSON.stringify(indexSchema)).toContain("firstSectionRef");
    expect(JSON.stringify(indexSchema)).toContain("relatedTopics");
    expect(indexSchema.required).toEqual(["title", "categories", "schema"]);
  });

  it("separates calendar parasha successes from HTTP 200 error objects", () => {
    const core = correctedCore();
    const schemas = (core.components as JsonObject).schemas as JsonObject;
    const success = schemas.CalendarParashaTopicJSON as JsonObject;
    expect(success.required).toEqual(["ref"]);
    const response = schemas.CoreCalendarParashaTopicResponse as JsonObject;
    expect(response.oneOf).toEqual([
      { $ref: "#/components/schemas/CalendarParashaTopicJSON" },
      { $ref: "#/components/schemas/CoreErrorResponse" },
    ]);
    const operation = (
      (core.paths as JsonObject)["/api/calendars/topics/parasha"] as JsonObject
    ).get as JsonObject;
    expect(
      (
        ((operation.responses as JsonObject)["200"] as JsonObject)
          .content as JsonObject
      )["application/json"],
    ).toMatchObject({
      schema: { $ref: "#/components/schemas/CoreCalendarParashaTopicResponse" },
    });
  });

  it("models shape wire controls and leaf, collapsed, or error records", () => {
    const core = correctedCore();
    const shape = (core.paths as JsonObject)[
      "/api/shape/{title}"
    ] as JsonObject;
    expect((shape.parameters as JsonObject[]).map(({ name }) => name)).toEqual([
      "title",
      "dependents",
    ]);
    expect((shape.parameters as JsonObject[])[1]).toMatchObject({
      schema: { type: "string", enum: ["0", "1"] },
    });
    const text = JSON.stringify(core);
    expect(text).toContain('"CoreShapeLeafRecord"');
    expect(text).toContain('"CoreShapeCollapsedRecord"');
    expect(text).toContain('"CoreShapeRecord"');
    expect(text).toContain('"section"');
    expect(
      JSON.stringify(
        (
          (
            ((shape.get as JsonObject).responses as JsonObject)[
              "200"
            ] as JsonObject
          ).content as JsonObject
        )["application/json"],
      ),
    ).not.toContain('"ShapeJSON"');

    const correctedExamples = (
      (
        (
          ((shape.get as JsonObject).responses as JsonObject)[
            "200"
          ] as JsonObject
        ).content as JsonObject
      )["application/json"] as JsonObject
    ).examples as JsonObject;
    const upstreamDocument = JSON.parse(
      new TextDecoder().decode(upstream),
    ) as JsonObject;
    const upstreamExamples = (
      (
        (
          (
            (
              (upstreamDocument.paths as JsonObject)[
                "/api/shape/{title}"
              ] as JsonObject
            ).get as JsonObject
          ).responses as JsonObject
        )["200"] as JsonObject
      ).content as JsonObject
    )["application/json"] as JsonObject;

    for (const name of ["Simple Text", "Complex Text"]) {
      const corrected = correctedExamples[name] as JsonObject;
      const original = (
        (upstreamExamples.examples as JsonObject)[name] as JsonObject
      ).value;
      expect(corrected.value).toEqual([original]);
      expect(corrected).not.toHaveProperty("x-sefaria-original-value");
    }
  });

  it("models link, sheet-link, nullable text, and whole-book error variants", () => {
    const corrected = correctedCore();
    const text = JSON.stringify(corrected);
    expect(text).toContain('"CoreLinkResponse"');
    expect(text).toContain('"CoreSheetLinkObject"');
    expect(text).toContain('"CoreStringArrayOrNull"');
    expect(text).toContain('"CoreLinksErrorResponse"');
    expect(text).toContain('"CoreErrorResponse"');
    expect(text).toContain('"displayedText"');
    expect(text).toContain('"en"');
    expect(text).toContain('"he"');
    expect(text).toContain('"400"');
    const links = (corrected.paths as JsonObject)[
      "/api/links/{tref}"
    ] as JsonObject;
    expect(
      ((links.get as JsonObject).parameters as JsonObject[])[2] as JsonObject,
    ).toMatchObject({
      name: "category",
      schema: { type: "array", items: { type: "string" } },
      style: "form",
      explode: true,
    });
    expect(((links.get as JsonObject).responses as JsonObject)["400"]).toEqual({
      description:
        "`with_text` is `1` and `tref` is above section level or spans more than one section.",
      content: {
        "application/json": {
          schema: { $ref: "#/components/schemas/CoreLinksErrorResponse" },
        },
      },
    });
  });
});
