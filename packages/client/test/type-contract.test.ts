import { createClient } from "@hey-api/client-fetch";
import type { z } from "zod";
import { describe, expect, expectTypeOf, it } from "vitest";

import {
  ai,
  calendars,
  collections,
  createSefariaClient,
  index,
  lexicon,
  misc,
  ref,
  related,
  sheets,
  term,
  text,
  topic,
  type ApiKeyError,
  type CoreFindRefsResponse,
  type CoreBilingualText,
  type CoreRelatedResponse,
  type GetAsyncTaskStatusResponses,
  type CoreErrorResponse,
  type CoreLinkDisplayMetadata,
  type CoreLinkObject,
  type CoreLinkResponse,
  type CoreLinksErrorResponse,
  type CoreShapeChapter,
  type CoreShapeCollapsedRecord,
  type CoreShapeLeafRecord,
  type CoreShapeMetadata,
  type CoreSheetLinkObject,
  type CoreStringArrayOrNull,
  type CoreV3TextValue,
  type SefariaCacheOptions,
  type SefariaClientOptions,
  type GetLinksErrors,
  type GetLinksData,
  type GetLinksResponses,
  type GetLexiconEntryData,
  type GetLexiconEntryErrors,
  type GetLexiconEntryResponses,
  type GetRelatedData,
  type GetRelatedResponses,
  type GetShapeData,
  type GetTextVersionsData,
  type GetV3TextsData,
  type GetVersionsData,
  type GetVersionsResponses,
  type PostFindRefsData,
  type PostFindRefsResponses,
  type PostKnnSearchData,
  type PostKnnSearchErrors,
  type PostKnnSearchResponses,
  type RelatedJson,
  type SemanticSearchPostData,
  type SemanticSearchResponse,
  type SheetsJson,
  type VersionJson,
  type zCoreFindRefsResponse,
  type zCoreShapeChapter,
  type zCoreShapeCollapsedRecord,
  type zCoreShapeLeafRecord,
  type zCoreStringArrayOrNull,
  type zCoreV3TextValue,
} from "../src/index.js";

