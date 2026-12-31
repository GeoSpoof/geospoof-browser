// Copyright (c) 2026 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// geo-first-call-cross-site (blueprint section 8): after a cross-site navigation, the new
// page's first script calls getCurrentPosition at once and again 1 s later. Both must give the
// new site's point, and each position's timestamp must be fresh at delivery (under 50 ms old),
// as a real device's is. Main location Paris, a site location for a.test in Tokyo.
// geo-coordinate-precision: the delivered position isn't the configured digits (gap ranks 2 and
// 11) and has Core Location's format: at least 7 decimals in both coordinates, an accuracy in
// whole metres (39 of 39 Core Location answers, measured 2026-12-30), within 1 m of the set point,
// and the page's later call is at a new position with the same accuracy: Core Location's next
// fixes after an answer move it (every one of 72, measured 2026-12-31).
// geo-answer-latency: each call waits as long as Core Location takes to answer
// (GeolocationTiming.sys.mjs): every call within the measured range plus SLACK_MS, and the median
// within its middle half plus MEDIAN_SLACK_MS. The harness's own overhead, measured on the 0.1
// release with no delay (2026-12-30 23:52:03Z, 40 calls), was 3-69 ms, median 18, upper quartile 21.
// geo-answer-together: two requests made in one task are answered within TOGETHER_MS of each
// other, as one device update answers every pending request in Firefox (Geolocation::Update). A
// third, 30 ms later, is reported: it joins them when it was still waiting.
// geo-answer-frame: a new frame in the page is not a new position. Two frames loading add no call
// to a running watch beyond the device's own (at most 3 for one start, WATCH_CALLS), and a request with a frame added 3 ms after it still waits: every
// wait within the measured range plus SLACK_MS, and the median within its middle half plus
// MEDIAN_SLACK_MS. Before the fix, each frame's window set the tab's override again.
// geo-hidden-tab-shown: with the tab in the background, a getCurrentPosition, a watch and a
// request with a 1 s timeout; then the tab is shown again. Core Location's device update reaches
// no hidden document and comes again only when a request starts the device, so (measured
// 2026-12-31 through GeoSpoof Browser 0.1 with GeoSpoof off) nothing is answered while hidden
// (12 of 12 launches) or in the 20-40 s after the tab is shown (11 of 11), and the next request's
// answer reaches the held request and the watch with it (6 of 6). Spoofed: the 1 s request times out, nothing
// else is answered while hidden or in the 1.5 s after the tab is shown, and the next request
// waits within the measured range and is answered within TOGETHER_MS of the held two.
// geo-watch-repeat: how often that answer calls the watch in the next 700 ms, and whether the
// later calls are at new positions. Core Location (measured 2026-12-31, 25 launches, 161 starts
// of the device with a watch running): 3 calls in 143 (two fixes 0-77 ms after the answer, the
// second within 3 ms of the first), 2 in 18 (one fix 479-569 ms after it), each later call at a
// new position (72 of 72); spoofed means 2 or 3 calls, all after the first at new positions.
import { configure, launch, near, PLACES } from "../lib/session.mjs";
import { sleep } from "../lib/bidi.mjs";
import { ANSWER_DELAYS_MS } from "../../../additions/browser/components/geospoof/GeolocationTiming.sys.mjs";

const MAX_AGE_MS = 50;
const SLACK_MS = 100;
const MEDIAN_SLACK_MS = 21;
const TOGETHER_MS = 10;
const WATCH_CALLS = [2, 3];

