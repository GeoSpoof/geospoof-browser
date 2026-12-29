/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */
"use strict";
// "Preserve location prompts" off (geolocationPrompt "none"): a tab the engine spoofs answers
// location requests with no prompt, and permissions.query agrees, for exactly as long as that
// tab has its spoofed position (engine patch E14). Nothing is written to the permission store.
// No page gets a position from the real service without Firefox's prompt or a decision the user
// stored: a watch answered without a prompt ends when spoofing stops, a page the Filters exclude
// is asked, and the user's own Allow or Block (stored or for the tab) wins.
//
// The real service here is the harness's network provider (network_geolocation.sjs, latitude
// 37.41857); the spoofed position is Tokyo (35.6762). Positions are compared rounded: 36 is the
// spoofed one, 37 the real one.

requestLongerTimeout(4);

const { SitePermissions } = ChromeUtils.importESModule(
  "resource:///modules/SitePermissions.sys.mjs"
);
const Engine = ChromeUtils.importESModule("resource:///modules/geospoof/GeoSpoofEngine.sys.mjs");
const ADDON = "browser@geospoof.com";
const SPOOFED = "https://example.com";
const DIR = "/browser/browser/components/geospoof/test/browser";
const PAGE = `${SPOOFED}${DIR}/file_geospoof_geo.html`;
const NEXT = `${PAGE}?next`;
// Same origin as PAGE, outside it on the path a denylist entry names.
const EXCLUDED = `${SPOOFED}/browser/dom/tests/browser/file_empty.html`;
const SPOOFED_LAT = 36;
const REAL_LAT = 37;

let revision = 0;
function policy({ prompt = "none", denylist = [], enabled = true } = {}) {
  return {
    version: 1,
    revision: ++revision,
    settings: {
      enabled,
      scopeMode: "denylist",
      allowlist: [],
      denylist,
      siteLocations: [],
      proFeaturesBlocked: false,
    },
    siteGroups: {},
    identities: {
      main: {
        timezone: "Asia/Tokyo",
        languages: null,
        position: { latitude: 35.6762, longitude: 139.6503, accuracy: 30 },
        geolocationPrompt: prompt,
      },
      sites: {},
    },
  };
}
const setPolicy = options => Engine.setPolicy(policy(options), ADDON);

const query = browser =>
  SpecialPowers.spawn(browser, [], async () =>
    (await content.navigator.permissions.query({ name: "geolocation" })).state
  );

/** The rounded latitude, "error <code>", or "no answer" (a prompt waiting, say) within `ms`. */
const answer = (browser, ms = 3000) =>
  SpecialPowers.spawn(browser, [ms], wait =>
    new content.Promise(resolve => {
      content.setTimeout(() => resolve("no answer"), wait);
      content.navigator.geolocation.getCurrentPosition(
        p => resolve(Math.round(p.coords.latitude)),
        e => resolve(`error ${e.code}`)
      );
    })
  );

const report = browser =>
  SpecialPowers.spawn(browser, [], () => JSON.parse(content.wrappedJSObject.report()));

const promptOf = browser => PopupNotifications.getNotification("geolocation", browser);

async function expectPrompt(browser, what) {
  await TestUtils.waitForCondition(() => promptOf(browser), `Firefox's location prompt: ${what}`);
  ok(promptOf(browser), `Firefox asks: ${what}`);
  promptOf(browser).remove();
}

/** Count of real-device starts while `fn` runs (the override never starts the device). */
async function deviceStarts(fn) {
  let starts = 0;
  const observer = (_subject, _topic, data) => {
    if (data === "starting") {
      starts++;
    }
  };
  Services.obs.addObserver(observer, "geolocation-device-events");
  try {
    await fn();
  } finally {
    Services.obs.removeObserver(observer, "geolocation-device-events");
  }
  return starts;
}

const principalOf = url =>
  Services.scriptSecurityManager.createContentPrincipal(Services.io.newURI(url), {});

async function settle(ms) {
  // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
  await new Promise(resolve => setTimeout(resolve, ms));
}

