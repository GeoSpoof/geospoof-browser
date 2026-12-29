// Copyright (c) 2026 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// timing (blueprint section 8, docs/timing.md): on a cross-site navigation in one tab, does the
// new site's first <head> script see the new site's time zone, and what do the old page's
// pagehide/unload and a restored page's pageshow see? Ported from
// the prototype's timing test (not published), with the identities set through the add-on's own messages:
// main location Los Angeles, a site location for a.test in Tokyo. The Mac's real zone is New
// York, so all three read differently.
//
// The 12 navigation kinds of docs/timing.md run on one tab alternating b.test / a.test, driven
// by WebDriver BiDi. Then chain-nobidi: the same profile relaunched with no remote debugging (so
// navigator.webdriver is false and the first page's identity can only come from the engine's
// saved policy file), with pages that navigate themselves.
//
// A case fails when a first script, its dedicated worker or a cross-site iframe's first script
// reads the wrong zone. The old-page leaks (pagehide, unload) and the restored page's zone are
// surfaces in tests/leak-matrix.json, compared by run.mjs.
import { Browser } from "../lib/browser.mjs";
import { AddonMessenger } from "../lib/extension.mjs";
import { sleep } from "../lib/bidi.mjs";

const LA = { lat: 34.0522, lon: -118.2437, tz: "America/Los_Angeles" };
const TOKYO = { lat: 35.6762, lon: 139.6503, tz: "Asia/Tokyo", name: { city: "Tokyo", country: "Japan", displayName: "Tokyo, Japan" } };
const expectFor = host => (host === "a.test" ? TOKYO.tz : LA.tz);
const otherHost = host => (host === "a.test" ? "b.test" : "a.test");

