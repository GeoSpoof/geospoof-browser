// Copyright (c) 2026 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// stock-parity (blueprint section 8, AGENTS.md rule 3: stock ESR is the oracle):
// with GeoSpoof off, the probe page's whole output in GeoSpoof Browser equals stock Firefox ESR
// 153.9.0's, both launched by the suite with throwaway profiles and the same test prefs. The only
// fields left out are the time-dependent ones listed in IGNORED, each with its reason.
import { configure, launch, STOCK_ESR } from "../lib/session.mjs";
import fs from "node:fs";

/** Paths left out of the comparison, and why. Nothing here is a build identity: none was needed. */
const IGNORED = {
  "collect.geo.ageMs": "milliseconds since the position was taken; differs between any two runs",
  "collect.geo.waitMs": "milliseconds from the call to the answer; differs between any two runs",
  "collect.watch.at": "the time the watch fired",
  "collect.xsltDateTime": "the current time; its UTC offset is compared as collect.xsltOffset",
};

function flatten(value, prefix = "", out = {}) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  } else {
    out[prefix] = JSON.stringify(value);
  }
  return out;
}

async function probe(ctx, bidi) {
  const port = ctx.server.address().port;
  const tab = await bidi.newTab();
  await bidi.navigate(tab, `http://b.test:${port}/probe.html`);
  const collect = JSON.parse(await bidi.evaluate(tab, "window.collect()"));
  collect.xsltOffset = (collect.xsltDateTime || "").slice(-6);
    const parity = JSON.parse(await bidi.evaluate(tab, "window.parity()"));
  const webauthn = JSON.parse(await bidi.evaluate(tab, WEBAUTHN));
  return { fields: flatten({ collect, parity }), webauthn };
}
// What a page can learn about passkeys through macOS's platform authenticator, a surface of its own
// (webauthn-platform-authenticator) rather than part of the whole-output comparison: it depends on
// how the app is signed (Mozilla's builds carry Apple's restricted passkey entitlement; ours can't
// yet, docs/release.md), so a difference here would hide every other field's.
const WEBAUTHN = `(async () => {
  const caps = await (PublicKeyCredential.getClientCapabilities?.() ?? Promise.resolve(null)).catch(e => "error " + e.name);
  return JSON.stringify({
    isUserVerifyingPlatformAuthenticatorAvailable: await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(e => "error " + e.name),
    isConditionalMediationAvailable: await (PublicKeyCredential.isConditionalMediationAvailable?.() ?? Promise.resolve(null)).catch(e => "error " + e.name),
    passkeyPlatformAuthenticator: caps?.passkeyPlatformAuthenticator ?? null,
    userVerifyingPlatformAuthenticator: caps?.userVerifyingPlatformAuthenticator ?? null,
  });
})()`;

