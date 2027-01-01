/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */
"use strict";
// GeoSpoof Browser's defaults (branding/generate.sh, branding/geospoof-prefs.js): the product
// name in Mozilla's strings, and the prefs that hide promotions for Mozilla's own products.
// Prefs are read on the default branch: the test harness sets user values of its own, and
// Activity Stream sets some defaults only once it starts, so a new tab is opened first.

// Each of these names or promotes a Mozilla product, or would now say something false about
// this one (docs/mozilla-services.md, "Strings").
const PROMO_PREFS_OFF = [
  "browser.preferences.moreFromMozilla",
  "browser.contentblocking.report.show_mobile_app",
  "browser.vpn_promo.enabled",
  "browser.promo.focus.enabled",
  "browser.promo.pin.enabled",
  "browser.newtabpage.activity-stream.asrouter.userprefs.cfr.addons",
  "browser.newtabpage.activity-stream.asrouter.userprefs.cfr.features",
  "browser.aboutwelcome.enabled",
  "browser.newtabpage.activity-stream.feeds.section.topstories",
  "browser.newtabpage.activity-stream.feeds.system.topstories",
  "ui.new-webcompat-reporter.enabled",
  // The new tab's weather box, a partner feature (docs/decisions.md, "The new tab's weather box
  // is off by default"): the classic widget and the Nova one.
  "browser.newtabpage.activity-stream.showWeather",
  "browser.newtabpage.activity-stream.widgets.weather.enabled",
];

add_task(async function brand_terms() {
  const l10n = new Localization(
    ["branding/brand.ftl", "browser/aboutDialog.ftl"],
    true
  );
  is(
    l10n.formatValueSync("aboutdialog-help-user"),
    "GeoSpoof Browser Help",
    "-brand-product-name is GeoSpoof Browser"
  );
  const brand = new Localization(["branding/brand.ftl"], true);
  is(
    brand.formatValueSync("trademarkInfo"),
    "Firefox is a trademark of the Mozilla Foundation in the U.S. and other countries.",
    "trademarkInfo names Mozilla's trademark"
  );
});

