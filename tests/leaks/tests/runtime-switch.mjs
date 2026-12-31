// Copyright (c) 2026 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// runtime-switch (blueprint section 8, Part A's acceptance test): settings change through the
// add-on's own messages while pages stay open, and each open page, its cross-origin iframe and
// its workers follow with no reload and no restart. Then per-site locations: a site location's
// tab keeps its own identity while the main location moves, follows an edit of its entry, and
// a navigation into and out of it gets the right identity from its first script.
//
// Hard cases fail the test. Surfaces that later engine patches fix (service workers,
// lastModified, XSLT, the language list, worker Accept-Language including CORS preflights,
// browser strings, a watchPosition started before the first change, the position after the
// add-on is disabled, the position in a background tab) are measured and compared with
// tests/leak-matrix.json by run.mjs, never failed here.
import { ADDON_ID, Browser } from "../lib/browser.mjs";
import { AddonMessenger } from "../lib/extension.mjs";
import { sleep } from "../lib/bidi.mjs";
import { LAST_MODIFIED, REAL_POSITION } from "../server.mjs";
import { acceptLanguageOf } from "../lib/session.mjs";

// The Mac's real zone is New York (docs/timing.md), so the sequence avoids it (plan finding 15).
// `languages` is the list the Firefox build for each locale sends (es-MX, ja, fr: Firefox's
// defaults in intl/locale/rust/locale_service_glue/src/lib.rs, engine patch E9); `locale` stays
// the Intl locale (docs/gap-audit.md rank 3).
const MAIN_STEPS = [
  { name: "los-angeles", lat: 34.0522, lon: -118.2437, tz: "America/Los_Angeles", locale: "es-MX", languages: ["es-MX", "es", "en-US", "en"] },
  { name: "tokyo", lat: 35.6762, lon: 139.6503, tz: "Asia/Tokyo", locale: "ja-JP", languages: ["ja", "en-US", "en"] },
  { name: "paris", lat: 48.8566, lon: 2.3522, tz: "Europe/Paris", locale: "fr-FR", languages: ["fr", "fr-FR", "en-US", "en"] },
];
const SYDNEY = { lat: -33.8688, lon: 151.2093, tz: "Australia/Sydney", name: { city: "Sydney", country: "Australia", displayName: "Sydney, Australia" } };
const AUCKLAND = { lat: -36.8485, lon: 174.7633, tz: "Pacific/Auckland", name: { city: "Auckland", country: "New Zealand", displayName: "Auckland, New Zealand" } };
const TOKYO = MAIN_STEPS[1];
const APPLY_TIMEOUT_MS = 15000;

const near = (a, b) => typeof a === "number" && Math.abs(a - b) < 1e-4;

/** "MM/DD/YYYY HH:MM:SS" of the Last-Modified time in `tz`, as document.lastModified formats it. */
function lastModifiedIn(tz) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(LAST_MODIFIED)).map(p => [p.type, p.value])
  );
  return `${parts.month}/${parts.day}/${parts.year} ${parts.hour}:${parts.minute}:${parts.second}`;
}

/** The current UTC offset of `tz` as "+HH:MM". */
function offsetNow(tz) {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" })
    .formatToParts(new Date()).find(p => p.type === "timeZoneName").value;
  return name === "GMT" ? "+00:00" : name.replace("GMT", "");
}

