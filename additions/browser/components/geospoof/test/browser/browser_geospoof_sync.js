/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */
"use strict";
// Mozilla-account Sync is on (docs/decisions.md, 2026-12-31, "Mozilla-account Sync is on"). These
// tasks check what can be checked without a real Mozilla account: the account UI is there, it
// opens Mozilla's sign-in page, its strings describe this browser truthfully
// (product/0015-sync-strings), Sync says who it is, and Sync can't change the defaults this build
// sets apart from Firefox's, in this browser or in the user's other Firefox.
const { HttpServer } = ChromeUtils.importESModule(
  "resource://testing-common/httpd.sys.mjs"
);
add_setup(async function () {
  // gSync.init() runs from an idle callback; make sure it has run.
  gSync.init();
  // Settings > Sync stores the device's default name the first time it's shown.
  const deviceNamePref = "identity.fxaccounts.account.device.name";
  if (!Services.prefs.prefHasUserValue(deviceNamePref)) {
    registerCleanupFunction(() => Services.prefs.clearUserPref(deviceNamePref));
  }
});
add_task(async function account_ui_reachable() {
  ok(
    !document.documentElement.hasAttribute("fxadisabled"),
    "the window's account UI is enabled"
  );
  is(
    document.documentElement.getAttribute("fxatoolbarmenu"),
    "visible",
    "the toolbar's account button is shown"
  );
  ok(!document.getElementById("sync-setup").hidden, "Tools > Sign in is shown");
  // The ☰ menu's account item opens Mozilla's sign-in page. The test catches the URL rather than
  // loading it; the harness points identity.fxaccounts.remote.root at its own server, so the
  // page's origin is compared with the build's default, Mozilla's accounts.firefox.com.
  const shown = BrowserTestUtils.waitForPopupEvent(PanelUI.panel, "shown");
  PanelUI.show();
  await shown;
  const status = PanelMultiView.getViewNode(document, "appMenu-fxa-status2");
  ok(status.checkVisibility(), "the ☰ menu shows the account item");
  const original = window.switchToTabHavingURI;
  let opened;
  const signInPage = new Promise(resolve => {
    window.switchToTabHavingURI = url => resolve(url);
  });
  try {
    PanelMultiView.getViewNode(document, "appMenu-fxa-label2").click();
    opened = new URL(await signInPage);
  } finally {
    window.switchToTabHavingURI = original;
  }
  const defaults = Services.prefs.getDefaultBranch("");
  const root = new URL(defaults.getStringPref("identity.fxaccounts.remote.root"));
  is(root.origin, "https://accounts.firefox.com", "the build's account server is Mozilla's");
  is(
    opened.origin,
    new URL(Services.prefs.getStringPref("identity.fxaccounts.remote.root")).origin,
    "the item opens the account server's page"
  );
  is(opened.searchParams.get("service"), "sync", "to sign in to Sync");
  is(
    opened.searchParams.get("context"),
    defaults.getStringPref("identity.fxaccounts.contextParam"),
    "with Firefox's sign-in context"
  );
  if (PanelUI.panel.state == "open") {
    const hidden = BrowserTestUtils.waitForPopupEvent(PanelUI.panel, "hidden");
    PanelUI.hide();
    await hidden;
  }
  await BrowserTestUtils.withNewTab("about:preferences#sync", async browser => {
    const doc = browser.contentDocument;
    await TestUtils.waitForCondition(
      () => doc.querySelector('setting-group[groupid="account"] #noFxaAccount'),
      "Settings' account section is built"
    );
    const placeholder = doc.querySelector('setting-group[groupid="account"] #noFxaAccount');
    ok(
      BrowserTestUtils.isVisible(placeholder),
      "Settings > Sync shows the signed-out account section"
    );
    const signIn = doc.querySelector('setting-group[groupid="account"] #noFxaSignIn');
    ok(signIn && BrowserTestUtils.isVisible(signIn), "with its Sign in button");
  });
});
// Each message the account UI shows that, with { -brand-product-name } = GeoSpoof Browser, would
// say something false: a GeoSpoof account to sign in to, GeoSpoof Browser on a phone, or "GeoSpoof"
// (also GeoSpoof's iOS app) as where the data is. en-US only, like the brand terms.
const SYNC_STRINGS = [
  ["browser/appmenu.ftl", "appmenuitem-fxa-sign-in", null, "Sign in to sync"],
  ["browser/menubar.ftl", "menu-tools-fxa-re-auth", "label", "Reconnect to your account…"],
  [
    "browser/preferences/fxaPairDevice.ftl",
    "fxa-qrcode-pair-title",
    null,
    "Sync with Firefox on your phone or tablet",
  ],
  [
    "browser/preferences/fxaPairDevice.ftl",
    "fxa-qrcode-pair-step1",
    null,
    "1. Open Firefox on your mobile device.",
  ],
  [
    "browser/firefoxView.ftl",
    "firefoxview-syncedtabs-signin-header-2",
    null,
    "Your tabs on all your devices",
  ],
  [
    "browser/firefoxView.ftl",
    "firefoxview-syncedtabs-adddevice-description-2",
    null,
    'Sign in on your phone or another computer to see tabs here. Learn how to <a data-l10n-name="url">connect additional devices</a>.',
  ],
  [
    "browser/firefoxView.ftl",
    "firefoxview-syncedtabs-adddevice-primarybutton",
    null,
    "Try Firefox for mobile",
  ],
  [
    "browser/preferences/preferences.ftl",
    "account-placeholder2",
    "description",
    "Sign in and keep your data private, encrypted, and instantly accessible on all your devices.",
  ],
];
add_task(async function account_strings() {
  for (const [file, id, attribute, want] of SYNC_STRINGS) {
    const l10n = new Localization(["branding/brand.ftl", file], true);
    const [message] = l10n.formatMessagesSync([{ id }]);
    const got = attribute
      ? message?.attributes?.find(a => a.name == attribute)?.value
      : message?.value;
    is(got, want, `${id}${attribute ? "." + attribute : ""}`);
  }
});
// Sync's requests to Mozilla's storage servers carry Sync's own user agent, which starts with
// Services.appinfo.name (services/sync/modules/util.sys.mjs). Mozilla's account and token servers
// get the browser's own user agent, Firefox's (product/0001), as every Firefox's do. Measured here
// against a local server with Sync's own request classes, as the header is sent.
add_task(async function sync_names_geospoof() {
  const seen = new Map();
  const server = new HttpServer();
  server.registerPrefixHandler("/", (request, response) => {
    seen.set(request.path, request.getHeader("User-Agent"));
    response.setStatusLine(request.httpVersion, 200, "OK");
    response.setHeader("Content-Type", "application/json", false);
    response.write("{}");
  });
  server.start(-1);
  const base = `http://localhost:${server.identity.primaryPort}`;
  try {
    const { Resource } = ChromeUtils.importESModule(
      "resource://services-sync/resource.sys.mjs"
    );
    const { TokenServerClient } = ChromeUtils.importESModule(
      "resource://services-common/tokenserverclient.sys.mjs"
    );
    const { FxAccountsClient } = ChromeUtils.importESModule(
      "resource://gre/modules/FxAccountsClient.sys.mjs"
    );
    await new Resource(`${base}/storage/1.5/1/info/collections`).get();
    await new TokenServerClient()
      .getTokenUsingOAuth(`${base}/token/1.0/sync/1.5`, "not-a-token")
      .catch(() => {});
    await new FxAccountsClient(`${base}/auth/v1`).accountStatus("0").catch(() => {});
  } finally {
    await new Promise(resolve => server.stop(resolve));
  }
  const storage = seen.get("/storage/1.5/1/info/collections");
  info(`Sync storage request: ${storage}`);
  ok(
    storage?.startsWith(`GeoSpoof/${Services.appinfo.version} (`),
    "Sync's storage requests name GeoSpoof and its version"
  );
  ok(
    new RegExp(`\\) FxSync/[0-9.]+\\.${Services.appinfo.appBuildID}\\.desktop$`).test(storage),
    "and Sync's version, the build id and the device type"
  );
  const browserUA = Cc["@mozilla.org/network/protocol;1?name=http"].getService(
    Ci.nsIHttpProtocolHandler
  ).userAgent;
  info(`Token and account server requests: ${seen.get("/token/1.0/sync/1.5")}`);
  is(seen.get("/token/1.0/sync/1.5"), browserUA, "the token server gets the browser's user agent");
  is(
    seen.get("/auth/v1/account/status"),
    browserUA,
    "the account server gets the browser's user agent"
  );
  const { getFxAccountsSingleton } = ChromeUtils.importESModule(
    "resource://gre/modules/FxAccounts.sys.mjs"
  );
  const deviceName = getFxAccountsSingleton().device.getDefaultLocalName();
  info(`Default device name: ${deviceName}`);
  ok(deviceName.includes("’s GeoSpoof on "), "the device registers as GeoSpoof");
});
// Prefs this build turns off where Firefox has them on, which Firefox's Sync would otherwise sync
// (a services.sync.prefs.sync.<name> pref exists in firefox.js). Sync sends a pref at its default
// as "no value", and a device receiving that clears its own setting, so without this a user who
// turned studies or sponsored content off in Firefox would find it on again after GeoSpoof Browser
// synced (services/sync/modules/engines/prefs.sys.mjs, _getAllPrefs and _setAllPrefs).
const NOT_SYNCED = [
  "app.shield.optoutstudies.enabled",
  "nimbus.rollouts.enabled",
  "browser.newtabpage.activity-stream.asrouter.userprefs.cfr.addons",
  "browser.newtabpage.activity-stream.asrouter.userprefs.cfr.features",
  "browser.newtabpage.activity-stream.feeds.section.topstories",
  "browser.newtabpage.activity-stream.showSponsored",
  "browser.newtabpage.activity-stream.showSponsoredTopSites",
  "browser.safebrowsing.downloads.enabled",
];
add_task(async function geospoof_defaults_not_synced() {
  const { Service } = ChromeUtils.importESModule(
    "resource://services-sync/service.sys.mjs"
  );
  await Service.promiseInitialized;
  const store = Service.engineManager.get("prefs")._store;
  // Building the upload marks each user-set synced pref as seen (a sync-seen pref); undone after.
  const seenBranch = "services.sync.prefs.sync-seen.";
  const seenBefore = new Set(
    Services.prefs.getChildList(seenBranch).filter(n => Services.prefs.prefHasUserValue(n))
  );
  registerCleanupFunction(() => {
    for (const name of Services.prefs.getChildList(seenBranch)) {
      if (!seenBefore.has(name)) {
        Services.prefs.clearUserPref(name);
      }
    }
  });
  const outgoing = store._getAllPrefs();
  ok("browser.startup.homepage" in outgoing, "Sync's prefs engine syncs Firefox's prefs");
  for (const name of NOT_SYNCED) {
    ok(!(name in outgoing), `${name} isn't in what this browser uploads`);
  }
  // Another device sends the opposite of each value here. (The harness's profile sets some of
  // these as user values, so the test compares values rather than looking for a user value.)
  const before = Object.fromEntries(NOT_SYNCED.map(n => [n, Services.prefs.getBoolPref(n)]));
  const incoming = {};
  for (const name of NOT_SYNCED) {
    incoming[`services.sync.prefs.sync.${name}`] = null;
    incoming[name] = !before[name];
  }
  try {
    await store._setAllPrefs(incoming);
    for (const name of NOT_SYNCED) {
      is(Services.prefs.getBoolPref(name), before[name], `${name} isn't changed by another device`);
    }
  } finally {
    for (const name of NOT_SYNCED) {
      if (Services.prefs.getBoolPref(name) !== before[name]) {
        Services.prefs.setBoolPref(name, before[name]);
      }
    }
  }
});