export async function run(ctx) {
  const port = ctx.server.address().port;
  const cases = [];
  const surfaces = {};
  const check = (name, ok, detail) => {
    cases.push({ name, ok: !!ok, detail });
    if (!ok) ctx.log(`case failed: ${name}: ${detail}`);
  };
  const { browser, bidi } = await launch(ctx);
  const rows = [];
  const together = [];
  const framed = [];
  let hidden = null;
  try {
    const addon = await configure(ctx, "geo-first-call-cross-site", bidi, { main: PLACES.paris, site: PLACES.tokyo });
    if (!addon) return { cases, surfaces, setupFailed: true };
    const tab = await bidi.newTab();
    const n = ctx.quick ? 6 : 20;
    let host = "b.test";
    for (let i = 0; i < n; i++) {
      host = host === "a.test" ? "b.test" : "a.test";
      const run = `geo-${i}-${host}`;
      await bidi.navigate(tab, `http://${host}:${port}/geo-first.html?run=${run}`);
      const want = host === "a.test" ? PLACES.tokyo : PLACES.paris;
      for (const k of ["geo-first", "geo-later"]) {
        let b = null;
        for (let t = 0; t < 10000 && !b; t += 50) {
          b = ctx.server.beacons.find(x => x.run === run && x.k === k);
          if (!b) await sleep(50);
        }
        rows.push({ k, host, run, want, ...(b ?? { error: "no reply" }) });
      }
      let t = null;
      for (let w = 0; w < 10000 && !t; w += 50) {
        t = ctx.server.beacons.find(x => x.run === run && x.k === "geo-together");
        if (!t) await sleep(50);
      }
      together.push({ host, run, ...(t ?? { error: "no reply" }) });
      let f = null;
      for (let w = 0; w < 10000 && !f; w += 50) {
        f = ctx.server.beacons.find(x => x.run === run && x.k === "geo-frame");
        if (!f) await sleep(50);
      }
      framed.push({ host, run, ...(f ?? { error: "no reply" }) });
    }
    hidden = await hiddenTab(ctx, bidi, tab, port);
  } finally {
    await browser.stop();
  }
  for (const k of ["geo-first", "geo-later"]) {
    const rs = rows.filter(r => r.k === k);
    const right = rs.filter(r => near(r.lat, r.want.lat) && near(r.lon, r.want.lon));
    const fresh = rs.filter(r => typeof r.ageMs === "number" && r.ageMs < MAX_AGE_MS);
    const ages = rs.map(r => r.ageMs).filter(a => typeof a === "number").sort((a, b) => a - b);
    const bad = rs.find(r => !(near(r.lat, r.want.lat) && near(r.lon, r.want.lon)));
    check(`${k}: the new site's point`, right.length === rs.length, `${right.length}/${rs.length}${bad ? `; e.g. ${bad.host} got ${bad.lat},${bad.lon}${bad.error ? ` (${bad.error})` : ""}` : ""}`);
    ctx.note(`${k}: position age at delivery ${ages[0]}–${ages.at(-1)} ms (median ${ages[Math.floor(ages.length / 2)]}), ${fresh.length}/${rs.length} under ${MAX_AGE_MS} ms`);
  }
  const first = rows.filter(r => r.k === "geo-first");
  const firstRight = first.filter(r => near(r.lat, r.want.lat)).length;
  surfaces["geo-first-call-cross-site"] = {
    measured: firstRight === first.length ? "spoofed" : first.every(r => near(r.lat, 40.7128)) ? "real" : "partial",
    value: `first getCurrentPosition after a cross-site navigation gave the new site's point ${firstRight}/${first.length}`,
  };
  const decimals = x => (String(x).split(".")[1] ?? "").length;
  const metres = r => {
    const dLat = (r.lat - r.want.lat) * 111320;
    const dLon = (r.lon - r.want.lon) * 111320 * Math.cos((r.want.lat * Math.PI) / 180);
    return Math.hypot(dLat, dLon);
  };
  const answered = rows.filter(r => typeof r.lat === "number");
  const natural = answered.filter(r => decimals(r.lat) >= 7 && decimals(r.lon) >= 7 && Number.isInteger(r.acc) && metres(r) < 1);
  const pairs = first.map(f => [f, rows.find(r => r.k === "geo-later" && r.run === f.run)]);
  const moved = pairs.filter(([f, l]) => l && (f.lat !== l.lat || f.lon !== l.lon) && f.acc === l.acc).length;
  const sample = answered[0];
  surfaces["geo-coordinate-precision"] = {
    measured: answered.length === rows.length && natural.length === rows.length && moved === pairs.length ? "spoofed" : "known-gap",
    value: `${natural.length}/${rows.length} positions unrounded (>=7 decimals), whole-metre accuracy and within 1 m of the set point; ${moved}/${pairs.length} later calls at a new position with the same accuracy${sample ? `; e.g. ${sample.host} offset ${metres(sample).toFixed(2)} m, ${decimals(sample.lat)}/${decimals(sample.lon)} decimals, accuracy ${sample.acc}` : ""}`,
  };
  const cl = [...ANSWER_DELAYS_MS].sort((a, b) => a - b);
  const at = (xs, q) => xs[Math.floor((xs.length - 1) * q)];
  const [lo, hi, q1, q3] = [cl[0], cl.at(-1), at(cl, 0.25), at(cl, 0.75)];
  const waits = rows.map(r => r.waitMs).filter(w => typeof w === "number").sort((a, b) => a - b);
  const inRange = waits.filter(w => w >= lo && w <= hi + SLACK_MS).length;
  const median = at(waits, 0.5);
  const span = k => {
    const w = rows.filter(r => r.k === k && typeof r.waitMs === "number").map(r => r.waitMs).sort((a, b) => a - b);
    return w.length ? `${k} ${w[0]}-${w.at(-1)} ms (median ${at(w, 0.5)})` : `${k} none`;
  };
  surfaces["geo-answer-latency"] = {
    measured: waits.length === rows.length && inRange === rows.length && median >= q1 && median <= q3 + MEDIAN_SLACK_MS ? "spoofed" : "known-gap",
    value: `${inRange}/${rows.length} calls answered in ${lo}-${hi + SLACK_MS} ms, median ${median} ms (Core Location ${lo}-${hi} ms, middle half ${q1}-${q3}, plus ${SLACK_MS} and ${MEDIAN_SLACK_MS} for the harness); ${span("geo-first")}, ${span("geo-later")}`,
  };
  const spreads = together.map(t => t.pairSpreadMs).filter(x => typeof x === "number").sort((a, b) => a - b);
  const close = together.filter(t => t.errors === 0 && t.pairSpreadMs <= TOGETHER_MS).length;
  const joined = together.filter(t => Math.abs(t.thirdMs - t.firstMs) <= TOGETHER_MS).length;
  surfaces["geo-answer-together"] = {
    measured: close === together.length ? "spoofed" : "known-gap",
    value: `${close}/${together.length} pairs of requests made in one task answered within ${TOGETHER_MS} ms of each other (spread ${spreads[0]}-${spreads.at(-1)} ms); a third 30 ms later joined them ${joined}/${together.length}`,
  };
  const fWaits = framed.map(f => f.waitMs).filter(w => typeof w === "number").sort((a, b) => a - b);
  const fMedian = at(fWaits, 0.5);
  const oneCall = framed.filter(f => f.watchCalls >= 1 && f.watchCalls <= WATCH_CALLS.at(-1)).length;
  const fInRange = fWaits.filter(w => w >= lo && w <= hi + SLACK_MS).length;
  surfaces["geo-answer-frame"] = {
    measured: oneCall === framed.length && fInRange === framed.length && fMedian >= q1 && fMedian <= q3 + MEDIAN_SLACK_MS ? "spoofed" : "known-gap",
    value: `a watch called 1-${WATCH_CALLS.at(-1)} times while two frames loaded ${oneCall}/${framed.length} (${[...new Set(framed.map(f => f.watchCalls))].sort().join(", ")}); a request with a frame added 3 ms later answered in ${lo}-${hi + SLACK_MS} ms ${fInRange}/${framed.length}, waits ${fWaits[0]}-${fWaits.at(-1)} ms, median ${fMedian}`,
  };
  const h = hidden;
  const together3 = h && typeof h.kick === "number" && h.get.length === 1 && h.watch.length >= 1 &&
    typeof h.get[0] === "number" && typeof h.watch[0] === "number" &&
    Math.max(Math.abs(h.kick - h.get[0]), Math.abs(h.kick - h.watch[0])) <= TOGETHER_MS;
  const quiet = h && h.hidden === "true" && h.whileHidden === "0/0" && h.afterShown === "0/0" && h.timedOut === 3;
  surfaces["geo-hidden-tab-shown"] = {
    measured: !h ? "other" : quiet && together3 && h.kickWaitMs >= lo && h.kickWaitMs <= hi + SLACK_MS ? "spoofed" : "known-gap",
    value: h ? `hidden ${h.hidden}; answered while hidden ${h.whileHidden}, 1.5 s after shown ${h.afterShown} (request, watch); 1 s request ${h.timedOut === 3 ? "timed out" : h.timedOut}; next request waited ${h.kickWaitMs} ms and reached the held request ${typeof h.get[0] === "number" ? Math.round(h.get[0] - h.kick) : h.get[0]} ms and the watch ${typeof h.watch[0] === "number" ? Math.round(h.watch[0] - h.kick) : h.watch[0]} ms from it` : "not run",
  };
  const allMoved = h && h.moved.length === h.watch.length - 1 && h.moved.every(Boolean);
  surfaces["geo-watch-repeat"] = {
    measured: !h ? "other" : WATCH_CALLS.includes(h.watch.length) && allMoved ? "spoofed" : "known-gap",
    value: h ? `the watch was called ${h.watch.length} time(s) in the 700 ms after the next request's answer${h.watch.length > 1 ? `, ${h.watch.slice(1).map(t => Math.round(t - h.watch[0])).join(", ")} ms after the first, ${h.moved.filter(Boolean).length}/${h.moved.length} at a new position` : ""}` : "not run",
  };
  const ages = rows.map(r => r.ageMs).filter(a => typeof a === "number");
  const fresh = ages.filter(a => a < MAX_AGE_MS).length;
  surfaces["geo-timestamp-age"] = {
    measured: fresh === rows.length ? "spoofed" : "known-gap",
    value: `${fresh}/${rows.length} positions under ${MAX_AGE_MS} ms old at delivery (max ${Math.max(...ages)} ms)`,
  };
  return { cases, surfaces, rows, together, framed, hidden };
}
/** geo-hidden-tab-shown: the geo page held in the background, then shown again. */
async function hiddenTab(ctx, bidi, tab, port) {
  const run = "geo-hidden";
  await bidi.navigate(tab, `http://b.test:${port}/geo-first.html?run=${run}`);
  for (let w = 0; w < 10000 && !ctx.server.beacons.find(x => x.run === run && x.k === "geo-frame"); w += 50) await sleep(50);
  const front = await bidi.newTab();
  try {
    await bidi.navigate(front, "about:blank");
    for (let w = 0; w < 3000 && (await bidi.evaluate(tab, "String(document.hidden)")) !== "true"; w += 100) await sleep(100);
    const state = await bidi.evaluate(tab, "gfHold()");
    await sleep(2000);
    const count = s => `${s.get.length}/${s.watch.length}`;
    const whileHidden = JSON.parse(await bidi.evaluate(tab, "gfRead()"));
    await bidi.cmd("browsingContext.activate", { context: tab });
    for (let w = 0; w < 3000 && (await bidi.evaluate(tab, "String(document.hidden)")) !== "false"; w += 100) await sleep(100);
    await sleep(1500);
    const afterShown = JSON.parse(await bidi.evaluate(tab, "gfRead()"));
    const done = JSON.parse(await bidi.evaluate(tab, "gfKick()", { timeoutMs: 15000 }));
    return { ...done, hidden: state, whileHidden: count(whileHidden), afterShown: count(afterShown) };
  } finally {
    await bidi.cmd("browsingContext.close", { context: front }).catch(() => {});
  }
}
