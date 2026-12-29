// Copyright (c) 2026 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// nav-accept-language (blueprint section 8): the server sees the destination's Accept-Language
// on a cross-site navigation and on each redirect hop. A navigation request goes out with the
// tab's current context, so without the engine module's rewrite it would carry the page being
// left's language. Main location Paris, a site location for a.test in Tokyo, locale "match".
import { configure, engineIdentity, launch, PLACES, acceptLanguageOf } from "../lib/session.mjs";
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
  const rows = [];
  try {
    const addon = await configure(ctx, "nav-accept-language", bidi, { main: PLACES.paris, site: PLACES.tokyo });
    if (!addon) return { cases, surfaces, setupFailed: true };
    const url = (host, p = "/p.html", params = {}) => `http://${host}:${port}${p}?${new URLSearchParams(params)}`;
    const want = {};
    for (const host of ["a.test", "b.test", "c.test"]) {
      const identity = await engineIdentity(bidi, addon.chrome, url(host));
      want[host] = identity?.languages ? acceptLanguageOf(identity.languages) : null;
    }
    ctx.log(`nav-accept-language: expected ${JSON.stringify(want)}`);
    if (!want["a.test"] || !want["b.test"] || want["a.test"] === want["b.test"]) {
      ctx.error("nav-accept-language", "setup", `the two identities need different languages: ${JSON.stringify(want)}`);
      return { cases, surfaces, setupFailed: true };
    }
    const tab = await bidi.newTab();
    const n = ctx.quick ? 3 : 10;
    let seq = 0;
    const hop = (tag, steps) => {
      // steps: hosts in order; each but the last answers 302 to the next.
      let target = url(steps.at(-1), "/p.html", { run: tag, al: `${tag}:${steps.at(-1)}:${steps.length - 1}` });
      for (let i = steps.length - 2; i >= 0; i--) {
        target = url(steps[i], "/hop", { to: target, al: `${tag}:${steps[i]}:${i}` });
      }
      return target;
    };
    for (let i = 0; i < n; i++) {
      for (const [kind, steps, how] of [
        ["nav b.test→a.test", ["b.test", "a.test"], "start-on-first"],
        ["nav a.test→b.test", ["a.test", "b.test"], "start-on-first"],
        ["link a.test→b.test", ["a.test", "b.test"], "link"],
        ["redirect b.test→c.test→a.test", ["b.test", "c.test", "a.test"], "redirect"],
      ]) {
        const tag = `nal${++seq}`;
        // Start on the first host, then go to the rest.
        await bidi.navigate(tab, url(steps[0], "/p.html", { run: `${tag}-start` }));
        ctx.server.requests.length = 0;
        if (how === "redirect") {
          await bidi.navigate(tab, hop(tag, steps));
        } else {
          const target = url(steps.at(-1), "/p.html", { run: tag, al: `${tag}:${steps.at(-1)}:1` });
          if (how === "link") {
            await bidi.evaluate(tab, `setTimeout(() => { location.href = ${JSON.stringify(target)}; }, 0), true`);
            // Wait for the new page itself, not just its request: a BiDi navigate started while
            // this page-initiated one is still loading hung for 60 s (twice in seven full runs).
            for (let t = 0; t < 5000 && !ctx.server.beacons.some(b => b.run === tag && b.k === "first"); t += 25) await sleep(25);
          } else {
            await bidi.navigate(tab, target);
          }
        }
        const seen = ctx.server.requests.filter(r => r.tag.startsWith(`${tag}:`));
        const hops = how === "redirect" ? steps : [steps.at(-1)];
        for (const host of hops) {
          const r = seen.find(x => x.host === host);
          const row = { kind, host, got: r?.acceptLanguage ?? null, want: want[host] };
          rows.push(row);
        }
      }
    }
  } finally {
    await browser.stop();
  }
  const byKind = {};
  for (const r of rows) {
    const k = (byKind[`${r.kind} @${r.host}`] ??= { ok: 0, n: 0, sample: null });
    k.n++;
    if (r.got === r.want) k.ok++;
    else k.sample ??= `got ${r.got}, want ${r.want}`;
  }
  for (const [name, k] of Object.entries(byKind)) {
    check(name, k.ok === k.n, `${k.ok}/${k.n} requests carried the destination's Accept-Language${k.sample ? `; ${k.sample}` : ""}`);
  }
  const ok = rows.filter(r => r.got === r.want).length;
  surfaces["navigation-accept-language"] = {
    measured: ok === rows.length ? "spoofed" : ok === 0 ? "real" : "partial",
    value: `${ok}/${rows.length} navigation requests and redirect hops carried their destination's Accept-Language`,
  };
  return { cases, surfaces, rows };
}
