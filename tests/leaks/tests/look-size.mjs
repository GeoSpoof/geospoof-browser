// Copyright (c) 2026 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// look-size: the look (GeoSpoofLook.sys.mjs) never changes the size a page gets. A page reads
// innerWidth, innerHeight, outerWidth and outerHeight; the window is driven from the chrome scope.
//   - One window, the look switched off and on live (geospoof.look.enabled), in each window state:
//     normal, the bookmarks toolbar shown, compact and touch density, the native title bar,
//     maximized, macOS full screen with the toolbars shown (macOS's default,
//     browser.fullscreen.autohide false) and hidden, the full-screen CSS state set by hand, and a
//     popup opened at a size. Hard requirement: equal. A window that can't enter full screen
//     (a locked screen) is noted, and the CSS state still compared.
//   - First launch of a fresh profile with the look on and one with it off, then a second launch of
//     each: equal. Then the same first launch without the suite's quiet-startup prefs and the
//     remote agent's recommended prefs (a real first run, whose first page is the welcome page,
//     about:geospoof-welcome, where stock ESR's is about:welcome), look on and off: equal. Each first launch records every visible toolbar's height,
//     any notification bar, the window's outer size and sizemode, so a difference has a cause.
//   - The look-on first launch then sets a place (Paris, through the add-on's messages), so the
//     GeoSpoof button shows its label ("Paris 9:42 PM", GeoSpoofToolbar.sys.mjs), and measures the
//     page again: equal. Its second launch starts with that place saved, so the label shows there.
//   - Stock Firefox ESR's first launch, normal window: window-inner-size compares the page's size
//     with GeoSpoof Browser's (look on, without and with the label). The real first run is
//     recorded for stock ESR too.
import { configure, launch, STOCK_ESR } from "../lib/session.mjs";
import { sleep } from "../lib/bidi.mjs";
import fs from "node:fs";
const LOOK = "geospoof.look.enabled";
/** The suite's quiet-startup prefs (lib/browser.mjs testPrefs), left out for a real first run. */
const QUIET_STARTUP = [
  "browser.shell.checkDefaultBrowser",
  "browser.startup.homepage_override.mstone",
  "browser.aboutwelcome.enabled",
  "startup.homepage_welcome_url",
  "browser.startup.page",
  "datareporting.policy.dataSubmissionEnabled",
  "toolkit.telemetry.reportingpolicy.firstRun",
  "browser.sessionstore.resume_from_crash",
];
/**
 * The window as chrome sees it: what decides the page's size, element by element. `geospoof`
 * also reads whether the look's sheet is on (stock ESR has no such module).
 */
