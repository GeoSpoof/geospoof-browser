// Copyright (c) 2026 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// The leak suite's test server: one port answering for a.test, b.test and c.test (the browser
// maps them to this machine with network.dns.localDomains). Ported from the probe server of
// the prototype (not published): a probe page whose first script
// records what it sees, a cross-origin iframe, dedicated, shared and service workers, /echo for
// request headers, document.lastModified, XSLT date:date-time(), validationMessage and
// geolocation (a getCurrentPosition per read, and a watchPosition started at load).
// /real-geo stands in for the network location provider, so the "real" position is this
// server's, never this Mac's.
import { createHash } from "node:crypto";
import http from "node:http";
import zlib from "node:zlib";

/** The position the browser reports when nothing overrides it (New York). */
export const REAL_POSITION = { latitude: 40.7128, longitude: -74.006 };
export const LAST_MODIFIED = "Wed, 01 Jul 2026 12:00:00 GMT";

/** A 200 × 200 grey PNG: an image document of it in a 100 px frame is scaled, so its title says so. */
const BIG_PNG = (() => {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(body), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(200, 0);
  header.writeUInt32BE(200, 4);
  header.set([8, 0, 0, 0, 0], 8); // 8-bit greyscale
  const rows = Buffer.alloc(200 * 201, 0x80);
  for (let y = 0; y < 200; y++) rows[y * 201] = 0; // filter byte: none
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", zlib.deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
})();
const probeJs = `
function probe(scope) {
  return {
    scope,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    dateString: new Date(Date.UTC(2026, 6, 1, 12)).toString(),
    intlLocale: Intl.DateTimeFormat().resolvedOptions().locale,
    language: self.navigator.language,
    languages: [...self.navigator.languages],
  };
}
async function echo(tag) {
  try {
    const res = await fetch("/echo?" + tag + "=" + Math.random(), { cache: "no-store" });
    return (await res.json())["accept-language"];
  } catch (e) {
    return "error: " + e;
  }
}
`;

// A worker's requests other than fetch(): XMLHttpRequest, importScripts, EventSource and
// WebSocket, each answered with the Accept-Language it arrived with, and the first three again
// through a redirect hop (/redirect answers 302 to ?to=). Then a cross-origin fetch() and
// XMLHttpRequest with a non-safelisted header, which start a CORS preflight: /preflight answers
// with the Accept-Language its OPTIONS request carried.
const otherRequestsJs = `
async function otherRequests() {
  const tag = Math.random();
  const out = {};
  const hop = path => "/redirect?to=" + encodeURIComponent(path);
  const xhr = path => {
    try {
      const x = new XMLHttpRequest();
      x.open("GET", path, false);
      x.send();
      return JSON.parse(x.responseText)["accept-language"];
    } catch (e) { return "error: " + e; }
  };
  const script = path => {
    try {
      self.__al = undefined;
      importScripts(path);
      return self.__al;
    } catch (e) { return "error: " + e; }
  };
  const events = path => new Promise(res => {
    try {
      const es = new EventSource(path);
      es.onmessage = ev => { es.close(); res(JSON.parse(ev.data)); };
      es.onerror = () => { es.close(); res("error: EventSource"); };
    } catch (e) { res("error: " + e); }
    setTimeout(() => res("error: timeout"), 4000);
  });
  out.xhr = xhr("/echo?wx=" + tag);
  out.xhrRedirect = xhr(hop("/echo?wxr=" + tag));
  out.importScripts = script("/al.js?r=" + tag);
  out.importScriptsRedirect = script(hop("/al.js?rr=" + tag));
  out.eventSource = await events("/sse?r=" + tag);
  out.eventSourceRedirect = await events(hop("/sse?rr=" + tag));
  const other = "http://" + (location.hostname === "c.test" ? "a.test" : "c.test") + ":" + location.port;
  const preflight = which => other + "/preflight?" + which + "=" + tag;
  try {
    const r = await fetch(preflight("f"), { headers: { "x-gsb": "1" }, cache: "no-store" });
    out.fetchPreflight = (await r.json()).preflight;
  } catch (e) { out.fetchPreflight = "error: " + e; }
  try {
    const x = new XMLHttpRequest();
    x.open("GET", preflight("x"), false);
    x.setRequestHeader("x-gsb", "1");
    x.send();
    out.xhrPreflight = JSON.parse(x.responseText).preflight;
  } catch (e) { out.xhrPreflight = "error: " + e; }
  out.webSocket = await new Promise(res => {
    try {
      const ws = new WebSocket("ws://" + location.host + "/ws?r=" + tag);
      ws.onmessage = ev => { ws.close(); res(JSON.parse(ev.data)); };
      ws.onerror = () => res("error: WebSocket");
    } catch (e) { res("error: " + e); }
    setTimeout(() => res("error: timeout"), 4000);
  });
  return out;
}
`;
const workerJs = `${probeJs}${otherRequestsJs}
self.onmessage = async e => {
  if (e.data === "other-requests") {
    postMessage(await otherRequests());
    return;
  }
  const r = probe(e.data || "worker");
  r.acceptLanguage = await echo("w");
  postMessage(r);
};`;

const sharedJs = `${probeJs}${otherRequestsJs}
onconnect = e => {
  const port = e.ports[0];
  port.onmessage = async e => {
    if (e.data === "other-requests") {
      port.postMessage(await otherRequests());
      return;
    }
    const r = probe("shared-worker");
    r.acceptLanguage = await echo("s");
    port.postMessage(r);
  };
};`;

const swJs = `${probeJs}
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("message", async e => {
  const r = probe("service-worker");
  r.acceptLanguage = await echo("sw");
  e.source.postMessage(r);
});`;

