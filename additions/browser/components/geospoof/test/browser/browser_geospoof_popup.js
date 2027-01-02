/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */
"use strict";
// The built-in add-on's popup shows no promotion (docs/decisions.md, 2026-12-28, "No promotion in
// the built-in popup"; extension patch X4): no link to GeoSpoof's paid iOS app, the Proton VPN
// affiliate page, the donation page or a store's review page, and none of the elements that
// carry them. The Need help and Verify links stay. Paid features: the Pro lock is Safari-only, so
// no Pro note shows either.
const ADDON_ID = "browser@geospoof.com";
const PROMOTION_HOSTS = [
  /^https:\/\/apps\.apple\.com\//,
  /^https:\/\/buymeacoffee\.com\//,
  /^https:\/\/addons\.mozilla\.org\//,
  /^https:\/\/chromewebstore\.google\.com\//,
  /^https:\/\/(www\.)?geospoof\.com\/([a-z-]+\/)?vpn\b/,
];
const PROMOTION_IDS = ["iosPromoLink", "vpnPromoLink", "coffeeRow", "reviewLink", "reviewDialog"];
add_task(async function popup_has_no_promotions() {
  const policy = WebExtensionPolicy.getByID(ADDON_ID);
  ok(policy, "the built-in add-on is installed");
  const manifest = policy.extension.manifest;
  const popup = (manifest.action ?? manifest.browser_action)?.default_popup;
  ok(popup, `the add-on has a popup (${popup})`);
  const url = policy.getURL(popup);
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, url, true);
  const found = await SpecialPowers.spawn(
    tab.linkedBrowser,
    [PROMOTION_IDS, PROMOTION_HOSTS.map(r => r.source)],
    async (ids, sources) => {
      const doc = content.document;
      // index.ts adds "loaded" to the body in its DOMContentLoaded handler, after the module's
      // top-level code ran; then the settings load is given a moment to render.
      await ContentTaskUtils.waitForCondition(
        () => doc.body?.classList.contains("loaded"),
        "the popup initialised"
      );
      await new Promise(r => content.setTimeout(r, 1000));
      const patterns = sources.map(s => new RegExp(s));
      const links = [...doc.querySelectorAll("a[href]")];
      return {
        links: links.length,
        visible: links.filter(a => a.checkVisibility()).map(a => a.href),
        promotions: links
          .filter(a => a.checkVisibility() && patterns.some(p => p.test(a.href)))
          .map(a => a.href),
        present: ids.filter(id => doc.getElementById(id)),
        emptyEcosystem: [...doc.querySelectorAll(".ecosystem-link")].filter(
          e => !e.querySelector("a, button")
        ).length,
        proNotes: [...doc.querySelectorAll(".pro-lock-note")].filter(e => e.checkVisibility())
          .length,
        helpLinks: links
          .filter(a => /^https:\/\/www\.geospoof\.com\/([a-z-]+\/)?(support|verify)\b/.test(a.href))
          .length,
      };
    }
  );
  info(`visible links: ${found.visible.join(" ")}`);
  Assert.greater(found.links, 0, "the popup has links (the page rendered)");
  Assert.deepEqual(found.promotions, [], "no rendered link goes to a store, donation or VPN page");
  Assert.deepEqual(found.present, [], "the promotion elements are absent");
  is(found.emptyEcosystem, 0, "no empty cross-link row is left behind");
  is(found.proNotes, 0, "no Pro note is shown");
  is(found.helpLinks, 2, "the Need help and Verify links stay");
  BrowserTestUtils.removeTab(tab);
});
// "Refresh this page to apply protection" (#injectionWarning, extension patch X3): the extension
// shows it when CHECK_TAB_INJECTION finds no content script in the active tab. The browser applies
// the settings itself and has no content script, so before X3 covered it the warning showed on
// every normal page while protection was on. Here the active tab is a normal page and the popup
// page loads in a background tab, so its tabs.query({ active: true }) finds that page.
add_task(async function no_refresh_warning_on_a_normal_page() {
  const url = WebExtensionPolicy.getByID(ADDON_ID).getURL("popup/popup.html");
  const send = (browser, messages) =>
    SpecialPowers.spawn(browser, [messages], async list => {
      const api = content.wrappedJSObject.browser;
      for (const message of list) {
        await api.runtime.sendMessage(Cu.cloneInto(message, content));
      }
    });
  const loaded = async browser => {
    await BrowserTestUtils.browserLoaded(browser, false, url);
    await SpecialPowers.spawn(browser, [], async () => {
      await ContentTaskUtils.waitForCondition(
        () => content.document.body?.classList.contains("loaded"),
        "the popup initialised"
      );
    });
  };
  await BrowserTestUtils.withNewTab("https://example.com/", async () => {
    const popupTab = BrowserTestUtils.addTab(gBrowser, url);
    const popup = popupTab.linkedBrowser;
    await loaded(popup);
    // Protection on, so the popup runs its injection check. No location: setting one looks up its
    // time zone on GeoSpoof's CDN, which the test harness doesn't allow.
    await send(popup, [{ type: "SET_PROTECTION_STATUS", payload: { enabled: true } }]);
    popup.reload();
    await loaded(popup);
    const state = await SpecialPowers.spawn(popup, [], async () => {
      // checkPageStatus runs after the settings load; give it the same moment the first test does.
      await new Promise(r => content.setTimeout(r, 1500));
      const warning = content.document.getElementById("injectionWarning");
      const status = content.document.getElementById("restrictedPageNotice");
      const api = content.wrappedJSObject.browser;
      const settings = await api.runtime.sendMessage(Cu.cloneInto({ type: "GET_SETTINGS" }, content));
      const tabs = await api.tabs.query(Cu.cloneInto({ active: true, currentWindow: true }, content));
      return {
        warning: !!warning && warning.checkVisibility(),
        restricted: !!status && status.checkVisibility(),
        detail: JSON.stringify({
          display: warning?.style.display,
          enabled: settings?.enabled,
          active: tabs[0]?.url,
        }),
      };
    });
    info(`popup state: ${state.detail}`);
    ok(!state.restricted, "the popup checked a normal page (no restricted-page notice)");
    ok(!state.warning, "no 'Refresh this page to apply protection' warning");
    await send(popup, [{ type: "SET_PROTECTION_STATUS", payload: { enabled: false } }]);
    BrowserTestUtils.removeTab(popupTab);
  });
});

