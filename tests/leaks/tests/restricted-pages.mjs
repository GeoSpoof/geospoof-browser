// Copyright (c) 2026 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// restricted-pages: the pages where the extension's popup says "Extensions cannot run on this
// page" (isRestrictedUrl in the extension's src/background/restricted-url.ts). On Chrome, Safari
// and Firefox that is a content-script limit; GeoSpoof Browser applies the identity in the
// engine, so the list only means what its resolver makes of it. Main location Tokyo, language
// "match"; each page is read as a site would read it and compared with a normal page (a.test):
//   - the hosts Firefox and Chrome keep extensions off (addons.mozilla.org and the rest of
//     RESTRICTED_DOMAINS), mapped to the test server with network.dns.localDomains, over http
//     with the HSTS preload list off (the hostname is what the resolver reads);
//   - a file: page, a data:text/html page typed in the address bar, and a blob: page a site
//     navigates its tab to;
//   - view-source:, where no page script runs: the Accept-Language of the request it makes;
//   - reader view, opened straight at about:reader?url= and toggled from the loaded article:
//     the Accept-Language of the article and image requests it makes to the site;
//   - a PDF's own script in Firefox's viewer (its OpenAction writes what it reads into a field).
// Zone (Intl and getTimezoneOffset, January and July), navigator.languages, the Intl locale,
// getCurrentPosition and a fetch()'s Accept-Language, as far as each page can have them.
// Browser pages (about:, moz-extension:, chrome:, resource:) have no web content and aren't read.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { configure, launch, PLACES, near } from "../lib/session.mjs";
import { TEST_HOSTS } from "../lib/browser.mjs";
import { sleep } from "../lib/bidi.mjs";
import { REAL_POSITION } from "../server.mjs";

/** The hosts in the extension's RESTRICTED_DOMAINS (src/background/restricted-url.ts). */
export const MOZILLA_HOSTS = [
  "addons.mozilla.org",
  "accounts.firefox.com",
  "testpilot.firefox.com",
  "chrome.google.com",
  "chromewebstore.google.com",
  "support.mozilla.org",
];

/** Evaluated in a page: what a site's script there reads. `port` is the test server's. */
function reader(port, tag) {
  return `(async () => {
    const o = Intl.DateTimeFormat().resolvedOptions();
    const r = {
      href: String(location.href).slice(0, 48),
      tz: o.timeZone,
      locale: o.locale,
      offsets: [new Date(2026, 0, 1).getTimezoneOffset(), new Date(2026, 6, 1).getTimezoneOffset()].join(","),
      languages: navigator.languages.join(","),
      secure: isSecureContext,
    };
    r.geo = await new Promise(res => {
      if (!navigator.geolocation) return res("no geolocation");
      const t = setTimeout(() => res("timeout"), 10000);
      navigator.geolocation.getCurrentPosition(
        p => { clearTimeout(t); res([p.coords.latitude, p.coords.longitude]); },
        e => { clearTimeout(t); res("error " + e.code); },
        { timeout: 9000 }
      );
    });
    try {
      const res = await fetch("http://a.test:${port}/rp?tag=${tag}", { cache: "no-store" });
      r.fetchAL = (await res.json())["accept-language"];
    } catch (e) {
      r.fetchAL = "error: " + e;
    }
    return JSON.stringify(r);
  })()`;
}

