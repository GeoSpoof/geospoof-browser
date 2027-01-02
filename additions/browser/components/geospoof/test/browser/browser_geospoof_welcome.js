/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */
"use strict";

// A welcome page on first launch (docs/decisions.md, "A welcome page on first launch"):
// about:geospoof-welcome, a parent-process page with the system principal, is a new profile's
// only first tab. It searches for a city through the add-on's own lookup, and "Use <city>" and
// "Sync with VPN" turn Location Protection on; every button then tells the add-on its first run is
// done (so its panel doesn't show its own welcome too) and goes to about:home. No web page can
// load or frame it.
const { GeoSpoofCommands } = ChromeUtils.importESModule(
  "resource:///modules/geospoof/GeoSpoofCommands.sys.mjs"
);

const WELCOME = "about:geospoof-welcome";
const ORIGINAL_SEND = GeoSpoofCommands.send;

registerCleanupFunction(() => {
  GeoSpoofCommands.send = ORIGINAL_SEND;
});

const LISBON = { name: "Lisbon, Portugal", city: "Lisbon", country: "Portugal", latitude: 38.7223, longitude: -9.1393 };

const LISBURN = {
  name: "Lisburn, Northern Ireland, United Kingdom",
  city: "Lisburn",
  country: "United Kingdom",
  latitude: 54.5162,
  longitude: -6.058,
};

const unisolate = s => (s ?? "").replace(/[\u2068\u2069]/g, "");

/**
 * Replace GeoSpoofCommands.send with a recorder for one task. `answers[type]` gives the value
 * (or throws) for a command; a command without an answer resolves with {}. The last task's
 * recorder stays until the cleanup puts the real send() back.
 */
function recordCommands(answers = {}) {
  const calls = [];
  GeoSpoofCommands.send = async (type, payload) => {
    calls.push({ type, payload });
    const answer = answers[type];
    return typeof answer === "function" ? answer(payload) : (answer ?? {});
  };
  return { calls };
}

async function openWelcome() {
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, WELCOME);
  const browser = tab.linkedBrowser;
  const doc = browser.contentDocument;
  await doc.l10n.ready;
  await TestUtils.waitForCondition(
    () => doc.getElementById("geospoof-welcome-heading")?.textContent,
    "the heading is localized"
  );
  return { tab, browser, doc, win: browser.contentWindow };
}

function leavesForHome(browser) {
  return TestUtils.waitForCondition(
    () => browser.currentURI.spec === "about:home",
    "the tab went to about:home"
  );
}

async function type(doc, text) {
  const input = doc.getElementById("geospoof-welcome-search");
  input.focus();
  EventUtils.sendString(text, doc.defaultView);
  return input;
}

const rows = doc =>
  [...doc.querySelectorAll("#geospoof-welcome-results [role=option]")].map(li => ({
    city: li.querySelector(".geospoof-welcome-city")?.textContent,
    detail: li.querySelector(".geospoof-welcome-detail")?.textContent,
    selected: li.getAttribute("aria-selected") === "true",
    id: li.id,
  }));

const statusText = doc => doc.getElementById("geospoof-welcome-status").textContent;

add_task(async function first_run_pref_and_first_window() {
  is(
    Services.prefs.getDefaultBranch("").getStringPref("startup.homepage_welcome_url"),
    WELCOME,
    "the branding's welcome URL is the welcome page"
  );
  is(
    Services.prefs.getDefaultBranch("").getBoolPref("browser.startup.firstrunSkipsHomepage"),
    true,
    "a new profile shows the welcome page alone"
  );
  // A new profile's first window: no saved milestone. The test profile sets its own welcome URL
  // (about:blank), so the default is put back for this check. getFirstWindowArgs() records the
  // milestone and enables LaterRun, which the pref env and the cleanup below put back.
  const bookkeeping = ["browser.laterrun.bookkeeping.profileCreationTime", "browser.laterrun.bookkeeping.sessionCount"];
  const hadBookkeeping = bookkeeping.filter(p => Services.prefs.prefHasUserValue(p));
  await SpecialPowers.pushPrefEnv({
    set: [
      ["browser.startup.homepage_override.mstone", ""],
      ["browser.startup.homepage_override.buildID", ""],
      ["browser.laterrun.enabled", false],
    ],
    clear: [["startup.homepage_welcome_url"], ["startup.homepage_welcome_url.additional"]],
  });
  const handler = Cc["@mozilla.org/browser/clh;1"].getService(Ci.nsIBrowserHandler);
  const wasFirstRun = handler.firstRunProfile;
  try {
    is(handler.getFirstWindowArgs(), WELCOME, "a new profile's first window opens only the welcome page");
  } finally {
    handler.firstRunProfile = wasFirstRun;
    await SpecialPowers.popPrefEnv();
    for (const p of bookkeeping) {
      if (!hadBookkeeping.includes(p)) {
        Services.prefs.clearUserPref(p);
      }
    }
  }
});

