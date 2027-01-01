const tabs = [
  { name: "Source Card", panel: "#hero-panel-card" },
  { name: "Checked client data", panel: "#hero-panel-data" },
  { name: "Cleaned text", panel: "#hero-panel-text" },
];
const savedWording = "You have been told";
const liveWording = "Wording from the live response";
const rejectedWording = "Wording from the rejected response";
const unreachable = (route) => route.abort("failed");

/** Checks when Home asks Sefaria for its example, and what each tab then shows. */
export async function assertHomeExampleRequests({ browser, siteUrl, fixture }) {
  const live = withTranslation(fixture, liveWording);
  const succeed = (route) => route.fulfill({ json: live });
  const scenarios = {
    "opening makes no request": async (home) => {
      await home.open(succeed);
      await home.expectRequests(0);
      await home.expectEveryTab(savedWording);
      await home.expectText("Showing a response saved on September 28, 2026.");
    },
    "live data makes one request for all three tabs": async (home) => {
      let release;
      const held = new Promise((resolve) => (release = resolve));
      await home.open(async (route) => {
        await held;
        await succeed(route);
      });
      await home.loadLive();
      await home.loadLive();
      release();
      await home.expectText("Showing live data from Sefaria.");
      await home.expectRequests(1);
      await home.expectEveryTab(liveWording);
    },
    "a rejected response appears in no tab": async (home) => {
      await home.open((route) =>
        route.fulfill({
          json: {
            ...withTranslation(fixture, rejectedWording),
            isSpanning: "false",
          },
        }),
      );
      await home.expectNowhere(rejectedWording);
      await home.loadLive();
      await home.expectFailure(
        "Sefaria's response didn't pass the client's checks, so it isn't shown.",
      );
      await home.expectEveryTab(savedWording);
      await home.expectNowhere(rejectedWording);
    },
    "a documented error is explained": async (home) => {
      await home.open((route) =>
        route.fulfill({ status: 404, json: { error: "Not found" } }),
      );
      await home.loadLive();
      await home.expectFailure("Sefaria answered with an error (HTTP 404).");
    },
    "an undocumented error page is explained": async (home) => {
      await home.open((route) =>
        route.fulfill({
          status: 503,
          contentType: "text/html",
          body: "<h1>Unavailable</h1>",
        }),
      );
      await home.loadLive();
      await home.expectFailure("Sefaria answered with an error (HTTP 503).");
    },
    "a lost connection is explained and can be retried": async (home) => {
      await home.open(unreachable);
      await home.loadLive();
      await home.expectFailure("Couldn't reach Sefaria.");
      await home.expectEveryTab(savedWording);
      await home.expectNowhere("Failed to fetch");
      home.respondWith(succeed);
      await home.loadLive();
      await home.expectText("Showing live data from Sefaria.");
      await home.expectRequests(2);
      await home.expectEveryTab(liveWording);
      await home.expectNoFailure();
    },
  };

  const failures = [];
  for (const [name, run] of Object.entries(scenarios)) {
    const page = await browser.newPage();
    page.setDefaultTimeout(5_000);
    try {
      await run(createHome(page, siteUrl));
    } catch (error) {
      failures.push(`${name}: ${error.message}`);
    } finally {
      await page.close();
    }
  }
  if (failures.length > 0) {
    throw new Error(`Home example failed:\n- ${failures.join("\n- ")}`);
  }
}

function createHome(page, siteUrl) {
  const example = page.locator(".hero-example");
  let requests = 0;
  let respond;

  async function inEachTab(check) {
    for (const tab of tabs) {
      await example.getByRole("tab", { name: tab.name, exact: true }).click();
      await check(example.locator(tab.panel));
    }
  }

  return {
    async open(response) {
      respond = response;
      await page.route("https://www.sefaria.org/**", async (route) => {
        requests += 1;
        await respond(route);
      });
      await page.goto(siteUrl, { waitUntil: "networkidle" });
    },
    respondWith(response) {
      respond = response;
    },
    async loadLive() {
      await example
        .getByRole("button", { name: "Load live from Sefaria" })
        .click({ force: true });
    },
    async expectText(text) {
      await example.getByText(text).waitFor();
    },
    async expectRequests(expected) {
      if (requests !== expected) {
        throw new Error(
          `expected ${expected} Sefaria request(s), got ${requests}`,
        );
      }
    },
    async expectEveryTab(text) {
      await inEachTab((panel) => panel.getByText(text).first().waitFor());
    },
    async expectNowhere(text) {
      for (const tab of tabs) {
        if ((await example.locator(tab.panel).getByText(text).count()) > 0) {
          throw new Error(`"${text}" appears in the ${tab.name} tab`);
        }
      }
    },
    async expectFailure(message) {
      await inEachTab(async () => {
        await example
          .getByRole("alert")
          .filter({ hasText: message })
          .filter({ hasText: "The tabs still show the earlier response." })
          .waitFor();
      });
    },
    async expectNoFailure() {
      if ((await example.getByRole("alert").count()) > 0) {
        throw new Error("the failure message stayed after a successful retry");
      }
    },
  };
}

function withTranslation(fixture, text) {
  return {
    ...fixture,
    versions: fixture.versions.map((version) =>
      version.language === "en" ? { ...version, text } : version,
    ),
  };
}
