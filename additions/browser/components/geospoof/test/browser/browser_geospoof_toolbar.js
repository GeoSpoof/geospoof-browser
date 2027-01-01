/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */
"use strict";
// The toolbar button shows the city and its local time (docs/decisions.md, "The toolbar button
// shows the city and its local time"): a label inside the add-on's own button, following the
// selected tab, shown only in a toolbar, with our tooltip while it shows, and never a change to
// the toolbar's height or the size a page gets.
const Engine = ChromeUtils.importESModule("resource:///modules/geospoof/GeoSpoofEngine.sys.mjs");
const Display = ChromeUtils.importESModule("resource:///modules/geospoof/GeoSpoofDisplay.sys.mjs");
const Resolver = ChromeUtils.importESModule("resource:///modules/geospoof/GeoSpoofResolver.sys.mjs");
const { ExtensionCommon } = ChromeUtils.importESModule("resource://gre/modules/ExtensionCommon.sys.mjs");
const ADDON = "browser@geospoof.com";
const WIDGET = "browser_geospoof_com-browser-action";
const PARIS = { short: "Paris", full: "Paris, France" };
const TOKYO = { short: "Tokyo", full: "Tokyo, Japan" };
const TIME = /^\d{1,2}:\d{2} [AP]M$/;
const SITE = "https://example.com/";

const [TOKYO_SITE] = Resolver.validateSiteLocations([
  {
    id: "1",
    kind: "location",
    patterns: ["example.com"],
    location: { latitude: 35.6762, longitude: 139.6503, accuracy: 45 },
    timezone: { identifier: "Asia/Tokyo", offset: 540, dstOffset: 540 },
    locationName: { city: "Tokyo", country: "Japan", displayName: "Tokyo, Japan" },
    label: null,
    updatedAt: 1700000000000,
  },
]);

function identity(timezone, latitude, longitude) {
  return {
    timezone,
    languages: null,
    position: { latitude, longitude, accuracy: 30 },
    geolocationPrompt: "none",
  };
}

function policy({ enabled = true, main = PARIS, vpnSync = false, display = true, denylist = [] } = {}) {
  const p = {
    version: 1,
    revision: 1,
    settings: {
      enabled,
      scopeMode: denylist.length ? "denylist" : "all",
      allowlist: [],
      denylist,
      siteLocations: [TOKYO_SITE],
      proFeaturesBlocked: false,
    },
    siteGroups: {},
    identities: {
      main: main ? identity("Europe/Paris", 48.8566, 2.3522) : null,
      sites: { 1: identity("Asia/Tokyo", 35.6762, 139.6503) },
    },
  };
  if (display) {
    p.display = { main: main && { ...main }, vpnSync, sites: { 1: { ...TOKYO } } };
  }
  return p;
}

async function setDisplay(options) {
  const published = TestUtils.topicObserved("geospoof-display-refresh");
  await Engine.setPolicy(policy(options), ADDON);
  await published;
}

/** ICU's narrow no-break space before AM/PM, and Fluent's isolation marks, as plain text. */
const norm = s => (typeof s === "string" ? s.replace(/\u202f/g, " ").replace(/[\u2068\u2069]/g, "") : s);

function parts(win = window) {
  const node = win.document.getElementById(WIDGET);
  const button = node.querySelector(".unified-extensions-item-action-button");
  return { node, button, icon: button.querySelector(".toolbarbutton-icon") };
}

/** What the button shows: the label's city and time (null when hidden), the tooltip, the pin. */
function label(win = window) {
  const { node, button, icon } = parts(win);
  const place = button.querySelector(".geospoof-toolbar-place");
  const shown = !!place && place.checkVisibility();
  const time = place?.querySelector(".geospoof-toolbar-time");
  return {
    shown,
    city: shown ? (place.querySelector(".geospoof-toolbar-city")?.textContent ?? null) : null,
    time: shown && time?.checkVisibility() ? norm(time.textContent) : null,
    kind: node.getAttribute("geospoof-kind"),
    tooltip: norm(button.getAttribute("tooltiptext")),
    iconFilter: win.getComputedStyle(icon).filter,
  };
}