export async function run(ctx) {
  const { bin, log, server, logFile, quick } = ctx;
  const port = server.address().port;
  const N = quick ? 10 : 40;
  const half = quick ? 10 : 20;
  const url = (host, p, params) => `http://${host}:${port}${p}?${new URLSearchParams(params)}`;
  const cases = [];
  const surfaces = {};
  const kinds = {};
  const check = (name, ok, detail) => {
    cases.push({ name, ok: !!ok, detail });
    if (!ok) log(`case failed: ${name}: ${detail}`);
  };
  server.beacons.length = 0;
  const onLine = line => {
    const m = line.match(/GSPAGE (\{.*\})$/);
    if (m) {
      try {
        const r = JSON.parse(m[1]);
        r.via = "dump";
        r.recvAt = Date.now();
        server.addBeacon(r);
      } catch {}
    }
  };
  const browser = new Browser({ bin, log, logFile, serverPort: port, onLine });
  ctx.onExit(() => browser.killNow());
  const real = ctx.systemZone;
  try {
    const bidi = await browser.start();
    const chrome = await bidi.chromeContext();
    const addon = new AddonMessenger(bidi, chrome, log);
    await addon.open();
    await addon.send({ type: "COMPLETE_ONBOARDING" });
    await addon.send({ type: "SET_PROTECTION_STATUS", payload: { enabled: true } });
    await addon.send({ type: "SET_LOCATION", payload: { latitude: LA.lat, longitude: LA.lon } });
    const saved = await addon.send({ type: "SAVE_SITE_LOCATION", payload: { patterns: ["a.test"], latitude: TOKYO.lat, longitude: TOKYO.lon, locationName: TOKYO.name } });
    const s = await addon.send({ type: "GET_SETTINGS" });
    const site = s.siteLocations?.find(e => e.id === saved?.id);
    if (s.timezone?.identifier !== LA.tz || site?.timezone?.identifier !== TOKYO.tz) {
      ctx.error("timing", "setup", `time zone lookup failed (network): main ${s.timezone?.identifier ?? "null"}, a.test ${site?.timezone?.identifier ?? "null"}`);
      return { cases, surfaces, kinds, setupFailed: true };
    }
    // Let the policy reach the engine before the first navigation.
    await sleep(1000);
    const tab = await bidi.newTab();

    const beacon = async (run, k, ms = 5000) => {
      for (let t = 0; t < ms; t += 25) {
        const b = server.beacons.find(x => x.run === run && x.k === k);
        if (b) return b;
        await sleep(25);
      }
      return null;
    };
    let seq = 0;
    const runId = name => `${name}-${++seq}`;
    // Navigate the tab; collect the new page's first script, its worker and the old page's
    // pagehide (and unload, for the no-store kinds).
    const go = async (context, how, host, p, extra = {}, prevRun = null) => {
      const run = runId(host);
      const target = how.redirect
        ? url(how.redirect, "/redirect", { to: url(host, p, { run, ...extra }) })
        : url(host, p, { run, ...extra });
      const t0 = Date.now();
      if (how.link) {
        await bidi.evaluate(context, `setTimeout(function(){ location.href = ${JSON.stringify(target)}; }, 0), true`);
      } else {
        await bidi.navigate(context, target);
      }
      const first = await beacon(run, "first");
      const navMs = Date.now() - t0;
      const worker = await beacon(run, "worker", 3000);
      const hide = prevRun ? await beacon(prevRun, "pagehide", 1000) : null;
      const unload = prevRun && extra.unload ? await beacon(prevRun, "unload", 500) : null;
      const frame = extra.iframe ? await beacon(run, "frame-first", 3000) : null;
      return { run, host, expected: expectFor(host), first: first?.tz ?? null, worker: worker?.tz ?? null,
        oldPagehide: hide?.tz ?? null, oldUnload: unload?.tz ?? null, frame: frame?.tz ?? null, navMs };
    };
    const loop = async (name, how, p, extra, n) => {
      const ex = h => (extra.iframe ? { ...extra, iframe: otherHost(h) } : extra);
      let prevRun = (await go(tab, {}, "b.test", p, ex("b.test"))).run;
      let prevHost = "b.test";
      const rows = [];
      for (let i = 0; i < n; i++) {
        const host = otherHost(prevHost);
        const r = await go(tab, how, host, p, ex(host), prevRun);
        r.prevExpected = expectFor(prevHost);
        rows.push(r);
        prevRun = r.run;
        prevHost = host;
      }
      return rows;
    };
    // Warm-up load so process start-up isn't in the first row.
    await go(tab, {}, "b.test", "/p.html");
    const plain = [
      ["nav-0ms", {}, "/p.html", {}, N],
      ["nav-50ms", {}, "/p.html", { delay: 50 }, N],
      ["link-0ms", { link: true }, "/p.html", {}, N],
      ["redirect-b-to-a", { redirect: "b.test" }, "/p.html", {}, half],
      ["coop", {}, "/coop/p.html", {}, half],
      // no-store + unload listener: not back/forward-cache eligible, so Firefox keeps one context.
      ["nostore-unload-0ms", {}, "/p.html", { ns: 1, unload: 1 }, N],
      ["nostore-unload-50ms", {}, "/p.html", { ns: 1, unload: 1, delay: 50 }, N],
      ["iframe-cross-site", {}, "/p.html", { iframe: 1 }, half],
    ];
    for (const [name, how, p, extra, n] of plain) {
      kinds[name] = summarize(name, await loop(name, how, p, extra, n), real);
      log(`timing ${name}: ${JSON.stringify(kinds[name])}`);
    }
    // Navigations to a.test answered by a service worker (passthrough and synthesized).
    await go(tab, {}, "a.test", "/p.html", { swreg: "1" });
    const sw = await bidi
      .evaluate(tab, "Promise.race([window.__swReady, new Promise(function (r) { setTimeout(function () { r('timeout'); }, 5000); })])")
      .catch(e => String(e));
    log(`timing: service worker ${sw}`);
    for (const mode of ["pass", "synth"]) {
      const rows = [];
      let prevRun = (await go(tab, {}, "b.test", "/p.html")).run;
      for (let i = 0; i < half; i++) {
        const a = await go(tab, {}, "a.test", "/sw/p.html", { sw: mode }, prevRun);
        a.prevExpected = LA.tz;
        const b = await go(tab, {}, "b.test", "/p.html", {}, a.run);
        b.prevExpected = TOKYO.tz;
        rows.push(a, b);
        prevRun = b.run;
      }
      kinds[`sw-${mode}`] = summarize(`sw-${mode}`, rows, real);
      kinds[`sw-${mode}`].serviceWorker = sw;
      log(`timing sw-${mode}: ${JSON.stringify(kinds[`sw-${mode}`])}`);
    }
    // Back/forward: b → a → b, then back (a, from the back/forward cache) and forward (b).
    {
      const rows = [];
      for (let i = 0; i < (quick ? 5 : 10); i++) {
        const b1 = await go(tab, {}, "b.test", "/p.html");
        const a = await go(tab, {}, "a.test", "/p.html", {}, b1.run);
        const b2 = await go(tab, {}, "b.test", "/p.html", {}, a.run);
        for (const [delta, host, run, leaving] of [[-1, "a.test", a.run, b2.run], [1, "b.test", b2.run, a.run]]) {
          const before = server.beacons.length;
          await bidi.cmd("browsingContext.traverseHistory", { context: tab, delta });
          let restored = null;
          for (let t = 0; t < 3000 && !restored; t += 25) {
            restored = server.beacons.slice(before).find(x => x.run === run && (x.k === "pageshow-restored" || x.k === "first"));
            if (!restored) await sleep(25);
          }
          await sleep(150);
          const hide = server.beacons.slice(before).find(x => x.run === leaving && x.k === "pagehide");
          rows.push({ host, expected: expectFor(host), how: restored?.k ?? "none", first: restored?.tz ?? null,
            worker: null, oldPagehide: hide?.tz ?? null, oldUnload: null, frame: null, navMs: 0,
            prevExpected: expectFor(otherHost(host)) });
        }
      }
      kinds.history = summarize("history", rows, real);
      kinds.history.restoredFromBfcache = rows.filter(r => r.how === "pageshow-restored").length;
      log(`timing history: ${JSON.stringify(kinds.history)}`);
    }
    // A new tab opened straight at a.test.
    {
      const rows = [];
      for (let i = 0; i < half; i++) {
        const context = await bidi.newTab();
        const r = await go(context, {}, "a.test", "/p.html");
        r.prevExpected = null;
        rows.push(r);
        await bidi.cmd("browsingContext.close", { context });
      }
      kinds.newtab = summarize("newtab", rows, real);
      log(`timing newtab: ${JSON.stringify(kinds.newtab)}`);
    }

    // chain-nobidi: relaunch the same profile with no WebDriver; the first page's identity
    // comes from the policy file the engine saved, read at startup before the add-on runs.
    await browser.quit();
    const n = N;
    const start = url("b.test", "/p.html", { run: `chain-${n}-b.test`, host: "b.test", chain: n });
    await browser.start(start, { bidi: false });
    const lastHost = n % 2 ? "a.test" : "b.test";
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline && !server.beacons.some(b => b.run === `chain-0-${lastHost}` && b.k === "first")) {
      await sleep(200);
    }
    await sleep(500);
    const rows = [];
    const startPage = server.beacons.find(b => b.run === `chain-${n}-b.test` && b.k === "first");
    rows.push({ run: `chain-${n}-b.test`, host: "b.test", expected: LA.tz, first: startPage?.tz ?? null,
      worker: server.beacons.find(b => b.run === `chain-${n}-b.test` && b.k === "worker")?.tz ?? null,
      oldPagehide: null, oldUnload: null, frame: null, navMs: 0, prevExpected: null, startup: true });
    for (let i = n - 1; i >= 0; i--) {
      const host = (n - 1 - i) % 2 === 0 ? "a.test" : "b.test";
      const run = `chain-${i}-${host}`;
      const prevRun = i === n - 1 ? `chain-${n}-b.test` : `chain-${i + 1}-${otherHost(host)}`;
      const first = server.beacons.find(b => b.run === run && b.k === "first");
      rows.push({ run, host, expected: expectFor(host), first: first?.tz ?? null,
        worker: server.beacons.find(b => b.run === run && b.k === "worker")?.tz ?? null,
        oldPagehide: server.beacons.find(b => b.run === prevRun && b.k === "pagehide")?.tz ?? null,
        oldUnload: null, frame: null, navMs: 0, prevExpected: expectFor(otherHost(host)), webdriver: first?.webdriver });
    }
    kinds["chain-nobidi"] = summarize("chain-nobidi", rows, real);
    kinds["chain-nobidi"].startupPage = startPage?.tz ?? null;
    kinds["chain-nobidi"].webdriverTrue = rows.filter(r => r.webdriver === true).length;
    log(`timing chain-nobidi: ${JSON.stringify(kinds["chain-nobidi"])}`);
  } finally {
    await browser.stop();
  }

  // Cases: a wrong or missing first script, worker or iframe in any kind fails.
  for (const [name, k] of Object.entries(kinds)) {
    check(`${name}: first script`, k.firstWrong === 0 && k.firstMissing === 0,
      `${k.firstWrong} wrong (${k.firstSawPrevious} previous page's zone, ${k.firstSawReal} real), ${k.firstMissing} missing of ${k.navigations}`);
    if (name !== "history") {
      check(`${name}: dedicated worker`, k.workerWrong === 0, `${k.workerWrong} wrong of ${k.navigations}`);
    }
    if (k.frameCount) {
      check(`${name}: cross-site iframe`, k.frameWrong === 0, `${k.frameWrong} wrong of ${k.frameCount}`);
    }
  }
  const chain = kinds["chain-nobidi"];
  if (chain) {
    check("chain-nobidi: no WebDriver", chain.webdriverTrue === 0, `navigator.webdriver true on ${chain.webdriverTrue} pages`);
    check("chain-nobidi: first page after restart has its identity (saved policy)", chain.startupPage === LA.tz, `${chain.startupPage}`);
  }

  // Surfaces.
  const all = Object.values(kinds);
  const wrong = all.reduce((a, k) => a + k.firstWrong + k.firstMissing, 0);
  const navs = all.reduce((a, k) => a + k.navigations, 0);
  surfaces["first-script-cross-site"] = {
    measured: wrong === 0 ? "spoofed" : "known-gap",
    value: `${wrong} wrong of ${navs} first scripts across ${all.length} kinds`,
  };
  const h = kinds.history;
  if (h) {
    surfaces["pagehide-back-forward"] = {
      measured: h.oldPagehideCount === 0 ? "not received" : h.oldPagehideSawNew === 0 ? "spoofed" : "known-gap",
      value: `leaving page's pagehide read the destination's zone ${h.oldPagehideSawNew} of ${h.oldPagehideCount}`,
    };
    surfaces["restored-page-zone"] = {
      measured: h.firstWrong === 0 && h.firstMissing === 0 ? "spoofed" : "known-gap",
      value: `restored page read the wrong zone ${h.firstWrong} of ${h.navigations} (${h.restoredFromBfcache} from the back/forward cache)`,
    };
  }
  const crossSite = Object.entries(kinds).filter(([n]) => n !== "history");
  const hideNew = crossSite.reduce((a, [, k]) => a + k.oldPagehideSawNew + k.oldUnloadSawNew, 0);
  const hideCount = crossSite.reduce((a, [, k]) => a + k.oldPagehideCount + k.oldUnloadCount, 0);
  surfaces["pagehide-cross-site"] = {
    measured: hideNew === 0 ? "spoofed" : "known-gap",
    value: `old page's pagehide/unload read the new site's zone ${hideNew} of ${hideCount}` +
      crossSite.filter(([, k]) => k.oldPagehideSawNew + k.oldUnloadSawNew > 0)
        .map(([n, k]) => `; ${n} pagehide ${k.oldPagehideSawNew}/${k.oldPagehideCount}, unload ${k.oldUnloadSawNew}/${k.oldUnloadCount}`)
        .join(""),
  };
  for (const [name, k] of Object.entries(kinds)) {
    ctx.note(`${name}: first ${k.firstWrong}/${k.navigations} wrong, worker ${k.workerWrong}, frame ${k.frameWrong}/${k.frameCount}, pagehide new ${k.oldPagehideSawNew}/${k.oldPagehideCount}, unload new ${k.oldUnloadSawNew}/${k.oldUnloadCount}, median ${k.navMsMedian} ms`);
  }
  return { cases, surfaces, kinds };
}