add_task(async function promo_prefs_off_by_default() {
  // about:newtab may come from the preloaded browser, so don't wait for a load: wait for
  // Activity Stream to start, which is when it sets its own defaults.
  const { AboutNewTab } = ChromeUtils.importESModule(
    "resource:///modules/AboutNewTab.sys.mjs"
  );
  const tab = await BrowserTestUtils.openNewForegroundTab(
    gBrowser,
    "about:newtab",
    false
  );
  await TestUtils.waitForCondition(
    () => AboutNewTab.activityStream?.initialized,
    "Activity Stream started"
  );
  BrowserTestUtils.removeTab(tab);
  const defaults = Services.prefs.getDefaultBranch("");
  for (const name of PROMO_PREFS_OFF) {
    is(
      defaults.getPrefType(name),
      Ci.nsIPrefBranch.PREF_BOOL,
      `${name} has a boolean default`
    );
    is(defaults.getBoolPref(name, true), false, `${name} defaults to false`);
  }
});
// The app's vendor (product/0014-app-vendor): application.ini's Vendor, which --version prints
// before the name ("Mozilla GeoSpoof 153.9.0esr" before), and which macOS puts in the update
// folder's path, ~/Library/Caches/<Vendor>/updates (nsXREDirProvider::GetUpdateRootDir). With
// Mozilla's vendor this build's updates sat beside Firefox's in ~/Library/Caches/Mozilla.
add_task(async function vendor_is_geospoof() {
  is(Services.appinfo.vendor, "GeoSpoof", "the app's vendor is GeoSpoof");
  if (AppConstants.platform == "macosx") {
    const updates = Services.dirsvc.get("ULibDir", Ci.nsIFile);
    for (const part of ["Caches", "GeoSpoof", "updates"]) {
      updates.append(part);
    }
    const updateRoot = Services.dirsvc.get("UpdRootD", Ci.nsIFile);
    ok(
      updates.contains(updateRoot),
      `the update folder ${updateRoot.path} is under ${updates.path}`
    );
  }
});
// --version prints the vendor only when it differs from the name, so it says "GeoSpoof
// 153.9.0esr", not "GeoSpoof GeoSpoof 153.9.0esr" (stock: "Mozilla Firefox 153.9.0esr").
add_task(async function version_names_geospoof_once() {
  const { Subprocess } = ChromeUtils.importESModule(
    "resource://gre/modules/Subprocess.sys.mjs"
  );
  const proc = await Subprocess.call({
    command: Services.dirsvc.get("XREExeF", Ci.nsIFile).path,
    arguments: ["--version"],
    environmentAppend: true,
  });
  let out = "";
  let chunk;
  while ((chunk = await proc.stdout.readString())) {
    out += chunk;
  }
  await proc.wait();
  is(
    out.trim(),
    `GeoSpoof ${AppConstants.MOZ_APP_VERSION_DISPLAY}`,
    "--version names the app once"
  );
});
// Help links (docs/mozilla-services.md, "Help links"): every "Learn more" link, the Help menu and
// the About dialog's "GeoSpoof Browser Help" open app.support.baseURL followed by a topic name,
// and the Help menu's "Share ideas and feedback" opens app.feedback.baseURL. Mozilla's
// support.mozilla.org and ideas.mozilla.org are about Firefox, so both go to GeoSpoof's help.
const HELP_URL = "https://geospoof.com/support/browser/";
add_task(async function help_links_go_to_geospoof() {
  const defaults = Services.prefs.getDefaultBranch("");
  for (const name of ["app.support.baseURL", "app.feedback.baseURL"]) {
    const value = defaults.getStringPref(name, "");
    is(value, HELP_URL, `${name} defaults to ${HELP_URL}`);
    // The harness gives app.support.baseURL a user value, so the default is formatted here.
    is(Services.urlFormatter.formatURL(value), HELP_URL, `${name} has no placeholder to fill`);
  }
});
// The new tab's wallpapers (product/0012-newtab-wallpapers-without-firefox-category): Mozilla's
// "firefox" category, titled with -brand-product-name and so "GeoSpoof Browser" here, holds
// Firefox's own artwork (its fox) and Wrexham AFC's crest, so it isn't offered. The other
// categories are. Fed the list this build bundles, which still has the category.
add_task(async function newtab_wallpapers_without_firefox_category() {
  const { WallpaperFeed } = ChromeUtils.importESModule(
    "resource://newtab/lib/Wallpapers/WallpaperFeed.sys.mjs"
  );
  const { Utils } = ChromeUtils.importESModule(
    "resource://services-settings/Utils.sys.mjs"
  );
  const { sinon } = ChromeUtils.importESModule(
    "resource://testing-common/Sinon.sys.mjs"
  );
  const records = (
    await (
      await fetch("resource://app/defaults/settings/main/newtab-wallpapers-v2.json")
    ).json()
  ).data;
  const firefox = records.filter(record => record.category == "firefox");
  Assert.greater(firefox.length, 0, "the bundled wallpaper list has a firefox category");
  const sandbox = sinon.createSandbox();
  sandbox.stub(Utils, "baseAttachmentsURL").resolves("https://example.invalid/");
  const feed = new WallpaperFeed();
  const sent = [];
  feed.store = { dispatch: action => sent.push(action) };
  feed.wallpaperClient = { get: async () => records };
  try {
    await feed.updateWallpapers();
  } finally {
    sandbox.restore();
  }
  const data = type => sent.find(action => action.type == type)?.data;
  const wallpapers = data("WALLPAPERS_SET");
  const categories = data("WALLPAPERS_CATEGORY_SET");
  Assert.deepEqual(
    wallpapers.filter(wallpaper => wallpaper.category == "firefox").map(w => w.title),
    [],
    "no wallpaper in the firefox category is offered"
  );
  is(
    wallpapers.length,
    records.length - firefox.length,
    "every other wallpaper is offered"
  );
  ok(!categories.includes("firefox"), "the firefox category isn't listed");
  ok(categories.includes("abstracts"), "the other categories are");
});
// Settings > Privacy, "GeoSpoof data collection and use"
// (product/0013-data-collection-description): Mozilla's "We strive to provide you with choices and
// collect only the minimal data necessary…" would read as GeoSpoof's statement. It says what the
// build does instead: telemetry and usage pings aren't sent (branding/geospoof-prefs.js) and there
// is no crash reporter (mozconfigs/common.mozconfig).
const DATA_COLLECTION_DESCRIPTION =
  "GeoSpoof Browser doesn’t send telemetry, usage pings or crash reports.";
