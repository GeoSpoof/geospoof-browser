/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

"use strict";

// A spoofed tab's location requests wait one of Core Location's measured answer times
// (GeolocationTiming.sys.mjs, engine patch E17): the actor hands the list to the tab's override.

const Engine = ChromeUtils.importESModule("resource:///modules/geospoof/GeoSpoofEngine.sys.mjs");
const { ANSWER_DELAYS_MS, ANSWER_REPEATS_MS, FIX_STEPS_UM } = ChromeUtils.importESModule(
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
add_task(async function a_new_frame_is_not_a_new_position() {
  // Each new window in the tab runs the actor. Setting the same position again would be a new
  // device position to Firefox: it calls the tab's watches and answers a waiting request at once.
  const min = Math.min(...ANSWER_DELAYS_MS);
  await Engine.setPolicy(policy(), ADDON);
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    const r = await SpecialPowers.spawn(browser, [], async () => {
      const doc = content.document;
      const sleep = ms => new content.Promise(res => content.setTimeout(res, ms));
      const addFrame = () =>
        new content.Promise(res => {
          const frame = doc.createElement("iframe");
          frame.srcdoc = "<p>frame</p>";
          frame.onload = res;
          doc.body.append(frame);
        });
      let calls = 0;
      let first;
      const firstCall = new content.Promise(res => (first = res));
      content.navigator.geolocation.watchPosition(() => {
        calls++;
        first();
      });
      await firstCall;
      for (let i = 0; i < 3; i++) {
        await addFrame();
      }
      await sleep(300);
      const watchCalls = calls;
      const waits = [];
      for (let i = 0; i < 12; i++) {
        waits.push(
          await new content.Promise(resolve => {
            const t0 = content.performance.now();
            content.navigator.geolocation.getCurrentPosition(
              () => resolve(content.performance.now() - t0),
              () => resolve(-1)
            );
            content.setTimeout(addFrame, 3);
          })
        );
      }
      return { watchCalls, waits };
    });
    // The answer and at most Core Location's two next fixes; each frame used to add one.
    Assert.lessOrEqual(r.watchCalls, 3, `three new frames called the watch no more (${r.watchCalls})`);
    for (const ms of r.waits) {
      Assert.greaterOrEqual(ms, min - 1, `waited ${Math.round(ms)} ms with a frame added`);
    }
    Assert.ok(
      r.waits.some(ms => ms >= 50),
      `some requests waited 50 ms or more with a frame added (${r.waits.map(Math.round)})`
    );
  });
});

add_task(async function an_answer_brings_core_locations_next_fixes() {
  // After an answer, Core Location calls a running watch once or twice more, each time a small
  // step from the last fix (GeolocationTiming.sys.mjs); the next request is answered at the last.
  Assert.ok(Object.isFrozen(ANSWER_REPEATS_MS) && Object.isFrozen(FIX_STEPS_UM), "the lists are frozen");
  is(ANSWER_REPEATS_MS.length % 2, 0, "the repeats are pairs");
  const longest = Math.max(...FIX_STEPS_UM) / 1e6;
  await Engine.setPolicy(policy(), ADDON);
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    const runs = await SpecialPowers.spawn(browser, [], async () => {
      const geo = content.navigator.geolocation;
      const sleep = ms => new content.Promise(res => content.setTimeout(res, ms));
      const at = p => [p.coords.latitude, p.coords.longitude, p.coords.accuracy];
      const seen = [];
      geo.watchPosition(p => seen.push({ t: content.performance.now(), pos: at(p) }));
      await sleep(1500);
      const out = [];
      for (let i = 0; i < 6; i++) {
        const from = seen.length;
        const answer = await new content.Promise(res => geo.getCurrentPosition(p => res(at(p))));
        const last = seen.at(-1)?.pos;
        await sleep(800);
        out.push({ answer, before: last, calls: seen.slice(from).map(c => c.pos) });
      }
      return out;
    });
    const metres = (a, b) =>
      Math.hypot((b[0] - a[0]) * 111320, (b[1] - a[1]) * 111320 * Math.cos((a[0] * Math.PI) / 180));
    for (const [i, r] of runs.entries()) {
      Assert.ok(r.calls.length === 2 || r.calls.length === 3, `request ${i}: the watch was called ${r.calls.length} times`);
      Assert.deepEqual(r.calls[0], r.answer, `request ${i}: the watch's first call is the answer`);
      for (let k = 1; k < r.calls.length; k++) {
        const d = metres(r.calls[k - 1], r.calls[k]);
        Assert.ok(d > 0 && d <= longest + 1e-6, `request ${i}, fix ${k}: a new position ${d} m on`);
        is(r.calls[k][2], r.answer[2], `request ${i}, fix ${k}: the same accuracy`);
        Assert.less(metres([35.6762, 139.6503], r.calls[k]), 1, `request ${i}, fix ${k}: within 1 m of the point`);
      }
      if (i > 0) {
        Assert.deepEqual(r.answer, runs[i - 1].calls.at(-1), `request ${i}: answered at the last fix`);
      }
    }
  });
});
