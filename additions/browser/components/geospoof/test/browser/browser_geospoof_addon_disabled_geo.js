/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */
"use strict";
// GeoSpoof turned off at the add-on level (privileged code disables the built-in add-on;
// about:addons doesn't list it): a tab that was spoofed gets the real position from
// getCurrentPosition, in the order of events of the leak suite's runtime-switch (leak-matrix
// addon-disabled-live-tab): a watch running from load, two locations, a cross-site navigation
// away and back (a new top BrowsingContext each time), then the disable.
//
// The leak suite read that tab while it was in the background and got a timeout. That is
// Firefox's own rule: a hidden document gets no position from the device (Geolocation::Update
// keeps its requests waiting), and stock ESR times out there too. The second task pins it: in
// the background the request waits, and once the tab is selected it gets the real position.
//
// The real service is the harness's network provider (network_geolocation.sjs, latitude
// 37.41857); the spoofed positions are Tokyo and Paris. Positions are compared rounded.
requestLongerTimeout(3);
const Engine = ChromeUtils.importESModule("resource:///modules/geospoof/GeoSpoofEngine.sys.mjs");
const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
const ADDON = "browser@geospoof.com";
const DIR = "/browser/browser/components/geospoof/test/browser";
const PAGE = `https://example.com${DIR}/file_geospoof_geo.html`;
const OTHER_SITE = `https://example.org${DIR}/file_geospoof_geo.html`;
const GEO_URL =
  "http://mochi.test:8888/tests/dom/geolocation/test/mochitest/network_geolocation.sjs";
const REAL_LAT = 37;
const PLACES = [
  { timezone: "Asia/Tokyo", latitude: 35.6762, longitude: 139.6503 },
  { timezone: "Europe/Paris", latitude: 48.8566, longitude: 2.3522 },
];
let revision = 0;
function policy(place, { enabled = true } = {}) {
  return {
    version: 1,
    revision: ++revision,
    settings: {
      enabled,
      scopeMode: "denylist",
      allowlist: [],
      denylist: [],
      siteLocations: [],
      proFeaturesBlocked: false,
    },
    siteGroups: {},
    identities: {
      main: {
        timezone: place.timezone,
        languages: null,
        position: { latitude: place.latitude, longitude: place.longitude, accuracy: 30 },
        // "Preserve location prompts" on, the default in GeoSpoof Browser.
        geolocationPrompt: "firefox",
      },
      sites: {},
    },
  };
}
/** The rounded latitude, or "error <code>" (3 is a timeout), from one getCurrentPosition. */
const answer = (browser, ms = 5000) =>
  SpecialPowers.spawn(browser, [ms], wait =>
    new content.Promise(resolve => {
      content.navigator.geolocation.getCurrentPosition(
        p => resolve(Math.round(p.coords.latitude)),
        e => resolve(`error ${e.code}`),
        { maximumAge: 0, timeout: wait }
      );
    })
  );
const zone = browser =>
  SpecialPowers.spawn(browser, [], () =>
    content.wrappedJSObject.Intl.DateTimeFormat().resolvedOptions().timeZone
  );
const hidden = browser => SpecialPowers.spawn(browser, [], () => content.document.hidden);
async function load(browser, url) {
  const loaded = BrowserTestUtils.browserLoaded(browser, false, url);
  BrowserTestUtils.startLoadingURIString(browser, url);
  await loaded;
  // The leak suite's probe page starts a watch at load.
  await SpecialPowers.spawn(browser, [], () => content.wrappedJSObject.startWatch());
}
/** Open PAGE, spoof it through both places and a cross-site round trip; returns its real zone. */
async function spoofLikeRuntimeSwitch(browser) {
  await load(browser, PAGE);
  const real = await zone(browser);
  is(await answer(browser), REAL_LAT, "the real position before any location is set");
  for (const place of PLACES) {
    await Engine.setPolicy(policy(place), ADDON);
    await TestUtils.waitForCondition(
      async () => (await zone(browser)) === place.timezone,
      `the open tab follows ${place.timezone}`
    );
    is(await answer(browser), Math.round(place.latitude), `spoofed: ${place.timezone}`);
  }
  await load(browser, OTHER_SITE);
  is(await answer(browser), Math.round(PLACES[1].latitude), "spoofed on the other site");
  await load(browser, PAGE);
  is(await answer(browser), Math.round(PLACES[1].latitude), "spoofed after coming back");
  return real;
}
async function disableAddon(browser, real) {
  const addon = await AddonManager.getAddonByID(ADDON);
  await addon.disable({ allowSystemAddons: true });
  ok(!addon.isActive, "the built-in add-on is disabled");
  await TestUtils.waitForCondition(
    async () => (await zone(browser)) === real,
    "the open tab goes back to the real zone"
  );
}
async function enableAddon() {
  const addon = await AddonManager.getAddonByID(ADDON);
  if (addon && !addon.isActive) {
    await addon.enable({ allowSystemAddons: true });
  }
  Engine._resetForTesting();
}
add_setup(async function () {
  // The leak suite's geolocation prefs (tests/leaks/lib/browser.mjs); a short geo.timeout so the
  // device stops between tasks.
  await SpecialPowers.pushPrefEnv({
    set: [
      ["permissions.default.geo", 1],
      ["geo.provider.testing", true],
      ["geo.provider.network.url", GEO_URL],
      ["geo.timeout", 100],
    ],
  });
  registerCleanupFunction(async () => {
    await enableAddon();
    await Engine.setPolicy(policy(PLACES[0], { enabled: false }), ADDON);
  });
});
add_task(async function tab_in_front_gets_the_real_position() {
  Engine._resetForTesting();
  await BrowserTestUtils.withNewTab("about:blank", async browser => {
    const real = await spoofLikeRuntimeSwitch(browser);
    await disableAddon(browser, real);
    is(await answer(browser), REAL_LAT, "the real position right after the disable");
    is(await answer(browser), REAL_LAT, "and again");
  });
  await enableAddon();
});
add_task(async function background_tab_waits_as_firefox_does() {
  Engine._resetForTesting();
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "about:blank");
  const browser = tab.linkedBrowser;
  const real = await spoofLikeRuntimeSwitch(browser);
  // Another tab in front, as the leak suite's a.test tab was.
  const front = await BrowserTestUtils.openNewForegroundTab(gBrowser, "about:blank");
  await TestUtils.waitForCondition(() => hidden(browser), "the spoofed tab is in the background");
  ok(await hidden(browser), "the spoofed tab is in the background");
  await disableAddon(browser, real);
  is(await answer(browser, 1500), "error 3", "in the background: no position, as in Firefox");
  await BrowserTestUtils.switchTab(gBrowser, tab);
  await TestUtils.waitForCondition(async () => !(await hidden(browser)), "the tab is in front");
  ok(!(await hidden(browser)), "the tab is in front again");
  is(await answer(browser), REAL_LAT, "in front: the real position");
  BrowserTestUtils.removeTab(front);
  BrowserTestUtils.removeTab(tab);
  await enableAddon();
});