describe("generated request and response contracts", () => {
  it("exposes all generated operations through tag namespaces", () => {
    expect([
      text,
      index,
      related,
      calendars,
      lexicon,
      topic,
      term,
      sheets,
      collections,
      misc,
      ref,
      ai,
    ]).toHaveLength(12);
    expect(Object.values(text)).toHaveLength(9);
    expect(Object.values(index)).toHaveLength(10);
    expect(Object.values(related)).toHaveLength(5);
    expect(Object.values(calendars)).toHaveLength(5);
    expect(Object.values(lexicon)).toHaveLength(3);
    expect(Object.values(topic)).toHaveLength(6);
    expect(Object.values(term)).toHaveLength(2);
    expect(Object.values(sheets)).toHaveLength(11);
    expect(Object.values(collections)).toHaveLength(3);
    expect(Object.values(misc)).toHaveLength(6);
    expect(Object.values(ref)).toHaveLength(1);
    expect(Object.values(ai)).toHaveLength(1);
  });

  it("exposes required lexicon path inputs, open optional entry data and distinct error statuses", () => {
    expectTypeOf<GetLexiconEntryData["path"]>().toEqualTypeOf<{
      lexicon: string;
      headword: string;
    }>();
    expectTypeOf<GetLexiconEntryResponses[200]>().toEqualTypeOf<{
      entry?: { [key: string]: unknown };
      content_attr_names?: string[];
    }>();
    expectTypeOf<keyof GetLexiconEntryErrors>().toEqualTypeOf<
      403 | 404 | 409
    >();
    expectTypeOf<GetLexiconEntryErrors[403]>().toEqualTypeOf<ApiKeyError>();
    expectTypeOf<GetLexiconEntryErrors[404]>().toEqualTypeOf<{
      error?: string;
    }>();
    expectTypeOf<GetLexiconEntryErrors[409]>().toEqualTypeOf<{
      error?: string;
    }>();
  });

  it("uses tref and typed query arguments", () => {
    const client = createSefariaClient();
    const unsafeClient = createClient();
    const compileRequests = () => {
      void text.getTextVersions({
        client,
        path: { tref: "Genesis 1:1" },
      });
      void text.getV3Texts({
        client,
        path: { tref: "Genesis 1:1" },
        query: { version: ["hebrew", "english|Test Version"] },
      });
      void index.getIndexV2({
        client,
        path: { title: "Genesis" },
        query: {
          with_content_counts: "1",
          with_related_topics: "0",
        },
      });
      void related.getLinks({
        client,
        path: { tref: "Genesis 1:1" },
        query: {
          category: ["Commentary", "Midrash"],
          with_sheet_links: "1",
          with_text: "0",
        },
      });
      void index.getShape({
        client,
        path: { title: "Tanakh" },
        query: { dependents: "1" },
      });
      void misc.postFindRefs({
        client,
        query: { with_text: "0", debug: "0", max_segments: 20 },
        body: {
          text: { title: "Demo", body: "Genesis 1:1" },
          lang: "en",
        },
      });
      void misc.getAsyncTaskStatus({
        client,
        path: { task_id: "task" },
      });
      void index.getShape({
        client,
        path: { title: "Tanakh" },
        query: {
          // @ts-expect-error depth is a deprecated no-op and is not exposed.
          depth: 2,
        },
      });

      void text.getTextVersions({
        client,
        path: {
          // @ts-expect-error The corrected path parameter is tref, not index.
          index: "Genesis",
        },
      });
      void ref.getRef({
        // @ts-expect-error SDK functions require the validated branded client.
        client: unsafeClient,
        path: { tref: "Genesis 1:1" },
      });
      void ref.getRef({
        client,
        path: { tref: "Genesis 1:1" },
        // @ts-expect-error Generated return types require fields response style.
        responseStyle: "data",
      });
      void ref.getRef({
        client,
        path: { tref: "Genesis 1:1" },
        // @ts-expect-error Callers cannot replace generated response validators.
        responseValidator: (value: unknown) => value,
      });
      void ref.getRef({
        client,
        path: { tref: "Genesis 1:1" },
        // @ts-expect-error SDK functions always parse documented JSON.
        parseAs: "text",
      });
      void ref.getRef({
        client,
        path: { tref: "Genesis 1:1" },
        // @ts-expect-error SDK functions return validated contract values.
        responseTransformer: async (value: unknown) => value,
      });
      // @ts-expect-error The public client does not expose mutable configuration.
      client.setConfig({ responseStyle: "data" });
    };
    expect(compileRequests).toBeTypeOf("function");
    expectTypeOf<GetVersionsData>().toMatchTypeOf<{
      path: { tref: string };
    }>();
    expectTypeOf<GetTextVersionsData>().toEqualTypeOf<GetVersionsData>();
    expectTypeOf<
      NonNullable<GetV3TextsData["query"]>["version"]
    >().toEqualTypeOf<string[] | undefined>();
    expectTypeOf<
      NonNullable<GetShapeData["query"]>["dependents"]
    >().toEqualTypeOf<"0" | "1" | undefined>();
    expectTypeOf<
      NonNullable<GetLinksData["query"]>["category"]
    >().toEqualTypeOf<string[] | undefined>();
    expectTypeOf<
      NonNullable<PostFindRefsData["query"]>["with_text"]
    >().toEqualTypeOf<"0" | "1" | undefined>();
    expectTypeOf<SefariaCacheOptions>().toMatchTypeOf<{
      ttlMs?: number;
      maxEntries?: number;
      maxBytes?: number;
    }>();
    expectTypeOf(client.clearCache).toEqualTypeOf<() => void>();
  });

  it("preserves generated success and documented error status types", () => {
    expectTypeOf<GetLinksResponses[200]>().toEqualTypeOf<CoreLinkResponse>();
    expectTypeOf<GetVersionsResponses[200]>().toEqualTypeOf<
      VersionJson[] | CoreErrorResponse
    >();
    expectTypeOf<GetLinksErrors[400]>().toMatchTypeOf<{
      error: string;
      ref: string;
    }>();
    expectTypeOf<PostFindRefsResponses[202]>().toEqualTypeOf<{
      task_id: string;
    }>();
    expectTypeOf<GetAsyncTaskStatusResponses[200]>().toMatchTypeOf<{
      state: "SUCCESS";
      ready: true;
      result: Record<string, unknown>;
    }>();
  });

  it("preserves recursive public schema inference", () => {
    expectTypeOf<
      z.infer<typeof zCoreFindRefsResponse>["body"]["results"]
    >().toEqualTypeOf<CoreFindRefsResponse["body"]["results"]>();
    expectTypeOf<
      Pick<
        NonNullable<
          z.infer<typeof zCoreFindRefsResponse>["body"]["refData"][string]
        >,
        "heRef" | "url" | "primaryCategory"
      >
    >().toEqualTypeOf<
      Pick<
        CoreFindRefsResponse["body"]["refData"][string],
        "heRef" | "url" | "primaryCategory"
      >
    >();
    expectTypeOf<
      z.infer<typeof zCoreStringArrayOrNull>
    >().toEqualTypeOf<CoreStringArrayOrNull>();
    expectTypeOf<
      z.infer<typeof zCoreV3TextValue>
    >().toEqualTypeOf<CoreV3TextValue>();
    expectTypeOf<
      z.infer<typeof zCoreShapeChapter>
    >().toEqualTypeOf<CoreShapeChapter>();
    expectTypeOf<
      z.infer<typeof zCoreShapeLeafRecord>
    >().toEqualTypeOf<CoreShapeLeafRecord>();
    expectTypeOf<
      z.infer<typeof zCoreShapeCollapsedRecord>
    >().toEqualTypeOf<CoreShapeCollapsedRecord>();
  });

  it("exposes semantic-preserving reusable Core schema relationships", () => {
    expectTypeOf<
      Pick<CoreLinkObject, keyof CoreLinkDisplayMetadata>
    >().toEqualTypeOf<CoreLinkDisplayMetadata>();
    expectTypeOf<
      Pick<CoreSheetLinkObject, keyof CoreLinkDisplayMetadata>
    >().toEqualTypeOf<CoreLinkDisplayMetadata>();
    expectTypeOf<
      CoreLinkDisplayMetadata["collectiveTitle"]
    >().toEqualTypeOf<CoreBilingualText>();
    expectTypeOf<
      Pick<CoreShapeLeafRecord, keyof CoreShapeMetadata>
    >().toEqualTypeOf<CoreShapeMetadata>();
    expectTypeOf<
      Pick<CoreShapeCollapsedRecord, keyof CoreShapeMetadata>
    >().toEqualTypeOf<CoreShapeMetadata>();
    expectTypeOf<CoreLinksErrorResponse>().toMatchTypeOf<CoreErrorResponse>();
  });

  it("types API keys, semantic search, and corrected related bundles", () => {
    expectTypeOf<SefariaClientOptions["apiKey"]>().toEqualTypeOf<
      string | undefined
    >();
    expectTypeOf<
      PostKnnSearchData["body"]
    >().toEqualTypeOf<SemanticSearchPostData>();
    expectTypeOf<SemanticSearchPostData["query"]>().toEqualTypeOf<string>();
    expectTypeOf<
      PostKnnSearchResponses[200]
    >().toEqualTypeOf<SemanticSearchResponse>();
    expectTypeOf<keyof PostKnnSearchErrors>().toEqualTypeOf<
      400 | 401 | 403 | 429 | 502 | 503
    >();
    expectTypeOf<
      GetRelatedResponses[200]
    >().toEqualTypeOf<CoreRelatedResponse>();
    expectTypeOf<CoreRelatedResponse>().toEqualTypeOf<
      RelatedJson | CoreErrorResponse
    >();
    expectTypeOf<RelatedJson["links"]>().toEqualTypeOf<
      Array<CoreLinkObject | CoreSheetLinkObject>
    >();
    expectTypeOf<
      Pick<
        CoreSheetLinkObject,
        | "_id"
        | "id"
        | "type"
        | "anchorRef"
        | "anchorRefExpanded"
        | "sheetUrl"
        | "dateCreated"
        | "combined_score"
      >
    >().toEqualTypeOf<{
      _id: string;
      id: string;
      type: "sheet";
      anchorRef: string;
      anchorRefExpanded: Array<string>;
      sheetUrl?: string | null;
      dateCreated: string | null;
      combined_score: number;
    }>();
    expectTypeOf<
      NonNullable<GetRelatedData["query"]>["with_sheet_links"]
    >().toEqualTypeOf<"0" | "1" | undefined>();
    expectTypeOf<SheetsJson["via"]>().toEqualTypeOf<
      number | string | null | undefined
    >();
  });
});
