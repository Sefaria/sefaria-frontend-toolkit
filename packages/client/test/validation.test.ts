import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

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
    // links_api at Sefaria ea37660 sets both fields on every 400 branch.
    const spanningSectionError =
      "with_text=1 supports refs within one section, such as a chapter or one side of a daf. Request a smaller ref, or set with_text to 0.  Alternatively, the whole database is available as a downloadable export.";
    expect(
      validateGetLinks400({ error: spanningSectionError, ref: "Micah 6-7" }),
    ).toBe(true);
    expect(validateGetLinks400({ error: spanningSectionError })).toBe(false);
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