const pageJs = `${probeJs}
window.early = probe("first-script");
window.earlyWorker = new Worker("/worker.js");
window.sharedWorker = new SharedWorker("/shared.js", "gsb-leaks");
window.sharedWorker.port.start();
window.swReady = navigator.serviceWorker
  ? navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready)
  : Promise.reject(new Error("no service workers"));
window.swReady.catch(() => {});
window.watchLast = null;
try {
  navigator.geolocation.watchPosition(
    p => (window.watchLast = { lat: p.coords.latitude, lon: p.coords.longitude, at: Date.now() }),
    e => (window.watchLast = { error: e.code + " " + e.message })
  );
} catch (e) {
  window.watchLast = { error: String(e) };
}
function ask(w, msg) {
  return new Promise(res => {
    w.onmessage = e => res(e.data);
    w.postMessage(msg);
    setTimeout(() => res({ error: "timeout" }), 5000);
  });
}
window.xslt = () => {
  const xsl = new DOMParser().parseFromString('<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:date="http://exslt.org/dates-and-times" extension-element-prefixes="date"><xsl:output method="text"/><xsl:template match="/"><xsl:value-of select="date:date-time()"/></xsl:template></xsl:stylesheet>', "application/xml");
  const p = new XSLTProcessor();
  p.importStylesheet(xsl);
  const out = p.transformToFragment(new DOMParser().parseFromString("<x/>", "application/xml"), document);
  return out ? out.textContent : null;
};
// A worker's own script request where no document gives it a BrowsingContext: a new shared
// worker's, a nested worker's and a new service worker's script, each answering with the
// Accept-Language it was fetched with (/al-script.js).
window.workerScripts = async () => {
  const r = Math.random();
  const out = {};
  const wait = (p, ms = 8000) => Promise.race([p, new Promise(res => setTimeout(() => res("error: timeout"), ms))]);
  out.shared = await wait(new Promise(res => {
    const w = new SharedWorker("/al-script.js?kind=shared&r=" + r, "al-" + r);
    w.port.onmessage = e => res(e.data);
  }));
  out.nested = await wait(new Promise(res => {
    const w = new Worker("/nest.js?r=" + r);
    w.onmessage = e => res(e.data);
  }));
  try {
    const reg = await navigator.serviceWorker.register("/al-script.js?kind=sw&r=" + r, { scope: "/al-scope-" + r + "/" });
    const sw = reg.installing || reg.waiting || reg.active;
    const before = navigator.serviceWorker.onmessage;
    out.serviceWorker = await wait(new Promise(res => {
      navigator.serviceWorker.onmessage = e => res(e.data);
      sw.postMessage(1);
    }));
    navigator.serviceWorker.onmessage = before;
    await reg.unregister();
  } catch (e) {
    out.serviceWorker = "error: " + e;
  }
  return out;
};
// A service worker's update check: register /sw-update.js, which imports a script through a
// redirect (/sw-update-hop), wait until it is active, then call registration.update(). Its main
// script changes on every fetch, so the check fetches the imported script again; returns the
// Accept-Language of that request and of its redirect hop, as the server logged them.
window.swUpdateImport = async () => {
  const key = String(Math.random()).slice(2);
  const log = async () => (await fetch("/sw-update-log?key=" + key, { cache: "no-store" })).json();
  const wait = (p, ms = 15000) => Promise.race([p, new Promise((res, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
  try {
    const reg = await navigator.serviceWorker.register("/sw-update.js?key=" + key, { scope: "/sw-update-" + key + "/" });
    const w = reg.installing || reg.waiting || reg.active;
    await wait(new Promise(res => {
      if (w.state === "activated") res();
      w.addEventListener("statechange", () => w.state === "activated" && res());
    }));
    await log();
    await wait(reg.update());
    const hops = await log();
    await reg.unregister();
    const of = mode => hops.find(h => h.mode === mode)?.al ?? "error: no " + mode + " request";
    return { updateRequest: of("hop"), redirectHop: of("import") };
  } catch (e) {
    return { error: String(e) };
  }
};
window.geo = () => new Promise(res => {
  const t0 = performance.now();
  navigator.geolocation.getCurrentPosition(
    p => res({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy, ageMs: Date.now() - p.timestamp, waitMs: Math.round(performance.now() - t0) }),
    e => res({ error: e.code + " " + e.message }),
    { maximumAge: 0, timeout: 8000 }
  );
});
// native-surfaces: what a page can see of how the overridden APIs are implemented.
window.native = () => {
  const getter = (proto, name) => Object.getOwnPropertyDescriptor(proto, name)?.get;
  const fns = {
    "Intl.DateTimeFormat": Intl.DateTimeFormat,
    "Intl.DateTimeFormat.prototype.resolvedOptions": Intl.DateTimeFormat.prototype.resolvedOptions,
    "Intl.DateTimeFormat.prototype.format": getter(Intl.DateTimeFormat.prototype, "format"),
    "Date": Date,
    "Date.prototype.getTimezoneOffset": Date.prototype.getTimezoneOffset,
    "Date.prototype.toString": Date.prototype.toString,
    "Date.prototype.toLocaleString": Date.prototype.toLocaleString,
    "Navigator.prototype.language": getter(Navigator.prototype, "language"),
    "Navigator.prototype.languages": getter(Navigator.prototype, "languages"),
    "Geolocation.prototype.getCurrentPosition": Geolocation.prototype.getCurrentPosition,
    "Geolocation.prototype.watchPosition": Geolocation.prototype.watchPosition,
    "Permissions.prototype.query": Permissions.prototype.query,
    "Document.prototype.lastModified": getter(Document.prototype, "lastModified"),
    "Function.prototype.toString": Function.prototype.toString,
  };
  const toString = {};
  for (const [name, f] of Object.entries(fns)) {
    try { toString[name] = Function.prototype.toString.call(f); } catch (e) { toString[name] = "error: " + e; }
  }
  // Recursion depth at which calling an overridden API throws: a JS wrapper adds frames.
  const depthOf = call => { let d = 0; const f = () => { d++; call(); f(); }; try { f(); } catch {} return d; };
  const stackDepth = {
    plain: depthOf(() => {}),
    getTimezoneOffset: depthOf(() => new Date(0).getTimezoneOffset()),
    resolvedOptions: depthOf(() => Intl.DateTimeFormat().resolvedOptions()),
  };
  // Call cost, in ns per call, of the overridden APIs.
  const timeOf = (call, n) => { const t0 = performance.now(); for (let i = 0; i < n; i++) call(); return Math.round(((performance.now() - t0) * 1e6) / n); };
  const d = new Date(0);
  // Enough calls that each loop runs for tens of milliseconds: page timers are coarse.
  const callNs = {
    getTimezoneOffset: timeOf(() => d.getTimezoneOffset(), 5000000),
    dateToString: timeOf(() => d.toString(), 200000),
    resolvedOptions: timeOf(() => Intl.DateTimeFormat().resolvedOptions().timeZone, 5000),
    language: timeOf(() => navigator.language, 5000000),
  };
  const errorStack = (() => { try { null.x; } catch (e) { return e.stack; } })();
  const extensionUrls = [
    ...performance.getEntriesByType("resource").map(e => e.name),
    ...[...document.scripts].map(s => s.src),
    errorStack,
  ].filter(u => /moz-extension:|chrome-extension:|resource:|chrome:/.test(u || ""));
  return JSON.stringify({ toString, stackDepth, callNs, extensionUrls });
};
// recursion-depth: how deep the page's script can recurse, each count read in its own timer
// task as a page's script would run: CreepJS's getMaxCallStackSize (src/status/index.ts),
// TorZillaPrint's get_isRecursion (js/globals.js, its second run), recursion through
// Intl.DateTimeFormat().resolvedOptions(), and both of the first two in a dedicated worker. Plain
// recursion and getTimezoneOffset are read too; they move by thousands between launches.
window.recursion = () => new Promise(done => {
  const out = {};
  const depthOf = call => { let d = 0; const f = () => { d++; call(); f(); }; try { f(); } catch {} return d; };
  const creep = () => { const fn = () => { try { return 1 + fn(); } catch (e) { return 1; } }; [...Array(10)].forEach(() => fn()); return fn(); };
  const tzp = () => { let level = 0; function recurse() { level++; recurse(); } try { recurse(); } catch (e) {} level = 0; try { recurse(); } catch (e) {} return level; };
  const steps = [
    ["plain", () => depthOf(() => {})],
    ["getTimezoneOffset", () => depthOf(() => new Date(0).getTimezoneOffset())],
    ["resolvedOptions", () => depthOf(() => Intl.DateTimeFormat().resolvedOptions())],
    ["creep", creep],
    ["tzp", tzp],
  ];
  const worker = () => {
    const src = "let level=0;function recurse(){level++;recurse()}try{recurse()}catch(e){}level=0;try{recurse()}catch(e){}" +
      "const fn=()=>{try{return 1+fn()}catch(e){return 1}};[...Array(10)].forEach(()=>fn());postMessage([fn(),level])";
    const w = new Worker(URL.createObjectURL(new Blob([src])));
    w.onmessage = e => { [out.workerCreep, out.workerTzp] = e.data; w.terminate(); done(JSON.stringify(out)); };
    w.onerror = e => { out.workerError = String(e.message); done(JSON.stringify(out)); };
  };
  const next = i => (i === steps.length ? worker() : setTimeout(() => { out[steps[i][0]] = steps[i][1](); next(i + 1); }, 50));
  next(0);
});
// stock-parity: a broad page-visible fingerprint, compared field by field with stock ESR.
window.parity = async () => {
  const props = o => Object.getOwnPropertyNames(o).sort();
  const nav = {};
  for (const k of ["userAgent", "appVersion", "platform", "oscpu", "vendor", "vendorSub", "product", "productSub", "buildID", "appName", "appCodeName", "hardwareConcurrency", "maxTouchPoints", "cookieEnabled", "doNotTrack", "pdfViewerEnabled", "webdriver", "globalPrivacyControl"]) {
    try { nav[k] = navigator[k]; } catch (e) { nav[k] = "error: " + e; }
  }
  nav.plugins = [...navigator.plugins].map(p => p.name);
  nav.mimeTypes = [...navigator.mimeTypes].map(m => m.type);
  let permissions = {};
  for (const name of ["geolocation", "notifications", "persistent-storage"]) {
    try { permissions[name] = (await navigator.permissions.query({ name })).state; } catch (e) { permissions[name] = "error: " + e.name; }
  }
  const css = {};
  for (const q of ["(prefers-color-scheme: dark)", "(prefers-reduced-motion: reduce)", "(forced-colors: active)", "(pointer: fine)", "(hover: hover)"]) css[q] = matchMedia(q).matches;
  // chrome://branding/content/ is contentaccessible, so a page can load every image official
  // Firefox's branding jar.mn lists and read its intrinsic size (gap rank 7). null: didn't load.
  const branding = {};
  const brandingImages = ["about.png", "about-logo.png", "about-logo@2x.png", "about-logo-private.png", "about-logo-private@2x.png", "about-logo.svg", "about-wordmark.svg", "firefox-wordmark.svg", "document_pdf.svg", "icon16.png", "icon32.png", "icon48.png", "icon64.png", "icon128.png", "document.ico"];
  await Promise.all(brandingImages.map(name => new Promise(res => {
    const img = new Image();
    const done = v => { branding[name] = v; res(); };
    img.onload = () => done(img.naturalWidth + "x" + img.naturalHeight);
    img.onerror = () => done(null);
    setTimeout(() => done("timeout"), 5000);
    img.src = "chrome://branding/content/" + name;
  })));
  // The page-visible strings GeoSpoof Browser packages from Mozilla's langpacks (product patch
  // B9) must not be loadable by a page: fetch(), an image and a stylesheet of one behave as in
  // stock ESR, which has no such file. The app's own copy under res/locale/ is the control.
  const pageStrings = {};
  // The look's stylesheet (GeoSpoofLook.sys.mjs) and the new tab's pin and stylesheet
  // (GeoSpoofUI.sys.mjs) are in chrome packages registered without contentaccessible; stock ESR
  // has no such packages. Both must refuse a page the same way. So must the welcome page,
  // about:geospoof-welcome (AboutGeoSpoofWelcome.sys.mjs), which stock ESR doesn't have, and its
  // file in chrome://geospoof-ui/.
  for (const url of ["resource://gre/res/page-l10n/ja-JP-mac/dom/dom.properties", "resource://gre/res/locale/dom/dom.properties", "chrome://geospoof-look/content/geospoof-look.css", "chrome://geospoof-ui/content/geospoof-glyph.svg", "chrome://geospoof-ui/content/newtab.css", "chrome://geospoof-ui/content/welcome.html", "about:geospoof-welcome"]) {
    const r = {};
    try { r.fetch = "status " + (await fetch(url)).status; } catch (e) { r.fetch = "error: " + e.name + ": " + e.message; }
    const load = make => new Promise(res => {
      const e = make();
      e.onload = () => { e.remove(); res("loaded"); };
      e.onerror = () => { e.remove(); res("error"); };
      setTimeout(() => res("timeout"), 5000);
      document.head.append(e);
    });
    r.img = await load(() => Object.assign(new Image(), { src: url }));
    r.link = await load(() => Object.assign(document.createElement("link"), { rel: "stylesheet", href: url }));
    pageStrings[url.replace("resource://gre/res/", "").replace("chrome://", "chrome/")] = r;
  }
  return JSON.stringify({
    pageStrings,
    branding,
    windowProps: props(window),
    navigatorProtoProps: props(Navigator.prototype),
    documentProtoProps: props(Document.prototype),
    navigator: nav,
    permissions,
    css,
    screen: { width: screen.width, height: screen.height, colorDepth: screen.colorDepth, pixelDepth: screen.pixelDepth, devicePixelRatio },
    intl: { locale: Intl.DateTimeFormat().resolvedOptions().locale, numbering: Intl.NumberFormat().resolvedOptions().numberingSystem, calendar: Intl.DateTimeFormat().resolvedOptions().calendar, supported: Intl.supportedValuesOf ? Intl.supportedValuesOf("timeZone").length : null },
    mathFingerprint: [Math.tan(-1e300), Math.sinh(1), Math.expm1(1), Math.cbrt(100), Math.atan2(0.5, 0.5)].map(String),
    features: { serviceWorker: "serviceWorker" in navigator, sharedWorker: typeof SharedWorker, geolocation: "geolocation" in navigator, temporal: typeof globalThis.Temporal, webgpu: "gpu" in navigator, xslt: typeof XSLTProcessor },
  });
};
// safe-browsing-test-entries: Safe Browsing's built-in test entries (LookupCache.cpp:
// itisatrap.org's malware and phishing pages). Whether a script from each loads or is blocked,
// whether each loads in an iframe, and whether each loads in a new window, a top-level load
// (the loaded page posts a message to its parent or opener; Firefox's blocked-page error page
// doesn't). ESR 153 classifies only top-level loads for Safe Browsing
// (browser.safebrowsing.only_top_level), so the script and iframe show none of it.
// itisatrap.org resolves to this server (network.dns.localDomains), so nothing leaves the
// machine.
window.safeBrowsing = async () => {
  const safeBrowsing = {};
  const sbBase = "http://itisatrap.org:" + location.port + "/firefox/";
  await Promise.all(["its-an-attack.html", "its-a-trap.html"].flatMap(name => [
    new Promise(res => {
      const s = document.createElement("script");
      const key = "script " + name;
      const done = v => { if (!(key in safeBrowsing)) safeBrowsing[key] = v; s.remove(); res(); };
      s.onload = () => done("load");
      s.onerror = () => done("error");
      setTimeout(() => done("timeout"), 5000);
      s.src = sbBase + name;
      document.head.appendChild(s);
    }),
    new Promise(res => {
      const f = document.createElement("iframe");
      const key = "iframe " + name;
      const tag = String(Math.random());
      const done = v => { if (!(key in safeBrowsing)) safeBrowsing[key] = v; window.removeEventListener("message", onMessage); f.remove(); res(); };
      const onMessage = e => { if (e.data === "safe-browsing-test-entry " + tag) done("loaded"); };
      window.addEventListener("message", onMessage);
      setTimeout(() => done("no message in 5 s"), 5000);
      f.src = sbBase + name + "?frame=" + tag;
      document.body.appendChild(f);
    }),
  ]));
  // One window at a time, so each message is the window's own. not-listed.html is the control:
  // the same host and path but no entry, so it shows a window's message gets through.
  for (const name of ["not-listed.html", "its-an-attack.html", "its-a-trap.html"]) {
    const key = "window " + name;
    const tag = String(Math.random());
    await new Promise(res => {
      let w = null;
      const done = v => { if (!(key in safeBrowsing)) safeBrowsing[key] = v; window.removeEventListener("message", onMessage); try { w?.close(); } catch {} res(); };
      const onMessage = e => { if (e.data === "safe-browsing-test-entry " + tag) done("loaded"); };
      window.addEventListener("message", onMessage);
      setTimeout(() => done("no message in 8 s"), 8000);
      w = window.open(sbBase + name + "?frame=" + tag, "_blank");
      if (!w) done("window.open returned null");
    });
  }
  return JSON.stringify(safeBrowsing);
};
// language-parity: the language a page and a new dedicated worker report, and the
// Accept-Language of a fetch() from each.
window.languages = async () => {
  const page = probe("top");
  page.acceptLanguage = await echo("lp");
  const w = new Worker("/worker.js");
  const worker = await new Promise(res => {
    w.onmessage = e => res(e.data);
    w.postMessage("language-parity-worker");
    setTimeout(() => res({ error: "timeout" }), 5000);
  });
  w.terminate();
  return JSON.stringify({ page, worker, cjkFont: cjkWidths(), xsltSort: xsltSort() });
};
// language-parity (docs/gap-audit.md rank 5): speechSynthesis.getVoices() once the voices have
// loaded (voiceschanged, up to 5 s), as [name, lang, default] in the order the page gets them.
window.voices = async () => {
  if (!window.speechSynthesis) return JSON.stringify({ error: "no speechSynthesis" });
  let list = speechSynthesis.getVoices();
  if (!list.length) {
    await new Promise(res => {
      speechSynthesis.addEventListener("voiceschanged", res, { once: true });
      setTimeout(res, 5000);
    });
    list = speechSynthesis.getVoices();
  }
  return JSON.stringify(list.map(v => [v.name, v.lang, v.default]));
};
// language-parity: unlabelled Japanese text's width (its CJK fallback font) in sans-serif,
// system-ui and a canvas's default font (docs/gap-audit.md rank 9), and the order an xsl:sort without
// lang gives a list whose English and Japanese collations differ (rank 10).
const CJK_TEXT = "あいうえお漢字テスト日本語";
function cjkWidths() {
  const width = family => {
    const e = document.createElement("span");
    e.style.font = "16px " + family;
    e.textContent = CJK_TEXT;
    document.body.append(e);
    const w = e.getBoundingClientRect().width;
    e.remove();
    return w;
  };
  return { sansSerif: width("sans-serif"), systemUi: width("system-ui"), canvas: document.createElement("canvas").getContext("2d").measureText(CJK_TEXT).width };
}
const SORT_ITEMS = ["я", "あ", "α", "z", "a", "漢"];
function xsltSort() {
  const parse = s => new DOMParser().parseFromString(s, "application/xml");
  const xml = parse("<r>" + SORT_ITEMS.map(i => "<i>" + i + "</i>").join("") + "</r>");
  const xsl = parse('<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"><xsl:output method="text"/>' +
    '<xsl:template match="/"><xsl:for-each select="r/i"><xsl:sort select="."/><xsl:value-of select="."/><xsl:text>,</xsl:text></xsl:for-each></xsl:template></xsl:stylesheet>');
  const p = new XSLTProcessor();
  p.importStylesheet(xsl);
  return p.transformToFragment(xml, document).textContent;
}
// language-parity (docs/gap-audit.md rank 1): strings the browser writes into pages, and what they do
// to layout. Mozilla's .properties files: eight validationMessages, the widths of the submit,
// reset and file inputs and a closed <details> (their labels), an image document's title and an
// invalid image's alt text in same-origin frames (TorZillaPrint's "media" messages), a DOMParser
// parse error, and the deprecation reports a ReportingObserver gets (TorZillaPrint's
// "reporting" messages). The date and time widgets' widths (their field layout follows the web
// exposed locale). Fluent: the error document an XML file with an unusable stylesheet gets
// (TorZillaPrint's XSLT message) and the height of an unstyled XML document's pretty-print view
// in a 20 px frame (TorZillaPrint's XML pretty-print). The page's own URL is cut out of each.
window.browserStrings = async () => {
  const cut = s => typeof s === "string" ? s.split(location.href).join("<page>").split(location.origin).join("<origin>") : s;
  const frame = () => new Promise(res => requestAnimationFrame(() => setTimeout(res, 0)));
  const box = document.createElement("div");
  box.innerHTML = '<input type="text" required><input type="checkbox" required><select required><option value=""></option></select>' +
    '<input type="email" value="a"><input type="url" value="a"><input type="text" pattern="[0-9]" value="a">' +
    '<input type="number" min="5" value="1"><input type="number" min="0" step="3" value="1">' +
    '<span><input type="submit"></span><span><input type="reset"></span><span><input type="file"></span>' +
    '<span><details style="display: inline-block"></details></span><span><input type="time"></span><span><input type="datetime-local"></span>';
  document.body.append(box);
  await frame();
  await frame();
  const validation = [...box.querySelectorAll("input:not([type=submit]):not([type=reset]):not([type=file]):not([type=time]):not([type=datetime-local]), select")].map(e => e.validationMessage);
  const width = sel => box.querySelector(sel).offsetWidth;
  const widths = { submit: width("[type=submit]"), reset: width("[type=reset]"), file: width("[type=file]"), details: width("details") };
  const widgets = { time: width("[type=time]"), datetimeLocal: width("[type=datetime-local]") };
  box.remove();
  const framed = (src, read, w = 100, h = 30) => new Promise(res => {
    const f = document.createElement("iframe");
    f.width = w; f.height = h;
    const done = v => { f.remove(); res(v); };
    f.onload = () => setTimeout(() => { try { done(cut(read(f.contentDocument))); } catch (e) { done("error: " + e); } }, 300);
    setTimeout(() => done("timeout"), 8000);
    f.src = src;
    document.body.append(f);
  });
  const imageTitle = await framed("/big.png", d => d.title);
  const invalidImageAlt = await framed("/bad.png", d => d.querySelector("img").alt);
  const xmlParseError = cut(new DOMParser().parseFromString("<a>", "application/xml").documentElement.textContent);
  const reporting = await new Promise(res => {
    try {
      new MouseEvent("click").initMouseEvent("click", true, true, window, 0, 0, 0, 0, 0, false, false, false, false, 0, null);
      document.createElementNS("http://www.w3.org/2000/svg", "svg").deselectAll();
      const seen = new Set();
      const o = new ReportingObserver(reports => reports.forEach(r => seen.add(cut(r.body.message))), { types: ["deprecation"], buffered: true });
      o.observe();
      setTimeout(() => { o.disconnect(); res([...seen].sort()); }, 1000);
    } catch (e) { res("error: " + e); }
  });
  const xsltError = await framed("/xslterror.xml", d => d.children[0].textContent, 40);
  const prettyPrintHeight = await framed("/unstyled.xml", d => d.firstChild.getBoundingClientRect().height, 20);
  return JSON.stringify({ validation, widths, imageTitle, invalidImageAlt, xmlParseError, reporting, widgets, xsltError, prettyPrintHeight });
};
window.quick = () => JSON.stringify({ tz: Intl.DateTimeFormat().resolvedOptions().timeZone, language: navigator.language });
window.collect = async () => {
  const out = { top: probe("top") };
  out.first = window.early;
  out.lastModified = document.lastModified;
  out.xsltDateTime = window.xslt();
  out.validationMessage = (() => { const i = document.createElement("input"); i.required = true; return i.validationMessage; })();
  out.userAgent = navigator.userAgent;
  out.acceptLanguage = await echo("t");
  out.geo = await window.geo();
  out.watch = window.watchLast;
  out.earlyWorker = await ask(window.earlyWorker, "dedicated-worker-started-at-load");
  out.earlyWorkerOther = await new Promise(res => {
    window.earlyWorker.onmessage = e => res(e.data);
    window.earlyWorker.postMessage("other-requests");
    setTimeout(() => res({ error: "timeout" }), 12000);
  });
  const fresh = new Worker("/worker.js");
  out.freshWorker = await ask(fresh, "dedicated-worker-started-now");
  out.workerOther = await new Promise(res => {
    fresh.onmessage = e => res(e.data);
    fresh.postMessage("other-requests");
    setTimeout(() => res({ error: "timeout" }), 12000);
  });
  fresh.terminate();
  out.sharedWorker = await new Promise(res => {
    window.sharedWorker.port.onmessage = e => res(e.data);
    window.sharedWorker.port.postMessage(1);
    setTimeout(() => res({ error: "timeout" }), 5000);
  });
  out.sharedWorkerOther = await new Promise(res => {
    window.sharedWorker.port.onmessage = e => res(e.data);
    window.sharedWorker.port.postMessage("other-requests");
    setTimeout(() => res({ error: "timeout" }), 12000);
  });
  try {
    const reg = await window.swReady;
    out.serviceWorker = await new Promise(res => {
      navigator.serviceWorker.onmessage = e => res(e.data);
      reg.active.postMessage(1);
      setTimeout(() => res({ error: "timeout" }), 5000);
    });
  } catch (e) {
    out.serviceWorker = { error: String(e) };
  }
  const f = document.querySelector("iframe");
  out.iframe = await new Promise(res => {
    window.onmessage = e => { if (e.data && e.data.scope) res(e.data); };
    f.contentWindow.postMessage("probe", "*");
    setTimeout(() => res({ error: "timeout" }), 5000);
  });
  return JSON.stringify(out);
};
`;