add_task(async function data_collection_description() {
  await BrowserTestUtils.withNewTab("about:preferences#privacy", async browser => {
    const doc = browser.contentDocument;
    await BrowserTestUtils.waitForMutationCondition(
      doc.documentElement,
      { childList: true, subtree: true },
      () => doc.querySelector('[data-l10n-id="data-collection"]')
    );
    const fieldset = doc.querySelector('[data-l10n-id="data-collection"]');
    await doc.l10n.translateElements([fieldset]);
    is(
      fieldset.getAttribute("description"),
      DATA_COLLECTION_DESCRIPTION,
      "Settings says what this build sends"
    );
  });
});
// Mozilla's and Google's services and their defaults here (docs/mozilla-services.md, "Services"):
// Mozilla-account Sync (on, as in Firefox, since 2026-12-31; browser_geospoof_sync.js), the Terms
// of Use prompt with its preonboarding modal (off), and Safe Browsing. Safe Browsing is on exactly
// when the build has a Google Safe Browsing key (docs/decisions.md, 2026-12-28, "Safe Browsing is
// on exactly when the build has a key"): with one, the malware and phishing checks keep Firefox's
// defaults; without, they are off. The download checks are off either way. Either way the client
// id isn't Mozilla's, the phishing list is Google's public one rather than the one licensed to
// Mozilla, the provider lists name only the lists GeoSpoof LLC's key can fetch, and the report
// links go to Google's own forms.
const SAFE_BROWSING_KEY = AppConstants.MOZ_GOOGLE_SAFEBROWSING_API_KEY;
const HAS_SAFE_BROWSING_KEY =
  !!SAFE_BROWSING_KEY &&
  SAFE_BROWSING_KEY.trim() !== "" &&
  SAFE_BROWSING_KEY !== "no-google-safebrowsing-api-key";