function summarize(name, rows, real) {
  const s = { case: name, navigations: rows.length, firstWrong: 0, firstSawPrevious: 0, firstSawReal: 0,
    firstMissing: 0, workerWrong: 0, oldPagehideSawNew: 0, oldPagehideCount: 0,
    oldUnloadSawNew: 0, oldUnloadCount: 0, frameWrong: 0, frameCount: 0, navMsMedian: null };
  for (const r of rows) {
    const prev = r.prevExpected;
    if (r.first === null) s.firstMissing++;
    else if (r.first !== r.expected) {
      s.firstWrong++;
      if (r.first === prev) s.firstSawPrevious++;
      if (r.first === real) s.firstSawReal++;
    }
    if (r.worker !== null && r.worker !== r.expected) s.workerWrong++;
    if (r.oldPagehide !== null) {
      s.oldPagehideCount++;
      if (prev && r.oldPagehide === r.expected && r.expected !== prev) s.oldPagehideSawNew++;
    }
    if (r.oldUnload != null) {
      s.oldUnloadCount++;
      if (prev && r.oldUnload === r.expected && r.expected !== prev) s.oldUnloadSawNew++;
    }
    if (r.frame != null) {
      s.frameCount++;
      if (r.frame !== r.expected) s.frameWrong++;
    }
  }
  const ms = rows.map(r => r.navMs).filter(Boolean).sort((a, b) => a - b);
  s.navMsMedian = ms.length ? ms[Math.floor(ms.length / 2)] : null;
  return s;
}