const frameJs = `${probeJs}
window.addEventListener("message", async e => {
  if (e.data !== "probe") return;
  const r = probe("cross-origin-iframe");
  const w = new Worker("/worker.js");
  r.worker = await new Promise(res => { w.onmessage = ev => res(ev.data); w.postMessage("iframe-worker"); });
  w.terminate();
  e.source.postMessage(r, "*");
});`;

function page(host, port) {
  const frameHost = host === "c.test" ? "a.test" : "c.test";
  return `<!doctype html><meta charset="utf-8"><title>${host} probe</title><script>${pageJs}</script>
<iframe src="http://${frameHost}:${port}/frame.html"></iframe>`;
}

// ─── timing (ported from the prototype's timing test, not published) ───
// Every read goes out twice: dump() to the browser's stdout (synchronous) and sendBeacon.
const TIMING_READ = `{ tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
  off: new Date(Date.UTC(2026, 0, 15, 12)).getTimezoneOffset(),
  lang: navigator.language, t: Math.round(performance.now()) }`;
function timingPage(q, port) {
  const run = JSON.stringify(q.get("run") || "");
  const sw = q.get("swreg") === "1";
  const unload = q.get("unload") === "1";
  const frameHost = q.get("iframe");
  // chain: the page navigates itself to the other site 150 ms after load (no WebDriver).
  const chain = Number(q.get("chain") || 0);
  const host = q.get("host") || "";
  const nextHost = host === "a.test" ? "b.test" : "a.test";
  const nextUrl = chain > 0 ? `http://${nextHost}:${port}/p.html?run=chain-${chain - 1}-${nextHost}&host=${nextHost}&chain=${chain - 1}` : "";
  return `<!doctype html><html><head><meta charset="utf-8"><script>
(function () {
  var run = ${run};
  function b(k, extra) { var r = ${TIMING_READ}; r.k = k; r.run = run; r.href = location.href;
    r.webdriver = navigator.webdriver;
    for (var x in extra) r[x] = extra[x]; var j = JSON.stringify(r);
    try { dump("GSPAGE " + j + "\\n"); } catch (e) {} navigator.sendBeacon("/log", j); return r; }
  window.__first = b("first", {});
  try { var w = new Worker("/t/w.js"); w.onmessage = function (e) { var r = e.data; r.k = "worker"; r.run = run;
    navigator.sendBeacon("/log", JSON.stringify(r)); w.terminate(); }; w.postMessage(1); } catch (e) {}
  addEventListener("pagehide", function (e) { b("pagehide", { persisted: e.persisted }); });
  addEventListener("pageshow", function (e) { if (e.persisted) b("pageshow-restored", { persisted: true }); });
  ${unload ? `addEventListener("unload", function () { b("unload", {}); });` : ""}
  ${nextUrl ? `addEventListener("load", function () { setTimeout(function () { location.href = ${JSON.stringify(nextUrl)}; }, 150); });` : ""}
  ${sw ? `window.__swReady = navigator.serviceWorker.register("/sw/sw.js", { scope: "/sw/" }).then(function (reg) { return new Promise(function (res) { var w = reg.installing || reg.waiting || reg.active; if (w.state === "activated") return res("activated"); w.addEventListener("statechange", function () { if (w.state === "activated") res("activated"); }); }); });` : ""}
})();
</script></head><body><p>probe ${q.get("run") || ""}</p>${frameHost ? `<iframe src="http://${frameHost}:${port}/f.html?run=${encodeURIComponent(q.get("run") || "")}"></iframe>` : ""}</body></html>`;
}
function timingFrame(q) {
  return `<!doctype html><script>(function () { var r = ${TIMING_READ}; r.k = "frame-first"; r.run = ${JSON.stringify(q.get("run") || "")};
  r.href = location.href; var j = JSON.stringify(r); try { dump("GSPAGE " + j + "\\n"); } catch (e) {} navigator.sendBeacon("/log", j); })();</script>`;
}
const timingWorkerJs = `onmessage = function () { postMessage(${TIMING_READ}); };`;
const timingSwJs = `
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", function (e) {
  var u = new URL(e.request.url);
  if (e.request.mode !== "navigate") return;
  if (u.searchParams.get("sw") === "synth") {
    e.respondWith(fetch("/p.html?" + u.searchParams.toString()).then(function (r) { return r.text(); })
      .then(function (t) { return new Response(t, { headers: { "content-type": "text/html" } }); }));
  } else {
    e.respondWith(fetch(e.request));
  }
});`;
// geo-first-call-cross-site: the first script asks for a position at once, again after 1 s, and
// three more times from 2 s (geo-answer-together); from 3 s a watch, two new frames and a request
// with a frame added 3 ms after it (geo-answer-frame). gfHold(), gfRead() and gfKick() are called
// by the test with the tab in the background and shown again (geo-hidden-tab-shown).
function geoFirstPage(q) {
  const run = JSON.stringify(q.get("run") || "");
  return `<!doctype html><html><head><meta charset="utf-8"><script>
(function () {
  var run = ${run};
  function ask(k) {
    var asked = Date.now();
    navigator.geolocation.getCurrentPosition(function (p) {
      navigator.sendBeacon("/log", JSON.stringify({ k: k, run: run, lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy,
        ageMs: Date.now() - p.timestamp, waitMs: Date.now() - asked, tz: Intl.DateTimeFormat().resolvedOptions().timeZone }));
    }, function (e) { navigator.sendBeacon("/log", JSON.stringify({ k: k, run: run, error: e.code + " " + e.message + (hiddenSince(asked) ? " (the page was hidden)" : "") })); },
    { maximumAge: 0, timeout: 8000 });
  }
  // A hidden document gets no position (Geolocation::Update), so a timeout then is the window's
  // state (another window covering it), not the answer.
  var hiddenAt = [];
  document.addEventListener("visibilitychange", function () { if (document.hidden) hiddenAt.push(Date.now()); });
  function hiddenSince(t) { return document.hidden || hiddenAt.some(function (h) { return h >= t; }); }
  // Two requests in one task, then a third 30 ms later. Firefox answers every pending request from
  // one device update (Geolocation::Update), so the first two arrive together; the third joins them
  // only if it was still waiting, which a short delay can beat.
  function together() {
    var t0 = performance.now(), times = [], left = 3, errors = 0;
    function one(i) {
      navigator.geolocation.getCurrentPosition(function () { done(i, performance.now()); }, function () { errors++; done(i, NaN); },
        { maximumAge: 0, timeout: 8000 });
    }
    function done(i, t) {
      times[i] = t;
      if (--left) return;
      navigator.sendBeacon("/log", JSON.stringify({ k: "geo-together", run: run, errors: errors,
        pairSpreadMs: Math.round(Math.abs(times[0] - times[1])), firstMs: Math.round(Math.min(times[0], times[1]) - t0),
        thirdMs: Math.round(times[2] - t0) }));
    }
    one(0); one(1);
    setTimeout(function () { one(2); }, 30);
  }
  // A new frame is not a new position: frames add no call to the watch's own and the request still
// waits.
  function addFrame(then) {
    var f = document.createElement("iframe");
    f.srcdoc = "<p>frame</p>";
    f.onload = then;
    document.body.appendChild(f);
  }
  function frames() {
    var calls = 0, started = false;
    var id = navigator.geolocation.watchPosition(function () {
      calls++;
      if (started) return;
      started = true;
      addFrame(function () { addFrame(function () { setTimeout(afterFrames, 300); }); });
    }, function () { calls = -1; }, { maximumAge: 0, timeout: 8000 });
    function afterFrames() {
      var watchCalls = calls, asked = performance.now();
      navigator.geolocation.clearWatch(id);
      navigator.geolocation.getCurrentPosition(function () {
        navigator.sendBeacon("/log", JSON.stringify({ k: "geo-frame", run: run, watchCalls: watchCalls, waitMs: Math.round(performance.now() - asked) }));
      }, function (e) { navigator.sendBeacon("/log", JSON.stringify({ k: "geo-frame", run: run, watchCalls: watchCalls, error: e.code + " " + e.message })); },
      { maximumAge: 0, timeout: 8000 });
      setTimeout(function () { addFrame(function () {}); }, 3);
    }
  }
  var held = null;
  window.gfHold = function () {
    var t = function () { return performance.now(); };
    held = { hidden: document.hidden, get: [], watch: [], moved: [], timedOut: null };
    var last = null;
    navigator.geolocation.getCurrentPosition(function () { held.get.push(t()); }, function (e) { held.get.push("error " + e.code); }, { maximumAge: 0 });
    // moved: whether each call after the first is at a new position (never the position itself).
    navigator.geolocation.watchPosition(function (p) {
      var k = p.coords.latitude + "," + p.coords.longitude;
      if (last !== null) held.moved.push(k !== last);
      last = k;
      held.watch.push(t());
    }, function (e) { held.watch.push("error " + e.code); }, { maximumAge: 0 });
    navigator.geolocation.getCurrentPosition(function () { held.timedOut = "answered"; }, function (e) { held.timedOut = e.code; }, { maximumAge: 0, timeout: 1000 });
    return String(held.hidden);
  };
  window.gfRead = function () { return JSON.stringify(held); };
  window.gfKick = function () {
    return new Promise(function (res) {
      var asked = performance.now();
      navigator.geolocation.getCurrentPosition(function () { held.kick = performance.now(); held.kickWaitMs = Math.round(held.kick - asked); setTimeout(function () { res(JSON.stringify(held)); }, 700); },
        function (e) { held.kick = "error " + e.code; res(JSON.stringify(held)); }, { maximumAge: 0, timeout: 8000 });
    });
  };
  ask("geo-first");
  setTimeout(function () { ask("geo-later"); }, 1000);
  setTimeout(together, 2000);
  setTimeout(frames, 3000);
})();
</script></head><body>geo ${q.get("run") || ""}</body></html>`;
}
// geo-prompt: a page that asks for nothing by itself. The test calls gpAsk(), gpQuery() and
// gpWatch() and reads gpSeen(); #next is a same-origin link. No unload handler and no no-store,
// so the page can enter the back/forward cache and the link replaces the BrowsingContext.
function geoPromptPage(q) {
  const next = `?next=1&run=${encodeURIComponent(q.get("run") || "")}`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>gp</title></head><body>
<a id="next" href="${next}">next</a>
<script>
var gpWatched = [];
function gpPosition(p) { return { lat: p.coords.latitude, lon: p.coords.longitude }; }
function gpAsk(ms) {
  return new Promise(function (resolve) {
    setTimeout(function () { resolve("no answer"); }, ms);
    navigator.geolocation.getCurrentPosition(function (p) { resolve(JSON.stringify(gpPosition(p))); },
      function (e) { resolve("error " + e.code); });
  });
}
function gpQuery() {
  return navigator.permissions.query({ name: "geolocation" }).then(function (s) { return s.state; });
}
// permissions.query({ name: "geolocation" }) in the page and in a dedicated, a shared and a
// service worker (/gpq.js; the service worker's scope controls no page). Each answers its state,
// "error: <name>" or "error: timeout".
function gpQueryAll() {
  var r = Math.random();
  var wait = function (p) { return Promise.race([p, new Promise(function (res) { setTimeout(function () { res("error: timeout"); }, 8000); })]); };
  var fail = function (e) { return "error: " + (e && e.name || e); };
  var out = {};
  return wait(gpQuery().catch(fail)).then(function (v) {
    out.page = v;
    return wait(new Promise(function (res) {
      var w = new Worker("/gpq.js?kind=dedicated&r=" + r);
      w.onmessage = function (e) { w.terminate(); res(e.data); };
      w.onerror = function () { res("error: worker"); };
    }));
  }).then(function (v) {
    out.dedicated = v;
    return wait(new Promise(function (res) {
      var w = new SharedWorker("/gpq.js?kind=shared&r=" + r, "gpq-" + r);
      w.port.onmessage = function (e) { res(e.data); };
      w.onerror = function () { res("error: shared worker"); };
    }));
  }).then(function (v) {
    out.shared = v;
    if (!navigator.serviceWorker) return "error: no service workers";
    return wait(navigator.serviceWorker.register("/gpq.js?kind=sw", { scope: "/gpq-scope/" }).then(function (reg) {
      return new Promise(function (res) {
        var w = reg.installing || reg.waiting || reg.active;
        if (w.state === "activated") return res(w);
        w.addEventListener("statechange", function () { if (w.state === "activated") res(w); });
      });
    }).then(function (w) {
      return new Promise(function (res) {
        navigator.serviceWorker.onmessage = function (e) { res(e.data); };
        w.postMessage("query");
      });
    })).catch(fail);
  }).then(function (v) {
    out.serviceWorker = v;
    return JSON.stringify(out);
  });
}
function gpWatch() {
  navigator.geolocation.watchPosition(function (p) { gpWatched.push(gpPosition(p)); },
    function (e) { gpWatched.push("error " + e.code); });
  return "started";
}
function gpSeen() { return JSON.stringify(gpWatched); }
</script></body></html>`;
}
/** Paths the timing, geo and navigation tests use. Returns true when it answered. */
function extraRoute(req, res, u, port, server) {
  const q = u.searchParams;
  if (u.pathname === "/log") {
    let body = "";
    req.on("data", c => (body += c));
    req.on("end", () => {
      try {
        const r = JSON.parse(body);
        r.recvAt = Date.now();
        r.via = "beacon";
        server.addBeacon(r);
      } catch {}
      res.writeHead(204);
      res.end();
    });
    return true;
  }
  const known = u.pathname === "/redirect" || u.pathname === "/t/w.js" || u.pathname === "/sw/sw.js" ||
    /\/p\.html$/.test(u.pathname) || /\/gp\.html$/.test(u.pathname) || u.pathname === "/f.html" || u.pathname === "/geo-first.html" || u.pathname === "/hop";
  if (!known) {
    return false;
  }
  if (q.has("al")) {
    server.requests.push({ host: (req.headers.host || "").split(":")[0], path: u.pathname, tag: q.get("al"), acceptLanguage: req.headers["accept-language"] || null, at: Date.now() });
  }
  // No no-store on pages unless asked: Firefox keeps no-store documents out of the
  // back/forward cache. Every page URL carries a unique run id, so the HTTP cache can't answer.
  const headers = q.get("ns") === "1" || u.pathname.endsWith(".js") ? { "cache-control": "no-store" } : {};
  if (u.pathname.startsWith("/coop/")) {
    headers["cross-origin-opener-policy"] = "same-origin";
  }
  const send = (status, type, body, extra = {}) => {
    res.writeHead(status, { ...headers, "content-type": type, ...extra });
    res.end(body);
  };
  setTimeout(() => {
    if (u.pathname === "/redirect" || u.pathname === "/hop") return send(302, "text/plain", "", { location: q.get("to"), "cache-control": "no-store" });
    if (u.pathname === "/t/w.js") return send(200, "text/javascript", timingWorkerJs);
    if (u.pathname === "/sw/sw.js") return send(200, "text/javascript", timingSwJs, { "service-worker-allowed": "/sw/" });
    if (u.pathname === "/geo-first.html") return send(200, "text/html", geoFirstPage(q), { "cache-control": "no-store" });
    if (u.pathname === "/f.html") return send(200, "text/html", timingFrame(q));
    if (/\/gp\.html$/.test(u.pathname)) return send(200, "text/html", geoPromptPage(q));
    return send(200, "text/html", timingPage(q, port));
  }, Number(q.get("delay") || 0));
  return true;
}
/**
 * A one-page PDF with a text field and an OpenAction script that writes the script's time zone,
 * January and July offsets and Intl locale into the field (restricted-pages reads it back).
 */
const RP_PDF = (() => {
  const js = "var o = Intl.DateTimeFormat().resolvedOptions(); this.getField('out').value = [o.timeZone, new Date(2026, 0, 1).getTimezoneOffset(), new Date(2026, 6, 1).getTimezoneOffset(), o.locale].join(' ');";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R] /DA (/Helv 0 Tf 0 g) >> /OpenAction 5 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 200] /Annots [4 0 R] >>",
    "<< /Type /Annot /Subtype /Widget /FT /Tx /T (out) /Rect [10 80 590 120] /F 4 /P 3 0 R /DA (/Helv 12 Tf 0 g) >>",
    `<< /S /JavaScript /JS (${js}) >>`,
  ];
  let body = "%PDF-1.7\n";
  const offsets = [];
  objects.forEach((o, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + offsets.map(o => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
})();
export { RP_PDF };
/** A page Firefox's reader view accepts, with one image; both requests are logged by tag. */
function rpArticle(tag) {
  const p = "The quick brown fox jumps over the lazy dog while the reader view decides whether this page is an article worth showing in its own layout. ".repeat(4);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Reader article</title></head><body><article><h1>Reader article</h1>` +
    `<p>${p}</p><p><img src="/rp.png?tag=${encodeURIComponent(tag)}-img" width="400" height="300" alt="grey"></p><p>${p}</p><p>${p}</p><p>${p}</p></article></body></html>`;
}
/** restricted-pages: /rp (CORS), /rp.png, /rp-article.html and /rp.pdf, each logged by ?tag=. */
function restrictedRoute(req, res, u, server) {
  const paths = ["/rp", "/rp.png", "/rp-article.html", "/rp.pdf", "/rp-page.html"];
  if (!paths.includes(u.pathname)) {
    return false;
  }
  const tag = u.searchParams.get("tag");
  if (tag) {
    server.rpRequests.push({ tag, path: u.pathname, acceptLanguage: req.headers["accept-language"] || null, at: Date.now() });
  }
  const headers = { "cache-control": "no-store", "access-control-allow-origin": "*" };
  const send = (type, body) => {
    res.writeHead(200, { ...headers, "content-type": type });
    res.end(body);
    return true;
  };
  if (u.pathname === "/rp") return send("application/json", JSON.stringify({ "accept-language": req.headers["accept-language"] || null }));
  if (u.pathname === "/rp.png") return send("image/png", BIG_PNG);
  if (u.pathname === "/rp.pdf") return send("application/pdf", RP_PDF);
  if (u.pathname === "/rp-article.html") return send("text/html", rpArticle(tag || "none"));
  return send("text/html", "<!doctype html><meta charset=utf-8><title>restricted-pages</title><p>restricted-pages</p>");
}
export function startServer(port = 0) {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, "http://x");
      const host = (req.headers.host || "").split(":")[0];
      const send = (type, body, extra = {}) => {
        res.writeHead(200, { "content-type": type, "cache-control": "no-store", ...extra });
        res.end(body);
      };
      if (extraRoute(req, res, u, server.address().port, server) || restrictedRoute(req, res, u, server)) {
        return;
      }
      switch (u.pathname) {
        case "/echo":
          return send("application/json", JSON.stringify({ "accept-language": req.headers["accept-language"] || null }));
        case "/al.js":
          return send("text/javascript", `self.__al = ${JSON.stringify(req.headers["accept-language"] || null)};`);
        case "/al-script.js": {
          const al = JSON.stringify(req.headers["accept-language"] || null);
          const kind = u.searchParams.get("kind");
          return send("text/javascript", kind === "shared" ? `onconnect = e => e.ports[0].postMessage(${al});`
            : kind === "sw" ? `self.addEventListener("message", e => e.source.postMessage(${al}));`
            : `postMessage(${al});`);
        }
        // swUpdateImport(): a service worker importing a script through a redirect, its main
        // script different on every fetch; the imported script's requests are logged by key.
        case "/sw-update.js": {
          const key = u.searchParams.get("key");
          const n = (server.swUpdates.get(key + "-v") ?? 0) + 1;
          server.swUpdates.set(key + "-v", n);
          return send("text/javascript", `// version ${n}\nimportScripts("/sw-update-hop?key=${encodeURIComponent(key)}");`);
        }
        case "/sw-update-hop":
        case "/sw-update-import.js": {
          const key = u.searchParams.get("key");
          const mode = u.pathname === "/sw-update-hop" ? "hop" : "import";
          server.swUpdates.set(key, [...(server.swUpdates.get(key) ?? []), { mode, al: req.headers["accept-language"] || null }]);
          if (mode === "hop") {
            res.writeHead(302, { location: "/sw-update-import.js?key=" + encodeURIComponent(key), "cache-control": "no-store" });
            return res.end();
          }
          return send("text/javascript", "self.imported = true;");
        }
        case "/sw-update-log": {
          const key = u.searchParams.get("key");
          const hops = server.swUpdates.get(key) ?? [];
          server.swUpdates.set(key, []);
          return send("application/json", JSON.stringify(hops));
        }
        // gpQueryAll(): a worker of each kind that answers permissions.query for geolocation.
        case "/gpq.js": {
          const q = `function q() { return navigator.permissions.query({ name: "geolocation" }).then(s => s.state, e => "error: " + e.name); }\n`;
          const kind = u.searchParams.get("kind");
          return send("text/javascript", q + (kind === "shared" ? "onconnect = async e => e.ports[0].postMessage(await q());"
            : kind === "sw" ? `self.addEventListener("install", () => self.skipWaiting());\nself.addEventListener("message", async e => e.source.postMessage(await q()));`
            : "q().then(s => postMessage(s));"));
        }
        case "/nest.js":
          return send("text/javascript", `const w = new Worker("/al-script.js?kind=worker&r=" + Math.random()); w.onmessage = e => postMessage(e.data);`);
        case "/preflight": {
          // CORS for any origin, no preflight cache; the OPTIONS request's Accept-Language is
          // kept by query string and returned to the request that follows it.
          const cors = { "access-control-allow-origin": req.headers.origin || "*" };
          if (req.method === "OPTIONS") {
            server.preflights.set(u.search, req.headers["accept-language"] || null);
            res.writeHead(204, { ...cors, "access-control-allow-headers": "x-gsb", "access-control-max-age": "0" });
            return res.end();
          }
          return send("application/json", JSON.stringify({ preflight: server.preflights.get(u.search) ?? null, "accept-language": req.headers["accept-language"] || null }), cors);
        }
        case "/sse":
          res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
          return res.end(`data: ${JSON.stringify(req.headers["accept-language"] || null)}\n\n`);
        case "/real-geo":
          req.resume();
          return send("application/json", JSON.stringify({ location: { lat: REAL_POSITION.latitude, lng: REAL_POSITION.longitude }, accuracy: 50 }));
        case "/probe.html":
          if (u.searchParams.has("lp")) {
            server.pageLoads.push({ host, lp: u.searchParams.get("lp"), acceptLanguage: req.headers["accept-language"] || null });
          }
          return send("text/html", page(host, server.address().port), { "last-modified": LAST_MODIFIED });
        case "/frame.html":
          return send("text/html", `<!doctype html><title>frame</title><script>${frameJs}</script>`);
        // look-size: a page with nothing in it; the test reads its innerWidth and innerHeight.
        case "/size.html":
          return send("text/html", "<!doctype html><title>size</title>");
        // browserStrings(): an image, an image that isn't one, an XML file whose stylesheet can't
        // be loaded and an unstyled one (TorZillaPrint's xml/xslterror.xml and xmlunstyled.xml).
        case "/big.png":
          return send("image/png", BIG_PNG);
        case "/bad.png":
          return send("image/png", "not a png");
        case "/xslterror.xml":
          return send("application/xml", '<?xml version="1.0"?><?xml-stylesheet type="text/xsl" href=""?><a>a</a>');
        case "/unstyled.xml":
          return send("application/xml", '<?xml version="1.0" encoding="UTF-8"?><a>a</a>');
        case "/worker.js":
          return send("text/javascript", workerJs);
        case "/shared.js":
          return send("text/javascript", sharedJs);
        case "/sw.js":
          return send("text/javascript", swJs);
        case "/firefox/its-an-attack.html":
        case "/firefox/its-a-trap.html":
        case "/firefox/not-listed.html":
          if (u.searchParams.has("frame")) {
            return send("text/html", `<!doctype html><script>(window.opener || parent).postMessage(${JSON.stringify("safe-browsing-test-entry " + u.searchParams.get("frame"))}, "*");</script>`);
          }
          return send("text/javascript", "window.__safeBrowsingTestEntry = true;");
        default:
          res.writeHead(404);
          return res.end();
      }
    });
    /** Page reads from sendBeacon and dump(), deduplicated (timing, geo-first-call). */
    server.beacons = [];
    server.addBeacon = r => {
      if (!server.beacons.some(b => b.run === r.run && b.k === r.k && b.t === r.t)) server.beacons.push(r);
    };
    /** Probe page loads tagged with ?lp=: the navigation's Accept-Language (language-parity). */
    server.pageLoads = [];
    /** Requests tagged with ?al=: the Accept-Language each one carried (nav-accept-language). */
    server.requests = [];
    /** restricted-pages' requests tagged with ?tag=: the Accept-Language each one carried. */
    server.rpRequests = [];
    /** /preflight: the Accept-Language each OPTIONS request carried, by query string. */
    server.preflights = new Map();
    /** /sw-update*: the imported script's requests and the main script's version, by key. */
    server.swUpdates = new Map();
    // A minimal WebSocket endpoint: the handshake, then one text frame holding the request's
    // Accept-Language (JSON), for the worker's otherRequests().
    server.on("upgrade", (req, socket) => {
      const key = req.headers["sec-websocket-key"];
      if (!key || !req.url.startsWith("/ws")) {
        socket.destroy();
        return;
      }
      const accept = createHash("sha1").update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
      const payload = Buffer.from(JSON.stringify(req.headers["accept-language"] || null));
      socket.write(Buffer.concat([Buffer.from([0x81, payload.length]), payload]));
      socket.on("data", () => socket.end());
      socket.on("error", () => {});
    });
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}
