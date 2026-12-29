/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */
"use strict";
// GeoSpoofLook.sys.mjs: when the look applies, and the default prefs that carry the approved
// settings (branding/geospoof-prefs.js; docs/decisions.md, "The look is WaveFox's attached tabs
// with Lepton's icons, built in").
const Look = ChromeUtils.importESModule("resource:///modules/geospoof/GeoSpoofLook.sys.mjs");
add_task(function look_applies_only_with_a_built_in_theme_and_horizontal_tabs() {
  const on = { enabled: true, verticalTabs: false };
  for (const themeId of [
    "default-theme@mozilla.org",
    "firefox-compact-light@mozilla.org",
    "firefox-compact-dark@mozilla.org",
  ]) {
    Assert.ok(Look.lookApplies({ ...on, themeId }), `${themeId}: applies`);
  }
  Assert.ok(Look.lookApplies({ ...on, themeId: "" }), "no theme pref yet (the default theme): applies");
  for (const themeId of [
    "{d1f41bd3-c7c2-4c9e-9f1a-8c6e9b2d4a10}",
    "firefox-alpenglow@mozilla.org",
    "some-theme@example.com",
  ]) {
    Assert.ok(!Look.lookApplies({ ...on, themeId }), `${themeId}: doesn't apply`);
  }
  Assert.ok(
    !Look.lookApplies({ enabled: true, verticalTabs: true, themeId: "default-theme@mozilla.org" }),
    "vertical tabs: doesn't apply"
  );
  Assert.ok(
    !Look.lookApplies({ enabled: false, verticalTabs: false, themeId: "default-theme@mozilla.org" }),
    "geospoof.look.enabled false: doesn't apply"
  );
});
// The approved settings, with the drag space in full screen too (3; approved 2) so a full-screen
// page gets the size it has without the look.
const APPROVED = {
  "geospoof.look.enabled": true,
  "WaveFox.HorizontalTabs.AttachedTabs": true,
  "WaveFox.HorizontalTabs.AttachedTabs.Shape": 1,
  "WaveFox.Toolbar.Roundings": 3,
  "WaveFox.HorizontalTabs.Tabs.Separators": 1,
  "WaveFox.HorizontalTabs.AttachedTabs.DragSpace": 3,
  "WaveFox.HorizontalTabs.AttachedTabs.Shadows.Mode": 1,
  "WaveFox.Icons": 2,
  "userChrome.icon.panel_full": true,
  "userChrome.icon.library": true,
  "userChrome.icon.panel": true,
  "userChrome.icon.menu": true,
  "userChrome.icon.context_menu": true,
  "userChrome.icon.global_menu": true,
};
add_task(function approved_settings_are_default_prefs() {
  const defaults = Services.prefs.getDefaultBranch("");
  for (const [name, value] of Object.entries(APPROVED)) {
    if (typeof value === "boolean") {
      Assert.equal(defaults.getPrefType(name), Ci.nsIPrefBranch.PREF_BOOL, `${name} is a boolean default`);
      Assert.equal(defaults.getBoolPref(name), value, `${name} defaults to ${value}`);
    } else {
      Assert.equal(defaults.getPrefType(name), Ci.nsIPrefBranch.PREF_INT, `${name} is an integer default`);
      Assert.equal(defaults.getIntPref(name), value, `${name} defaults to ${value}`);
    }
  }
  // Web-visible prefs stay at Firefox's defaults: context paint for pages' SVGs, and nothing
  // that turns right-click menus into themed (non-native) ones.
  Assert.equal(
    defaults.getBoolPref("svg.context-properties.content.enabled"),
    false,
    "svg.context-properties.content.enabled keeps Firefox's default"
  );
  Assert.equal(
    defaults.getPrefType("userChrome.theme.non_native_menu"),
    Ci.nsIPrefBranch.PREF_INVALID,
    "no themed right-click menus"
  );
  Assert.equal(
    defaults.getBoolPref("widget.macos.native-context-menus"),
    true,
    "native macOS context menus"
  );
});