async function waitForLabel(check, what, win = window) {
  let got;
  await TestUtils.waitForCondition(() => check((got = label(win))), what);
  return got;
}

function sizes(win = window) {
  const nav = win.document.getElementById("nav-bar").getBoundingClientRect();
  const r = win.gBrowser.selectedBrowser.getBoundingClientRect();
  return { nav: nav.height, browser: `${r.width}x${r.height}` };
}

let extensionTooltip;
let originalPlacement;

add_setup(async function () {
  is(ExtensionCommon.makeWidgetId(ADDON) + "-browser-action", WIDGET, "the widget id the CSS uses");
  await TestUtils.waitForCondition(() => document.getElementById(WIDGET), "the GeoSpoof button exists");
  originalPlacement = CustomizableUI.getPlacementOfWidget(WIDGET);
  if (originalPlacement?.area !== CustomizableUI.AREA_NAVBAR) {
    CustomizableUI.addWidgetToArea(WIDGET, CustomizableUI.AREA_NAVBAR);
  }
  Engine._resetForTesting();
  await TestUtils.waitForCondition(() => !label().shown, "no label without a policy");
  extensionTooltip = label().tooltip;
  ok(extensionTooltip && !extensionTooltip.startsWith("GeoSpoof: "), `the add-on's own tooltip: ${extensionTooltip}`);
  registerCleanupFunction(async () => {
    await Display._tickForTesting(null);
    Engine._resetForTesting();
    if (originalPlacement) {
      CustomizableUI.addWidgetToArea(WIDGET, originalPlacement.area, originalPlacement.position);
    }
  });
});

add_task(async function city_time_and_tooltip() {
  await setDisplay();
  const got = await waitForLabel(l => l.shown && l.city === "Paris" && TIME.test(l.time ?? ""), "Paris and a time");
  is(got.tooltip, "GeoSpoof: Paris, France", "the tooltip names the full place");
  is(got.kind, "on", "kind on");
  ok(!/grayscale/.test(got.iconFilter), "the pin is in colour");

  await setDisplay({ vpnSync: true });
  await waitForLabel(
    l => l.shown && l.city === "Paris" && l.tooltip === "GeoSpoof: Paris, France, synced with your VPN",
    "the VPN tooltip"
  );
});

add_task(async function follows_the_selected_tab() {
  await setDisplay();
  const first = gBrowser.selectedTab;
  await waitForLabel(l => l.city === "Paris", "Paris on the first tab");
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, SITE);
  let got = await waitForLabel(l => l.shown && l.city === "Tokyo", "Tokyo on example.com");
  ok(TIME.test(got.time ?? ""), `with a time (${got.time})`);
  is(got.tooltip, "GeoSpoof: Tokyo, Japan on example.com", "the site's tooltip");
  is(got.kind, "site", "kind site");

  gBrowser.selectedTab = first;
  got = await waitForLabel(l => l.city === "Paris", "Paris again on the first tab");
  is(got.tooltip, "GeoSpoof: Paris, France", "the main tooltip again");

  gBrowser.selectedTab = tab;
  await waitForLabel(l => l.city === "Tokyo", "Tokyo again");
  await setDisplay({ denylist: ["example.com"] });
  got = await waitForLabel(l => l.shown && l.city === "Off", "Off on a site out of scope");
  is(got.time, null, "no time while off");
  is(got.tooltip, "GeoSpoof: Off on example.com", "the out-of-scope tooltip");
  ok(/grayscale/.test(got.iconFilter), `the pin is grey (${got.iconFilter})`);
  BrowserTestUtils.removeTab(tab);
});

add_task(async function off_first_and_no_display() {
  await setDisplay({ enabled: false });
  let got = await waitForLabel(l => l.shown && l.city === "Off", "Off");
  is(got.time, null, "no time while off");
  is(got.tooltip, "GeoSpoof: Off", "the off tooltip");
  is(got.kind, "off", "kind off");
  ok(/grayscale/.test(got.iconFilter), `the pin is grey (${got.iconFilter})`);

  await setDisplay({ main: null });
  got = await waitForLabel(l => !l.shown, "no label before a place is chosen");
  is(got.kind, null, "no kind");
  is(got.tooltip, extensionTooltip, "the add-on's own tooltip");
  ok(!/grayscale/.test(got.iconFilter), "the pin is in colour");

  await setDisplay();
  await waitForLabel(l => l.shown, "the label again");
  await setDisplay({ display: false });
  got = await waitForLabel(l => !l.shown, "no label without display");
  is(got.kind, null, "no kind");
  is(got.tooltip, extensionTooltip, "the add-on's own tooltip is back");
});

