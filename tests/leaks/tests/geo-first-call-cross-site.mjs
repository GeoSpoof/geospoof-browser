// Copyright (c) 2026 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// geo-first-call-cross-site (blueprint section 8): after a cross-site navigation, the new
// page's first script calls getCurrentPosition at once and again 1 s later. Both must give the
// new site's point, and each position's timestamp must be fresh at delivery (under 50 ms old),
// as a real device's is. Main location Paris, a site location for a.test in Tokyo.
// geo-coordinate-precision: the delivered position isn't the configured digits with a whole-metre
// accuracy (gap ranks 2 and 11): at least 7 decimals in both coordinates, a fractional accuracy,
// within 1 m of the set point, and the page's two calls agree.
import { configure, launch, near, PLACES } from "../lib/session.mjs";
import { sleep } from "../lib/bidi.mjs";

const MAX_AGE_MS = 50;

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
  const natural = answered.filter(r => decimals(r.lat) >= 7 && decimals(r.lon) >= 7 && typeof r.acc === "number" && !Number.isInteger(r.acc) && metres(r) < 1);
  const pairs = first.map(f => [f, rows.find(r => r.k === "geo-later" && r.run === f.run)]);
  const agree = pairs.filter(([f, l]) => l && f.lat === l.lat && f.lon === l.lon && f.acc === l.acc).length;
  const sample = answered[0];
  surfaces["geo-coordinate-precision"] = {
    measured: answered.length === rows.length && natural.length === rows.length && agree === pairs.length ? "spoofed" : "known-gap",
    value: `${natural.length}/${rows.length} positions unrounded (>=7 decimals), fractional accuracy and within 1 m of the set point; ${agree}/${pairs.length} first and later calls agree${sample ? `; e.g. ${sample.host} offset ${metres(sample).toFixed(2)} m, ${decimals(sample.lat)}/${decimals(sample.lon)} decimals, accuracy ${sample.acc}` : ""}`,
  };
  const ages = rows.map(r => r.ageMs).filter(a => typeof a === "number");
  const fresh = ages.filter(a => a < MAX_AGE_MS).length;
  surfaces["geo-timestamp-age"] = {
    measured: fresh === rows.length ? "spoofed" : "known-gap",
    value: `${fresh}/${rows.length} positions under ${MAX_AGE_MS} ms old at delivery (max ${Math.max(...ages)} ms)`,
  };
  return { cases, surfaces, rows };
}
