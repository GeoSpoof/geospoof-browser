// Copyright (c) 2026 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// nav-accept-language (blueprint section 8): the server sees the destination's Accept-Language
// on a cross-site navigation and on each redirect hop. A navigation request goes out with the
// tab's current context, so without the engine module's rewrite it would carry the page being
// left's language. Main location Paris, a site location for a.test in Tokyo, locale "match".
//
// webtransport-accept-language: a WebTransport session's CONNECT request is made by the parent
// with no load group, so it has no tab to take a language from. The leak server has no HTTP/3, so
// a chrome-scope observer reads the request's header at http-on-modify-request (what goes out),
// for a session opened by an a.test page and by a dedicated worker it starts, to a port nothing
// listens on. Stock Firefox sends every request the same list, so the header must equal the one
// the page's own navigation carried.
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
  const wtRows = [];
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
    await webTransportRows(ctx, bidi, addon.chrome, tab, url, want["a.test"], wtRows);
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
  if (wtRows.length) {
    for (const kind of ["page", "dedicated worker"]) {
      const k = wtRows.filter(r => r.kind === kind);
      const bad = k.find(r => r.got !== r.want);
      check(`WebTransport from a ${kind} @a.test`, !bad, `${k.filter(r => r.got === r.want).length}/${k.length} WebTransport requests carried the navigation's Accept-Language${bad ? `; got ${bad.got}, want ${bad.want}` : ""}`);
    }
    const wtOk = wtRows.filter(r => r.got === r.want).length;
    surfaces["webtransport-accept-language"] = {
      measured: wtOk === wtRows.length ? "spoofed" : wtOk === 0 ? "real" : "partial",
      value: `${wtOk}/${wtRows.length} WebTransport requests (page and dedicated worker) carried the Accept-Language of the page's navigation (${wtRows[0].want}); ${wtRows.find(r => r.got !== r.want) ? `one sent ${wtRows.find(r => r.got !== r.want).got}` : "none differed"}`,
    };
  }
  return { cases, surfaces, rows, wtRows };
}

/** Chrome-scope code: record the Accept-Language of each WebTransport request by URL. */
const WT_OBSERVE = `(() => {
  if (!window.gsbWebTransport) {
    const seen = {};
    const observer = subject => {
      const channel = subject.QueryInterface(Ci.nsIHttpChannel);
      if (channel.loadInfo.externalContentPolicyType !== Ci.nsIContentPolicy.TYPE_WEB_TRANSPORT) return;
      let value = null;
      try { value = channel.getRequestHeader("Accept-Language"); } catch {}
      if (!(channel.URI.spec in seen)) seen[channel.URI.spec] = value;
    };
    Services.obs.addObserver(observer, "http-on-modify-request");
    window.gsbWebTransport = { seen, observer };
  }
  return true;
})()`;
const WT_STOP = `(() => {
  if (window.gsbWebTransport) Services.obs.removeObserver(window.gsbWebTransport.observer, "http-on-modify-request");
  delete window.gsbWebTransport;
  return true;
})()`;
/** Page code: open a WebTransport session to `target` from the page or a dedicated worker. */
const wtOpen = (kind, target) => `(async () => {
  const open = ${'`'}const wt = new WebTransport(${JSON.stringify(target)}); wt.ready.catch(() => {}); wt.closed.catch(() => {});${'`'};
  if (${JSON.stringify(kind)} === "page") { new Function(open)(); return true; }
  const w = new Worker(URL.createObjectURL(new Blob([open + "; postMessage(1);"], { type: "text/javascript" })));
  // Kept alive until the page goes: the session request is sent by then, but not necessarily opened.
  await new Promise(resolve => { w.onmessage = resolve; });
  window.gsbWorkers = [...(window.gsbWorkers || []), w];
  return true;
})()`;

// webtransport-accept-language: on an a.test page (Tokyo), sessions from the page and from a
// dedicated worker, each compared with the Accept-Language the page's own navigation carried.
async function webTransportRows(ctx, bidi, chrome, tab, url, wantA, rows) {
  const tag = "nalwt";
  ctx.server.requests.length = 0;
  await bidi.navigate(tab, url("a.test", "/p.html", { run: tag, al: `${tag}:a.test:0` }));
  const nav = ctx.server.requests.find(r => r.tag === `${tag}:a.test:0`)?.acceptLanguage ?? null;
  if (!nav || nav !== wantA) {
    ctx.error("nav-accept-language", "webtransport setup", `the a.test navigation sent ${nav}, the engine's identity ${wantA}`);
    return;
  }
  await bidi.evaluate(chrome, WT_OBSERVE);
  try {
    const n = ctx.quick ? 1 : 3;
    for (let i = 0; i < n; i++) {
      for (const kind of ["page", "dedicated worker"]) {
        // A port nothing listens on: the session fails, only its request's header matters.
        const target = `https://a.test:4433/geospoof-webtransport?${kind.replace(" ", "-")}-${i}-${Math.random()}`;
        await bidi.evaluate(tab, wtOpen(kind, target));
        let got;
        for (let t = 0; t < 5000; t += 50) {
          got = JSON.parse(await bidi.evaluate(chrome, `JSON.stringify(window.gsbWebTransport.seen[${JSON.stringify(target)}] ?? "__none__")`));
          if (got !== "__none__") break;
          await sleep(50);
        }
        if (got === "__none__") {
          ctx.error("nav-accept-language", `WebTransport from a ${kind}`, "no WebTransport request reached http-on-modify-request in 5 s");
          rows.length = 0;
          return;
        }
        rows.push({ kind, got, want: nav });
      }
    }
  } finally {
    await bidi.evaluate(chrome, WT_STOP);
  }
}