add_task(async function the_page() {
  const { tab, browser, doc } = await openWelcome();
  ok(!browser.isRemoteBrowser, "the page runs in the parent process");
  ok(browser.contentPrincipal.isSystemPrincipal, "with the system principal");
  await TestUtils.waitForCondition(() => tab.label === "Welcome", "the tab is titled Welcome");
  is(tab.label, "Welcome", "tab label");
  is(gURLBar.value, "", "the address bar stays empty");
  is(doc.getElementById("geospoof-welcome-heading").textContent, "Choose where websites see you", "heading");
  ok(
    doc.getElementById("geospoof-welcome-intro").textContent.startsWith("Websites get the location"),
    "intro line"
  );
  const pin = doc.getElementById("geospoof-welcome-pin");
  ok(pin, "the pin is drawn");
  await TestUtils.waitForCondition(() => pin.complete && pin.naturalWidth > 0, "the pin loaded");
  is(pin.getBoundingClientRect().width, 48, "the pin is 48 px");
  ok(doc.getElementById("geospoof-welcome-use").hidden, "no Use button before a city is highlighted");
  is(doc.getElementById("geospoof-welcome-sync-vpn").textContent, "Sync with VPN", "Sync with VPN");
  is(doc.getElementById("geospoof-welcome-not-now").textContent, "Not Now", "Not Now");
  BrowserTestUtils.removeTab(tab);
});

add_task(async function search_and_use() {
  const { calls } = recordCommands({ geocode: () => ({ results: [LISBON, LISBURN] }) });
  const { browser, doc } = await openWelcome();
  const input = await type(doc, "Lis");
  await TestUtils.waitForCondition(() => rows(doc).length === 2, "two results");
  const geocodes = calls.filter(c => c.type === "geocode");
  is(geocodes.length, 1, "one lookup after the debounce");
  Assert.deepEqual(geocodes[0].payload, { query: "Lis" }, "the lookup's query");
  let got = rows(doc);
  Assert.deepEqual(
    got.map(r => [r.city, r.detail, r.selected]),
    [
      ["Lisbon", "Portugal", true],
      ["Lisburn", "Northern Ireland, United Kingdom", false],
    ],
    "the rows, the first highlighted"
  );
  is(input.getAttribute("aria-activedescendant"), got[0].id, "the field points at the highlighted row");
  is(input.getAttribute("aria-expanded"), "true", "the list is expanded");
  const use = doc.getElementById("geospoof-welcome-use");
  await TestUtils.waitForCondition(() => !use.hidden && unisolate(use.textContent) === "Use Lisbon", "Use Lisbon");
  EventUtils.synthesizeKey("KEY_ArrowDown", {}, doc.defaultView);
  got = rows(doc);
  ok(got[1].selected && !got[0].selected, "Down moves the highlight");
  is(input.getAttribute("aria-activedescendant"), got[1].id, "the field follows");
  await TestUtils.waitForCondition(() => unisolate(use.textContent) === "Use Lisburn", "Use Lisburn");
  EventUtils.synthesizeKey("KEY_ArrowUp", {}, doc.defaultView);
  ok(rows(doc)[0].selected, "Up moves it back");
  const left = leavesForHome(browser);
  EventUtils.synthesizeKey("KEY_Enter", {}, doc.defaultView);
  await left;
  Assert.deepEqual(
    calls.filter(c => c.type !== "geocode"),
    [
      { type: "setLocation", payload: { latitude: LISBON.latitude, longitude: LISBON.longitude } },
      { type: "setProtection", payload: { enabled: true } },
      { type: "completeOnboarding", payload: {} },
    ],
    "Enter sets the place, turns Location Protection on, then completes onboarding"
  );
  BrowserTestUtils.removeTab(gBrowser.selectedTab);
});

add_task(async function use_button() {
  const { calls } = recordCommands({ geocode: () => ({ results: [LISBON] }) });
  const { browser, doc } = await openWelcome();
  await type(doc, "Lisbon");
  const use = doc.getElementById("geospoof-welcome-use");
  await TestUtils.waitForCondition(() => !use.hidden && unisolate(use.textContent) === "Use Lisbon", "Use Lisbon");
  const left = leavesForHome(browser);
  use.click();
  await left;
  Assert.deepEqual(
    calls.filter(c => c.type !== "geocode").map(c => c.type),
    ["setLocation", "setProtection", "completeOnboarding"],
    "Use sets the place, turns Location Protection on, then completes onboarding"
  );
  BrowserTestUtils.removeTab(gBrowser.selectedTab);
});

add_task(async function not_now() {
  const { calls } = recordCommands();
  const { browser, doc } = await openWelcome();
  const left = leavesForHome(browser);
  doc.getElementById("geospoof-welcome-not-now").click();
  await left;
  Assert.deepEqual(
    calls,
    [{ type: "completeOnboarding", payload: {} }],
    "Not Now changes nothing and completes onboarding"
  );
  BrowserTestUtils.removeTab(gBrowser.selectedTab);
});

