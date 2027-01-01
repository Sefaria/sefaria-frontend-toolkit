import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";
import { z } from "zod";

import type { ContractIssue } from "../src/contract-error.js";
import {
  applyFormalOverlay,
  collectApiOperations,
  extractApiDocument,
  loadCommittedInputs,
  type JsonObject,
} from "../scripts/generate-openapi.js";
import {
  validateGetAsyncTaskStatus200,
  validateGetAsyncTaskStatus202,
  validateGetAsyncTaskStatus500,
  validateGetCalendarParashaTopic200,
  validateGetIndexV2200,
  validateGetLinks200,
  validateGetLinks400,
  validateGetLexiconEntry200,
  validateGetLexiconEntry404,
  validateGetLexiconEntry409,
  validateGetRef200,
  validateGetRef404,
  validateGetShape200,
  validateGetTextVersions200,
  validateGetV3Texts200,
  validateGetV3Texts400,
  validateGetV3Texts404,
  validatePostFindRefs202,
} from "../src/generated/response-validators.gen.js";
import {
  zCoreFindRefsResponse,
  zCoreSheetLinkObject,
  zCoreStringArrayOrNull,
  zCoreV3AvailableVersion,
  zCoreV3TextValue,
  zCoreV3Version,
  zSemanticSearchPostData,
  zSheetsJson,
} from "../src/generated/zod.gen.js";
import {
  getResponseContract,
  validateExternalResponse,
} from "../src/validation.js";

const fixtureRoot = resolve(import.meta.dirname, "fixtures");
const previouslyQualifiedOperationIds = new Set([
  "get-v3-texts",
  "get-versions",
  "get-ref",
  "get-index-v2",
  "get-shape",
  "get-links",
  "post-find-refs",
  "get-async-task-status",
]);

async function readFixture(name: string): Promise<unknown> {
  return JSON.parse(
    await readFile(resolve(fixtureRoot, name), "utf8"),
  ) as unknown;
}

