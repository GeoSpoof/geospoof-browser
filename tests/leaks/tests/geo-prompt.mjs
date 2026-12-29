// Copyright (c) 2026 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// geo-prompt (blueprint section 8): location prompts as a page and the user see them, with the
// browser's real default ("ask", permissions.default.geo 0; the rest of the suite allows every
// request). Settings change through the add-on's own messages; prompts are read, and Allow is
// clicked, in the chrome scope, as a user does. The "real" position is the test server's
// /real-geo (New York), never this Mac's.
// - geo-prompt: "Preserve location prompts" off, a covered page is answered with the spoofed
//   point, no prompt, and permissions.query "granted"; a page a path Filters entry excludes, on
//   the same origin in another tab, is asked and gets nothing. On (the default), the covered
//   page is asked, reads "prompt" like stock Firefox ESR on the same page, and gets the spoofed
//   point after Allow.
// - geo-same-identity-navigation: a same-origin link replaces the tab's BrowsingContext (the
//   page can enter the back/forward cache); the new page still gets the spoofed point, prompts
//   off and on (after Allow).
// - geo-watch-after-spoofing-off: prompts off, a watch answered without a prompt gets nothing
//   from the real service once GeoSpoof is turned off or the site is excluded, and the next
//   request is asked.
import fs from "node:fs";
import { configure, launch, near, PLACES, STOCK_ESR } from "../lib/session.mjs";
import { sleep } from "../lib/bidi.mjs";
import { REAL_POSITION } from "../server.mjs";
// The real default, and never Firefox's dialog that opens System Settings (Mozilla's own test
// profiles set the same).
const PREFS = { "permissions.default.geo": 0, "geo.prompt.open_system_prefs": false };
const WATCH_QUIET_MS = 6000;
const ANSWER_MS = 3000;
/** Chrome scope: the tab whose page URL starts with `prefix`. */
const browserFor = prefix => `gBrowser.browsers.find(b => b.currentURI?.spec.startsWith(${JSON.stringify(prefix)}))`;
const promptShown = prefix => `!!PopupNotifications.getNotification("geolocation", ${browserFor(prefix)})`;
const removePrompt = prefix => `(PopupNotifications.getNotification("geolocation", ${browserFor(prefix)})?.remove(), "done")`;
const topId = prefix => `String(${browserFor(prefix)}?.browsingContext?.id)`;
const selectTab = prefix => `(gBrowser.selectedTab = gBrowser.getTabForBrowser(${browserFor(prefix)}), "done")`;
/** Chrome scope: wait for the prompt's panel and click its main button (Allow), as a user does. */
const clickAllow = prefix => `(async () => {
  const b = ${browserFor(prefix)};
  for (let i = 0; i < 100; i++) {
    const n = PopupNotifications.getNotification("geolocation", b);
    const el = PopupNotifications.panel.state === "open" &&
      [...PopupNotifications.panel.children].find(e => e.notification === n);
    if (n && el) {
      el.button.click();
      return "clicked";
    }
    await new Promise(r => setTimeout(r, 100));
  }
  return PopupNotifications.getNotification("geolocation", b) ? "panel not open" : "no prompt";
})()`;
const parse = s => {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
};
const isPoint = (v, p) => near(v?.lat, p.lat) && near(v?.lon, p.lon);
const isReal = v => near(v?.lat, REAL_POSITION.latitude) && near(v?.lon, REAL_POSITION.longitude);
const show = v => (typeof v === "string" ? v : JSON.stringify(v));

