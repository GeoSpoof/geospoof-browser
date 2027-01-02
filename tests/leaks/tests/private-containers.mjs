// Copyright (c) 2027 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// private-containers (blueprint 4.8, "Private windows" and "Containers"): a private window's tab
// and a container tab get the same identity as a normal tab, follow a runtime change with no
// reload, and get a site location after navigating into it. Read in each: the zone,
// navigator.languages and Intl locale in the page, its first script, a cross-origin iframe and
// its worker, and dedicated, shared and service workers; the Accept-Language of a fetch() from
// the page and each worker, and of the dedicated and shared workers' other requests
// (XMLHttpRequest, importScripts, EventSource, WebSocket, redirect hops, CORS preflights); the
// position and a watch started at load. A normal tab on the same site stays open beside them, so
// three service worker registrations share one origin in three sets of origin attributes.
// The tabs are opened in the chrome scope as a user opens them (File > New Private Window, a
// container from the new tab button's menu): OpenBrowserWindow({ private: true }) and
// gBrowser.addTrustedTab with userContextId 1, Firefox's default "Personal" container.
// Then the location permission with the real default ("ask", as geo-prompt): prompts on, each
// kind of tab reads permissions.query "prompt" and is asked, as stock Firefox ESR's same kind of
// tab, and gets the spoofed point after Allow; prompts off, "granted" and the spoofed point with
// no prompt. permissions.query is also read in a dedicated, a shared and a service worker of a
// normal, a private and a container tab, and compared with stock ESR's same kind of tab before
// and after a one-time Allow. Stock ESR's tabs are the oracle for what exists there (a service
// worker) and for the real values.
import fs from "node:fs";
import { acceptLanguageOf, configure, launch, near, PLACES, STOCK_ESR } from "../lib/session.mjs";
import { sleep } from "../lib/bidi.mjs";
import { REAL_POSITION } from "../server.mjs";

const NAV = `ChromeUtils.importESModule("chrome://remote/content/shared/NavigableManager.sys.mjs").NavigableManager`;
const CONTAINER = 1;
const KINDS = ["normal", "private", "container"];
const TOKYO = { ...PLACES.tokyo, locale: "ja-JP", languages: ["ja", "en-US", "en"] };
const PARIS = { ...PLACES.paris, locale: "fr-FR", languages: ["fr", "fr-FR", "en-US", "en"] };
const SYDNEY = PLACES.sydney;
const APPLY_TIMEOUT_MS = 15000;
const ANSWER_MS = 3000;
// server.mjs otherRequests(): a worker's requests other than fetch(), each answering the
// Accept-Language it carried.
const OTHER_REQUESTS = ["xhr", "xhrRedirect", "importScripts", "importScriptsRedirect", "eventSource", "eventSourceRedirect", "fetchPreflight", "xhrPreflight", "webSocket"];
const PROMPT_PREFS = { "permissions.default.geo": 0, "geo.prompt.open_system_prefs": false };

/** Chrome scope: open a tab of `kind` at its start page; returns its WebDriver BiDi context id. */
function openTab(kind) {
  const open = kind === "private"
    ? `const w = OpenBrowserWindow({ private: true });
       await new Promise(res => {
         const obs = s => { if (s === w) { Services.obs.removeObserver(obs, "browser-delayed-startup-finished"); res(); } };
         Services.obs.addObserver(obs, "browser-delayed-startup-finished");
       });
       const b = w.gBrowser.selectedBrowser;`
    : `const tab = gBrowser.addTrustedTab("about:blank", ${kind === "container" ? `{ userContextId: ${CONTAINER} }` : "{}"});
       gBrowser.selectedTab = tab;
       const b = tab.linkedBrowser;`;
  return `(async () => {
    ${open}
    for (let i = 0; i < 100 && !b.browsingContext; i++) await new Promise(r => setTimeout(r, 50));
    // A private window loads its start page (about:privatebrowsing) first; a navigation sent
    // while that load runs waited 60 s and timed out once (2027-01-02 05:43Z).
    for (let i = 0; i < 200 && (b.webProgress?.isLoadingDocument || (${kind === "private"} && b.currentURI?.spec === "about:blank")); i++) await new Promise(r => setTimeout(r, 50));
    return ${NAV}.getIdForBrowser(b);
  })()`;
}
const browserOf = id => `${NAV}.getBrowserById(${JSON.stringify(id)})`;
/** Chrome scope: the tab's origin attributes and URL, to show the tab is what the test says. */
const attrsOf = id => `(b => JSON.stringify({ privateBrowsingId: b.browsingContext.originAttributes.privateBrowsingId, userContextId: b.browsingContext.originAttributes.userContextId, url: b.currentURI.spec }))(${browserOf(id)})`;
const promptShown = id => `(b => !!b.ownerDocument.defaultView.PopupNotifications.getNotification("geolocation", b))(${browserOf(id)})`;
/** Chrome scope: wait for the tab's window to show the prompt and click Allow, as a user does
 * (ticking "Remember this decision" first when `remember`). */