// safe-browsing-test-entries, measured in launches of their own: the remote agent's recommended
// prefs (remote/shared/RecommendedPreferences.sys.mjs) turn Safe Browsing off, as user values, in
// any browser it drives, so these launches clear those user values and each build falls back to
// its own Safe Browsing defaults. Google's list URLs are blanked in both, so neither fetches
// lists; the test entries are built in (LookupCache.cpp) and need none.
const SAFE_BROWSING_PREFS = {
  "browser.safebrowsing.provider.google.updateURL": "",
  "browser.safebrowsing.provider.google.gethashURL": "",
  "browser.safebrowsing.provider.google4.updateURL": "",
  "browser.safebrowsing.provider.google4.gethashURL": "",
  "browser.safebrowsing.provider.google5.updateURL": "",
  "browser.safebrowsing.provider.google5.gethashURL": "",
};
const RECOMMENDED_SAFE_BROWSING_OFF = [
  "browser.safebrowsing.blockedURIs.enabled",
  "browser.safebrowsing.downloads.enabled",
  "browser.safebrowsing.malware.enabled",
  "browser.safebrowsing.phishing.enabled",
];
async function probeSafeBrowsing(ctx, bidi) {
  // Safe Browsing starts in an idle task after the first window (BrowserGlue.sys.mjs).
  const chrome = await bidi.chromeContext();
  const ready = await bidi.evaluate(chrome, `(async () => {
    for (const name of ${JSON.stringify(RECOMMENDED_SAFE_BROWSING_OFF)}) Services.prefs.clearUserPref(name);
    const { SafeBrowsing } = ChromeUtils.importESModule("resource://gre/modules/SafeBrowsing.sys.mjs");
    for (let i = 0; i < 300 && !SafeBrowsing.initialized; i++) await new Promise(r => setTimeout(r, 100));
    return SafeBrowsing.initialized;
  })()`);
  const defaults = JSON.parse(await bidi.evaluate(chrome, `JSON.stringify(Object.fromEntries(${JSON.stringify(RECOMMENDED_SAFE_BROWSING_OFF)}.map(n => [n.replace("browser.safebrowsing.", ""), Services.prefs.getBoolPref(n)])))`));
  const port = ctx.server.address().port;
  const tab = await bidi.newTab();
  await bidi.navigate(tab, `http://b.test:${port}/probe.html`);
  const entries = JSON.parse(await bidi.evaluate(tab, "window.safeBrowsing()"));
  return { ready, entries, defaults };
}
// safe-browsing-google-lists, in launches of their own per build: the remote agent's Safe Browsing
// values are cleared as above, Google's list URLs are kept, and each build fetches Google's lists
// with its own key (stock ESR Mozilla's; GeoSpoof Browser GeoSpoof LLC's, when it was built with
// one). Then Google's own test pages open in new windows: malware, phishing and unwanted software
// should be blocked, the site's front page (the control) should load. These launches reach Google,
// so the update and lookup URLs carry a key: nothing here subscribes to network events or logs a
// URL, chrome console output to stdout is off, and the key never leaves the chrome scope (only
// whether the build has one does). docs/decisions.md, "safe-browsing-google-lists".
const GOOGLE_TEST_PAGES = {
  malware: "https://testsafebrowsing.appspot.com/s/malware.html",
  phishing: "https://testsafebrowsing.appspot.com/s/phishing.html",
  unwanted: "https://testsafebrowsing.appspot.com/s/unwanted.html",
  control: "https://testsafebrowsing.appspot.com/",
};
const GOOGLE_LISTS_PREFS = {
  "devtools.console.stdout.chrome": false,
  "browser.dom.window.dump.enabled": false,
  "browser.safebrowsing.debug": false,
};
const GOOGLE_UPDATE_TIMEOUT_S = 180;
async function probeGoogleLists(ctx, bidi) {
  const chrome = await bidi.chromeContext();
  const state = JSON.parse(await bidi.evaluate(chrome, `(async () => {
    for (const name of ${JSON.stringify(RECOMMENDED_SAFE_BROWSING_OFF)}) Services.prefs.clearUserPref(name);
    const key = ChromeUtils.importESModule("resource://gre/modules/AppConstants.sys.mjs").AppConstants.MOZ_GOOGLE_SAFEBROWSING_API_KEY;
    const hasKey = !!key && key.trim() !== "" && key !== "no-google-safebrowsing-api-key";
    const { SafeBrowsing } = ChromeUtils.importESModule("resource://gre/modules/SafeBrowsing.sys.mjs");
    for (let i = 0; i < 300 && !SafeBrowsing.initialized; i++) await new Promise(r => setTimeout(r, 100));
    const updated = () => ["google5", "google4"].find(p => Services.prefs.getCharPref("browser.safebrowsing.provider." + p + ".lastupdatetime", ""));
    const start = Date.now();
    // Without a key SafeBrowsing.sys.mjs clears every Google provider's URLs, so nothing can arrive.
    while (hasKey && !updated() && Date.now() - start < ${GOOGLE_UPDATE_TIMEOUT_S * 1000}) await new Promise(r => setTimeout(r, 1000));
    const prefs = Object.fromEntries(["malware", "phishing", "downloads", "downloads.remote"].map(n => [n, Services.prefs.getBoolPref("browser.safebrowsing." + n + ".enabled")]));
    return JSON.stringify({ hasKey, initialized: SafeBrowsing.initialized, updatedBy: updated() || null, waitedS: Math.round((Date.now() - start) / 1000), prefs });
  })()`, { timeoutMs: (GOOGLE_UPDATE_TIMEOUT_S + 60) * 1000 }));
  const pages = {};
  for (const [name, url] of Object.entries(GOOGLE_TEST_PAGES)) {
    // Opened by chrome in a new window, as a user's top-level load; read as the window's
    // documentURI: about:blocked?e=<kind>… when Safe Browsing blocked it, else the page.
    pages[name] = await bidi.evaluate(chrome, `(async () => {
      const opened = new Promise(res => {
        const obs = subject => { Services.obs.removeObserver(obs, "browser-delayed-startup-finished"); res(subject); };
        Services.obs.addObserver(obs, "browser-delayed-startup-finished");
      });
      openTrustedLinkIn(${JSON.stringify(url)}, "window");
      const win = await opened;
      const b = win.gBrowser.selectedBrowser;
      let doc = "";
      for (let i = 0; i < 300; i++) {
        doc = b.documentURI?.spec ?? "";
        if (doc && doc !== "about:blank" && !b.webProgress?.isLoadingDocument) break;
        await new Promise(r => setTimeout(r, 100));
      }
      win.close();
      if (doc.startsWith("about:blocked")) return "blocked (" + (new URLSearchParams(doc.slice(doc.indexOf("?") + 1)).get("e") || "?") + ")";
      if (doc === ${JSON.stringify(url)}) return "loaded";
      return doc ? "other document" : "nothing after 30 s";
    })()`, { timeoutMs: 60000 });
  }
  return { ...state, pages };
}
/** Whether a file contains the Safe Browsing key; only the answer leaves this function. */
function keyInFile(file) {
  const keyFile = process.env.GSB_SAFEBROWSING_KEYFILE ?? `${process.env.HOME}/.config/geospoof-browser/safebrowsing.key`;
  if (!keyFile || !fs.existsSync(keyFile)) return "no key file";
  const key = fs.readFileSync(keyFile, "utf8").trim();
  if (!key) return "no key file";
  if (!fs.existsSync(file)) return "not found";
  return fs.readFileSync(file, "utf8").includes(key) ? "found" : "not found";
}
export async function run(ctx) {
  const cases = [];
  const surfaces = {};
  const check = (name, ok, detail) => {
    cases.push({ name, ok: !!ok, detail });
    if (!ok) ctx.log(`case failed: ${name}: ${detail}`);
  };
  if (!fs.existsSync(STOCK_ESR)) {
    ctx.error("stock-parity", "setup", `no stock Firefox ESR at ${STOCK_ESR}`);
    return { cases, surfaces, setupFailed: true };
  }
    let stock, ours, webauthnStock, webauthnOurs;
  {
    const { browser, bidi } = await launch(ctx, { bin: STOCK_ESR, kind: "stock ESR" });
    try {
            ({ fields: stock, webauthn: webauthnStock } = await probe(ctx, bidi));
    } finally {
      await browser.stop();
    }
  }
  {
    const { browser, bidi } = await launch(ctx);
    try {
      const addon = await configure(ctx, "stock-parity", bidi, { enabled: false, locale: { mode: "off" } });
      if (!addon) return { cases, surfaces, setupFailed: true };
            ({ fields: ours, webauthn: webauthnOurs } = await probe(ctx, bidi));
    } finally {
      await browser.stop();
    }
  }
  let sbStock, sbOurs;
  for (const [bin, kind] of [[STOCK_ESR, "stock ESR"], [ctx.bin, "geospoof"]]) {
    const { browser, bidi } = await launch(ctx, { bin, kind, extraPrefs: SAFE_BROWSING_PREFS });
    try {
      const r = await probeSafeBrowsing(ctx, bidi);
      if (bin === STOCK_ESR) sbStock = r; else sbOurs = r;
    } finally {
      await browser.stop();
    }
  }
  const sbValue = r => `${Object.entries(r.entries).sort().map(([k, v]) => `${k} ${v}`).join(", ")}${r.ready ? "" : " (Safe Browsing not initialised after 30 s)"}`;
  ctx.log(`stock-parity: Safe Browsing prefs after clearing the remote agent's values: stock ${JSON.stringify(sbStock.defaults)} | ours ${JSON.stringify(sbOurs.defaults)}`);
  ctx.log(`stock-parity: safe-browsing-test-entries: stock ${sbValue(sbStock)} | ours ${sbValue(sbOurs)}`);
  check("Safe Browsing initialised in both builds before the test entries were read", sbStock.ready && sbOurs.ready, `stock ${sbStock.ready}, ours ${sbOurs.ready}`);
  check("A window from the same host with no Safe Browsing entry loads in both builds (the control)", sbStock.entries["window not-listed.html"] === "loaded" && sbOurs.entries["window not-listed.html"] === "loaded", `stock ${sbStock.entries["window not-listed.html"]}, ours ${sbOurs.entries["window not-listed.html"]}`);
  const sbEqual = JSON.stringify(Object.entries(sbStock.entries).sort()) === JSON.stringify(Object.entries(sbOurs.entries).sort());
  surfaces["safe-browsing-test-entries"] = {
    measured: sbEqual ? "spoofed" : "known-gap",
    value: sbEqual ? `equal to stock ESR: ${sbValue(sbOurs)}` : `stock ESR: ${sbValue(sbStock)}; GeoSpoof Browser: ${sbValue(sbOurs)}`,
  };
  let glStock, glOurs;
  for (const [bin, kind] of [[STOCK_ESR, "stock ESR"], [ctx.bin, "geospoof"]]) {
    const { browser, bidi } = await launch(ctx, { bin, kind, extraPrefs: GOOGLE_LISTS_PREFS });
    try {
      const r = await probeGoogleLists(ctx, bidi);
      if (bin === STOCK_ESR) glStock = r; else glOurs = r;
    } finally {
      await browser.stop();
    }
  }
  const glPages = r => Object.entries(r.pages).map(([k, v]) => `${k} ${v}`).join(", ");
  const glValue = r => `${glPages(r)}; lists ${r.updatedBy ? `updated by ${r.updatedBy} after ${r.waitedS} s` : r.hasKey ? `not updated in ${GOOGLE_UPDATE_TIMEOUT_S} s` : "never fetched"}`;
  ctx.log(`stock-parity: safe-browsing-google-lists: stock ${glValue(glStock)} ${JSON.stringify(glStock.prefs)} | ours ${glValue(glOurs)} ${JSON.stringify(glOurs.prefs)}, key ${glOurs.hasKey ? "yes" : "no"}`);
  const blocksAll = r => ["malware", "phishing", "unwanted"].every(k => r.pages[k].startsWith("blocked"));
  check("Stock ESR fetched Google's lists and blocks Google's three test pages (the oracle)", glStock.updatedBy && blocksAll(glStock), glValue(glStock));
  check("Google's test site's front page loads in both builds (the control)", glStock.pages.control === "loaded" && glOurs.pages.control === "loaded", `stock ${glStock.pages.control}, ours ${glOurs.pages.control}`);
  if (glOurs.hasKey) check(`GeoSpoof Browser, built with a key, fetched Google's lists within ${GOOGLE_UPDATE_TIMEOUT_S} s`, !!glOurs.updatedBy, glValue(glOurs));
  const logScan = [ctx.logFile, ctx.logFile.replace(/-browser\.log$/, ".log")].map(f => [f.split("/").pop(), keyInFile(f)]);
  check("The run's logs don't contain the Safe Browsing key", logScan.every(([, r]) => r !== "found"), logScan.map(([f, r]) => `${f} ${r}`).join(", "));
  const glEqual = glPages(glStock) === glPages(glOurs);
  surfaces["safe-browsing-google-lists"] = {
    measured: glEqual && blocksAll(glStock) ? "spoofed" : "known-gap",
    value: glEqual ? `equal to stock ESR: ${glValue(glOurs)}` : `stock ESR: ${glValue(glStock)}; GeoSpoof Browser${glOurs.hasKey ? "" : " (built without a Safe Browsing key)"}: ${glValue(glOurs)}`,
  };
  const keys = [...new Set([...Object.keys(stock), ...Object.keys(ours)])].filter(k => !(k in IGNORED)).sort();
  const diffs = keys.filter(k => stock[k] !== ours[k]);
  for (const k of diffs) {
    ctx.log(`stock-parity: ${k}: stock ${stock[k]?.slice(0, 300)} | ours ${ours[k]?.slice(0, 300)}`);
  }
  const describe = k => {
    const a = JSON.parse(stock[k] ?? "null");
    const b = JSON.parse(ours[k] ?? "null");
    if (Array.isArray(a) && Array.isArray(b)) {
      const extra = b.filter(x => !a.includes(x));
      const missing = a.filter(x => !b.includes(x));
      return `${k}: GeoSpoof Browser has ${extra.length ? extra.slice(0, 8).join(", ") : "nothing"} extra, lacks ${missing.length ? missing.slice(0, 8).join(", ") : "nothing"}`;
    }
    return `${k}: stock ${String(stock[k]).slice(0, 120)}, GeoSpoof Browser ${String(ours[k]).slice(0, 120)}`;
  };
  // Product patch B9 packages Mozilla's page-visible strings at resource://gre/res/page-l10n/: a
  // page loading one must fail exactly as it does in stock ESR, which has no such file.
  const pageStringKeys = keys.filter(k => k.startsWith("parity.pageStrings.page-l10n/"));
  check("A page can't load the packaged page strings: fetch(), an image and a stylesheet fail as in stock ESR", pageStringKeys.length === 3 && pageStringKeys.every(k => stock[k] === ours[k] && !/loaded|status/.test(ours[k])),
    pageStringKeys.map(k => `${k.split(".").pop()}: stock ${stock[k]}, ours ${ours[k]}`).join("; ") || "not read");
  // The look's stylesheet: a page loading it must fail exactly as in stock ESR, which has no
  // chrome://geospoof-look/ package at all.
  const lookKeys = keys.filter(k => k.startsWith("parity.pageStrings.chrome/geospoof-look/"));
  check("A page can't load the look's stylesheet (chrome://geospoof-look/): fetch(), an image and a stylesheet fail as in stock ESR", lookKeys.length === 3 && lookKeys.every(k => stock[k] === ours[k] && !/loaded|status/.test(ours[k])),
    lookKeys.map(k => `${k.split(".").pop()}: stock ${stock[k]}, ours ${ours[k]}`).join("; ") || "not read");
  // The new tab's pin and stylesheet (GeoSpoofUI.sys.mjs) and the welcome page's file: the same,
  // for chrome://geospoof-ui/, which stock ESR doesn't have either. Three files, three loads each.
  const uiKeys = keys.filter(k => k.startsWith("parity.pageStrings.chrome/geospoof-ui/"));
  check("A page can't load the new tab's or the welcome page's files (chrome://geospoof-ui/): fetch(), an image and a stylesheet fail as in stock ESR", uiKeys.length === 9 && uiKeys.every(k => stock[k] === ours[k] && !/loaded|status/.test(ours[k])),
    uiKeys.map(k => `${k.replace("parity.pageStrings.chrome/geospoof-ui/content/", "")}: stock ${stock[k]}, ours ${ours[k]}`).join("; ") || "not read");
  // The welcome page, about:geospoof-welcome (AboutGeoSpoofWelcome.sys.mjs): a page can't load
  // it, exactly as in stock ESR, which has no such page.
  const welcomeKeys = keys.filter(k => k.startsWith("parity.pageStrings.about:geospoof-welcome."));
  check("A page can't load the welcome page (about:geospoof-welcome): fetch(), an image and a stylesheet fail as in stock ESR", welcomeKeys.length === 3 && welcomeKeys.every(k => stock[k] === ours[k] && !/loaded|status/.test(ours[k])),
    welcomeKeys.map(k => `${k.split(".").pop()}: stock ${stock[k]}, ours ${ours[k]}`).join("; ") || "not read");
  check("GeoSpoof off: probe output equals stock ESR 153.9.0", diffs.length === 0, diffs.length ? `${diffs.length} of ${keys.length} fields differ: ${diffs.slice(0, 6).map(describe).join("; ")}` : `${keys.length} fields equal`);
    const webauthnEqual = JSON.stringify(webauthnStock) === JSON.stringify(webauthnOurs);
  surfaces["webauthn-platform-authenticator"] = {
    measured: webauthnEqual ? "spoofed" : "known-gap",
    value: `${webauthnEqual ? "equal to stock ESR" : "differs from stock ESR"}: stock ${JSON.stringify(webauthnStock)}, GeoSpoof Browser ${JSON.stringify(webauthnOurs)}`,
  };
  surfaces["stock-parity"] = {
    measured: diffs.length === 0 ? "spoofed" : "known-gap",
    value: diffs.length === 0 ? `${keys.length} fields equal stock ESR (left out: ${Object.keys(IGNORED).join(", ")})` : `${diffs.length} of ${keys.length} fields differ: ${diffs.map(describe).join("; ")}`,
  };
  return { cases, surfaces, diffs: diffs.map(describe) };
}