const chromeLayout = (geospoof = true) => `JSON.stringify((() => {
  const h = e => Math.round(e.getBoundingClientRect().height * 100) / 100;
  const b = gBrowser.selectedBrowser.getBoundingClientRect();
  const toolbars = [...gNavToolbox.children].filter(e => h(e) > 0).map(e => (e.id || e.localName) + " " + h(e));
  const notifications = [...document.querySelectorAll(".notificationbox-stack, notification-message")]
    .filter(e => h(e) > 0).map(e => (e.closest("[id]")?.id || e.localName) + " " + h(e));
  return {
    browser: b.width + "x" + b.height,
    toolbox: h(gNavToolbox),
    toolbars,
    notifications,
    outer: outerWidth + "x" + outerHeight,
    sizemode: document.documentElement.getAttribute("sizemode"),
    styled: ${geospoof ? `ChromeUtils.importESModule("resource:///modules/geospoof/GeoSpoofLook.sys.mjs").isStyled(window)` : "null"},
    page: gBrowser.selectedBrowser.currentURI.spec,
  };
})())`;
const PAGE_SIZE = "JSON.stringify([innerWidth, innerHeight, outerWidth, outerHeight])";
const fmt = s => (s ? `inner ${s[0]}x${s[1]}, outer ${s[2]}x${s[3]}` : "not read");
/** Read the page's size until it stays the same for `steadyMs` (layout and window animations). */
async function settledSize(bidi, tab, { steadyMs = 600, timeoutMs = 15000, expr = PAGE_SIZE } = {}) {
  const start = Date.now();
  let last = null;
  let since = Date.now();
  while (Date.now() - start < timeoutMs) {
    const now = await bidi.evaluate(tab, expr);
    if (now !== last) {
      last = now;
      since = Date.now();
    } else if (Date.now() - since >= steadyMs) {
      break;
    }
    await sleep(100);
  }
  return JSON.parse(last);
}
async function waitChrome(bidi, chrome, condition, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await bidi.evaluate(chrome, `!!(${condition})`)) return true;
    await sleep(100);
  }
  return false;
}
/** The GeoSpoof button's label as shown, or null when it isn't. */
const TOOLBAR_LABEL = `(() => {
  const p = document.querySelector("#browser_geospoof_com-browser-action .geospoof-toolbar-place");
  return p && p.checkVisibility() ? p.textContent : null;
})()`;
async function firstTab(bidi) {
  const { contexts } = await bidi.cmd("browsingContext.getTree", {});
  return contexts[0].context;
}
export async function run(ctx) {
  const cases = [];
  const surfaces = {};
  const measurements = { live: {}, firstLaunch: {} };
  const check = (name, ok, detail) => {
    cases.push({ name, ok: !!ok, detail });
    if (!ok) ctx.log(`case failed: ${name}: ${detail}`);
  };
  const port = ctx.server.address().port;
  const sizeUrl = `http://b.test:${port}/size.html`;
  // ---- One window, the look switched live, in every window state. ----
  {
    const { browser, bidi } = await launch(ctx);
    try {
      const chrome = await bidi.chromeContext();
      const tab = await firstTab(bidi);
      await bidi.navigate(tab, sizeUrl);
      const setPref = (name, value) => bidi.evaluate(chrome, `Services.prefs.set${typeof value === "boolean" ? "Bool" : typeof value === "number" ? "Int" : "String"}Pref(${JSON.stringify(name)}, ${JSON.stringify(value)})`);
      const compare = async (state, opts = {}) => {
        await setPref(LOOK, true);
        const on = await settledSize(bidi, tab, opts);
        const onLayout = JSON.parse(await bidi.evaluate(chrome, chromeLayout()));
        await setPref(LOOK, false);
        const off = await settledSize(bidi, tab, opts);
        const offLayout = JSON.parse(await bidi.evaluate(chrome, chromeLayout()));
        await setPref(LOOK, true);
        measurements.live[state] = { on, off, onLayout, offLayout };
        ctx.log(`look-size: ${state}: look on ${fmt(on)} ${JSON.stringify(onLayout)} | off ${fmt(off)} ${JSON.stringify(offLayout)}`);
        // The window must have stayed in the state being measured. A full-screen request macOS
        // refuses can show sizemode "fullscreen" for a moment and then go back to "normal".
        if (opts.sizemode && (onLayout.sizemode !== opts.sizemode || offLayout.sizemode !== opts.sizemode)) {
          const why = `sizemode was ${onLayout.sizemode} (look on) and ${offLayout.sizemode} (off) while measuring, not ${opts.sizemode}`;
          if (opts.optional) {
            ctx.note(`${state}: not measured: ${why}`);
            measurements.live[state].entered = false;
          } else {
            check(`${state}: the window stays ${opts.sizemode} while measured`, false, why);
          }
          return;
        }
        check(`${state}: the page's size is the same with the look on and off`, onLayout.styled === true && offLayout.styled === false && JSON.stringify(on) === JSON.stringify(off),
          `look on ${fmt(on)} (sheet ${onLayout.styled}, toolbars ${onLayout.toolbars.join(", ")}); off ${fmt(off)} (sheet ${offLayout.styled}, toolbars ${offLayout.toolbars.join(", ")})`);
      };
      await compare("normal", { sizemode: "normal" });
      await bidi.evaluate(chrome, `setToolbarVisibility(BookmarkingUI.toolbar, true, false, false)`);
      await compare("normal, bookmarks toolbar shown");
      await bidi.evaluate(chrome, `setToolbarVisibility(BookmarkingUI.toolbar, false, false, false)`);
      await setPref("browser.compactmode.show", true);
      await setPref("browser.uidensity", 1);
      await compare("normal, compact density");
      await setPref("browser.uidensity", 2);
      await compare("normal, touch density");
      await setPref("browser.uidensity", 0);
      await setPref("browser.tabs.inTitlebar", 0);
      await compare("normal, native title bar");
      await setPref("browser.tabs.inTitlebar", 1);
      await bidi.evaluate(chrome, "window.maximize()");
      if (await waitChrome(bidi, chrome, `document.documentElement.getAttribute("sizemode") === "maximized"`)) {
        await compare("maximized", { steadyMs: 1000, sizemode: "maximized" });
      } else {
        check("maximized: the window maximizes", false, "sizemode never became maximized");
      }
      await bidi.evaluate(chrome, "window.restore()");
      await waitChrome(bidi, chrome, `document.documentElement.getAttribute("sizemode") === "normal"`);
      await settledSize(bidi, tab, { steadyMs: 1000 });
      for (const autohide of [false, true]) {
        await setPref("browser.fullscreen.autohide", autohide);
        const state = `full screen, toolbars ${autohide ? "hidden" : "shown"} (browser.fullscreen.autohide ${autohide})`;
        await bidi.evaluate(chrome, "window.fullScreen = true");
        if (await waitChrome(bidi, chrome, `document.documentElement.getAttribute("sizemode") === "fullscreen"`, 20000)) {
          await compare(state, { steadyMs: 1500, timeoutMs: 20000, sizemode: "fullscreen", optional: true });
          await bidi.evaluate(chrome, "window.fullScreen = false");
          await waitChrome(bidi, chrome, `document.documentElement.getAttribute("sizemode") === "normal"`, 20000);
          await settledSize(bidi, tab, { steadyMs: 1500, timeoutMs: 20000 });
        } else {
          // Measured 2026-12-29: with the Mac's screen locked, window.fullScreen and the View >
          // Enter Full Screen command left sizemode "normal" in both native and Firefox's own full
          // screen. Then only the CSS state is compared, set by hand, as browser_geospoof_look.js does.
          ctx.note(`${state}: the window didn't enter full screen in 20 s, so only the full-screen CSS state set by hand is compared (2026-12-29: it never entered while the Mac's screen was locked)`);
          measurements.live[state] = { entered: false };
        }
      }
      await setPref("browser.fullscreen.autohide", false);
      await bidi.evaluate(chrome, `document.documentElement.setAttribute("sizemode", "fullscreen"); document.documentElement.setAttribute("inFullscreen", "true")`);
      await compare("full-screen CSS state set by hand (sizemode, inFullscreen), toolbars shown", { sizemode: "fullscreen" });
      await bidi.evaluate(chrome, `document.documentElement.setAttribute("sizemode", "normal"); document.documentElement.removeAttribute("inFullscreen")`);
      // A popup opened at a size: its page gets the size asked for, and its window's outer size
      // shows the chrome around it.
      const popup = {};
      for (const look of [true, false]) {
        await setPref(LOOK, look);
        popup[look] = JSON.parse(await bidi.evaluate(tab, `new Promise(res => {
          const w = window.open("/size.html?popup", "", "width=600,height=400");
          const read = () => {
            if (w.document.readyState !== "complete" || w.location.href === "about:blank") return setTimeout(read, 100);
            setTimeout(() => { const r = [w.innerWidth, w.innerHeight, w.outerWidth, w.outerHeight]; w.close(); res(JSON.stringify(r)); }, 1000);
          };
          read();
        })`, { userActivation: true }));
      }
      await setPref(LOOK, true);
      measurements.live.popup = popup;
      ctx.log(`look-size: popup 600x400: look on ${fmt(popup.true)} | off ${fmt(popup.false)}`);
      check("popup opened at 600x400: the same inner and outer size with the look on and off", JSON.stringify(popup.true) === JSON.stringify(popup.false), `look on ${fmt(popup.true)}; off ${fmt(popup.false)}`);
    } finally {
      await browser.stop();
    }
  }
  // ---- First launches. ----
  const firstLaunch = async (label, { bin = ctx.bin, kind = "geospoof", extraPrefs = {}, omitPrefs = [], url = "about:blank", relaunch = false, place = false } = {}) => {
    const { browser } = await launch(ctx, { bin, kind, extraPrefs, omitPrefs, url });
    const out = {};
    try {
      for (const run of relaunch ? ["first", "second"] : ["first"]) {
        if (run === "second") {
          await browser.quit();
          await browser.start(url);
        }
        const b = browser.bidi;
        const chrome = await b.chromeContext();
        // The window as the user first sees it, before anything navigates.
        await waitChrome(b, chrome, `gBrowser.selectedBrowser.currentURI.spec !== "about:blank" || ${url === "about:blank"}`, 10000);
        await sleep(1500);
        const initial = JSON.parse(await b.evaluate(chrome, chromeLayout(kind === "geospoof")));
        const tab = await firstTab(b);
        await b.navigate(tab, sizeUrl);
        const size = await settledSize(b, tab);
        const layout = JSON.parse(await b.evaluate(chrome, chromeLayout(kind === "geospoof")));
        out[run] = { initial, size, layout };
        if (kind === "geospoof") {
          // BiDi returns a null result as no value.
          out[run].toolbarLabel = (await b.evaluate(chrome, TOOLBAR_LABEL)) ?? null;
        }
        ctx.log(`look-size: ${label}, ${run} launch: initial ${JSON.stringify(initial)}; on ${sizeUrl} ${fmt(size)} ${JSON.stringify(layout)}; toolbar label ${JSON.stringify(out[run].toolbarLabel)}`);
        if (place && run === "first") {
          if (!(await configure(ctx, "look-size", b))) {
            out.setupFailed = true;
            break;
          }
          await waitChrome(b, chrome, TOOLBAR_LABEL);
          await b.navigate(tab, sizeUrl);
          out.labelled = {
            toolbarLabel: (await b.evaluate(chrome, TOOLBAR_LABEL)) ?? null,
            size: await settledSize(b, tab),
            layout: JSON.parse(await b.evaluate(chrome, chromeLayout())),
          };
          ctx.log(`look-size: ${label}, first launch, with a place: toolbar label ${JSON.stringify(out.labelled.toolbarLabel)}; on ${sizeUrl} ${fmt(out.labelled.size)} ${JSON.stringify(out.labelled.layout)}`);
        }
      }
    } finally {
      await browser.stop();
    }
    measurements.firstLaunch[label] = out;
    return out;
  };
  const on = await firstLaunch("GeoSpoof Browser, look on", { relaunch: true, place: true });
  if (on.setupFailed) {
    return { cases, surfaces, measurements, setupFailed: true };
  }
  check("first launch, normal window: the page's size is the same with the GeoSpoof button's label shown",
    on.first.toolbarLabel === null && typeof on.labelled.toolbarLabel === "string" && on.labelled.toolbarLabel.startsWith("Paris") &&
      JSON.stringify(on.labelled.size) === JSON.stringify(on.first.size),
    `no label ${fmt(on.first.size)} (toolbars ${on.first.layout.toolbars.join(", ")}); label ${JSON.stringify(on.labelled.toolbarLabel)} ${fmt(on.labelled.size)} (toolbars ${on.labelled.layout.toolbars.join(", ")})`);
  const off = await firstLaunch("GeoSpoof Browser, look off", { extraPrefs: { [LOOK]: false }, relaunch: true });
  for (const run of ["first", "second"]) {
    check(`${run} launch of a fresh profile: the page's size is the same with the look on and off`,
      on[run].layout.styled === true && off[run].layout.styled === false && JSON.stringify(on[run].size) === JSON.stringify(off[run].size),
      `look on ${fmt(on[run].size)} (toolbars ${on[run].layout.toolbars.join(", ")}); off ${fmt(off[run].size)} (toolbars ${off[run].layout.toolbars.join(", ")})`);
  }
  const real = { omitPrefs: QUIET_STARTUP, extraPrefs: { "remote.prefs.recommended": false }, url: null };
  const realOn = await firstLaunch("GeoSpoof Browser, look on, real first run", real);
  const realOff = await firstLaunch("GeoSpoof Browser, look off, real first run", { ...real, extraPrefs: { ...real.extraPrefs, [LOOK]: false } });
  check("real first run (no quiet-startup prefs): the first page and a web page get the same size with the look on and off",
    realOn.first.layout.styled === true && realOff.first.layout.styled === false &&
      realOn.first.initial.browser === realOff.first.initial.browser && JSON.stringify(realOn.first.size) === JSON.stringify(realOff.first.size),
    `look on: first page ${realOn.first.initial.page} ${realOn.first.initial.browser} (toolbars ${realOn.first.initial.toolbars.join(", ")}), web page ${fmt(realOn.first.size)}; ` +
      `off: first page ${realOff.first.initial.page} ${realOff.first.initial.browser} (toolbars ${realOff.first.initial.toolbars.join(", ")}), web page ${fmt(realOff.first.size)}`);
  // ---- Stock Firefox ESR, the oracle. ----
  if (!fs.existsSync(STOCK_ESR)) {
    ctx.error("look-size", "setup", `no stock Firefox ESR at ${STOCK_ESR}`);
    return { cases, surfaces, measurements, setupFailed: true };
  }
  const stock = await firstLaunch("stock ESR", { bin: STOCK_ESR, kind: "stock ESR" });
  await firstLaunch("stock ESR, real first run", { bin: STOCK_ESR, kind: "stock ESR", ...real });
  const equal = JSON.stringify(stock.first.size) === JSON.stringify(on.first.size) &&
    JSON.stringify(stock.first.size) === JSON.stringify(on.labelled.size);
  surfaces["window-inner-size"] = {
    measured: equal ? "spoofed" : "known-gap",
    value: equal
      ? `equal to stock ESR on a first launch, normal window, with and without the GeoSpoof button's label: ${fmt(on.first.size)}`
      : `stock ESR ${fmt(stock.first.size)} (toolbars ${stock.first.layout.toolbars.join(", ")}); GeoSpoof Browser, look on, ${fmt(on.first.size)} (toolbars ${on.first.layout.toolbars.join(", ")}), with the label ${fmt(on.labelled.size)}`,
  };
  return { cases, surfaces, measurements };
}