describe("public generated response validators", () => {
  it("preserves the complete captured lexicon payload at the external boundary", async () => {
    const payload = await readFixture("lexicon-entry-bdb-2026-11-12.json");
    const contract = getResponseContract({
      method: "GET",
      path: "/api/lexicon-entry/{lexicon}/{headword}",
      status: 200,
    });
    expect(contract?.schema?.parse(payload)).toEqual(payload);
  });

  it("preserves every captured collection-sheet link field when parsed", async () => {
    const payload = (await readFixture(
      "related-sheet-links-2026-12-20.json",
    )) as { links: Record<string, unknown>[] };
    const sheetLinks = payload.links.filter((link) => "isSheet" in link);

    expect(sheetLinks).toHaveLength(2);
    for (const link of sheetLinks) {
      expect(zCoreSheetLinkObject.parse(link)).toEqual(link);
    }
  });

  it("keeps lexicon wrapper and error fields optional without accepting malformed fields", () => {
    for (const payload of [{}, { entry: {} }, { content_attr_names: [] }]) {
      expect(validateGetLexiconEntry200(payload)).toBe(true);
    }
    for (const entry of [null, [], "entry", 3]) {
      expect(validateGetLexiconEntry200({ entry })).toBe(false);
    }
    expect(validateGetLexiconEntry200({ content_attr_names: [3] })).toBe(false);
    expect(validateGetLexiconEntry200({ content_attr_names: "content" })).toBe(
      false,
    );
    for (const validate of [
      validateGetLexiconEntry404,
      validateGetLexiconEntry409,
    ]) {
      expect(validate({})).toBe(true);
      expect(validate({ error: "missing" })).toBe(true);
      expect(validate({ error: 3 })).toBe(false);
      expect(validate({ error: null })).toBe(false);
    }
  });

  it("distinguishes the dated calendar invalid-parameter response from a successful parasha", async () => {
    const error = await readFixture("calendar-parasha-error-2026-09-29.json");
    const contract = getResponseContract({
      method: "GET",
      path: "/api/calendars/topics/parasha",
      status: 200,
    });

    expect(contract?.schema?.safeParse(error)).toMatchObject({
      success: true,
      data: error,
    });
    expect(validateGetCalendarParashaTopic200(error)).toBe(true);
    expect(validateGetCalendarParashaTopic200({})).toBe(false);
    expect(validateGetCalendarParashaTopic200({ error: 3 })).toBe(false);
    expect(validateGetCalendarParashaTopic200({ ref: "Micah 6:8" })).toBe(true);
  });

  it("validates every documented JSON response example", async () => {
    const inputs = await loadCommittedInputs();
    const api = extractApiDocument(
      await applyFormalOverlay(
        JSON.parse(
          new TextDecoder().decode(inputs.upstreamBytes),
        ) as JsonObject,
        inputs.overlay,
      ),
    );

    for (const operation of collectApiOperations(api)) {
      if (previouslyQualifiedOperationIds.has(operation.operationId)) {
        continue;
      }
      const pathItem = (api.paths as JsonObject)[operation.path] as JsonObject;
      const responses = (pathItem[operation.method] as JsonObject)
        .responses as JsonObject;
      for (const [statusText, declared] of Object.entries(responses)) {
        const reference = (declared as JsonObject).$ref;
        const response =
          typeof reference === "string"
            ? (((api.components as JsonObject).responses as JsonObject)[
                reference.replace("#/components/responses/", "")
              ] as JsonObject)
            : (declared as JsonObject);
        const content = response.content as JsonObject;
        const json = content["application/json"] as JsonObject | undefined;
        if (json === undefined) {
          continue;
        }
        const contract = getResponseContract({
          method: operation.method,
          path: operation.path,
          status: Number(statusText),
        });
        expect(contract?.bodyType).toBe("json");
        expect(contract?.schema).toBeDefined();
        const examples = json.examples as JsonObject | undefined;
        for (const [name, example] of Object.entries(examples ?? {})) {
          expect(
            contract?.schema?.safeParse((example as JsonObject).value),
            `${operation.method.toUpperCase()} ${operation.path} ${statusText} example ${name}`,
          ).toMatchObject({ success: true });
        }
      }
    }
  });

  it("validates every corrected shape response example", async () => {
    const inputs = await loadCommittedInputs();
    const core = extractApiDocument(
      await applyFormalOverlay(
        JSON.parse(
          new TextDecoder().decode(inputs.upstreamBytes),
        ) as JsonObject,
        inputs.overlay,
      ),
    ) as {
      paths: {
        "/api/shape/{title}": {
          get: {
            responses: {
              "200": {
                content: {
                  "application/json": {
                    examples: Record<string, { value: unknown }>;
                  };
                };
              };
            };
          };
        };
      };
    };
    const examples =
      core.paths["/api/shape/{title}"].get.responses["200"].content[
        "application/json"
      ].examples;

    for (const [name, example] of Object.entries(examples)) {
      expect(Array.isArray(example.value), name).toBe(true);
      expect(validateGetShape200(example.value), name).toBe(true);
    }
  });

  it("validates every documented Core success and error shape", async () => {
    const v3 = await readFixture("v3-text-spanning-2026-08-29.json");

    expect(validateGetV3Texts200(v3)).toBe(true);
    expect(validateGetV3Texts400({ error: "invalid format" })).toBe(true);
    expect(validateGetV3Texts404({ error: "unknown ref" })).toBe(true);
    expect(validateGetTextVersions200([])).toBe(true);
    expect(
      validateGetTextVersions200({ error: "invalid text reference" }),
    ).toBe(true);
    expect(validateGetRef200({ is_ref: false })).toBe(true);
    expect(validateGetRef404({ error: "unexpected parse failure" })).toBe(true);
    expect(
      validateGetIndexV2200({
        title: "Genesis",
        categories: ["Tanakh", "Torah"],
        schema: {},
        firstSectionRef: "Genesis 1",
        relatedTopics: [],
      }),
    ).toBe(true);
    expect(validateGetIndexV2200({ error: "unknown index" })).toBe(true);
    expect(
      validateGetShape200([
        {
          section: "Torah",
          heTitle: "Bereshit",
          title: "Genesis",
          length: 50,
          chapters: [31, 25],
          book: "Genesis",
          heBook: "Bereshit",
        },
      ]),
    ).toBe(true);
    expect(
      validateGetShape200([
        {
          isComplex: true,
          section: "Minor Tractates",
          length: 2,
          chapters: [
            {
              section: "Minor Tractates",
              heTitle: "Derekh Eretz",
              title: "Derekh Eretz",
              length: 2,
              chapters: [1, 1],
              book: "Derekh Eretz",
              heBook: "Derekh Eretz",
            },
          ],
          book: "Derekh Eretz",
          heBook: "Derekh Eretz",
        },
      ]),
    ).toBe(true);
    expect(validateGetShape200({ error: "unknown category" })).toBe(true);
    expect(validateGetLinks200([])).toBe(true);
    expect(validateGetLinks200({ error: "invalid link reference" })).toBe(true);
    expect(
      validateGetLinks200([
        {
          _id: "5c7e6861a5b958ffd6ec3f02",
          id: "160619",
          type: "sheet",
          anchorRef: "Micah 6:8",
          anchorRefExpanded: ["Micah 6:8"],
          isSheet: true,
          index_title: "Sheet",
          category: "Sheets",
          collectiveTitle: { en: "Sheet", he: "Sheet" },
          sourceRef: "Sheet",
          sourceHeRef: "Sheet",
          dateCreated: null,
          combined_score: 0,
        },
      ]),
    ).toBe(true);
    expect(
      validateGetLinks400({
        error: "with_text is not supported for whole-book refs.",
        ref: "Genesis",
      }),
    ).toBe(true);
    expect(
      validatePostFindRefs202(
        await readFixture("find-refs-enqueued-2026-09-06.json"),
      ),
    ).toBe(true);
    expect(
      validateGetAsyncTaskStatus200(
        await readFixture("find-refs-success-2026-09-06.json"),
      ),
    ).toBe(true);
    expect(
      validateGetAsyncTaskStatus202({
        task_id: "task",
        state: "PENDING",
        ready: false,
      }),
    ).toBe(true);
    expect(
      validateGetAsyncTaskStatus500({
        task_id: "task",
        state: "FAILURE",
        ready: true,
        error: "failed",
      }),
    ).toBe(true);
  });

  it("preserves link and shape requiredness through reusable schemas", () => {
    expect(
      validateGetLinks200([
        {
          isSheet: true,
          index_title: "Sheet",
          category: "Sheets",
          collectiveTitle: { en: "Sheet" },
          sourceRef: "A sheet title",
          sourceHeRef: "A sheet title",
        },
      ]),
    ).toBe(false);
    expect(
      validateGetShape200([
        {
          isComplex: true,
          section: "Minor Tractates",
          length: 2,
          chapters: [],
          book: "Derekh Eretz",
          heBook: "Derekh Eretz",
        },
      ]),
    ).toBe(true);
    expect(
      validateGetShape200([
        {
          section: "Torah",
          heTitle: "Bereshit",
          length: 50,
          chapters: [31],
          book: "Genesis",
          heBook: "Bereshit",
        },
      ]),
    ).toBe(false);
  });

  it("validates the known find-refs result separately from generic task success", async () => {
    const success = (await readFixture(
      "find-refs-success-2026-09-06.json",
    )) as { result: unknown };

    expect(zCoreFindRefsResponse.safeParse(success.result).success).toBe(true);
    expect(zCoreFindRefsResponse.safeParse({ unrelated: true }).success).toBe(
      false,
    );
    expect(
      zCoreFindRefsResponse.safeParse({
        title: { results: [], refData: {} },
        body: {
          results: [
            {
              startChar: 0,
              endChar: 4,
              text: "Nope",
              linkFailed: true,
              refs: null,
            },
          ],
          refData: {},
        },
      }).success,
    ).toBe(true);
  });

  it("validates preserved schema-driving live probes", async () => {
    await expect(
      Promise.all([
        readFixture("versions-nullable-2026-08-30.json").then(
          validateGetTextVersions200,
        ),
        readFixture("versions-error-2026-08-30.json").then(
          validateGetTextVersions200,
        ),
        readFixture("shape-genesis-2026-08-30.json").then(validateGetShape200),
        readFixture("shape-error-2026-08-30.json").then(validateGetShape200),
        readFixture("links-error-2026-08-30.json").then(validateGetLinks200),
        readFixture("links-targum-2026-08-30.json").then(validateGetLinks200),
        readFixture("ref-sheet-2026-08-30.json").then(validateGetRef200),
      ]),
    ).resolves.toEqual([true, true, true, true, true, true, true]);
  });

  it("accepts recursive nullable text and link values", () => {
    expect(zCoreStringArrayOrNull.safeParse(null).success).toBe(true);
    expect(zCoreV3TextValue.safeParse(null).success).toBe(true);
    expect(zCoreStringArrayOrNull.safeParse(42).success).toBe(false);
    expect(zCoreV3TextValue.safeParse({ text: "wrong" }).success).toBe(false);
    expect(
      validateGetLinks200([
        {
          _id: "1",
          index_title: "Rashi on Genesis",
          category: "Commentary",
          type: "commentary",
          ref: "Rashi on Genesis 1:1:1",
          anchorRef: "Genesis 1:1",
          anchorRefExpanded: ["Genesis 1:1"],
          sourceRef: "Rashi on Genesis 1:1:1",
          sourceHeRef: "Rashi on Genesis 1:1:1",
          anchorVerse: 1,
          sourceHasEn: false,
          commentaryNum: 1.0001,
          collectiveTitle: { en: "Rashi", he: "Rashi" },
          text: [null, ["nested"]],
          versionTitle: null,
          displayedText: { en: "Introduction", he: "Introduction" },
        },
      ]),
    ).toBe(true);
  });

  it("does not add a result_limit that would override a deprecated semantic-search limit", () => {
    const body = { query: "mercy", limit: 2 };

    expect(zSemanticSearchPostData.parse(body)).not.toHaveProperty(
      "result_limit",
    );
  });

  it("validates only supported sheet options representations", () => {
    expect(zSheetsJson.safeParse({ options: {} }).success).toBe(true);
    expect(zSheetsJson.safeParse({ options: [] }).success).toBe(true);
    expect(zSheetsJson.safeParse({ options: null }).success).toBe(true);
    expect(zSheetsJson.safeParse({ options: 42 }).success).toBe(false);
    expect(
      zSheetsJson.safeParse({ options: { language: "klingon" } }).success,
    ).toBe(false);
    expect(zSheetsJson.safeParse({ options: [1] }).success).toBe(false);
  });

  it.each([[{}], [[]], [true], [1.5]])(
    "rejects the sheet via value %j",
    (via) => {
      expect(zSheetsJson.safeParse({ via }).success).toBe(false);
    },
  );

  it("enforces generated required, strict, and minProperties constraints", async () => {
    expect(
      zCoreV3AvailableVersion.safeParse({
        actualLanguage: "he",
        languageFamilyName: "hebrew",
        isSource: true,
        isPrimary: true,
        direction: "rtl",
      }).success,
    ).toBe(false);
    expect(
      zCoreV3Version.safeParse({
        actualLanguage: "he",
        languageFamilyName: "hebrew",
        isSource: true,
        isPrimary: true,
        direction: "rtl",
        text: "text",
      }).success,
    ).toBe(false);
    expect(validateGetRef200({ is_ref: false, unexpected: true })).toBe(false);

    const v3 = JSON.parse(
      await readFile(
        resolve(fixtureRoot, "v3-text-spanning-2026-08-29.json"),
        "utf8",
      ),
    ) as { warnings: unknown[] };
    v3.warnings = [{}];
    expect(validateGetV3Texts200(v3)).toBe(false);

    expect(
      validateGetIndexV2200({
        title: "Genesis",
        categories: ["Tanakh", "Torah"],
        schema: {},
        authors: [
          {
            en: "Author",
            unknown: "not allowed",
          },
        ],
      }),
    ).toBe(false);
  });

  it("returns structured issues for invalid external JSON", () => {
    const result = validateExternalResponse(
      {
        method: "GET",
        path: "/api/v3/texts/{tref}",
        status: 200,
      },
      { versions: "wrong" },
    );

    expect(result.valid).toBe(false);
    if (result.valid) {
      throw new Error("Expected external validation to fail.");
    }
    expect(result.issues.length).toBeGreaterThan(0);
    expect(
      result.issues.some((issue) => issue.instancePath === "/versions"),
    ).toBe(true);
    expect(result.issues.every((issue) => issue.schemaPath.length > 0)).toBe(
      true,
    );
  });

  it.each([200, 400, 404] as const)(
    "selects the generated v3 texts validator for status %s",
    async (status) => {
      const value =
        status === 200
          ? await readFixture("v3-text-spanning-2026-08-29.json")
          : { error: `HTTP ${status}` };

      expect(
        validateExternalResponse(
          {
            method: "GET",
            path: "/api/v3/texts/{tref}",
            status,
          },
          value,
        ),
      ).toEqual({ valid: true, issues: [] });
    },
  );
});