const GOOGLE_LISTS = "googpub-phish-proto,goog-malware-proto,goog-unwanted-proto";
const REPORT_ERROR_URL = "https://safebrowsing.google.com/safebrowsing/report_error/?url=";
const SERVICE_DEFAULTS = {
  "identity.fxaccounts.enabled": true,
  "browser.safebrowsing.malware.enabled": HAS_SAFE_BROWSING_KEY,
  "browser.safebrowsing.phishing.enabled": HAS_SAFE_BROWSING_KEY,
  "browser.safebrowsing.downloads.enabled": false,
  "browser.safebrowsing.downloads.remote.enabled": false,
  "browser.safebrowsing.id": "GeoSpoofBrowser",
  "urlclassifier.phishTable": "googpub-phish-proto,moztest-phish-simple",
  "browser.safebrowsing.provider.google4.lists": GOOGLE_LISTS,
  "browser.safebrowsing.provider.google5.lists": GOOGLE_LISTS,
  "browser.safebrowsing.reportPhishURL":
    "https://safebrowsing.google.com/safebrowsing/report_phish/?url=",
  "browser.safebrowsing.provider.google.reportPhishMistakeURL": REPORT_ERROR_URL,
  "browser.safebrowsing.provider.google.reportMalwareMistakeURL": REPORT_ERROR_URL,
  "browser.safebrowsing.provider.google4.reportPhishMistakeURL": REPORT_ERROR_URL,
  "browser.safebrowsing.provider.google4.reportMalwareMistakeURL": REPORT_ERROR_URL,
  "browser.safebrowsing.provider.google5.reportPhishMistakeURL": REPORT_ERROR_URL,
  "browser.safebrowsing.provider.google5.reportMalwareMistakeURL": REPORT_ERROR_URL,
  "termsofuse.bypassNotification": true,
  "browser.preonboarding.enabled": false,
};
add_task(async function service_prefs_by_default() {
  info(`This build ${HAS_SAFE_BROWSING_KEY ? "has" : "has no"} Safe Browsing key`);
  const defaults = Services.prefs.getDefaultBranch("");
  for (const [name, want] of Object.entries(SERVICE_DEFAULTS)) {
    const type = defaults.getPrefType(name);
    let got;
    if (type === Ci.nsIPrefBranch.PREF_BOOL) {
      got = defaults.getBoolPref(name);
    } else if (type === Ci.nsIPrefBranch.PREF_STRING) {
      got = defaults.getStringPref(name);
    } else {
      got = `no default (type ${type})`;
    }
    is(got, want, `${name} defaults to ${JSON.stringify(want)}`);
  }
});
// Search partner codes (product/0007-search-without-partner-codes): no app-provided engine sends
// the revenue code Mozilla's search config gives it. The parameters the config fills with
// "{partnerCode}" are read from the bundled config for each engine.
add_task(async function search_without_partner_codes() {
  const { SearchService } = ChromeUtils.importESModule(
    "moz-src:///toolkit/components/search/SearchService.sys.mjs"
  );
  await SearchService.init();
  const config = await (
    await fetch("resource://app/defaults/settings/main/search-config-v2.json")
  ).json();
  const partnerParams = new Map();
  const collect = (id, urls) => {
    for (const param of urls?.search?.params ?? []) {
      if (
        param.value == "{partnerCode}" ||
        param.enterpriseValue == "{partnerCode}"
      ) {
        partnerParams.get(id).add(param.name);
      }
    }
  };
  for (const record of config.data) {
    if (record.recordType != "engine") {
      continue;
    }
    partnerParams.set(record.identifier, new Set());
    collect(record.identifier, record.base?.urls);
    for (const variant of record.variants ?? []) {
      collect(record.identifier, variant.urls);
      for (const sub of variant.subVariants ?? []) {
        collect(record.identifier, sub.urls);
      }
    }
  }
  const engines = await SearchService.getAppProvidedEngines();
  Assert.greater(engines.length, 0, "there are app-provided engines");
  let withCodes = 0;
  for (const engine of engines) {
    is(engine.partnerCode, "", `${engine.id}: partnerCode is empty`);
    const names = partnerParams.get(engine.id) ?? new Set();
    if (names.size) {
      withCodes++;
    }
    const submission = engine.getSubmission("test");
    const params = new URLSearchParams(
      submission.postData
        ? NetUtil.readInputStreamToString(
            submission.postData,
            submission.postData.available()
          )
        : submission.uri.query
    );
    for (const name of names) {
      ok(
        !params.has(name),
        `${engine.id}: ${submission.uri.spec} has no ${name} (the config's {partnerCode} parameter)`
      );
    }
  }
  Assert.greater(withCodes, 0, "at least one engine has a partner code in the config");
});
// Report Broken Site sends a report about this browser to Mozilla's webcompat.com, so its menu
// items are hidden while ui.new-webcompat-reporter.enabled is false, the default here
// (product/0011-report-broken-site-hidden). Without the patch that pref only swaps Mozilla's
// reporting form for a webcompat.com tab. On a reportable page, so the items would otherwise be
// shown and enabled: the ☰ menu's button, the Help menu's item (which the ☰ menu's Help view
// copies) and the protections panel's button all follow cmd_reportBrokenSite.
add_task(async function report_broken_site_hidden() {
  const { ReportBrokenSite } = ChromeUtils.importESModule(
    "moz-src:///browser/components/reportbrokensite/ReportBrokenSite.sys.mjs"
  );
  // The ☰ menu's button takes the command's state only once it is rendered, so it is read with
  // the menu open; opening it runs the same update (ReportBrokenSite.updateParentMenu).
  const appMenuShows = async () => {
    const shown = BrowserTestUtils.waitForPopupEvent(PanelUI.panel, "shown");
    PanelUI.show();
    await shown;
    const button = PanelMultiView.getViewNode(document, "appMenu-report-broken-site-button");
    const visible = button.checkVisibility();
    const hidden = BrowserTestUtils.waitForPopupEvent(PanelUI.panel, "hidden");
    PanelUI.hide();
    await hidden;
    return visible;
  };
  const shown = async browser => {
    ReportBrokenSite.enableOrDisableMenuitems(browser);
    return {
      command: !document.getElementById("cmd_reportBrokenSite").hidden,
      helpMenu: !document.getElementById("help_reportBrokenSite").hidden,
      appMenu: await appMenuShows(),
    };
  };
  await BrowserTestUtils.withNewTab("https://example.com/", async browser => {
    Assert.deepEqual(
      await shown(browser),
      { command: false, helpMenu: false, appMenu: false },
      "Report Broken Site is hidden by default"
    );
    await SpecialPowers.pushPrefEnv({ set: [["ui.new-webcompat-reporter.enabled", true]] });
    Assert.deepEqual(
      await shown(browser),
      { command: true, helpMenu: true, appMenu: true },
      "true brings Mozilla's reporter back"
    );
    await SpecialPowers.popPrefEnv();
    Assert.deepEqual(
      await shown(browser),
      { command: false, helpMenu: false, appMenu: false },
      "and false hides it again"
    );
  });
});