export async function run(ctx) {
  const port = ctx.server.address().port;
  const cases = [];
  const surfaces = {};
  const reads = {};
  const check = (name, ok, detail) => {
    cases.push({ name, ok: !!ok, detail });
    if (!ok) ctx.log(`case failed: ${name}: ${detail}`);
  };
  const hosts = [...TEST_HOSTS, ...MOZILLA_HOSTS];
  const { browser, bidi } = await launch(ctx, {
    extraPrefs: {
      "network.dns.localDomains": [...hosts, "itisatrap.org"].join(","),
      "dom.securecontext.allowlist": hosts.join(","),
      // The real hosts are HSTS-preloaded; the test server speaks http only.
      "network.stricttransportsecurity.preloadlist": false,
      "dom.security.https_first": false,
      "dom.security.https_first_schemeless": false,
      // The allowlist makes the test hosts secure contexts, so Firefox would upgrade their http
      // images to https, which the test server doesn't speak, and send no request at all.
      "security.mixed_content.upgrade_display_content": false,
    },
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gsb-restricted-"));
  const tagOf = name => `${name}-${Math.random().toString(36).slice(2, 8)}`;
  const logged = async (tag, ms = 10000) => {
    for (let t = 0; t < ms; t += 100) {
      const hit = ctx.server.rpRequests.filter(r => r.tag === tag);
      if (hit.length) return hit;
      await sleep(100);
    }
    return [];
  };
  let spoofedAL = null;
  let realAL = null;
  try {
    const addon = await configure(ctx, "restricted-pages", bidi, { main: PLACES.tokyo });
    if (!addon) return { cases, surfaces, setupFailed: true };
    const tab = await bidi.newTab();
    const read = async (name, url, { navigate = true } = {}) => {
      try {
        if (navigate) await bidi.navigate(tab, url);
        const r = JSON.parse(await bidi.evaluate(tab, reader(port, tagOf(name)), { timeoutMs: 30000 }));
        reads[name] = r;
      } catch (e) {
        reads[name] = { error: String(e.message).slice(0, 160) };
      }
      ctx.log(`read ${name}: ${JSON.stringify(reads[name])}`);
      return reads[name];
    };

    // The control: a normal site, which the engine covers.
    const control = await read("control a.test", `http://a.test:${port}/rp-page.html`);
    spoofedAL = control.fetchAL;
    // The real values, with GeoSpoof off, for telling "real" from "wrong".
    await addon.send({ type: "SET_PROTECTION_STATUS", payload: { enabled: false } });
    await sleep(500);
    const real = await read("real a.test (GeoSpoof off)", `http://a.test:${port}/rp-page.html`);
    realAL = real.fetchAL;
    await addon.send({ type: "SET_PROTECTION_STATUS", payload: { enabled: true } });
    await sleep(500);
    const controlOk = control.tz === PLACES.tokyo.tz && Array.isArray(control.geo) && near(control.geo[0], PLACES.tokyo.lat) && control.fetchAL !== realAL;
    check("control: a normal site reads Tokyo", controlOk, JSON.stringify(control));
    if (!controlOk) return { cases, surfaces, reads };

    const FIELDS = ["tz", "locale", "offsets", "languages"];
    /** "spoofed" when every field equals the control's, "real" when every one equals GeoSpoof off's. */
    const verdict = r => {
      if (!r || r.error) return { measured: "not measured", diff: r?.error ?? "no read" };
      const geoOk = !Array.isArray(r.geo) || near(r.geo[0], PLACES.tokyo.lat);
      const geoReal = Array.isArray(r.geo) && near(r.geo[0], REAL_POSITION.latitude);
      const same = FIELDS.filter(f => r[f] === control[f]);
      const isReal = FIELDS.filter(f => r[f] === real[f]);
      const alOk = typeof r.fetchAL !== "string" || r.fetchAL.startsWith("error") || r.fetchAL === spoofedAL;
      const alReal = r.fetchAL === realAL;
      if (same.length === FIELDS.length && geoOk && alOk) return { measured: "spoofed" };
      const diff = FIELDS.filter(f => r[f] !== control[f]).map(f => `${f} ${r[f]}`).concat(geoOk ? [] : [`geo ${r.geo}`], alOk ? [] : [`fetch Accept-Language ${r.fetchAL}`]);
      return { measured: isReal.length === FIELDS.length && (geoReal || !Array.isArray(r.geo)) && (alReal || !alOk) ? "real" : "partial", diff: diff.join("; ") };
    };
    const summarise = (id, names) => {
      const v = names.map(n => [n, verdict(reads[n])]);
      const bad = v.filter(([, x]) => x.measured !== "spoofed");
      for (const [n, x] of v) check(`${n} reads Tokyo`, x.measured === "spoofed", x.diff ?? "");
      const kinds = new Set(v.map(([, x]) => x.measured));
      surfaces[id] = {
        measured: bad.length === 0 ? "spoofed" : kinds.size === 1 ? [...kinds][0] : "partial",
        value: bad.length === 0 ? `${names.length}/${names.length} pages read the place (zone, offsets, languages, Intl locale, position, fetch Accept-Language)` :
          `${names.length - bad.length}/${names.length} read the place; ${bad.map(([n, x]) => `${n}: ${x.measured} (${x.diff})`).join("; ")}`,
      };
    };

    // 1. The hosts where Firefox and Chrome forbid extension scripts.
    const mozNames = [];
    for (const host of MOZILLA_HOSTS) {
      const name = `http://${host}/`;
      mozNames.push(name);
      await read(name, `http://${host}:${port}/rp-page.html`);
    }
    summarise("restricted-mozilla-domains", mozNames);

    // 2. file:, data: and blob: documents.
    const file = path.join(dir, "page.html");
    fs.writeFileSync(file, "<!doctype html><meta charset=utf-8><title>file</title><p>file</p>");
    await read("file: page", `file://${file}`);
    await read("data: page", "data:text/html,<!doctype html><title>data</title><p>data</p>");
    await bidi.navigate(tab, `http://a.test:${port}/rp-page.html`);
    await bidi.evaluate(tab, `(location.href = URL.createObjectURL(new Blob(["<!doctype html><title>blob</title><p>blob</p>"], { type: "text/html" })), true)`);
    for (let i = 0; i < 50; i++) {
      await sleep(100);
      try {
        if ((await bidi.evaluate(tab, "location.protocol")) === "blob:") break;
      } catch {}
    }
    await read("blob: page a site opened", null, { navigate: false });
    summarise("restricted-local-documents", ["file: page", "data: page", "blob: page a site opened"]);

    // 3. view-source: the request it makes.
    const vsTag = tagOf("view-source");
    await bidi.navigate(tab, `view-source:http://a.test:${port}/rp?tag=${vsTag}`);
    const vs = await logged(vsTag);
    reads["view-source request"] = vs.map(r => r.acceptLanguage);

    // 4. Reader view, opened straight and toggled from the article.
    const rdTag = tagOf("reader-direct");
    const articleUrl = tag => `http://a.test:${port}/rp-article.html?tag=${tag}`;
    try {
      await bidi.navigate(tab, `about:reader?url=${encodeURIComponent(articleUrl(rdTag))}`);
    } catch (e) {
      ctx.log(`reader direct: ${e.message}`);
    }
    const rdArticle = await logged(rdTag);
    const rdImage = await logged(`${rdTag}-img`);
    // Reader view's own interface is the browser's, not the site's: noted, so a language
    // override that reached its strings would show here.
    try {
      const ui = await bidi.evaluate(tab, `JSON.stringify({ lang: document.documentElement.lang, time: document.querySelector(".reader-estimated-time")?.textContent ?? null, close: document.querySelector(".close-button")?.getAttribute("title") ?? null })`);
      reads["reader view interface"] = JSON.parse(ui);
      ctx.note(`reader view's interface at Tokyo: ${ui}`);
    } catch (e) {
      ctx.log(`reader view interface: ${e.message}`);
    }
    reads["reader view opened at about:reader"] = { article: rdArticle.map(r => r.acceptLanguage), image: rdImage.map(r => r.acceptLanguage) };
    const rtTag = tagOf("reader-toggle");
    await bidi.navigate(tab, articleUrl(rtTag));
    await bidi.cmd("browsingContext.activate", { context: tab });
    await logged(`${rtTag}-img`);
    const toggledAt = Date.now();
    const toggled = await bidi.evaluate(addon.chrome, `(async () => {
      for (let i = 0; i < 100; i++) {
        const button = document.getElementById("reader-mode-button");
        if (button && !button.hidden) {
          document.getElementById("View:ReaderView").doCommand();
          return "toggled";
        }
        await new Promise(r => setTimeout(r, 100));
      }
      return "no reader button";
    })()`);
    // The article page loaded the image first; reader view's own request comes after the toggle.
    let rtImage = [];
    for (let t = 0; t < 10000 && !rtImage.length; t += 100) {
      rtImage = ctx.server.rpRequests.filter(r => r.tag === `${rtTag}-img` && r.at >= toggledAt);
      if (!rtImage.length) await sleep(100);
    }
    reads["reader view toggled"] = { toggled, article: (await logged(rtTag, 100)).map(r => r.acceptLanguage), image: rtImage.map(r => r.acceptLanguage) };
    ctx.log(`view-source and reader: ${JSON.stringify({ vs: reads["view-source request"], rd: reads["reader view opened at about:reader"], rt: reads["reader view toggled"] })}`);
    const requestVerdict = (name, list) => {
      if (!list.length) return { measured: "not measured", diff: `${name}: no request` };
      if (list.every(al => al === spoofedAL)) return { measured: "spoofed" };
      return { measured: list.every(al => al === realAL) ? "real" : "partial", diff: `${name}: ${list.join(" | ")}` };
    };
    const requestSurface = (id, parts) => {
      const v = parts.map(([n, l]) => [n, requestVerdict(n, l)]);
      for (const [n, x] of v) check(`${n}: Accept-Language is the place's`, x.measured === "spoofed", x.diff ?? "");
      const bad = v.filter(([, x]) => x.measured !== "spoofed");
      const kinds = new Set(v.map(([, x]) => x.measured));
      surfaces[id] = {
        measured: !bad.length ? "spoofed" : kinds.size === 1 ? [...kinds][0] : "partial",
        value: `${v.length - bad.length}/${v.length} requests carried the place's Accept-Language (${spoofedAL}); real is ${realAL}${bad.length ? `; ${bad.map(([, x]) => x.diff).join("; ")}` : ""}`,
      };
    };
    requestSurface("restricted-view-source", [["view-source request", vs.map(r => r.acceptLanguage)]]);
    requestSurface("restricted-reader-view", [
      ["reader view at about:reader: article", rdArticle.map(r => r.acceptLanguage)],
      ["reader view at about:reader: image", rdImage.map(r => r.acceptLanguage)],
      ["reader view toggled: image", rtImage.map(r => r.acceptLanguage)],
    ]);

    // 5. A PDF's own script, in Firefox's viewer.
    // The PDF viewer takes the load over, so the navigation itself reports NS_BINDING_ABORTED.
    await bidi.navigate(tab, `http://a.test:${port}/rp.pdf?tag=${tagOf("pdf")}`, "none");
    let field = null;
    for (let i = 0; i < 100 && !field; i++) {
      await sleep(100);
      try {
        field = await bidi.evaluate(tab, `(() => { const i = document.querySelector(".textWidgetAnnotation input, .textWidgetAnnotation textarea"); return i && i.value ? i.value : null; })()`);
      } catch {}
    }
    reads["pdf script"] = field;
    const want = [control.tz, control.offsets.replace(",", " ")].join(" ");
    const pdfOk = typeof field === "string" && field.startsWith(want);
    check("a PDF's script reads Tokyo", pdfOk, `field ${JSON.stringify(field)}, want ${want} …`);
    surfaces["restricted-pdf-script"] = {
      measured: field === null ? "not measured" : pdfOk ? "spoofed" : field.startsWith(real.tz) ? "real" : "partial",
      value: `a PDF's OpenAction script on a.test read "${field}" (zone, January and July offsets, Intl locale); the page reads ${want} ${control.locale}`,
    };
  } finally {
    await browser.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return { cases, surfaces, reads };
}