const linksSelector = {
  method: "GET",
  path: "/api/links/{tref}",
  status: 200,
} as const;
const linksFixture = "links-connections-preview-2026-09-06.json";

function setPath(
  root: unknown,
  path: readonly (string | number)[],
  replacement: unknown,
): void {
  let parent: unknown = root;
  for (const segment of path.slice(0, -1)) {
    if (typeof parent !== "object" || parent === null) {
      throw new Error(`No container at ${segment}.`);
    }
    parent = Reflect.get(parent, segment);
  }
  if (typeof parent !== "object" || parent === null) {
    throw new Error(`No container for ${path.join("/")}.`);
  }
  Reflect.set(parent, path.at(-1) ?? "", replacement);
}

async function corruptedFixture(
  name: string,
  path: readonly (string | number)[],
  replacement: unknown,
): Promise<unknown> {
  const root = await readFixture(name);
  setPath(root, path, replacement);
  return root;
}

function failedIssues(
  result: ReturnType<typeof validateExternalResponse>,
): readonly ContractIssue[] {
  if (result.valid) {
    throw new Error("Expected validation to fail.");
  }
  return result.issues;
}

function located(issues: readonly ContractIssue[]) {
  return issues.map(({ instancePath, keyword, unionBranches }) =>
    unionBranches === undefined
      ? { instancePath, keyword }
      : { instancePath, keyword, unionBranches },
  );
}

