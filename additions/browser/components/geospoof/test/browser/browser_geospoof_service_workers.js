/* Copyright (c) 2027 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */
"use strict";
// A running service worker follows a change of its site's identity (E5b,
// restartChangedServiceWorkers) when its origin has more than one registration: two scopes in a
// normal tab, one in a container tab and one in a private window. Before 2027-01-02 only the first
// registration under the origin was restarted, and the others kept the old time zone
// (private-containers in the leak suite, 2027-01-02).
requestLongerTimeout(2);
const Engine = ChromeUtils.importESModule("resource:///modules/geospoof/GeoSpoofEngine.sys.mjs");
const ADDON = "browser@geospoof.com";
const DIR = "/browser/browser/components/geospoof/test/browser";
const ORIGIN = "https://example.com";
const PAGE = `${ORIGIN}${DIR}/file_geospoof_geo.html`;
const SW = `${ORIGIN}${DIR}/file_geospoof_sw.js`;
let revision = 0;
function policy(timezone) {
  return {
    version: 1,
    revision: ++revision,
    settings: {
      enabled: true,
      scopeMode: "denylist",
      allowlist: [],
      denylist: [],
      siteLocations: [],
      proFeaturesBlocked: false,
    },
    siteGroups: {},
    identities: {
      main: { timezone, languages: null, position: null, geolocationPrompt: "none" },
      sites: {},
    },
  };
}
const register = (browser, scope) =>
  SpecialPowers.spawn(browser, [SW, scope], async (url, s) => {
    const reg = await content.navigator.serviceWorker.register(url, { scope: s });
    const w = reg.installing || reg.waiting || reg.active;
    if (w.state !== "activated") {
      await new content.Promise(resolve =>
        w.addEventListener("statechange", () => w.state === "activated" && resolve())
      );
    }
  });
/** The time zone the service worker at `scope` reports, or "no answer". */
const zoneOf = (browser, scope) =>
  SpecialPowers.spawn(browser, [scope], async s => {
    const reg = await content.navigator.serviceWorker.getRegistration(s);
    return new content.Promise(resolve => {
      content.setTimeout(() => resolve("no answer"), 3000);
      content.navigator.serviceWorker.addEventListener("message", e => resolve(e.data), { once: true });
      reg.active.postMessage("zone");
    });
  });
const unregister = (browser, scope) =>
  SpecialPowers.spawn(browser, [scope], async s => {
    await (await content.navigator.serviceWorker.getRegistration(s))?.unregister();
  });

add_task(async function every_registration_of_an_origin_follows() {
  await SpecialPowers.pushPrefEnv({
    set: [
      ["dom.serviceWorkers.enabled", true],
      ["dom.serviceWorkers.testing.enabled", true],
      ["dom.serviceWorkers.privateBrowsing.enabled", true],
    ],
  });
  registerCleanupFunction(() => Engine._resetForTesting());
  await Engine.setPolicy(policy("Asia/Tokyo"), ADDON);
  const normal = await BrowserTestUtils.openNewForegroundTab(gBrowser, PAGE);
  const containerTab = BrowserTestUtils.addTab(gBrowser, PAGE, { userContextId: 1 });
  const container = containerTab.linkedBrowser;
  await BrowserTestUtils.browserLoaded(container);
  const privateWin = await BrowserTestUtils.openNewBrowserWindow({ private: true });
  const priv = privateWin.gBrowser.selectedBrowser;
  BrowserTestUtils.startLoadingURIString(priv, PAGE);
  await BrowserTestUtils.browserLoaded(priv);
  const workers = [
    ["normal tab, scope a/", normal.linkedBrowser, `${ORIGIN}${DIR}/a/`],
    ["normal tab, scope b/", normal.linkedBrowser, `${ORIGIN}${DIR}/b/`],
    ["container tab", container, `${ORIGIN}${DIR}/a/`],
    ["private window", priv, `${ORIGIN}${DIR}/a/`],
  ];
  for (const [, browser, scope] of workers) {
    await register(browser, scope);
  }
  for (const [name, browser, scope] of workers) {
    is(await zoneOf(browser, scope), "Asia/Tokyo", `${name}: the service worker starts in Tokyo`);
  }

  await Engine.setPolicy(policy("Europe/Paris"), ADDON);
  for (const [name, browser, scope] of workers) {
    let zone;
    await TestUtils.waitForCondition(
      async () => (zone = await zoneOf(browser, scope)) === "Europe/Paris",
      `${name}: the running service worker follows the change`,
      200,
      25
    ).catch(() => {});
    is(zone, "Europe/Paris", `${name}: the running service worker follows the change`);
  }

  for (const [, browser, scope] of workers) {
    await unregister(browser, scope);
  }
  await BrowserTestUtils.closeWindow(privateWin);
  BrowserTestUtils.removeTab(containerTab);
  BrowserTestUtils.removeTab(normal);
});