const clickAllow = (id, remember = false) => `(async () => {
  const b = ${browserOf(id)};
  const PN = b.ownerDocument.defaultView.PopupNotifications;
  for (let i = 0; i < 100; i++) {
    const n = PN.getNotification("geolocation", b);
    const el = PN.panel.state === "open" && [...PN.panel.children].find(e => e.notification === n);
    if (n && el) {
      if (${remember}) el.checkbox.checked = true;
      el.button.click();
      return "clicked";
    }
    await new Promise(r => setTimeout(r, 100));
  }
  return PN.getNotification("geolocation", b) ? "panel not open" : "no prompt";
})()`;
const wantAttrs = kind => ({ privateBrowsingId: kind === "private" ? 1 : 0, userContextId: kind === "container" ? CONTAINER : 0 });
const isPoint = (v, p) => near(v?.lat, p.lat) && near(v?.lon, p.lon);
const isReal = v => near(v?.lat, REAL_POSITION.latitude) && near(v?.lon, REAL_POSITION.longitude);
const parse = s => {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
};
const show = v => (typeof v === "string" ? v : JSON.stringify(v));

export async function run(ctx) {
  const port = ctx.server.address().port;
  const cases = [];
  const surfaces = {};
  const check = (name, ok, detail) => {
    cases.push({ name, ok: !!ok, detail });
    if (!ok) ctx.log(`case failed: ${name}: ${detail}`);
  };
  if (!fs.existsSync(STOCK_ESR)) {
    ctx.error("private-containers", "setup", `no stock Firefox ESR at ${STOCK_ESR}`);
    return { cases, surfaces, setupFailed: true };
  }
  let n = 0;
  const probe = (host, kind) => `http://${host}:${port}/probe.html?k=${kind}-${++n}`;
  const gp = kind => `http://a.test:${port}/gp.html?run=pc-${kind}-${++n}`;
  const result = { stock: {}, identity: {}, prompts: { stock: {}, on: {}, off: {} } };
  // Per kind, whether any value a page read was the real one, and whether every check passed.
  const leaks = { private: [], container: [], normal: [] };
  const failedKinds = new Set();
  const kindCheck = (kind, name, ok, detail) => {
    check(`${kind}: ${name}`, ok, detail);
    if (!ok) failedKinds.add(kind);
  };

  /** Open one tab of each kind, each navigated to `urlOf(kind)`; kind -> context. */
  const openAll = async (bidi, chrome, urlOf, label) => {
    const tabs = {};
    for (const kind of KINDS) {
      tabs[kind] = await bidi.evaluate(chrome, openTab(kind));
      await bidi.navigate(tabs[kind], urlOf(kind));
      const attrs = parse(await bidi.evaluate(chrome, attrsOf(tabs[kind])));
      const want = wantAttrs(kind);
      check(`${label}: the ${kind} tab is one`, attrs.privateBrowsingId === want.privateBrowsingId && attrs.userContextId === want.userContextId, JSON.stringify(attrs));
    }
    return tabs;
  };
  /** Bring a tab to the front (Firefox answers no position request in a background tab). */
  const front = async (bidi, context) => {
    await bidi.cmd("browsingContext.activate", { context });
    for (let w = 0; w < 3000 && (await bidi.evaluate(context, "String(document.hidden)")) !== "false"; w += 100) await sleep(100);
    return (await bidi.evaluate(context, "String(document.hidden)")) === "false";
  };
  const read = async (bidi, context) => JSON.parse(await bidi.evaluate(context, "window.collect()", { timeoutMs: 90000 }));

  // ── Stock ESR: the real values and what exists in each kind of tab ──
  {
    const { browser, bidi } = await launch(ctx, { bin: STOCK_ESR, kind: "stock ESR" });
    try {
      const chrome = await bidi.chromeContext();
      const tabs = await openAll(bidi, chrome, kind => probe("b.test", kind), "stock");
      for (const kind of KINDS) {
        const shown = await front(bidi, tabs[kind]);
        const r = await read(bidi, tabs[kind]);
        result.stock[kind] = r;
        check(`stock ${kind}: in front`, shown, "document.hidden stayed true");
        check(`stock ${kind}: the real zone`, r.top.tz === ctx.systemZone, `${r.top.tz}, system ${ctx.systemZone}`);
        check(`stock ${kind}: the real position`, isReal(r.geo), JSON.stringify(r.geo));
      }
    } finally {
      await browser.stop();
    }
  }
  const real = result.stock.normal;
  const realAl = real.acceptLanguage;
  const stockSwWorks = kind => !result.stock[kind].serviceWorker?.error;
  ctx.log(`private-containers stock: ${JSON.stringify(Object.fromEntries(KINDS.map(k => [k, { tz: result.stock[k].top.tz, languages: result.stock[k].top.languages, acceptLanguage: result.stock[k].acceptLanguage, sw: result.stock[k].serviceWorker, shared: result.stock[k].sharedWorker?.tz }])))}`);

  /** Every place the probe reads has `want`'s identity, and none has a real value. */
  const expectIdentity = (kind, label, r, want, { first = false } = {}) => {
    const al = acceptLanguageOf(want.languages);
    const stock = result.stock[kind];
    // zone, navigator.languages and Intl locale, by where they were read
    const reads = {
      page: r.top,
      iframe: r.iframe,
      "iframe worker": r.iframe.worker,
      "dedicated worker (started at load)": r.earlyWorker,
      "dedicated worker (started now)": r.freshWorker,
      "shared worker": r.sharedWorker,
    };
    if (first) reads["first script"] = r.first;
    // Accept-Language of each fetch() the page and its workers send
    const acceptLanguages = {
      page: r.acceptLanguage,
      "iframe worker": r.iframe.worker?.acceptLanguage,
      "dedicated worker (started at load)": r.earlyWorker.acceptLanguage,
      "dedicated worker (started now)": r.freshWorker.acceptLanguage,
      "shared worker": r.sharedWorker.acceptLanguage,
    };
    const sw = r.serviceWorker;
    if (stockSwWorks(kind)) {
      reads["service worker"] = sw;
      acceptLanguages["service worker"] = sw.acceptLanguage;
    } else {
      kindCheck(kind, `${label}: no service worker, as stock ESR`, !!sw.error, `stock ${show(stock.serviceWorker)}, ours ${show(sw)}`);
    }
    for (const [where, x] of Object.entries(reads)) {
      kindCheck(kind, `${label}: ${where} zone`, x?.tz === want.tz, `${x?.tz}, want ${want.tz}`);
      if (x?.tz === ctx.systemZone) leaks[kind].push(`${label} ${where} zone ${x.tz}`);
      const list = JSON.stringify(x?.languages);
      kindCheck(kind, `${label}: ${where} navigator.languages`, list === JSON.stringify(want.languages), `${list}, want ${JSON.stringify(want.languages)}`);
      if (list === JSON.stringify(real.top.languages)) leaks[kind].push(`${label} ${where} navigator.languages ${list}`);
      kindCheck(kind, `${label}: ${where} Intl locale`, x?.intlLocale === want.locale, `${x?.intlLocale}, want ${want.locale}`);
      if (x?.intlLocale === real.top.intlLocale) leaks[kind].push(`${label} ${where} Intl locale ${x.intlLocale}`);
    }
    for (const [where, v] of Object.entries(acceptLanguages)) {
      kindCheck(kind, `${label}: ${where} Accept-Language`, v === al, `${v}, want ${al}`);
      if (v === realAl) leaks[kind].push(`${label} ${where} Accept-Language ${v}`);
    }
    // The workers' other requests (server.mjs otherRequests): where stock ESR's same kind of tab
    // got no answer, ours must not get one either.
    for (const [where, field] of [["dedicated worker (started at load)", "earlyWorkerOther"], ["dedicated worker (started now)", "workerOther"], ["shared worker", "sharedWorkerOther"]]) {
      for (const key of OTHER_REQUESTS) {
        const v = r[field]?.[key];
        const s = stock[field]?.[key];
        const stockFailed = typeof s !== "string" || s.startsWith("error");
        kindCheck(kind, `${label}: ${where} ${key} Accept-Language`, stockFailed ? typeof v !== "string" || v.startsWith("error") : v === al, `${show(v)}, want ${stockFailed ? `no answer, as stock ESR (${show(s)})` : al}`);
        if (v === realAl) leaks[kind].push(`${label} ${where} ${key} Accept-Language ${v}`);
      }
    }
    kindCheck(kind, `${label}: getCurrentPosition`, isPoint(r.geo, want), `${JSON.stringify(r.geo)}, want ${want.lat},${want.lon}`);
    kindCheck(kind, `${label}: a watch started at load gets nothing real`, !isReal(r.watch), JSON.stringify(r.watch));
    for (const [where, g] of Object.entries({ getCurrentPosition: r.geo, watchPosition: r.watch })) {
      if (isReal(g)) leaks[kind].push(`${label} ${where} ${g.lat},${g.lon}`);
    }
  };
  // ── GeoSpoof Browser: identity in each kind of tab, a runtime change, a site location ──
  {
    const { browser, bidi } = await launch(ctx);
    try {
      const addon = await configure(ctx, "private-containers", bidi, { main: TOKYO, locale: { mode: "custom", locale: TOKYO.locale } });
      if (!addon) return { cases, surfaces, setupFailed: true };
      const chrome = addon.chrome;
      const tabs = await openAll(bidi, chrome, kind => probe("b.test", kind), "geospoof");
      const at = result.identity;
      for (const kind of KINDS) {
        kindCheck(kind, "Tokyo: in front", await front(bidi, tabs[kind]), "document.hidden stayed true");
        const r = await read(bidi, tabs[kind]);
        at[`${kind}-tokyo`] = r;
        expectIdentity(kind, "Tokyo", r, TOKYO, { first: true });
      }

      // A runtime change with every tab open: each follows with no reload, service workers too.
      await addon.send({ type: "SET_LOCALE_SPOOFING", payload: { localeSpoofing: { mode: "custom", locale: PARIS.locale } } });
      await addon.send({ type: "SET_LOCATION", payload: { latitude: PARIS.lat, longitude: PARIS.lon } });
      const s = await addon.send({ type: "GET_SETTINGS" });
      if (s.timezone?.identifier !== PARIS.tz) {
        ctx.error("private-containers", "setup", `time zone lookup failed (network): stored ${s.timezone?.identifier ?? "null"} for Paris`);
        return { cases, surfaces, setupFailed: true };
      }
      for (const kind of KINDS) {
        const t0 = Date.now();
        let tz = null;
        while (Date.now() - t0 < APPLY_TIMEOUT_MS && (tz = JSON.parse(await bidi.evaluate(tabs[kind], "window.quick()")).tz) !== PARIS.tz) await sleep(100);
        kindCheck(kind, "Paris: the open page follows with no reload", tz === PARIS.tz, `${tz} after ${Date.now() - t0} ms`);
      }
      for (const kind of KINDS) {
        kindCheck(kind, "Paris: in front", await front(bidi, tabs[kind]), "document.hidden stayed true");
        const r = await read(bidi, tabs[kind]);
        at[`${kind}-paris`] = r;
        expectIdentity(kind, "Paris", r, PARIS);
      }

      // A site location for a.test: the private and container tabs navigate into it.
      const saved = await addon.send({ type: "SAVE_SITE_LOCATION", payload: { patterns: ["a.test"], latitude: SYDNEY.lat, longitude: SYDNEY.lon, locationName: SYDNEY.name } });
      const entry = (await addon.send({ type: "GET_SETTINGS" })).siteLocations.find(e => e.id === saved?.id);
      if (entry?.timezone?.identifier !== SYDNEY.tz) {
        ctx.error("private-containers", "setup", `time zone lookup failed (network): site location stored ${entry?.timezone?.identifier ?? "null"}`);
        return { cases, surfaces, setupFailed: true };
      }
      await sleep(1000);
      for (const kind of ["private", "container"]) {
        await bidi.navigate(tabs[kind], probe("a.test", kind));
        kindCheck(kind, "site a.test: in front", await front(bidi, tabs[kind]), "document.hidden stayed true");
        const r = await read(bidi, tabs[kind]);
        at[`${kind}-site`] = r;
        expectIdentity(kind, "site a.test", r, { ...SYDNEY, locale: PARIS.locale, languages: PARIS.languages }, { first: true });
      }
    } finally {
      await browser.stop();
    }
  }

  // ── The location permission with the real default: stock ESR, then prompts on and off ──
  // permissions.query is read in the page and in a dedicated, a shared and a service worker
  // (gpQueryAll) before the tab is asked and after Allow. Stock ESR's one-time Allow (the
  // prompt's default, and its only kind in a private window, which offers no "Remember this
  // decision") is a permission for that tab, which a shared or service worker doesn't see: it
  // has no tab (PermissionStatusSink::ComputeStateOnMainThread). Prompts off, a tab GeoSpoof
  // answers without asking must read as stock's tab does after a one-time Allow.
  const PROMPT_KINDS = KINDS;
  const WORKER_QUERIES = ["page", "dedicated", "shared", "serviceWorker"];
  const queryAll = async (bidi, context) => parse(await bidi.evaluate(context, "gpQueryAll()", { timeoutMs: 45000 }));
  const ask = async (bidi, chrome, context) => ({
    query: await bidi.evaluate(context, "gpQuery()"),
    answer: parse(await bidi.evaluate(context, `gpAsk(${ANSWER_MS})`)),
    prompt: await bidi.evaluate(chrome, promptShown(context)),
  });
  /** One tab of `kind` at gp.html, in front. */
  const gpTab = async (bidi, chrome, kind, host = "a.test") => {
    const context = await bidi.evaluate(chrome, openTab(kind));
    const u = gp(kind).replace("a.test", host);
    ctx.log(`private-containers: ${kind} tab ${context} → ${u}`);
    await bidi.navigate(context, u);
    ctx.log(`private-containers: ${kind} tab loaded, in front: ${await front(bidi, context)}`);
    return context;
  };
  /** Ask in a new tab of `kind`, click Allow, ask again; permissions.query everywhere before and after. */
  const askAndAllow = async (bidi, chrome, kind, opts) => {
    const context = await gpTab(bidi, chrome, kind, opts?.host);
    const before = await queryAll(bidi, context);
    const r = { before, ...(await ask(bidi, chrome, context)) };
    r.allow = await bidi.evaluate(chrome, clickAllow(context, opts?.remember));
    r.allowed = parse(await bidi.evaluate(context, `gpAsk(${ANSWER_MS})`));
    r.after = await queryAll(bidi, context);
    ctx.log(`private-containers: ${kind}${opts?.remember ? " (remembered)" : ""}: ${JSON.stringify(r)}`);
    return r;
  };
  {
    const { browser, bidi } = await launch(ctx, { bin: STOCK_ESR, kind: "stock ESR", extraPrefs: PROMPT_PREFS });
    try {
      const chrome = await bidi.chromeContext();
      for (const kind of PROMPT_KINDS) result.prompts.stock[kind] = await askAndAllow(bidi, chrome, kind);
      // For the record: an Allow with "Remember this decision" ticked is stored for the site,
      // so workers with no tab see it too (c.test, so no other tab here is affected).
      result.prompts.stockRemembered = await askAndAllow(bidi, chrome, "normal", { host: "c.test", remember: true });
    } finally {
      await browser.stop();
    }
  }
  {
    const { browser, bidi } = await launch(ctx, { extraPrefs: PROMPT_PREFS });
    try {
      const addon = await configure(ctx, "private-containers", bidi, { main: PLACES.paris });
      if (!addon) return { cases, surfaces, setupFailed: true };
      const chrome = addon.chrome;
      for (const kind of PROMPT_KINDS) result.prompts.on[kind] = await askAndAllow(bidi, chrome, kind);
      await addon.send({ type: "SET_PRESERVE_GEO_PROMPT", payload: { enabled: false } });
      await sleep(1000);
      for (const kind of PROMPT_KINDS) {
        const context = await gpTab(bidi, chrome, kind);
        const before = await queryAll(bidi, context);
        result.prompts.off[kind] = { before, ...(await ask(bidi, chrome, context)) };
        result.prompts.off[kind].after = await queryAll(bidi, context);
        ctx.log(`private-containers: ${kind} prompts off: ${JSON.stringify(result.prompts.off[kind])}`);
      }
    } finally {
      await browser.stop();
    }
  }
  ctx.log(`private-containers prompts: ${JSON.stringify(result.prompts)}`);
  const promptFailed = new Set();
  const promptReal = new Set();
  const queryFailed = new Set();
  const queriesOf = q => WORKER_QUERIES.map(w => `${w} ${show(q?.[w])}`).join(", ");
  const sameQueries = (a, b) => WORKER_QUERIES.every(w => show(a?.[w]) === show(b?.[w]));
  for (const kind of PROMPT_KINDS) {
    const { stock } = result.prompts;
    const on = result.prompts.on[kind];
    const off = result.prompts.off[kind];
    const st = stock[kind];
    const pc = (name, ok, detail) => {
      check(`${kind}: ${name}`, ok, detail);
      if (!ok) promptFailed.add(kind);
    };
    pc("prompts on: asked, query prompt, as stock ESR's same kind of tab", on.prompt && on.query === "prompt" && on.answer === "no answer" && on.prompt === st.prompt && on.query === st.query && show(on.answer) === show(st.answer), `ours prompt ${on.prompt}/${on.query}/${show(on.answer)}, stock ${st.prompt}/${st.query}/${show(st.answer)}`);
    pc("prompts on: the spoofed point after Allow", on.allow === "clicked" && isPoint(on.allowed, PLACES.paris), `${on.allow}, then ${show(on.allowed)}`);
    pc("prompts off: the spoofed point, no prompt, query granted", isPoint(off.answer, PLACES.paris) && !off.prompt && off.query === "granted", `answer ${show(off.answer)}, prompt ${off.prompt}, query ${off.query}`);
    if ([on.answer, on.allowed, off.answer].some(v => isReal(parse(v)))) promptReal.add(kind);
    const qc = (name, ok, detail) => {
      check(`${kind}: ${name}`, ok, detail);
      if (!ok) queryFailed.add(kind);
    };
    // Stock answers in every place that exists in this kind of tab, so the comparisons mean something.
    const stockAnswered = q => WORKER_QUERIES.every(w => (w === "serviceWorker" && !stockSwWorks(kind)) || ["prompt", "granted", "denied"].includes(q?.[w]));
    qc("stock ESR: permissions.query answered in the page and every worker", st.allow === "clicked" && stockAnswered(st.before) && stockAnswered(st.after), `before ${queriesOf(st.before)}; Allow ${st.allow}; after ${queriesOf(st.after)}`);
    qc("prompts on, before asking: permissions.query in the page and workers as stock ESR's", sameQueries(on.before, st.before), `ours ${queriesOf(on.before)}; stock ${queriesOf(st.before)}`);
    qc("prompts on, after Allow: permissions.query in the page and workers as stock ESR's after Allow", sameQueries(on.after, st.after), `ours ${queriesOf(on.after)}; stock ${queriesOf(st.after)}`);
    qc("prompts off: permissions.query in the page and workers as stock ESR's after Allow", sameQueries(off.before, st.after) && sameQueries(off.after, st.after), `ours ${queriesOf(off.before)}, after the request ${queriesOf(off.after)}; stock after Allow ${queriesOf(st.after)}`);
  }
  const summary = kind => {
    const r = result.identity;
    const line = key => {
      const x = r[key];
      if (!x) return `${key}: not read`;
      const sw = x.serviceWorker;
      return `${key}: page ${x.top.tz} ${JSON.stringify(x.top.languages)} ${x.acceptLanguage}, iframe ${x.iframe.tz}, workers ${x.earlyWorker.tz}/${x.freshWorker.tz}/${x.sharedWorker.tz}, service worker ${sw.error ?? `${sw.tz} ${sw.acceptLanguage}`}, position ${x.geo.error ?? `${x.geo.lat},${x.geo.lon}`}`;
    };
    return [`${kind}-tokyo`, `${kind}-paris`, `${kind}-site`].map(line).join("; ");
  };
  for (const [id, kind] of [["private-window-identity", "private"], ["container-tab-identity", "container"]]) {
    surfaces[id] = {
      measured: leaks[kind].length ? "real" : failedKinds.has(kind) ? "partial" : "spoofed",
      value: `${leaks[kind].length ? `real: ${leaks[kind].join(", ")}; ` : ""}${summary(kind)}; stock ESR's ${kind} tab: service worker ${show(result.stock[kind].serviceWorker?.error ?? "yes")}`,
    };
  }
  const PAGE_KINDS = ["private", "container"];
  surfaces["private-container-geo-permission"] = {
    measured: PAGE_KINDS.some(k => promptReal.has(k)) ? "real" : PAGE_KINDS.some(k => promptFailed.has(k)) ? "partial" : "spoofed",
    value: PAGE_KINDS.map(kind => {
      const { on, off, stock } = result.prompts;
      return `${kind}: prompts on prompt=${on[kind].prompt} query=${on[kind].query}, after Allow ${show(on[kind].allowed)}; prompts off ${show(off[kind].answer)} prompt=${off[kind].prompt} query=${off[kind].query}; stock ESR prompt=${stock[kind].prompt} query=${stock[kind].query}`;
    }).join("; "),
  };
  // Not a real value either way: a state no stock tab reaches is a tell, so "partial".
  surfaces["geo-permission-query-workers"] = {
    measured: queryFailed.size ? "partial" : "spoofed",
    value: `${PROMPT_KINDS.map(kind => {
      const { on, off, stock } = result.prompts;
      return `${kind}: stock ESR before ${queriesOf(stock[kind].before)}, after Allow ${queriesOf(stock[kind].after)}; prompts on before ${queriesOf(on[kind].before)}, after Allow ${queriesOf(on[kind].after)}; prompts off ${queriesOf(off[kind].before)}`;
    }).join("; ")}; stock ESR after a remembered Allow (normal tab, c.test): ${queriesOf(result.prompts.stockRemembered?.after)}`,
  };
  // The normal tab beside them is a control: its failures are cases, and runtime-switch owns its surfaces.
  if (leaks.normal.length) ctx.note(`normal tab beside private and container tabs read real values: ${leaks.normal.join(", ")}`);
  return { cases, surfaces, result };
}
