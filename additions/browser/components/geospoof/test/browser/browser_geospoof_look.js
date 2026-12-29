/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */
"use strict";
// GeoSpoofLook.sys.mjs: the look's sheet is on every browser window while it applies, comes off
// and back live when geospoof.look.enabled, the theme or vertical tabs change, and never changes
// the size a page gets (docs/decisions.md, "The look is WaveFox's attached tabs with Lepton's
// icons, built in"). The leak suite's look-size test measures the size in a real window too:
// maximized, full screen and first launch.
const Look = ChromeUtils.importESModule("resource:///modules/geospoof/GeoSpoofLook.sys.mjs");
/**
 * What the look changes in a window, read from computed styles: a Lepton custom property on the
 * root and WaveFox's attached-tab shape on the selected tab's background.
 */
function lookMarks(win) {
  const root = win.getComputedStyle(win.document.documentElement);
  const background = win.gBrowser.selectedTab.querySelector(".tab-background");
  return {
    styled: Look.isStyled(win),
    leptonIcon: root.getPropertyValue("--uc-tab-icon").trim() !== "",
    tabShape: win.getComputedStyle(background).clipPath,
  };
}
function browserSize(win) {
  const r = win.gBrowser.selectedBrowser.getBoundingClientRect();
  return `${r.width}x${r.height}`;
}
async function setLookEnabled(value) {
  await SpecialPowers.pushPrefEnv({ set: [[Look.PREF_ENABLED, value]] });
}
add_task(async function first_window_has_the_look() {
  const marks = lookMarks(window);
  ok(marks.styled, "the test's first window got the sheet before it was shown");
  ok(marks.leptonIcon, "Lepton's icons stylesheet applies");
  isnot(marks.tabShape, "none", "WaveFox's attached-tab shape applies");
});
add_task(async function new_windows_and_the_pref() {
  const win = await BrowserTestUtils.openNewBrowserWindow();
  const on = lookMarks(win);
  ok(on.styled && on.leptonIcon, "a new window has the look");
  await setLookEnabled(false);
  const off = lookMarks(win);
  ok(!off.styled && !off.leptonIcon, "geospoof.look.enabled false removes the look live");
  isnot(off.tabShape, on.tabShape, "the tab shape changes with it");
  ok(!lookMarks(window).styled, "from every window");
  const plain = await BrowserTestUtils.openNewBrowserWindow();
  ok(!lookMarks(plain).styled, "a window opened with the look off doesn't get it");
  await BrowserTestUtils.closeWindow(plain);
  await SpecialPowers.popPrefEnv();
  const back = lookMarks(win);
  ok(back.styled && back.leptonIcon, "true restores it");
  is(back.tabShape, on.tabShape, "with the same tab shape");
  await BrowserTestUtils.closeWindow(win);
});
add_task(async function another_theme_gets_firefoxs_look() {
  const theme = ExtensionTestUtils.loadExtension({
    manifest: {
      browser_specific_settings: { gecko: { id: "look-test-theme@geospoof.test" } },
      theme: { colors: { frame: "#2b1b4d", tab_background_text: "#ffffff" } },
    },
    useAddonManager: "temporary",
  });
  await theme.startup();
  await TestUtils.waitForCondition(
    () => Services.prefs.getStringPref("extensions.activeThemeID", "") === "look-test-theme@geospoof.test",
    "the theme is active"
  );
  const marks = lookMarks(window);
  ok(!marks.styled && !marks.leptonIcon, "a theme that isn't built in removes the look");
  await theme.unload();
  await TestUtils.waitForCondition(
    () => Look.BUILT_IN_THEMES.includes(Services.prefs.getStringPref("extensions.activeThemeID", "")),
    "a built-in theme is active again"
  );
  ok(lookMarks(window).styled, "removing the theme restores the look");
});
add_task(async function vertical_tabs_get_firefoxs_look() {
  await SpecialPowers.pushPrefEnv({ set: [["sidebar.revamp", true], ["sidebar.verticalTabs", true]] });
  ok(!lookMarks(window).styled, "vertical tabs remove the look (its vertical-tab modules aren't shipped)");
  await SpecialPowers.popPrefEnv();
  ok(lookMarks(window).styled, "horizontal tabs restore it");
});
// Each window state the look styles differently: densities (WaveFox set its own tab heights,
// compact was 3px shorter), the bookmarks toolbar, the native title bar, and full screen (the
// drag space; with WaveFox's DragSpace 2 a full-screen page was 8px taller). Full screen is the
// CSS state the widget sets (sizemode="fullscreen", inFullscreen), set here by hand: a headless
// window can't enter macOS full screen. The leak suite's look-size drives real windows.
const STATES = [
  ["normal density", {}],
  ["compact density", { prefs: [["browser.compactmode.show", true], ["browser.uidensity", 1]] }],
  ["touch density", { prefs: [["browser.uidensity", 2]] }],
  ["bookmarks toolbar shown", { bookmarks: true }],
  ["native title bar", { prefs: [["browser.tabs.inTitlebar", 0]] }],
  ["full screen, toolbars shown", { fullscreen: true }],
];
function setFullscreenAttributes(win, on) {
  const root = win.document.documentElement;
  if (on) {
    root.setAttribute("sizemode", "fullscreen");
    root.setAttribute("inFullscreen", "true");
  } else {
    root.setAttribute("sizemode", "normal");
    root.removeAttribute("inFullscreen");
  }
}
add_task(async function the_page_gets_the_same_size() {
  const win = await BrowserTestUtils.openNewBrowserWindow();
  const toolbar = win.document.getElementById("PersonalToolbar");
  for (const [label, { prefs = [], bookmarks = false, fullscreen = false }] of STATES) {
    await SpecialPowers.pushPrefEnv({ set: prefs });
    if (bookmarks) {
      win.setToolbarVisibility(toolbar, true, false, false);
      ok(toolbar.getBoundingClientRect().height > 0, `${label}: the bookmarks toolbar is shown`);
    }
    if (fullscreen) {
      setFullscreenAttributes(win, true);
    }
    await new Promise(r => win.requestAnimationFrame(r));
    const withLook = browserSize(win);
    await setLookEnabled(false);
    const without = browserSize(win);
    await SpecialPowers.popPrefEnv();
    ok(lookMarks(win).styled, `${label}: the look is back`);
    is(browserSize(win), withLook, `${label}: the same size once the look is back`);
    is(withLook, without, `${label}: the selected browser is ${without} with and without the look`);
    if (fullscreen) {
      setFullscreenAttributes(win, false);
    }
    if (bookmarks) {
      win.setToolbarVisibility(toolbar, false, false, false);
    }
    await SpecialPowers.popPrefEnv();
  }
  await BrowserTestUtils.closeWindow(win);
});
// Popup panels (approved from a mock-up on 2026-12-29): the ☰ menu and the other arrow panels get
// 22px corners and a thin border of color-mix(in srgb, light-dark(black, white) 45%,
// transparent), and lose both with the look; right-click menus (menupopups, native on macOS)
// are untouched.
function panelBorder(panel) {
  const content = panel.shadowRoot.querySelector('[part~="content"]');
  const style = panel.ownerDocument.defaultView.getComputedStyle(content);
  return {
    radius: style.borderTopLeftRadius,
    width: style.borderTopWidth,
    color: style.borderTopColor,
  };
}
/** The approved border colour, computed in the panel's own colour scheme. */
function approvedBorderColor(panel) {
  const probe = panel.ownerDocument.createElement("div");
  probe.style.color = "color-mix(in srgb, light-dark(black, white) 45%, transparent)";
  panel.append(probe);
  const color = panel.ownerDocument.defaultView.getComputedStyle(probe).color;
  probe.remove();
  return color;
}
async function showAppMenu() {
  const shown = BrowserTestUtils.waitForPopupEvent(PanelUI.panel, "shown");
  PanelUI.show();
  await shown;
}
async function hideAppMenu() {
  const hidden = BrowserTestUtils.waitForPopupEvent(PanelUI.panel, "hidden");
  PanelUI.hide();
  await hidden;
}
add_task(async function panels_get_round_corners_and_a_border() {
  await showAppMenu();
  const want = approvedBorderColor(PanelUI.panel);
  const on = panelBorder(PanelUI.panel);
  is(on.radius, "22px", "the ☰ menu has 22px corners");
  is(on.width, "1px", "and a 1px border");
  is(on.color, want, `in the approved colour (${want})`);
  await setLookEnabled(false);
  const off = panelBorder(PanelUI.panel);
  isnot(off.radius, "22px", `without the look the corners are Firefox's (${off.radius})`);
  isnot(off.color, want, `and so is the border colour (${off.color})`);
  await SpecialPowers.popPrefEnv();
  await hideAppMenu();
  const menu = document.getElementById("contentAreaContextMenu");
  isnot(
    getComputedStyle(menu).getPropertyValue("--panel-border-radius").trim(),
    "22px",
    "the right-click menu keeps its own corners"
  );
});
add_task(async function a_theme_keeps_its_popup_border() {
  const theme = ExtensionTestUtils.loadExtension({
    manifest: {
      browser_specific_settings: { gecko: { id: "look-border-theme@geospoof.test" } },
      theme: { colors: { frame: "#2b1b4d", tab_background_text: "#ffffff", popup_border: "#ff0000" } },
    },
    useAddonManager: "temporary",
  });
  await theme.startup();
  await TestUtils.waitForCondition(
    () => Services.prefs.getStringPref("extensions.activeThemeID", "") === "look-border-theme@geospoof.test",
    "the theme is active"
  );
  await showAppMenu();
  is(panelBorder(PanelUI.panel).color, "rgb(255, 0, 0)", "the theme's popup_border colour is kept");
  await hideAppMenu();
  await theme.unload();
  await TestUtils.waitForCondition(
    () => Look.BUILT_IN_THEMES.includes(Services.prefs.getStringPref("extensions.activeThemeID", "")),
    "a built-in theme is active again"
  );
});