export async function run(ctx) {
  const { bin, log, server, logFile } = ctx;
  const port = server.address().port;
  const url = host => `http://${host}:${port}/probe.html`;
  const cases = [];
  const surfaces = {};
  const steps = [];
  const check = (name, ok, detail) => {
    cases.push({ name, ok: !!ok, detail });
    if (!ok) log(`case failed: ${name}: ${detail}`);
  };

  const browser = new Browser({ bin, log, logFile, serverPort: port });
  ctx.onExit(() => browser.killNow());
  const bidi = await browser.start();
  try {
    const chrome = await bidi.chromeContext();
    const addon = new AddonMessenger(bidi, chrome, log);
    await addon.open();
    const engineAtStart = await addon.engineState();
    log(`engine at start: ${JSON.stringify(engineAtStart)}`);
    await addon.send({ type: "COMPLETE_ONBOARDING" });
    await addon.send({ type: "SET_PROTECTION_STATUS", payload: { enabled: true } });

    const read = async context => JSON.parse(await bidi.evaluate(context, "window.collect()", { timeoutMs: 60000 }));
    const quick = async context => JSON.parse(await bidi.evaluate(context, "window.quick()"));
    /** Poll the open page (no reload) until its zone is `tz`; returns ms taken, or null. */
    const waitForZone = async (context, tz) => {
      const t0 = Date.now();
      while (Date.now() - t0 < APPLY_TIMEOUT_MS) {
        if ((await quick(context)).tz === tz) return Date.now() - t0;
        await sleep(100);
      }
      return null;
    };
    const settings = () => addon.send({ type: "GET_SETTINGS" });

    // Tab B on b.test, opened before any location is set.
    const tabB = await bidi.newTab();
    await bidi.navigate(tabB, url("b.test"));
    const real = await read(tabB);
    log(`real values: ${JSON.stringify({ tz: real.top.tz, languages: real.top.languages, geo: real.geo, acceptLanguage: real.acceptLanguage })}`);
    ctx.realZone = real.top.tz;
    check("real: no identity before a location is set", real.top.tz === ctx.systemZone, `page zone ${real.top.tz}, system zone ${ctx.systemZone}`);
    check("real: position is the test server's", near(real.geo.lat, REAL_POSITION.latitude), JSON.stringify(real.geo));

    const expectIdentity = (label, r, want) => {
      const zones = {
        page: r.top.tz,
        iframe: r.iframe.tz,
        "iframe worker": r.iframe.worker?.tz,
        "dedicated worker (started at load)": r.earlyWorker.tz,
        "dedicated worker (started now)": r.freshWorker.tz,
        "shared worker": r.sharedWorker.tz,
      };
      for (const [where, tz] of Object.entries(zones)) {
        check(`${label}: ${where} zone`, tz === want.tz, `${tz}, want ${want.tz}`);
      }
      if (want.locale) {
        check(`${label}: navigator.language`, r.top.language === want.languages[0], `${r.top.language}, want ${want.languages[0]}`);
        check(`${label}: Intl locale`, r.top.intlLocale === want.locale, `${r.top.intlLocale}, want ${want.locale}`);
      }
      check(`${label}: getCurrentPosition`, near(r.geo.lat, want.lat) && near(r.geo.lon, want.lon), `${JSON.stringify(r.geo)}, want ${want.lat},${want.lon}`);
      check(`${label}: user agent`, /Firefox\/153\.0$/.test(r.userAgent) && !/GeoSpoof/i.test(r.userAgent), r.userAgent);
    };

    // Main location: Los Angeles → Tokyo → Paris, one open tab, no reload.
    for (const step of MAIN_STEPS) {
      await addon.send({ type: "SET_LOCALE_SPOOFING", payload: { localeSpoofing: { mode: "custom", locale: step.locale } } });
      await addon.send({ type: "SET_LOCATION", payload: { latitude: step.lat, longitude: step.lon } });
      const s = await settings();
      if (s.timezone?.identifier !== step.tz) {
        ctx.error("runtime-switch", "setup", `time zone lookup failed (network): stored ${s.timezone?.identifier ?? "null"} for ${step.name}`);
        return { cases, surfaces, steps, setupFailed: true };
      }
      const ms = await waitForZone(tabB, step.tz);
      check(`${step.name}: open page follows with no reload`, ms !== null, ms === null ? `still ${(await quick(tabB)).tz} after ${APPLY_TIMEOUT_MS} ms` : `${ms} ms`);
      const r = await read(tabB);
      steps.push({ step: step.name, applyMs: ms, result: r });
      expectIdentity(step.name, r, step);
    }

    // Surfaces measured at the last main step (Paris), with their status for the matrix.
    const last = steps.at(-1).result;
    const paris = MAIN_STEPS.at(-1);
    const allFollow = steps.every((s, i) => {
      const want = MAIN_STEPS[i].tz;
      const r = s.result;
      return [r.top.tz, r.iframe.tz, r.iframe.worker?.tz, r.earlyWorker.tz, r.freshWorker.tz, r.sharedWorker.tz].every(z => z === want);
    });
    const noneFollow = steps.every(s => s.result.top.tz === ctx.realZone);
    surfaces["intl-date-zone"] = { measured: allFollow ? "spoofed" : noneFollow ? "real" : "partial", value: steps.map(s => `${s.step}: page ${s.result.top.tz}, iframe ${s.result.iframe.tz}, workers ${s.result.earlyWorker.tz}/${s.result.freshWorker.tz}/${s.result.sharedWorker.tz}`).join("; ") };
    const lm = last.lastModified;
    surfaces["document-lastmodified"] = { measured: lm === lastModifiedIn(paris.tz) ? "spoofed" : lm === lastModifiedIn(ctx.realZone) ? "real" : "other", value: `${lm} (Paris ${lastModifiedIn(paris.tz)}, real ${lastModifiedIn(ctx.realZone)})` };
    const xo = (last.xsltDateTime || "").slice(-6);
    surfaces["xslt-date-time"] = { measured: xo === offsetNow(paris.tz) ? "spoofed" : xo === offsetNow(ctx.realZone) ? "real" : "other", value: last.xsltDateTime };
    const sw = last.serviceWorker;
    surfaces["service-worker-zone-locale"] = { measured: sw.tz === paris.tz && sw.language === paris.languages[0] && sw.intlLocale === paris.locale ? "spoofed" : sw.tz === ctx.realZone ? "real" : sw.error ? "error" : "partial", value: sw.error ?? `zone ${sw.tz}, language ${sw.language}, Intl ${sw.intlLocale}` };
    const langs = last.top.languages;
    const wantLangs = paris.languages;
    const wantAl = acceptLanguageOf(paris.languages);
    surfaces["navigator-languages"] = { measured: JSON.stringify(langs) === JSON.stringify(wantLangs) && last.acceptLanguage !== paris.locale ? "spoofed" : JSON.stringify(langs) === JSON.stringify([paris.locale]) ? "known-gap" : JSON.stringify(langs) === JSON.stringify(real.top.languages) ? "real" : "other", value: `navigator.languages ${JSON.stringify(langs)}, Accept-Language ${last.acceptLanguage}` };
    const swAl = sw.acceptLanguage;
    const shAl = last.sharedWorker.acceptLanguage;
    surfaces["worker-accept-language"] = { measured: shAl === wantAl && swAl === wantAl ? "spoofed" : shAl === real.acceptLanguage && swAl === real.acceptLanguage ? "real" : "partial", value: `shared worker ${shAl}, service worker ${swAl}` };
    surfaces["browser-strings"] = { measured: last.validationMessage === real.validationMessage ? "real" : "spoofed", value: last.validationMessage };
    const w = last.watch;
    surfaces["geo-watch-position"] = { measured: w && near(w.lat, paris.lat) && near(w.lon, paris.lon) ? "spoofed" : w && near(w.lat, REAL_POSITION.latitude) ? "real" : "other", value: JSON.stringify(w) };
    const ewAl = last.earlyWorker.acceptLanguage;
    surfaces["dedicated-worker-accept-language"] = { measured: ewAl === wantAl ? "spoofed" : ewAl === real.acceptLanguage ? "real" : "other", value: `dedicated worker started at load: ${ewAl}; page fetch: ${last.acceptLanguage}` };
    /** A worker's other requests (server.mjs otherRequests): spoofed, real or partial. */
    const otherStatus = (out, keys, label) => {
      const o = out ?? { error: "no result" };
      const values = keys.map(k => [k, o[k]]);
      return {
        measured: o.error ? "error"
          : values.every(([, v]) => v === wantAl) ? "spoofed"
          : values.every(([, v]) => v === real.acceptLanguage) ? "real"
          : "partial",
        value: o.error ?? `${label}: ${values.map(([k, v]) => `${k} ${v}`).join(", ")}`,
      };
    };
    const OTHER = ["xhr", "importScripts", "eventSource", "webSocket"];
    surfaces["worker-other-accept-language"] = otherStatus(last.workerOther, OTHER, "dedicated worker started after the change");
    surfaces["shared-worker-other-accept-language"] = otherStatus(last.sharedWorkerOther, OTHER, "shared worker started at load");
    const scripts = JSON.parse(await bidi.evaluate(tabB, "window.workerScripts().then(JSON.stringify)", { timeoutMs: 40000 }));
    surfaces["worker-script-accept-language"] = otherStatus(scripts, ["shared", "nested", "serviceWorker"], "script requests of a new shared worker, a nested worker and a new service worker");
    const swUpdate = JSON.parse(await bidi.evaluate(tabB, "window.swUpdateImport().then(JSON.stringify)", { timeoutMs: 40000 }));
    surfaces["sw-update-redirect-accept-language"] = otherStatus(swUpdate, ["updateRequest", "redirectHop"], "a service worker's imported script fetched again by registration.update(), and its redirect hop");
    surfaces["worker-redirect-accept-language"] = otherStatus(last.earlyWorkerOther, ["xhrRedirect", "importScriptsRedirect", "eventSourceRedirect"], "dedicated worker started at load, after a redirect hop");
    const preflights = last.workerOther?.error || last.sharedWorkerOther?.error ? { error: last.workerOther?.error ?? last.sharedWorkerOther?.error } : {
      dedicatedFetch: last.workerOther?.fetchPreflight, dedicatedXhr: last.workerOther?.xhrPreflight,
      sharedFetch: last.sharedWorkerOther?.fetchPreflight, sharedXhr: last.sharedWorkerOther?.xhrPreflight,
    };
    surfaces["worker-preflight-accept-language"] = otherStatus(preflights, ["dedicatedFetch", "dedicatedXhr", "sharedFetch", "sharedXhr"], "CORS preflight of a cross-origin fetch and XMLHttpRequest with a non-safelisted header");
    ctx.note("geo-prompt: not measured here (permissions.default.geo=1 allows every request); the geo-prompt test measures it");

    // Per-site locations.
    const saved = await addon.send({ type: "SAVE_SITE_LOCATION", payload: { patterns: ["a.test"], latitude: SYDNEY.lat, longitude: SYDNEY.lon, locationName: SYDNEY.name } });
    check("site: SAVE_SITE_LOCATION a.test → Sydney", saved?.success, JSON.stringify(saved));
    const entry = (await settings()).siteLocations.find(e => e.id === saved?.id);
    if (entry?.timezone?.identifier !== SYDNEY.tz) {
      ctx.error("runtime-switch", "setup", `time zone lookup failed (network): site location stored ${entry?.timezone?.identifier ?? "null"}`);
      return { cases, surfaces, steps, setupFailed: true };
    }
    const tabA = await bidi.newTab();
    await bidi.navigate(tabA, url("a.test"));
    const a1 = await read(tabA);
    check("site: a.test's first script reads Sydney", a1.first.tz === SYDNEY.tz, a1.first.tz);
    expectIdentity("site a.test", a1, { ...SYDNEY, locale: paris.locale, languages: paris.languages });
    check("site: b.test tab stays on the main location", (await quick(tabB)).tz === paris.tz, (await quick(tabB)).tz);

    await addon.send({ type: "SET_LOCALE_SPOOFING", payload: { localeSpoofing: { mode: "custom", locale: TOKYO.locale } } });
    await addon.send({ type: "SET_LOCATION", payload: { latitude: TOKYO.lat, longitude: TOKYO.lon } });
    const msB = await waitForZone(tabB, TOKYO.tz);
    check("site: main → Tokyo moves the b.test tab", msB !== null, msB === null ? (await quick(tabB)).tz : `${msB} ms`);
    await sleep(1500);
    const a2 = await read(tabA);
    check("site: the a.test tab doesn't move with the main location", a2.top.tz === SYDNEY.tz && near(a2.geo.lat, SYDNEY.lat), `${a2.top.tz} ${JSON.stringify(a2.geo)}`);

    const edited = await addon.send({ type: "SAVE_SITE_LOCATION", payload: { id: saved.id, patterns: ["a.test"], latitude: AUCKLAND.lat, longitude: AUCKLAND.lon, locationName: AUCKLAND.name } });
    check("site: edit a.test → Auckland", edited?.success, JSON.stringify(edited));
    const msA = await waitForZone(tabA, AUCKLAND.tz);
    check("site: the a.test tab follows the edit with no reload", msA !== null, msA === null ? (await quick(tabA)).tz : `${msA} ms`);
    const a3 = await read(tabA);
    expectIdentity("site a.test edited", a3, { ...AUCKLAND, locale: TOKYO.locale, languages: TOKYO.languages });
    check("site: the b.test tab stays on Tokyo", (await quick(tabB)).tz === TOKYO.tz, (await quick(tabB)).tz);

    // The navigation reads are made with tabB in front: Firefox answers no location request in a
    // background tab (geo-hidden-tab, read below).
    await bidi.cmd("browsingContext.activate", { context: tabB });
    await bidi.navigate(tabB, url("a.test"));
    const navA = await read(tabB);
    check("site: b.test → a.test, first script reads Auckland", navA.first.tz === AUCKLAND.tz, navA.first.tz);
    check("site: b.test → a.test, position is Auckland", near(navA.geo.lat, AUCKLAND.lat), JSON.stringify(navA.geo));
    await bidi.navigate(tabB, url("b.test"));
    const navB = await read(tabB);
    check("site: a.test → b.test, first script reads Tokyo", navB.first.tz === TOKYO.tz, navB.first.tz);
    check("site: a.test → b.test, position is Tokyo", near(navB.geo.lat, TOKYO.lat), JSON.stringify(navB.geo));
    steps.push({ step: "site", result: { a1, a2, a3, navA, navB } });
    // tabB goes to the background behind tabA. Firefox gives a hidden document no position from
    // the device (Geolocation::Update skips it until it is shown), so stock ESR's getCurrentPosition
    // times out there; before E17's 2026-12-31 change GeoSpoof's override answered it.
    await bidi.cmd("browsingContext.activate", { context: tabA });
    for (let w = 0; w < 3000 && (await bidi.evaluate(tabB, "String(document.hidden)")) !== "true"; w += 100) await sleep(100);
    const navBHidden = await bidi.evaluate(tabB, "String(document.hidden)");
    const hiddenGeo = JSON.parse(await bidi.evaluate(tabB, "window.geo().then(JSON.stringify)", { timeoutMs: 15000 }));
    surfaces["geo-hidden-tab"] = {
      measured: navBHidden !== "true" ? "other" : hiddenGeo.error?.startsWith("3 ") ? "spoofed" : typeof hiddenGeo.lat === "number" ? "known-gap" : "other",
      value: `document.hidden ${navBHidden}; getCurrentPosition ${JSON.stringify(hiddenGeo)}`,
    };
    // GeoSpoof turned off at the add-on level (privileged code; about:addons doesn't list the
    // built-in add-on, and a plain disable() is refused for it): the open tab gets its real values
    // back. It is brought to the front first, as the tab someone is looking at: in the background
    // stock ESR's getCurrentPosition times out too (geo-hidden-tab).
    await bidi.cmd("browsingContext.activate", { context: tabB });
    check("off: the measured tab is in front", (await bidi.evaluate(tabB, "String(document.hidden)")) === "false", "document.hidden is still true");
    const disabled = await bidi.evaluate(chrome, `(async () => {
      const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
      const a = await AddonManager.getAddonByID(${JSON.stringify(ADDON_ID)});
      await a.disable({ allowSystemAddons: true });
      return String(a.isActive);
    })()`);
    check("off: the built-in add-on is disabled", disabled === "false", `isActive ${disabled}`);
    const msOff = await waitForZone(tabB, ctx.realZone);
    const off = await read(tabB);
    const offValues = {
      zone: off.top.tz,
      iframe: off.iframe.tz,
      workers: [off.earlyWorker.tz, off.freshWorker.tz, off.sharedWorker.tz],
      languages: off.top.languages,
      acceptLanguage: off.acceptLanguage,
      geo: off.geo.error ?? [off.geo.lat, off.geo.lon],
    };
    // A tab that kept any part of its identity after GeoSpoof is off fails here; the position
    // goes to the matrix (it timed out until 2026-12-30, when the tab read was in the background).
    check("off: the open page goes back to the real zone", msOff !== null, msOff === null ? `still ${(await quick(tabB)).tz} after ${APPLY_TIMEOUT_MS} ms` : `${msOff} ms`);
    for (const [where, tz] of Object.entries({ page: off.top.tz, iframe: off.iframe.tz, "dedicated worker (started at load)": off.earlyWorker.tz, "dedicated worker (started now)": off.freshWorker.tz, "shared worker": off.sharedWorker.tz })) {
      check(`off: ${where} zone is real`, tz === ctx.realZone, `${tz}, want ${ctx.realZone}`);
    }
    check("off: navigator.languages is real", JSON.stringify(off.top.languages) === JSON.stringify(real.top.languages), `${JSON.stringify(off.top.languages)}, want ${JSON.stringify(real.top.languages)}`);
    check("off: Accept-Language is real", off.acceptLanguage === real.acceptLanguage, `${off.acceptLanguage}, want ${real.acceptLanguage}`);
    const offGeoReal = g => near(g.lat, REAL_POSITION.latitude) && near(g.lon, REAL_POSITION.longitude);
    // A second position request a few seconds later, to tell a slow hand-back from a lost one.
    await sleep(3000);
    const geoLater = JSON.parse(await bidi.evaluate(tabB, "window.geo().then(JSON.stringify)", { timeoutMs: 15000 }));
    // "spoofed" here means the position matched stock ESR's (the real one), as in stock-parity;
    // a position that is still the spoofed one fails the check below instead.
    const offGeoSpoofed = [off.geo, geoLater].some(g => near(g.lat, TOKYO.lat) || near(g.lat, AUCKLAND.lat));
    check("off: getCurrentPosition doesn't return a GeoSpoof position", !offGeoSpoofed, `${JSON.stringify(off.geo)}, 3 s later ${JSON.stringify(geoLater)}`);
    surfaces["addon-disabled-live-tab"] = {
      measured: offGeoReal(off.geo) && offGeoReal(geoLater) ? "spoofed" : [off.geo, geoLater].every(g => g.error) ? "known-gap" : "partial",
      value: `${msOff === null ? "zone didn't change" : `real zone after ${msOff} ms`}; ${JSON.stringify(offValues)}; position 3 s later ${geoLater.error ?? `${geoLater.lat},${geoLater.lon}`}`,
    };
    ctx.note(`engine at end: ${JSON.stringify(await addon.engineState())}`);
  } finally {
    await browser.stop();
  }
  return { cases, surfaces, steps };
}