add_task(async function the_tooltip_survives_the_addon_writing_its_own() {
  await setDisplay();
  await waitForLabel(l => l.tooltip === "GeoSpoof: Paris, France", "our tooltip");
  const { button } = parts();
  button.setAttribute("tooltiptext", "Written by the add-on");
  await waitForLabel(l => l.tooltip === "GeoSpoof: Paris, France", "ours again after the add-on's write");
  await setDisplay({ display: false });
  await waitForLabel(l => !l.shown && l.tooltip === "Written by the add-on", "the add-on's latest title on removal");
  button.setAttribute("tooltiptext", extensionTooltip);
});

add_task(async function badge_hidden_only_while_the_label_shows() {
  const { button } = parts();
  const badgeBefore = button.getAttribute("badge");
  const badge = () => button.querySelector(".toolbarbutton-badge");
  await setDisplay();
  await waitForLabel(l => l.shown, "the label");
  button.setAttribute("badge", "9");
  ok(!badge().checkVisibility(), "no badge beside the label");
  await setDisplay({ display: false });
  await waitForLabel(l => !l.shown, "no label");
  button.setAttribute("badge", "9");
  ok(badge().checkVisibility(), "the badge shows without the label");
  if (badgeBefore === null) {
    button.removeAttribute("badge");
  } else {
    button.setAttribute("badge", badgeBefore);
  }
});

add_task(async function only_in_a_toolbar() {
  await setDisplay();
  await waitForLabel(l => l.shown, "the label in the nav bar");
  CustomizableUI.addWidgetToArea(WIDGET, CustomizableUI.AREA_ADDONS);
  let got = await waitForLabel(l => !l.shown && l.kind === null, "no label in the extensions panel");
  is(got.tooltip, extensionTooltip, "the add-on's own tooltip in the panel");
  CustomizableUI.addWidgetToArea(WIDGET, CustomizableUI.AREA_NAVBAR);
  got = await waitForLabel(l => l.shown && l.city === "Paris", "the label back in the nav bar");
  is(got.tooltip, "GeoSpoof: Paris, France", "our tooltip back");
});

add_task(async function the_time_ticks() {
  await setDisplay();
  await waitForLabel(l => l.shown, "the label");
  await Display._tickForTesting(new Date("2026-12-31T20:42:00Z"));
  await waitForLabel(l => l.time === "9:42 PM", "9:42 PM in Paris");
  await Display._tickForTesting(new Date("2026-12-31T07:05:00Z"));
  await waitForLabel(l => l.time === "8:05 AM", "8:05 AM in Paris");
  await Display._tickForTesting(null);
});

add_task(async function sizes_do_not_change() {
  await setDisplay({ display: false });
  await waitForLabel(l => !l.shown, "no label");
  const none = sizes();
  await setDisplay();
  await waitForLabel(l => l.shown && l.city === "Paris", "Paris");
  Assert.deepEqual(sizes(), none, "Paris: the same nav bar height and page size");
  const long = "Llanfairpwllgwyngyllgogerychwyrndrobwll!";
  is(long.length, 40, "a 40-character city");
  await setDisplay({ main: { short: long, full: `${long}, United Kingdom` } });
  await waitForLabel(l => l.shown && l.city === long, "the long city");
  Assert.deepEqual(sizes(), none, "a 40-character city: the same nav bar height and page size");
  const city = parts().button.querySelector(".geospoof-toolbar-city");
  const em = parseFloat(window.getComputedStyle(city).fontSize);
  Assert.lessOrEqual(city.getBoundingClientRect().width, 12 * em + 0.5, "the city is capped at 12em");
});