// "Extensions cannot run on this page" (#restrictedPageNotice) is a content-script limit of the
// other browsers. The browser applies the settings on every page a website's content runs in
// (a data: page here, which the extension counts as restricted) and its own pages have nothing
// web-visible, so the notice never shows (extension patch X6). The Details tab lists no
// "Overridden APIs": the engine replaces no page API (X7).
add_task(async function no_content_script_notices() {
  const url = WebExtensionPolicy.getByID(ADDON_ID).getURL("popup/popup.html");
  const loaded = async browser => {
    await BrowserTestUtils.browserLoaded(browser, false, url);
    await SpecialPowers.spawn(browser, [], async () => {
      await ContentTaskUtils.waitForCondition(
        () => content.document.body?.classList.contains("loaded"),
        "the popup initialised"
      );
    });
  };
  for (const page of ["data:text/html,<title>data</title><p>data", "about:preferences"]) {
    await BrowserTestUtils.withNewTab(page, async () => {
      const popupTab = BrowserTestUtils.addTab(gBrowser, url);
      const popup = popupTab.linkedBrowser;
      await loaded(popup);
      const state = await SpecialPowers.spawn(popup, [], async () => {
        // checkPageStatus runs after the settings load; give it the moment the tasks above do.
        await new Promise(r => content.setTimeout(r, 1500));
        const doc = content.document;
        const api = content.wrappedJSObject.browser;
        const tabs = await api.tabs.query(Cu.cloneInto({ active: true, currentWindow: true }, content));
        const notice = doc.getElementById("restrictedPageNotice");
        return {
          active: tabs[0]?.url,
          notice: !!notice && notice.checkVisibility(),
          overriddenApis: !!doc.getElementById("detailAPIs"),
          labels: [...doc.querySelectorAll("#detailsView .detail-label")].map(l => l.textContent.trim()),
        };
      });
      info(`popup on ${state.active}: ${JSON.stringify(state)}`);
      // The add-on can't read a browser page's URL (tabs.query leaves it out), so there it
      // checks that the page in front is one it can't read.
      if (page.startsWith("about:")) {
        is(state.active, undefined, "the popup can't read the browser page's URL");
      } else {
        ok(state.active?.startsWith("data:text/html"), "the popup read the page in front");
      }
      ok(!state.notice, `no "Extensions cannot run on this page" on ${page}`);
      ok(!state.overriddenApis, "the Details tab has no Overridden APIs list");
      Assert.greater(state.labels.length, 0, "the Details tab rendered");
      BrowserTestUtils.removeTab(popupTab);
    });
  }
});
