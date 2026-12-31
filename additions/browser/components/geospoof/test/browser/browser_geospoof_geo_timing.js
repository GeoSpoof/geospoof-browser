/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

"use strict";

// A spoofed tab's location requests wait one of Core Location's measured answer times
// (GeolocationTiming.sys.mjs, engine patch E17): the actor hands the list to the tab's override.

const Engine = ChromeUtils.importESModule("resource:///modules/geospoof/GeoSpoofEngine.sys.mjs");
const { ANSWER_DELAYS_MS } = ChromeUtils.importESModule(
  "resource:///modules/geospoof/GeolocationTiming.sys.mjs"
);
const ADDON = "browser@geospoof.com";
const PAGE = "https://example.com/browser/browser/components/geospoof/test/browser/file_geospoof_geo.html";

function policy() {
  return {
    version: 1,
    revision: 1,
    settings: {
      enabled: true,
      scopeMode: "all",
      allowlist: [],
      denylist: [],
      siteLocations: [],
      proFeaturesBlocked: false,
    },
    siteGroups: {},
    identities: {
      main: {
        timezone: "Asia/Tokyo",
        languages: null,
        position: { latitude: 35.6762, longitude: 139.6503, accuracy: 30 },
        geolocationPrompt: "none",
      },
      sites: {},
    },
  };
}

add_setup(async function () {
  await SpecialPowers.pushPrefEnv({ set: [["permissions.default.geo", 0]] });
  registerCleanupFunction(async () => {
    Engine._resetForTesting();
    Services.perms.removeAll();
  });
});

add_task(async function requests_wait_a_measured_delay() {
  Assert.ok(Object.isFrozen(ANSWER_DELAYS_MS), "the list is frozen");
  const min = Math.min(...ANSWER_DELAYS_MS);
  const max = Math.max(...ANSWER_DELAYS_MS);
  await Engine.setPolicy(policy(), ADDON);
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    const times = await SpecialPowers.spawn(browser, [], async () => {
      const out = [];
      for (let i = 0; i < 12; i++) {
        out.push(
          await new content.Promise(resolve => {
            const t0 = content.performance.now();
            content.navigator.geolocation.getCurrentPosition(
              p => resolve([Math.round(p.coords.latitude), content.performance.now() - t0]),
              e => resolve([`error ${e.code}`, 0])
            );
          })
        );
      }
      return out;
    });
    for (const [lat, ms] of times) {
      is(lat, 36, "the spoofed position");
      Assert.greaterOrEqual(ms, min - 1, `waited ${Math.round(ms)} ms, at least the shortest measured`);
      Assert.less(ms, max + 1000, `waited ${Math.round(ms)} ms, near the longest measured`);
    }
    // 6 of the 39 samples are under 50 ms: all 12 under it by chance is about 1 in 10^10.
    Assert.ok(
      times.some(([, ms]) => ms >= 50),
      `some requests waited 50 ms or more (${times.map(([, ms]) => Math.round(ms))})`
    );
  });
});
