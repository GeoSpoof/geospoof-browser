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
// and the page's two calls agree.
// geo-answer-latency: each call waits as long as Core Location takes to answer
// (GeolocationTiming.sys.mjs): every call within the measured range and the median within its
// middle half, each plus SLACK_MS for the harness (its own overhead was 3-65 ms with no delay).
import { configure, launch, near, PLACES } from "../lib/session.mjs";
import { sleep } from "../lib/bidi.mjs";
import { ANSWER_DELAYS_MS } from "../../../additions/browser/components/geospoof/GeolocationTiming.sys.mjs";

const MAX_AGE_MS = 50;
const SLACK_MS = 100;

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
    }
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
  const agree = pairs.filter(([f, l]) => l && f.lat === l.lat && f.lon === l.lon && f.acc === l.acc).length;
  const sample = answered[0];
  surfaces["geo-coordinate-precision"] = {
    measured: answered.length === rows.length && natural.length === rows.length && agree === pairs.length ? "spoofed" : "known-gap",
    value: `${natural.length}/${rows.length} positions unrounded (>=7 decimals), whole-metre accuracy and within 1 m of the set point; ${agree}/${pairs.length} first and later calls agree${sample ? `; e.g. ${sample.host} offset ${metres(sample).toFixed(2)} m, ${decimals(sample.lat)}/${decimals(sample.lon)} decimals, accuracy ${sample.acc}` : ""}`,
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
    measured: waits.length === rows.length && inRange === rows.length && median >= q1 && median <= q3 + SLACK_MS ? "spoofed" : "known-gap",
    value: `${inRange}/${rows.length} calls answered in ${lo}-${hi + SLACK_MS} ms, median ${median} ms (Core Location ${lo}-${hi} ms, middle half ${q1}-${q3}, plus ${SLACK_MS} for the harness); ${span("geo-first")}, ${span("geo-later")}`,
  };
  const ages = rows.map(r => r.ageMs).filter(a => typeof a === "number");
  const fresh = ages.filter(a => a < MAX_AGE_MS).length;
  surfaces["geo-timestamp-age"] = {
    measured: fresh === rows.length ? "spoofed" : "known-gap",
    value: `${fresh}/${rows.length} positions under ${MAX_AGE_MS} ms old at delivery (max ${Math.max(...ages)} ms)`,
  };
  return { cases, surfaces, rows };
}