add_task(async function leaves_when_completing_fails() {
  const { calls } = recordCommands({
    completeOnboarding: () => {
      throw new Error("GeoSpoof command completeOnboarding: browser@geospoof.com is not running");
    },
  });
  const { browser, doc } = await openWelcome();
  const left = leavesForHome(browser);
  doc.getElementById("geospoof-welcome-not-now").click();
  await left;
  Assert.deepEqual(calls.map(c => c.type), ["completeOnboarding"], "it tried once, then left anyway");
  BrowserTestUtils.removeTab(gBrowser.selectedTab);
});

add_task(async function sync_with_vpn() {
  const { calls } = recordCommands({ syncVpn: () => ({ latitude: 1, longitude: 2, city: "Lisbon", country: "Portugal" }) });
  const { browser, doc } = await openWelcome();
  const left = leavesForHome(browser);
  doc.getElementById("geospoof-welcome-sync-vpn").click();
  await left;
  Assert.deepEqual(
    calls,
    [
      { type: "syncVpn", payload: {} },
      { type: "setProtection", payload: { enabled: true } },
      { type: "completeOnboarding", payload: {} },
    ],
    "Sync with VPN syncs, turns Location Protection on, then completes onboarding"
  );
  BrowserTestUtils.removeTab(gBrowser.selectedTab);
});

add_task(async function vpn_failure_stays() {
  const { calls } = recordCommands({ syncVpn: () => ({ error: "IP_DETECTION_FAILED", message: "no IP" }) });
  const { browser, doc } = await openWelcome();
  doc.getElementById("geospoof-welcome-sync-vpn").click();
  await TestUtils.waitForCondition(
    () => statusText(doc) === "Couldn’t find your VPN’s location. Try again, or pick a city.",
    "the VPN message shows"
  );
  is(browser.currentURI.spec, WELCOME, "the page stays");
  Assert.deepEqual(calls.map(c => c.type), ["syncVpn"], "protection isn't turned on, onboarding isn't completed");
  ok(!doc.getElementById("geospoof-welcome-sync-vpn").disabled, "the buttons work again");
  BrowserTestUtils.removeTab(gBrowser.selectedTab);
});

add_task(async function search_failure() {
  recordCommands({
    geocode: () => {
      throw new Error("GeoSpoof command geocode: NETWORK");
    },
  });
  const { doc } = await openWelcome();
  await type(doc, "Lis");
  await TestUtils.waitForCondition(() => statusText(doc) === "Search failed. Try again.", "the failure shows");
  is(rows(doc).length, 0, "no rows");
  ok(doc.getElementById("geospoof-welcome-use").hidden, "no Use button");
  BrowserTestUtils.removeTab(gBrowser.selectedTab);
});

add_task(async function no_results() {
  recordCommands({ geocode: () => ({ results: [] }) });
  const { doc } = await openWelcome();
  await type(doc, "Lis");
  await TestUtils.waitForCondition(() => statusText(doc) === "No places found.", "no places");
  BrowserTestUtils.removeTab(gBrowser.selectedTab);
});

add_task(async function short_query_sends_nothing() {
  const { calls } = recordCommands({ geocode: () => ({ results: [LISBON] }) });
  const { doc } = await openWelcome();
  await type(doc, "Li");
  // Longer than the debounce.
  // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
  await new Promise(r => setTimeout(r, 800));
  is(calls.length, 0, "two letters send no lookup");
  BrowserTestUtils.removeTab(gBrowser.selectedTab);
});

// The page's own script tries: code in SpecialPowers.spawn runs with the system principal, which
// may load anything, so it only hands the page a script.
add_task(async function pages_cant_reach_it() {
  await BrowserTestUtils.withNewTab("https://example.com/", async browser => {
    const result = await SpecialPowers.spawn(browser, [WELCOME], async url => {
      const doc = content.document;
      const script = doc.createElement("script");
      script.textContent = `
        try {
          location.href = ${JSON.stringify(url)};
          document.documentElement.dataset.navigation = "no error";
        } catch (e) {
          document.documentElement.dataset.navigation = e.name + ": " + e.message;
        }
        const frame = document.createElement("iframe");
        frame.src = ${JSON.stringify(url)};
        document.body.append(frame);
      `;
      doc.head.append(script);
      // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
      await new Promise(r => content.setTimeout(r, 1500));
      return doc.documentElement.dataset.navigation;
    });
    info(`setting location: ${result}`);
    ok(result && result !== "no error", "setting location throws");
    is(browser.currentURI.spec, "https://example.com/", "the page stays");
    const contexts = browser.browsingContext.getAllBrowsingContextsInSubtree();
    is(contexts.length, 2, "the frame exists");
    ok(
      contexts.every(bc => bc.currentWindowGlobal?.documentURI?.spec !== WELCOME),
      "no frame loaded it"
    );
  });
});