export async function run(ctx) {
  const port = ctx.server.address().port;
  const cases = [];
  const surfaces = {};
  const check = (name, ok, detail) => {
    cases.push({ name, ok: !!ok, detail });
    if (!ok) ctx.log(`case failed: ${name}: ${detail}`);
  };
  const want = PLACES.paris;
  let n = 0;
  const url = (path = "/gp.html") => `http://a.test:${port}${path}?run=gp-${++n}`;
  const result = { off: {}, on: {}, stock: {}, nav: {}, watch: {} };
  if (!fs.existsSync(STOCK_ESR)) {
    ctx.error("geo-prompt", "setup", `no stock Firefox ESR at ${STOCK_ESR}`);
    return { cases, surfaces, setupFailed: true };
  }

  // Stock Firefox ESR on the same page with the same default: the oracle for prompts on.
  {
    const { browser, bidi } = await launch(ctx, { bin: STOCK_ESR, kind: "stock ESR", extraPrefs: PREFS });
    try {
      const chrome = await bidi.chromeContext();
      const tab = await bidi.newTab();
      const u = url();
      await bidi.navigate(tab, u);
      result.stock.query = await bidi.evaluate(tab, "gpQuery()");
      result.stock.answer = parse(await bidi.evaluate(tab, `gpAsk(${ANSWER_MS})`));
      result.stock.prompt = await bidi.evaluate(chrome, promptShown(u));
    } finally {
      await browser.stop();
    }
  }

  const { browser, bidi } = await launch(ctx, { extraPrefs: PREFS });
  try {
    const addon = await configure(ctx, "geo-prompt", bidi, { main: want });
    if (!addon) return { cases, surfaces, setupFailed: true };
    const chrome = addon.chrome;
    // Each phase has its own tab: an Allow the user gives without "Remember" is for that tab only.
    const close = context => bidi.cmd("browsingContext.close", { context });
    const ask = async (context, prefix) => {
      const r = { query: await bidi.evaluate(context, "gpQuery()"), answer: parse(await bidi.evaluate(context, `gpAsk(${ANSWER_MS})`)) };
      r.prompt = await bidi.evaluate(chrome, promptShown(prefix));
      return r;
    };
    /** Click the same-origin link and return the top context ids before and after. */
    const follow = async (tab, u) => {
      const before = await bidi.evaluate(chrome, topId(u));
      await bidi.evaluate(tab, `document.getElementById("next").click(), "clicked"`);
      let after = before;
      for (let t = 0; t < 10000; t += 100) {
        const loaded = await bidi.evaluate(tab, `location.search.startsWith("?next=1") && document.readyState === "complete"`).catch(() => false);
        if (loaded) {
          after = await bidi.evaluate(chrome, topId(u.split("?")[0]));
          break;
        }
        await sleep(100);
      }
      return { before, after };
    };

    // Prompts on: the default with GeoSpoof Browser's add-on (extension patch X5).
    {
      const tab = await bidi.newTab();
      const u = url();
      await bidi.navigate(tab, u);
      Object.assign(result.on, await ask(tab, u));
      result.on.allow = await bidi.evaluate(chrome, clickAllow(u));
      result.on.allowed = parse(await bidi.evaluate(tab, `gpAsk(${ANSWER_MS})`));
      // Same identity, a new BrowsingContext; the tab's Allow (not remembered) carries over.
      // If Firefox asks again on the new page, the user clicks Allow again.
      const ids = await follow(tab, u);
      const prefix = u.split("?")[0];
      let answer = parse(await bidi.evaluate(tab, `gpAsk(${ANSWER_MS})`));
      const askedAgain = await bidi.evaluate(chrome, promptShown(prefix));
      if (askedAgain) {
        await bidi.evaluate(chrome, clickAllow(prefix));
        answer = parse(await bidi.evaluate(tab, `gpAsk(${ANSWER_MS})`));
      }
      result.nav.on = { ...ids, askedAgain, answer };
      await close(tab);
    }

    // Prompts off, a path Filters entry excluding /excluded/ on the same origin.
    await addon.send({ type: "SET_PRESERVE_GEO_PROMPT", payload: { enabled: false } });
    await addon.send({ type: "SET_SCOPE_MODE", payload: { scopeMode: "denylist" } });
    await addon.send({ type: "ADD_SCOPE_SITE", payload: { list: "denylist", pattern: "a.test/excluded/*" } });
    await sleep(1000);
    {
      const tab = await bidi.newTab();
      const covered = url();
      await bidi.navigate(tab, covered);
      Object.assign(result.off, { covered: await ask(tab, covered) });
      const ids = await follow(tab, covered);
      result.nav.off = { ...ids, answer: parse(await bidi.evaluate(tab, `gpAsk(${ANSWER_MS})`)), prompt: await bidi.evaluate(chrome, promptShown(covered.split("?")[0])) };
      const second = await bidi.newTab();
      const excluded = url("/excluded/gp.html");
      await bidi.navigate(second, excluded);
      await bidi.evaluate(chrome, selectTab(excluded));
      result.off.excluded = await ask(second, excluded);
      await bidi.evaluate(chrome, removePrompt(excluded));
      await close(second);
      await close(tab);
    }

    // A watch answered without a prompt, then spoofing stops: GeoSpoof off, then the site excluded.
    const stops = [
      ["GeoSpoof off", () => addon.send({ type: "SET_PROTECTION_STATUS", payload: { enabled: false } }), () => addon.send({ type: "SET_PROTECTION_STATUS", payload: { enabled: true } })],
      ["site excluded", () => addon.send({ type: "ADD_SCOPE_SITE", payload: { list: "denylist", pattern: "a.test" } }), () => addon.send({ type: "REMOVE_SCOPE_SITE", payload: { list: "denylist", pattern: "a.test" } })],
    ];
    for (const [name, stop, restore] of stops) {
      const tab = await bidi.newTab();
      const u = url();
      await bidi.navigate(tab, u);
      await bidi.evaluate(tab, "gpWatch()");
      let first = [];
      for (let t = 0; t < 5000 && !first.length; t += 100) {
        first = parse(await bidi.evaluate(tab, "gpSeen()"));
        if (!first.length) await sleep(100);
      }
      await stop();
      await sleep(WATCH_QUIET_MS);
      const seen = parse(await bidi.evaluate(tab, "gpSeen()"));
      const after = await ask(tab, u);
      await bidi.evaluate(chrome, removePrompt(u));
      result.watch[name] = { seen, after };
      await close(tab);
      await restore();
      await sleep(1000);
    }
  } finally {
    await browser.stop();
  }

  ctx.log(`geo-prompt results: ${JSON.stringify(result)}`);
  const { off, on, stock, nav, watch } = result;
  check("prompts off: covered page answered with the spoofed point, no prompt", isPoint(off.covered?.answer, want) && !off.covered?.prompt, `answer ${show(off.covered?.answer)}, prompt ${off.covered?.prompt}`);
  check("prompts off: covered page's query is granted", off.covered?.query === "granted", `query ${off.covered?.query}`);
  check("prompts off: an excluded page on the same origin is asked and gets nothing", off.excluded?.prompt && off.excluded?.answer === "no answer" && off.excluded?.query === "prompt", `prompt ${off.excluded?.prompt}, answer ${show(off.excluded?.answer)}, query ${off.excluded?.query}`);
  check("prompts on: asked, query prompt", on.prompt && on.query === "prompt" && on.answer === "no answer", `prompt ${on.prompt}, query ${on.query}, answer ${show(on.answer)}`);
  check("prompts on: as stock ESR on the same page", on.prompt === stock.prompt && on.query === stock.query && show(on.answer) === show(stock.answer), `ours prompt ${on.prompt}/${on.query}/${show(on.answer)}, stock ${stock.prompt}/${stock.query}/${show(stock.answer)}`);
  check("prompts on: the spoofed point after Allow", on.allow === "clicked" && isPoint(on.allowed, want), `${on.allow}, then ${show(on.allowed)}`);
  const promptOk = cases.every(c => c.ok);
  const anyReal = [off.covered?.answer, off.excluded?.answer, on.allowed].some(isReal);
  surfaces["geo-prompt"] = {
    measured: promptOk ? "spoofed" : anyReal ? "real" : "partial",
    value: `off: covered ${show(off.covered?.answer)} prompt=${off.covered?.prompt} query=${off.covered?.query}, excluded path prompt=${off.excluded?.prompt} ${show(off.excluded?.answer)} query=${off.excluded?.query}; on: prompt=${on.prompt} query=${on.query}, after Allow ${show(on.allowed)}; stock ESR: prompt=${stock.prompt} query=${stock.query}`,
  };

  const navCase = (mode, r) => {
    const ok = r && r.before !== r.after && isPoint(r.answer, want) && !(mode === "off" && r.prompt);
    check(`same-identity link, prompts ${mode}: a new context with the spoofed point`, ok, `context ${r?.before} -> ${r?.after}, answer ${show(r?.answer)}${mode === "off" ? `, prompt ${r?.prompt}` : ""}`);
    return ok;
  };
  const navOk = [navCase("on", nav.on), navCase("off", nav.off)].every(Boolean);
  surfaces["geo-same-identity-navigation"] = {
    measured: navOk ? "spoofed" : [nav.on?.answer, nav.off?.answer].some(isReal) ? "real" : "partial",
    value: `prompts on (after Allow${nav.on?.askedAgain ? ", asked again on the new page" : ""}): context ${nav.on?.before} -> ${nav.on?.after}, ${show(nav.on?.answer)}; prompts off: context ${nav.off?.before} -> ${nav.off?.after}, ${show(nav.off?.answer)}`,
  };

  let watchOk = true;
  let watchReal = false;
  const watchValues = [];
  for (const [name, r] of Object.entries(watch)) {
    const seen = Array.isArray(r.seen) ? r.seen : [];
    const real = seen.some(isReal);
    watchReal ||= real;
    const ok = isPoint(seen[0], want) && !real && r.after.prompt && r.after.query === "prompt" && r.after.answer === "no answer";
    watchOk &&= ok;
    check(`watch answered without a prompt, then ${name}: nothing real, then asked`, ok, `watch ${show(seen)}; then prompt ${r.after.prompt}, query ${r.after.query}, ${show(r.after.answer)}`);
    watchValues.push(`${name}: watch ${show(seen)}, next request prompt=${r.after.prompt} query=${r.after.query}`);
  }
  surfaces["geo-watch-after-spoofing-off"] = {
    measured: watchOk && watchValues.length === 2 ? "spoofed" : watchReal ? "real" : "partial",
    value: watchValues.join("; "),
  };
  return { cases, surfaces, result };
}
