<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from "vue";

import { normalizeText } from "../../../packages/text-transform/dist/index.js";
import CodeBlock from "./CodeBlock.vue";
import SiteLink from "./SiteLink.vue";

type TabName = "card" | "data" | "text";

interface CleanedBlock {
  readonly label: string;
  readonly code: string;
}

interface Example {
  readonly data: unknown;
  readonly cleanedBlocks: readonly CleanedBlock[];
  readonly origin: string;
}

const activeTab = ref<TabName>("card");
const example = shallowRef<Example>();
const loading = ref(false);
const loadError = ref("");
const languageNames: Record<string, string> = { he: "Hebrew", en: "English" };
const tabs: readonly { id: TabName; label: string }[] = [
  { id: "card", label: "Source Card" },
  { id: "data", label: "Checked client data" },
  { id: "text", label: "Cleaned text" },
];

const formattedData = computed(() =>
  example.value ? JSON.stringify(example.value.data, null, 2) : "",
);
const busy = computed(() => example.value === undefined || loading.value);
const status = computed(() =>
  loading.value ? "Asking Sefaria for Micah 6:8…" : example.value?.origin,
);

const loadClient = () => import("../../../packages/client/dist/index.js");

function flatten(text: unknown): string {
  return Array.isArray(text) ? text.map(flatten).join(" ") : String(text);
}

// Callers pass only checked responses. One assignment updates all three tabs.
function show(
  data: {
    readonly versions: readonly {
      readonly language: string;
      readonly text: unknown;
    }[];
  },
  origin: string,
) {
  const cleanedBlocks = data.versions.flatMap((version) => {
    const language = languageNames[version.language] ?? version.language;
    const result = normalizeText(flatten(version.text));
    return [
      { label: `${language} · text`, code: result.bodyHtml },
      ...result.notes.map((note, index) => ({
        label: `${language} · footnote ${index + 1}`,
        code: note.contentHtml ?? "",
      })),
    ];
  });
  example.value = { data, cleanedBlocks, origin };
}

onMounted(async () => {
  try {
    const [{ validateGetV3Texts200 }, { default: saved }] = await Promise.all([
      loadClient(),
      import("../../../tests/site-fixtures/micah-6-8-2026-09-28.json"),
      import("../../../packages/web-components/dist/source-card-element.js"),
    ]);
    if (!validateGetV3Texts200(saved.payload)) {
      throw new Error("The saved Micah 6:8 response is invalid.");
    }
    const savedOn = new Date(saved.capturedAt).toLocaleDateString("en-US", {
      dateStyle: "long",
      timeZone: "UTC",
    });
    show(saved.payload, `Showing a response saved on ${savedOn}.`);
  } catch (error) {
    console.error(error);
    loadError.value =
      "This example couldn't load. Reload the page to try again.";
  }
});

async function loadLive() {
  if (busy.value) return;
  loading.value = true;
  loadError.value = "";
  const { createSefariaClient, SefariaContractError, text } =
    await loadClient();
  let failure = "Couldn't reach Sefaria. Check your connection and try again.";
  try {
    const { data, response } = await text.getV3Texts({
      // Each press should reach Sefaria, not an earlier response.
      client: createSefariaClient({ cache: false }),
      path: { tref: "Micah 6:8" },
      query: {
        version: ["primary", "translation"],
        return_format: "default",
      },
    });
    failure = "Sefaria answered, but the response couldn't be shown.";
    if (data === undefined) {
      loadError.value = httpErrorMessage(response);
    } else {
      show(data, "Showing live data from Sefaria.");
    }
  } catch (error) {
    console.error(error);
    if (!(error instanceof SefariaContractError)) {
      loadError.value = failure;
    } else if (error.response.ok) {
      loadError.value =
        "Sefaria's response didn't pass the client's checks, so it isn't shown.";
    } else {
      loadError.value = httpErrorMessage(error.response);
    }
  } finally {
    loading.value = false;
  }
}

function httpErrorMessage(response: Response | undefined) {
  return `Sefaria answered with an error (HTTP ${response?.status}). Try again later.`;
}
</script>

<template>
  <section class="hero-example" aria-labelledby="hero-example-title">
    <div class="hero-example__heading">
      <p class="hero-example__eyebrow">One source, three views</p>
      <h2 id="hero-example-title">Micah 6:8 from Sefaria</h2>
      <p>
        The same verse as a Source Card, as checked data, and as cleaned text.
        On your own page, this one tag loads the same card live:
        <code>&lt;sefaria-source-card sref="Micah 6:8"&gt;</code>.
        <SiteLink to="/use-components/start-here.html"
          >See how to add it</SiteLink
        >
      </p>
    </div>
    <div class="hero-example__source">
      <button type="button" :aria-disabled="busy" @click="loadLive">
        Load live from Sefaria
      </button>
      <p role="status">{{ status }}</p>
    </div>
    <p v-if="loadError" class="hero-example__error" role="alert">
      {{ loadError }}
      <template v-if="example"
        >The tabs still show the earlier response.</template
      >
    </p>
    <div class="hero-example__tabs" role="tablist" aria-label="Micah 6:8 views">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        :id="`hero-tab-${tab.id}`"
        type="button"
        role="tab"
        :aria-selected="activeTab === tab.id"
        :aria-controls="`hero-panel-${tab.id}`"
        @click="activeTab = tab.id"
      >
        {{ tab.label }}
      </button>
    </div>
    <div
      id="hero-panel-card"
      class="hero-example__panel"
      role="tabpanel"
      aria-labelledby="hero-tab-card"
      :hidden="activeTab !== 'card'"
    >
      <sefaria-source-card
        v-if="example"
        :data.prop="example.data"
      ></sefaria-source-card>
    </div>
    <div
      id="hero-panel-data"
      class="hero-example__panel"
      role="tabpanel"
      aria-labelledby="hero-tab-data"
      :hidden="activeTab !== 'data'"
    >
      <CodeBlock v-if="example" :code="formattedData" lang="json" />
    </div>
    <div
      id="hero-panel-text"
      class="hero-example__panel"
      role="tabpanel"
      aria-labelledby="hero-tab-text"
      :hidden="activeTab !== 'text'"
    >
      <p v-if="example?.cleanedBlocks.length === 0">
        This response has no text to clean.
      </p>
      <div v-else-if="example" class="hero-example__cleaned">
        <CodeBlock
          v-for="block in example.cleanedBlocks"
          :key="block.label"
          :code="block.code"
          lang="html"
          :label="block.label"
          pretty-breaks
        />
      </div>
    </div>
  </section>
</template>
