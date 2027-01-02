/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * GeoSpoof Browser's own screens (docs/decisions.md, "The new tab shows where websites see
 * you"). Parent process only. At profile-after-change: starts GeoSpoofDisplay.sys.mjs, which
 * publishes what the screens show, registers the GeoSpoofNewTab actor, which draws the new
 * tab's place card on about:home and about:newtab, and starts GeoSpoofToolbar.sys.mjs, which
 * labels the GeoSpoof toolbar button with the city and its local time. Each browser window also
 * counts about:geospoof-welcome (AboutGeoSpoofWelcome.sys.mjs) as an initial page, so the address
 * bar stays empty on it, as on about:home (docs/decisions.md, "A welcome page on first launch").
 * They don't depend on the look (geospoof.look.enabled): their files are in their own package,
 * chrome://geospoof-ui/, which jar.mn registers without contentaccessible, so a web page can't
 * load them.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  GeoSpoofDisplay: "resource:///modules/geospoof/GeoSpoofDisplay.sys.mjs",
  GeoSpoofToolbar: "resource:///modules/geospoof/GeoSpoofToolbar.sys.mjs",
});

export const NEWTAB_ACTOR = "GeoSpoofNewTab";
export const WELCOME_URL = "about:geospoof-welcome";

let started = false;
export function startup() {
  if (started) {
    return;
  }
  started = true;
  ChromeUtils.registerWindowActor(NEWTAB_ACTOR, {
    parent: { esModuleURI: "resource:///modules/geospoof/actors/GeoSpoofNewTabParent.sys.mjs" },
    child: {
      esModuleURI: "resource:///modules/geospoof/actors/GeoSpoofNewTabChild.sys.mjs",
      events: { DOMContentLoaded: {} },
    },
    matches: ["about:home*", "about:newtab*"],
    messageManagerGroups: ["browsers"],
  });
  lazy.GeoSpoofDisplay.startup();
  lazy.GeoSpoofToolbar.startup();
  Services.obs.addObserver(addInitialPage, "browser-window-before-show");
  for (const win of Services.wm.getEnumerator("navigator:browser")) {
    addInitialPage(win);
  }
}

/** browser.js's gInitialPages: pages that leave the address bar empty (isInitialPage()). */
function addInitialPage(win) {
  const pages = win.gInitialPages;
  if (Array.isArray(pages) && !pages.includes(WELCOME_URL)) {
    pages.push(WELCOME_URL);
  }
}

/** XPCOM entry point: components.conf registers this for profile-after-change. */
export class GeoSpoofUIStartup {
  observe(_subject, topic) {
    if (topic === "profile-after-change") {
      startup();
    }
  }
}
GeoSpoofUIStartup.prototype.QueryInterface = ChromeUtils.generateQI(["nsIObserver"]);
