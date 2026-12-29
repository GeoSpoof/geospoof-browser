// Copyright (c) 2026 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// popup-about-blank (blueprint 4.2 and 8): an opener can read its popup's initial about:blank
// synchronously (same origin until the popup navigates). It must see the opener's identity,
// not the real one; and the popup's own page, once loaded, gets its own site's identity.
// Main location Paris, a site location for a.test in Tokyo, locale "match".
//
// Then a popup that keeps its opener navigates cross-site (a.test → b.test). E3 keeps such a
// context instead of replacing it (docs/decisions.md), so the identity changes in place: the
// leaving page's pagehide and unload are read to see whether they get the new site's zone.
import { configure, launch, PLACES } from "../lib/session.mjs";
import { sleep } from "../lib/bidi.mjs";

export async function run(ctx) {
  const port = ctx.server.address().port;
  const cases = [];
  const surfaces = {};
  const check = (name, ok, detail) => {
    cases.push({ name, ok: !!ok, detail });
    if (!ok) ctx.log(`case failed: ${name}: ${detail}`);
  };
  const { browser, bidi } = await launch(ctx);
  const reads = [];
  const openerReads = [];
  try {
    const addon = await configure(ctx, "popup-about-blank", bidi, { main: PLACES.paris, site: PLACES.tokyo });
    if (!addon) return { cases, surfaces, setupFailed: true };
    const tab = await bidi.newTab();
    const n = ctx.quick ? 3 : 10;
    for (let i = 0; i < n; i++) {
      for (const [opener, want] of [["b.test", PLACES.paris.tz], ["a.test", PLACES.tokyo.tz]]) {
        await bidi.navigate(tab, `http://${opener}:${port}/probe.html`);
        for (const [what, target] of [["blank", ""], ["cross-site", `http://${opener === "a.test" ? "b.test" : "a.test"}:${port}/p.html?run=popup-${i}-${opener}`]]) {
          const r = JSON.parse(
            await bidi.evaluate(
              tab,
              `(() => { const w = window.open(${JSON.stringify(target)}, "_blank", "popup");
                 const r = { tz: w.Intl.DateTimeFormat().resolvedOptions().timeZone, lang: w.navigator.language, href: String(w.location.href) };
                 window.__popup = w; return JSON.stringify(r); })()`,
              { userActivation: true }
            )
          );
          reads.push({ opener, what, want, ...r });
          if (what === "cross-site") {
            const popupSite = opener === "a.test" ? "b.test" : "a.test";
            const run = `popup-${i}-${opener}`;
            let first = null;
            for (let t = 0; t < 5000 && !first; t += 50) {
              first = ctx.server.beacons.find(b => b.run === run && b.k === "first");
              if (!first) await sleep(50);
            }
            reads.push({ opener, what: "popup page first script", want: popupSite === "a.test" ? PLACES.tokyo.tz : PLACES.paris.tz, tz: first?.tz ?? null });
          }
          await bidi.evaluate(tab, "window.__popup.close(), true");
        }
      }
    }
    // Opener kept: b.test opens a popup on a.test (Tokyo), then sends it to b.test (Paris).
    const beacon = async (run, k, ms) => {
      for (let t = 0; t < ms; t += 50) {
        const b = ctx.server.beacons.find(x => x.run === run && x.k === k);
        if (b) return b;
        await sleep(50);
      }
      return null;
    };
    for (let i = 0; i < n; i++) {
      const r1 = `opener-${i}-a`;
      const r2 = `opener-${i}-b`;
      await bidi.navigate(tab, `http://b.test:${port}/probe.html`);
      await bidi.evaluate(
        tab,
        `(window.__popup = window.open(${JSON.stringify(`http://a.test:${port}/p.html?run=${r1}&unload=1`)}, "_blank", "popup"), true)`,
        { userActivation: true }
      );
      const first1 = await beacon(r1, "first", 5000);
      await bidi.evaluate(tab, `(window.__popup.location.href = ${JSON.stringify(`http://b.test:${port}/p.html?run=${r2}`)}, true)`);
      const first2 = await beacon(r2, "first", 5000);
      const hide = await beacon(r1, "pagehide", 1500);
      const unload = await beacon(r1, "unload", 500);
      const opener = JSON.parse(await bidi.evaluate(tab, "JSON.stringify({ open: !window.__popup.closed })"));
      openerReads.push({ first1: first1?.tz ?? null, first2: first2?.tz ?? null, pagehide: hide?.tz ?? null, unload: unload?.tz ?? null, popupOpen: opener.open });
      await bidi.evaluate(tab, "window.__popup.close(), true");
    }
  } finally {
    await browser.stop();
  }
  ctx.log(`opener-kept navigations: ${JSON.stringify(openerReads)}`);
  ctx.log(`opener-kept beacons: ${JSON.stringify(ctx.server.beacons.filter(b => /^opener-/.test(b.run)).map(b => [b.run, b.k, b.tz, b.persisted]))}`);
  const firstOk = openerReads.filter(r => r.first1 === PLACES.tokyo.tz && r.first2 === PLACES.paris.tz).length;
  check("opener kept: each page's first script reads its own site's zone", firstOk === openerReads.length, `${firstOk}/${openerReads.length} right; ${JSON.stringify(openerReads.find(r => !(r.first1 === PLACES.tokyo.tz && r.first2 === PLACES.paris.tz)) ?? null)}`);
  const oldReads = openerReads.flatMap(r => [r.pagehide, r.unload]).filter(v => v !== null);
  const sawNew = oldReads.filter(v => v === PLACES.paris.tz).length;
  surfaces["opener-navigation-old-page"] = {
    measured: !oldReads.length ? "not received" : sawNew === 0 ? "spoofed" : "known-gap",
    value: `leaving page (a.test, Tokyo) read the new site's zone (Paris) in ${sawNew} of ${oldReads.length} pagehide/unload reads over ${openerReads.length} navigations` +
      ` (pagehide ${openerReads.filter(r => r.pagehide === PLACES.paris.tz).length}/${openerReads.filter(r => r.pagehide !== null).length},` +
      ` unload ${openerReads.filter(r => r.unload === PLACES.paris.tz).length}/${openerReads.filter(r => r.unload !== null).length})`,
  };
  const groups = {};
  for (const r of reads) {
    const g = (groups[`${r.what} (opener ${r.opener})`] ??= { ok: 0, n: 0, sample: null });
    g.n++;
    if (r.tz === r.want) g.ok++;
    else g.sample ??= `${r.tz}, want ${r.want}`;
  }
  for (const [name, g] of Object.entries(groups)) {
    check(name, g.ok === g.n, `${g.ok}/${g.n} right${g.sample ? `; ${g.sample}` : ""}`);
  }
  const blank = reads.filter(r => r.what !== "popup page first script");
  const right = blank.filter(r => r.tz === r.want).length;
  const real = blank.filter(r => r.tz === ctx.systemZone).length;
  surfaces["popup-about-blank"] = {
    measured: right === blank.length ? "spoofed" : real === blank.length ? "real" : "partial",
    value: `opener read its popup's initial about:blank in the opener's zone ${right}/${blank.length} (real zone ${real})`,
  };
  return { cases, surfaces, reads, openerReads };
}