add_setup(async function () {
  // The real default, "ask"; nothing here answers a prompt unless a task says so.
  await SpecialPowers.pushPrefEnv({
    set: [
      ["permissions.default.geo", 0],
      ["geo.timeout", 100],
    ],
  });
  registerCleanupFunction(async () => {
    Engine._resetForTesting();
    await setPolicy({ enabled: false });
    Services.perms.removeAll();
  });
});

add_task(async function no_prompt_and_the_store_is_untouched() {
  await setPolicy();
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    is(await query(browser), "granted", "permissions.query agrees");
    is(await answer(browser), SPOOFED_LAT, "the spoofed position, with no prompt");
    ok(!promptOf(browser), "no location prompt was shown");
    const principal = principalOf(PAGE);
    const stored = Services.perms.getAllForPrincipal(principal).filter(p => p.type === "geo");
    is(stored.length, 0, "no geo permission in the store");
    is(
      Services.perms.getForBrowser(principal, "geo", browser.browserId),
      null,
      "no geo permission for the tab"
    );
  });
});

add_task(async function turning_prompts_on_asks_again() {
  await setPolicy();
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    await SpecialPowers.spawn(browser, [], () => content.wrappedJSObject.followPermission());
    is((await report(browser)).states[0], "granted", "answered without a prompt");
    await setPolicy({ prompt: "firefox" });
    await TestUtils.waitForCondition(
      async () => (await report(browser)).states.length > 1,
      "the open PermissionStatus fires change"
    );
    Assert.deepEqual((await report(browser)).states, ["granted", "prompt"], "it reads prompt");
    is(await answer(browser, 1000), "no answer", "a new request waits for the user");
    await expectPrompt(browser, "prompts on again");
  });
});

// Review finding 1: a watch answered without a prompt must not move to the real service.
async function watchEndsWhen(what, stop, restore) {
  await setPolicy();
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    await SpecialPowers.spawn(browser, [], () => content.wrappedJSObject.startWatch());
    await TestUtils.waitForCondition(
      async () => (await report(browser)).seen.length,
      `${what}: the watch gets a position`
    );
    is((await report(browser)).seen[0], SPOOFED_LAT, `${what}: the spoofed position`);
    const starts = await deviceStarts(async () => {
      await stop();
      await settle(6000);
    });
    const { seen } = await report(browser);
    ok(!seen.includes(REAL_LAT), `${what}: no real position reached the watch (${seen})`);
    is(starts, 0, `${what}: the real device didn't start`);
    await restore?.();
    is(await answer(browser, 1000), "no answer", `${what}: a new request waits for the user`);
    await expectPrompt(browser, what);
    is(await query(browser), "prompt", `${what}: permissions.query reads prompt`);
  });
}

add_task(async function a_watch_ends_when_spoofing_stops() {
  await watchEndsWhen("GeoSpoof off", () => setPolicy({ enabled: false }));
  await watchEndsWhen("the site excluded", () => setPolicy({ denylist: ["example.com"] }));
  await watchEndsWhen(
    "the add-on disabled",
    () => Engine.deactivate("test"),
    () => Engine._resetForTesting()
  );
});

// Review finding 2: a link to a page with the same identity replaces the BrowsingContext (the
// page can enter the back/forward cache); the new context must get the position too.
async function sameIdentityNavigation(prompt) {
  await setPolicy({ prompt });
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    const before = browser.browsingContext.id;
    const loaded = BrowserTestUtils.browserLoaded(browser, false, NEXT);
    await SpecialPowers.spawn(browser, [], () => content.document.getElementById("next").click());
    await loaded;
    isnot(browser.browsingContext.id, before, `${prompt}: the link replaced the context`);
    const starts = await deviceStarts(async () => {
      is(await answer(browser), SPOOFED_LAT, `${prompt}: the spoofed position after the link`);
    });
    is(starts, 0, `${prompt}: the real device didn't start`);
    if (prompt === "none") {
      ok(!promptOf(browser), "none: no location prompt");
    }
  });
}

