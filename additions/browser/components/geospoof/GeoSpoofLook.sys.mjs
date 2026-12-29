/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */
/**
 * GeoSpoof Browser's look (docs/decisions.md, "The look is WaveFox's attached tabs with Lepton's
 * icons, built in"). Parent process only.
 *
 * Adds look/geospoof-look.css (WaveFox and Lepton, see its header) to every browser window as a
 * user sheet, the origin a profile's userChrome.css has, so the approved stylesheet cascades as it
 * did there. A per-window sheet styles that window's chrome document only, never a web page. The
 * sheet lives in its own chrome package, chrome://geospoof-look/, which jar.mn registers without
 * contentaccessible, so a page can't load it (chrome://browser/content/ would be loadable).
 *
 * The look applies only while lookApplies() says so: geospoof.look.enabled is true, vertical tabs
 * are off (WaveFox's vertical-tab modules aren't shipped) and the active theme is one of Firefox's
 * built-in themes the stylesheet was written for. Anything else gets Firefox's own look, so a
 * user's own theme never meets a half-styled window. The sheet is added before a window is first
 * shown and added or removed live when any of those prefs changes.
 */
export const LOOK_URL = "chrome://geospoof-look/content/geospoof-look.css";
export const PREF_ENABLED = "geospoof.look.enabled";
const PREF_VERTICAL_TABS = "sidebar.verticalTabs";
const PREF_THEME = "extensions.activeThemeID";
/** The themes WaveFox's stylesheet tests for with -moz-pref("extensions.activeThemeID", …). */
export const BUILT_IN_THEMES = Object.freeze([
  "default-theme@mozilla.org",
  "firefox-compact-light@mozilla.org",
  "firefox-compact-dark@mozilla.org",
]);
const DEFAULT_THEME = BUILT_IN_THEMES[0];
/**
 * Whether the look applies. `themeId` is extensions.activeThemeID; an empty value is the default
 * theme (the add-on manager writes the pref only once a theme is enabled, and its fallback is
 * the default theme: XPIDatabase.sys.mjs addonChanged()).
 */
export function lookApplies({ enabled, verticalTabs, themeId }) {
  return enabled === true && verticalTabs !== true && BUILT_IN_THEMES.includes(themeId || DEFAULT_THEME);
}
function currentState() {
  return {
    enabled: Services.prefs.getBoolPref(PREF_ENABLED, false),
    verticalTabs: Services.prefs.getBoolPref(PREF_VERTICAL_TABS, false),
    themeId: Services.prefs.getStringPref(PREF_THEME, ""),
  };
}
let sheet = null;
const styled = new WeakSet();
function update(win, applies) {
  const utils = win.windowUtils;
  if (applies && !styled.has(win)) {
    sheet ??= Cc["@mozilla.org/content/style-sheet-service;1"]
      .getService(Ci.nsIStyleSheetService)
      .preloadSheet(Services.io.newURI(LOOK_URL), Ci.nsIStyleSheetService.USER_SHEET);
    utils.addSheet(sheet, Ci.nsIDOMWindowUtils.USER_SHEET);
    styled.add(win);
  } else if (!applies && styled.has(win)) {
    utils.removeSheetUsingURIString(LOOK_URL, Ci.nsIDOMWindowUtils.USER_SHEET);
    styled.delete(win);
  }
}
function updateAll() {
  const applies = lookApplies(currentState());
  for (const win of Services.wm.getEnumerator("navigator:browser")) {
    if (!win.closed) {
      update(win, applies);
    }
  }
}
/** Whether the look's sheet is on a window; for tests. */
export function isStyled(win) {
  return styled.has(win);
}
let started = false;
function startup() {
  if (started) {
    return;
  }
  started = true;
  Services.obs.addObserver(win => update(win, lookApplies(currentState())), "browser-window-before-show");
  for (const pref of [PREF_ENABLED, PREF_VERTICAL_TABS, PREF_THEME]) {
    Services.prefs.addObserver(pref, updateAll);
  }
  updateAll();
}
export class GeoSpoofLookStartup {
  observe(_subject, topic) {
    if (topic === "profile-after-change") {
      startup();
    }
  }
}
GeoSpoofLookStartup.prototype.QueryInterface = ChromeUtils.generateQI(["nsIObserver"]);