const root0 = { instancePath: "", index: 0, count: 2 } as const;
const root1 = { instancePath: "", index: 1, count: 2 } as const;

describe("union validation diagnostics", () => {
  it("leaves non-union issues unchanged", async () => {
    const issues = failedIssues(
      validateExternalResponse(
        { method: "GET", path: "/api/v3/texts/{tref}", status: 200 },
        await corruptedFixture(
          "v3-text-spanning-2026-08-29.json",
          ["versions"],
          "wrong",
        ),
      ),
    );

    expect(issues).toEqual([
      {
        instancePath: "/versions",
        schemaPath:
          "/paths/~1api~1v3~1texts~1{tref}/get/responses/200/content/application~1json/schema",
        keyword: "invalid_type",
        message: "Invalid input: expected array, received string",
      },
    ]);
    expect(Object.hasOwn(issues[0] ?? {}, "unionBranches")).toBe(false);
  });

  it("reports a nested object field inside a union array item with its attempts", async () => {
    const value = await corruptedFixture(
      linksFixture,
      [1, "collectiveTitle", "en"],
      5,
    );
    const item = { instancePath: "/1", index: 0, count: 2 } as const;
    const sheet = { instancePath: "/1", index: 1, count: 2 } as const;

    const issues = failedIssues(validateExternalResponse(linksSelector, value));

    expect(located(issues)).toEqual([
      { instancePath: "", keyword: "invalid_union" },
      { instancePath: "/1", keyword: "invalid_union", unionBranches: [root0] },
      {
        instancePath: "/1/collectiveTitle/en",
        keyword: "invalid_type",
        unionBranches: [root0, item],
      },
      {
        instancePath: "/1/collectiveTitle/en",
        keyword: "invalid_type",
        unionBranches: [root0, sheet],
      },
      {
        instancePath: "/1/id",
        keyword: "invalid_type",
        unionBranches: [root0, sheet],
      },
      {
        instancePath: "/1/type",
        keyword: "invalid_value",
        unionBranches: [root0, sheet],
      },
      {
        instancePath: "/1/isSheet",
        keyword: "invalid_value",
        unionBranches: [root0, sheet],
      },
      {
        instancePath: "/1/dateCreated",
        keyword: "invalid_type",
        unionBranches: [root0, sheet],
      },
      {
        instancePath: "/1/combined_score",
        keyword: "invalid_type",
        unionBranches: [root0, sheet],
      },
    ]);
    expect(
      issues.every(
        (issue) =>
          issue.schemaPath === getResponseContract(linksSelector)?.schemaPath,
      ),
    ).toBe(true);
  });

  it("reports an array index once per attempt", async () => {
    const value = await corruptedFixture(
      linksFixture,
      [0, "anchorRefExpanded", 0],
      7,
    );

    const nested = located(
      failedIssues(validateExternalResponse(linksSelector, value)),
    ).filter((issue) => issue.instancePath === "/0/anchorRefExpanded/0");

    expect(nested).toEqual([
      {
        instancePath: "/0/anchorRefExpanded/0",
        keyword: "invalid_type",
        unionBranches: [root0, { instancePath: "/0", index: 0, count: 2 }],
      },
      {
        instancePath: "/0/anchorRefExpanded/0",
        keyword: "invalid_type",
        unionBranches: [root0, { instancePath: "/0", index: 1, count: 2 }],
      },
    ]);
  });

  it("expands each failing union item independently", async () => {
    const value = await corruptedFixture(linksFixture, [0, "anchorVerse"], "x");
    setPath(value, [3, "category"], 9);

    const issues = located(
      failedIssues(validateExternalResponse(linksSelector, value)),
    );

    expect(issues).toContainEqual({
      instancePath: "/0/anchorVerse",
      keyword: "invalid_type",
      unionBranches: [root0, { instancePath: "/0", index: 0, count: 2 }],
    });
    expect(issues).toContainEqual({
      instancePath: "/3/category",
      keyword: "invalid_type",
      unionBranches: [root0, { instancePath: "/3", index: 0, count: 2 }],
    });
  });

  it("omits an attempt rejected only for its JSON type", async () => {
    expect(
      located(
        failedIssues(validateExternalResponse(linksSelector, { foo: 1 })),
      ),
    ).toEqual([
      { instancePath: "", keyword: "invalid_union" },
      {
        instancePath: "/error",
        keyword: "invalid_type",
        unionBranches: [root1],
      },
    ]);
  });

  it("reports nested related-link fields through the related response union", async () => {
    const value = await corruptedFixture(
      "related-sheet-links-2026-12-20.json",
      ["links", 0, "anchorVerse"],
      "one",
    );

    expect(
      located(
        failedIssues(
          validateExternalResponse(
            { method: "GET", path: "/api/related/{tref}", status: 200 },
            value,
          ),
        ),
      ),
    ).toContainEqual({
      instancePath: "/links/0/anchorVerse",
      keyword: "invalid_type",
      unionBranches: [root0, { instancePath: "/links/0", index: 0, count: 2 }],
    });
  });

  it("escapes union branch keys as JSON Pointer segments", () => {
    const schema = z.union([
      z.object({ "a/b": z.object({ "c~d": z.string() }) }),
      z.string(),
    ]);

    expect(
      located(
        failedIssues(
          validateExternalResponse(
            linksSelector,
            { "a/b": { "c~d": 1 } },
            () => schema,
          ),
        ),
      ),
    ).toEqual([
      { instancePath: "", keyword: "invalid_union" },
      {
        instancePath: "/a~1b/c~0d",
        keyword: "invalid_type",
        unionBranches: [root0],
      },
    ]);
  });

  it("expands a union nested at the same path as its parent union", async () => {
    const links = getResponseContract(linksSelector)?.schema;
    if (links === undefined) {
      throw new Error("Expected the links validator.");
    }
    const schema = z.union([links, z.null()]);
    const value = await corruptedFixture(
      linksFixture,
      [1, "collectiveTitle", "en"],
      5,
    );

    expect(
      located(
        failedIssues(
          validateExternalResponse(linksSelector, value, () => schema),
        ),
      ),
    ).toContainEqual({
      instancePath: "/1/collectiveTitle/en",
      keyword: "invalid_type",
      unionBranches: [root0, root0, { instancePath: "/1", index: 0, count: 2 }],
    });
  });

  it("expands two different unions that fail at the same path", () => {
    const schema = z
      .union([z.object({ a: z.string() }), z.null()])
      .and(z.union([z.object({ b: z.string() }), z.null()]));

    const issues = located(
      failedIssues(
        validateExternalResponse(linksSelector, { a: 1, b: 1 }, () => schema),
      ),
    );

    expect(issues).toContainEqual({
      instancePath: "/a",
      keyword: "invalid_type",
      unionBranches: [root0],
    });
    expect(issues).toContainEqual({
      instancePath: "/b",
      keyword: "invalid_type",
      unionBranches: [root0],
    });
  });

  it("keeps distinct issues whose fields contain NUL characters", () => {
    const schema = z.union([
      z.object({
        a: z.string({ error: "b\0invalid_type\0c" }),
        "a\0invalid_type\0b": z.string({ error: "c" }),
      }),
      z.null(),
    ]);

    expect(
      located(
        failedIssues(
          validateExternalResponse(
            linksSelector,
            { a: 1, "a\0invalid_type\0b": 1 },
            () => schema,
          ),
        ),
      ),
    ).toHaveLength(3);
  });

  it("reports every relevant attempt when the failure is ambiguous", () => {
    const schema = z.union([
      z.object({ a: z.string() }),
      z.object({ b: z.number() }),
    ]);

    expect(
      located(
        failedIssues(
          validateExternalResponse(
            linksSelector,
            { a: 1, b: "x" },
            () => schema,
          ),
        ),
      ),
    ).toEqual([
      { instancePath: "", keyword: "invalid_union" },
      { instancePath: "/a", keyword: "invalid_type", unionBranches: [root0] },
      { instancePath: "/b", keyword: "invalid_type", unionBranches: [root1] },
    ]);
  });

  it.each([
    [
      "a primitive union",
      z.object({ text: z.union([z.string(), z.array(z.string())]) }),
      { text: 5 },
      "/text",
    ],
    [
      "an unmatched discriminator",
      z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("a") }),
        z.object({ kind: z.literal("b") }),
      ]),
      { kind: "z" },
      "/kind",
    ],
  ])("keeps one union issue for %s", (_name, schema, value, instancePath) => {
    const issues = failedIssues(
      validateExternalResponse(linksSelector, value, () => schema),
    );

    expect(located(issues)).toEqual([
      { instancePath, keyword: "invalid_union" },
    ]);
    expect(Object.hasOwn(issues[0] ?? {}, "unionBranches")).toBe(false);
  });
});