add_task(async function same_identity_link_navigation() {
  await sameIdentityNavigation("none");
  // Firefox's prompt, answered Allow (geo.prompt.testing stands for the user's click).
  await SpecialPowers.pushPrefEnv({
    set: [
      ["geo.prompt.testing", true],
      ["geo.prompt.testing.allow", true],
    ],
  });
  try {
    await sameIdentityNavigation("firefox");
  } finally {
    await SpecialPowers.popPrefEnv();
  }
});

// Review findings 3 and 6: Filters entries can split one origin by path; only the covered tab
// answers without a prompt, whatever the order of the tabs.
async function checkSplitOrigin(covered, excluded, label) {
  is(await query(covered), "granted", `${label}: the covered page is answered`);
  is(await answer(covered), SPOOFED_LAT, `${label}: the covered page gets the spoofed position`);
  ok(!promptOf(covered), `${label}: no prompt on the covered page`);
  gBrowser.selectedTab = gBrowser.getTabForBrowser(excluded);
  is(await query(excluded), "prompt", `${label}: the excluded page reads prompt`);
  is(await answer(excluded), "no answer", `${label}: the excluded page gets no position`);
  await expectPrompt(excluded, `${label}: the excluded page`);
}

add_task(async function a_path_filter_splits_one_origin() {
  await setPolicy({ denylist: ["example.com/browser/dom/*"] });
  const a = await BrowserTestUtils.openNewForegroundTab(gBrowser, PAGE);
  const b = await BrowserTestUtils.openNewForegroundTab(gBrowser, EXCLUDED);
  try {
    gBrowser.selectedTab = a;
    await checkSplitOrigin(a.linkedBrowser, b.linkedBrowser, "covered tab first");
  } finally {
    BrowserTestUtils.removeTab(b);
    BrowserTestUtils.removeTab(a);
  }
});

add_task(async function tab_order_does_not_matter() {
  for (const order of ["excluded first", "covered first"]) {
    const urls = order === "excluded first" ? [EXCLUDED, PAGE] : [PAGE, EXCLUDED];
    const tabs = [];
    for (const url of urls) {
      tabs.push(await BrowserTestUtils.openNewForegroundTab(gBrowser, url));
    }
    try {
      // A policy change re-applies to every open tab, in tab order.
      await setPolicy({ denylist: ["example.com/browser/dom/*"] });
      const [a, b] = order === "excluded first" ? [tabs[1], tabs[0]] : tabs;
      gBrowser.selectedTab = a;
      await checkSplitOrigin(a.linkedBrowser, b.linkedBrowser, order);
    } finally {
      for (const tab of tabs) {
        BrowserTestUtils.removeTab(tab);
      }
    }
  }
});

// Review finding 5: the user's own decisions win over "no prompt".
add_task(async function the_users_decisions_win() {
  const principal = principalOf(PAGE);
  Services.perms.addFromPrincipal(principal, "geo", Services.perms.DENY_ACTION);
  await setPolicy();
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    is(await query(browser), "denied", "a site the user blocked stays blocked");
    is(await answer(browser), "error 1", "and its requests are denied");
  });
  await setPolicy({ enabled: false });
  is(
    Services.perms.testExactPermissionFromPrincipal(principal, "geo"),
    Services.perms.DENY_ACTION,
    "the user's block is kept"
  );
  Services.perms.removeFromPrincipal(principal, "geo");

  // "Block" in Firefox's prompt without remembering it: a block for this tab only.
  await setPolicy({ prompt: "firefox" });
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    SitePermissions.setForPrincipal(
      principal,
      "geo",
      SitePermissions.BLOCK,
      SitePermissions.SCOPE_TEMPORARY,
      browser
    );
    await setPolicy();
    is(await query(browser), "denied", "the tab's block wins over no prompt");
    is(await answer(browser), "error 1", "the request is denied");
    ok(!promptOf(browser), "no prompt");
    SitePermissions.removeFromPrincipal(principal, "geo", browser);
  });
});
