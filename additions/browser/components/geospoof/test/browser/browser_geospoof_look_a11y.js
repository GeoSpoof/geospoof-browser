/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */
"use strict";
// The look takes nothing away from VoiceOver, Increase Contrast or the keyboard (docs/decisions.md,
// "The look keeps Firefox's accessibility"). Firefox's own look is the oracle: each check compares
// a window with the look against the same window with geospoof.look.enabled false.
//
// - VoiceOver reads Gecko's accessibility tree (accessible/mac). The tree of the toolbars, the tabs
//   and the ☰ menu must be the same with and without the look: roles, names, descriptions,
//   actions, and the invisible state the Mac layer drops XUL elements for (mozAccessible.mm).
// - Increase Contrast is the value nsLookAndFeel.mm reads from
//   accessibilityDisplayShouldIncreaseContrast; ui.useAccessibilityTheme sets the same value here,
//   and the chrome then matches (prefers-contrast: more).
// - Keyboard focus: every ring Firefox draws must still be drawn, read from the window's pixels.
const Look = ChromeUtils.importESModule("resource:///modules/geospoof/GeoSpoofLook.sys.mjs");
const XHTML = "http://www.w3.org/1999/xhtml";
requestLongerTimeout(3);
async function frames(win, count = 3) {
  for (let i = 0; i < count; i++) {
    await new Promise(r => win.requestAnimationFrame(() => win.setTimeout(r, 0)));
  }
}
/** Runs `fn` with the look off, then puts it back. */
async function withoutLook(win, fn) {
  await SpecialPowers.pushPrefEnv({ set: [[Look.PREF_ENABLED, false]] });
  await frames(win);
  try {
    return await fn();
  } finally {
    await SpecialPowers.popPrefEnv();
    await frames(win);
  }
}
/** Runs `fn` with the look and without it; returns [with, without]. */
async function bothLooks(win, fn) {
  ok(Look.isStyled(win), "the window has the look");
  const withLook = await fn();
  const without = await withoutLook(win, async () => {
    ok(!Look.isStyled(win), "the look is off");
    return fn();
  });
  return [withLook, without];
}
async function openWindowWithTabs() {
  const win = await BrowserTestUtils.openNewBrowserWindow();
  const gb = win.gBrowser;
  const muted = BrowserTestUtils.addTab(gb, "about:blank");
  const pinned = BrowserTestUtils.addTab(gb, "about:blank");
  const other = BrowserTestUtils.addTab(gb, "about:blank");
  gb.pinTab(pinned);
  // toggleMuteAudio is what the tab's audio button and Ctrl+M call: it sets `muted` and the
  // button's aria-label (tabs.js updateTabSoundLabel), as a tab playing sound would.
  muted.toggleMuteAudio();
  pinned.toggleMuteAudio();
  await frames(win);
  return { win, muted, pinned, other };
}
// ---------- VoiceOver: the accessibility tree ----------
let accService = null;
/** Whether `node` is `element` or inside it, through shadow roots (moz-button's is). */
function within(element, node) {
  for (let n = node; n; n = n.parentNode ?? n.host) {
    if (n === element) {
      return true;
    }
  }
  return false;
}
function accessibleLines(element) {
  accService ??= Cc["@mozilla.org/accessibilityService;1"].getService(Ci.nsIAccessibilityService);
  const lines = [];
  const walk = (acc, path) => {
    const role = accService.getStringRole(acc.role);
    const node = acc.DOMNode;
    if (node && within(element, node)) {
      const state = {};
      acc.getState(state, {});
      const actions = [];
      for (let i = 0; i < acc.actionCount; i++) {
        actions.push(acc.getActionName(i));
      }
      let line = `${path} ${role} ${JSON.stringify(acc.name ?? "")}`;
      if (acc.description) {
        line += ` description=${JSON.stringify(acc.description)}`;
      }
      if (actions.length) {
        line += ` actions=${actions.join(",")}`;
      }
      if (state.value & Ci.nsIAccessibleStates.STATE_INVISIBLE) {
        line += " invisible";
      }
      lines.push(line);
    }
    if (role === "internal frame") {
      return; // a page, not the browser's own UI
    }
    let i = 0;
    for (let child = acc.firstChild; child; child = child.nextSibling) {
      walk(child, `${path}/${i++}`);
    }
  };
  const root = accService.getAccessibleFor(element.ownerDocument);
  if (root) {
    walk(root, "");
  }
  return lines;
}
/** The tree once two reads in a row agree: the tree follows a restyle asynchronously. */
async function settledTree(element) {
  let last = null;
  let lines = [];
  await TestUtils.waitForCondition(
    () => {
      lines = accessibleLines(element);
      const text = lines.join("\n");
      const same = text === last && lines.length > 1;
      last = text;
      return same;
    },
    "the accessibility tree settles",
    200,
    50
  );
  // Paths shift when an accessible is added or dropped; compare without them.
  return lines.map(line => line.replace(/^\S*\s/, ""));
}
function onlyIn(a, b) {
  const rest = [...b];
  return a.filter(line => {
    const i = rest.indexOf(line);
    if (i === -1) {
      return true;
    }
    rest.splice(i, 1);
    return false;
  });
}
function sameTree(label, [withLook, without]) {
  info(`${label}: ${withLook.length} accessibles with the look, ${without.length} without`);
  Assert.deepEqual(onlyIn(without, withLook), [], `${label}: nothing Firefox exposes is missing with the look`);
  Assert.deepEqual(onlyIn(withLook, without), [], `${label}: the look exposes nothing Firefox doesn't`);
}
add_task(async function voiceover_reads_the_same_toolbars_and_tabs() {
  const { win, muted } = await openWindowWithTabs();
  const toolbox = win.document.getElementById("navigator-toolbox");
  sameTree("toolbars and tabs", await bothLooks(win, () => settledTree(toolbox)));
  // The muted, unpinned tab's audio button, which Firefox labels "Unmute tab".
  const [withLook, without] = await bothLooks(win, () => settledTree(muted));
  ok(
    without.some(line => line.startsWith("pushbutton ") && line.includes("actions=press")),
    `without the look the muted tab has its audio button (${without.join(" | ")})`
  );
  sameTree("the muted tab", [withLook, without]);
  await BrowserTestUtils.closeWindow(win);
});
add_task(async function voiceover_reads_the_same_app_menu() {
  const win = await BrowserTestUtils.openNewBrowserWindow();
  const read = async () => {
    const shown = BrowserTestUtils.waitForPopupEvent(win.PanelUI.panel, "shown");
    win.PanelUI.show();
    await shown;
    const lines = await settledTree(win.PanelUI.panel);
    const hidden = BrowserTestUtils.waitForPopupEvent(win.PanelUI.panel, "hidden");
    win.PanelUI.hide();
    await hidden;
    return lines;
  };
  sameTree("the ☰ menu", await bothLooks(win, read));
  await BrowserTestUtils.closeWindow(win);
});
// ---------- Pixels ----------
function snapshot(win, rect) {
  const canvas = win.document.createElementNS(XHTML, "canvas");
  const ratio = win.devicePixelRatio;
  canvas.width = Math.round(rect.width * ratio);
  canvas.height = Math.round(rect.height * ratio);
  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);
  ctx.drawWindow(win, rect.left, rect.top, rect.width, rect.height, "#fff");
  return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
}
function around(element, margin = 4) {
  const r = element.getBoundingClientRect();
  return { left: r.left - margin, top: r.top - margin, width: r.width + 2 * margin, height: r.height + 2 * margin };
}
/** A CSS colour as sRGB [r, g, b], resolved in `element`'s context (a canvas converts oklch). */
function rgbOf(element, cssColor) {
  const doc = element.ownerDocument;
  const probe = doc.createElementNS(XHTML, "div");
  probe.style.color = cssColor;
  element.append(probe);
  const computed = doc.defaultView.getComputedStyle(probe).color;
  probe.remove();
  const ctx = doc.createElementNS(XHTML, "canvas").getContext("2d");
  ctx.fillStyle = computed;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
}
/** Pixels that changed from `before` to `after` and became close to `color`. */
function newPixelsOf(before, after, [r, g, b]) {
  let count = 0;
  for (let i = 0; i < after.length; i += 4) {
    const changed =
      Math.abs(after[i] - before[i]) + Math.abs(after[i + 1] - before[i + 1]) + Math.abs(after[i + 2] - before[i + 2]) > 60;
    const near = Math.abs(after[i] - r) + Math.abs(after[i + 1] - g) + Math.abs(after[i + 2] - b) < 90;
    if (changed && near) {
      count++;
    }
  }
  return count;
}
/** With the look, at least half as many ring pixels as Firefox draws, and Firefox draws some. */
function ringKept(label, [withLook, without]) {
  ok(without > 0, `${label}: Firefox draws it (${without} pixels)`);
  Assert.greaterOrEqual(withLook, without / 2, `${label}: the look draws it too (${withLook} against ${without})`);
}
// ---------- Keyboard focus ----------
async function focusRing(win, element, focus, blur) {
  const rect = around(element);
  const color = rgbOf(win.document.documentElement, "var(--focus-outline-color)");
  const before = snapshot(win, rect);
  await focus();
  await frames(win);
  const after = snapshot(win, rect);
  await blur();
  await frames(win);
  return newPixelsOf(before, after, color);
}
function focusTabStrip(win) {
  const tabs = win.gBrowser.tabContainer;
  return async () => {
    win.gBrowser.selectedTab.focus();
    await TestUtils.waitForCondition(() => tabs.tablistHasFocus, "the tab strip has focus");
  };
}
add_task(async function keyboard_focus_ring_on_tabs() {
  const { win, other } = await openWindowWithTabs();
  const gb = win.gBrowser;
  await BrowserTestUtils.switchTab(gb, gb.tabs.at(-2));
  const blurTabs = async () => {
    win.gURLBar.focus();
    await TestUtils.waitForCondition(() => !gb.tabContainer.tablistHasFocus, "the tab strip lost focus");
  };
  const selected = gb.selectedTab;
  ringKept(
    "the focused selected tab",
    await bothLooks(win, () =>
      focusRing(win, selected, async () => {
        await focusTabStrip(win)();
        ok(selected.classList.contains("tablist-keyboard-focus"), "the selected tab has keyboard focus");
      }, blurTabs)
    )
  );
  ringKept(
    "a focused tab that isn't selected (accel+right arrow)",
    await bothLooks(win, () =>
      focusRing(win, other, async () => {
        await focusTabStrip(win)();
        EventUtils.synthesizeKey("KEY_ArrowRight", { accelKey: true }, win);
        await TestUtils.waitForCondition(
          () => other.classList.contains("tablist-keyboard-focus"),
          "the next tab has keyboard focus"
        );
      }, blurTabs)
    )
  );
  await BrowserTestUtils.closeWindow(win);
});
add_task(async function keyboard_focus_ring_on_toolbar_buttons() {
  const win = await BrowserTestUtils.openNewBrowserWindow();
  const doc = win.document;
  const buttons = [...doc.querySelectorAll("#TabsToolbar toolbarbutton, #nav-bar toolbarbutton")].filter(
    b => !b.disabled && !b.hidden && b.checkVisibility() && b.getBoundingClientRect().width > 0
  );
  ok(buttons.length >= 5, `toolbar buttons to check: ${buttons.map(b => b.id).join(", ")}`);
  for (const button of buttons) {
    ringKept(
      `#${button.id}`,
      await bothLooks(win, () =>
        focusRing(
          win,
          button,
          async () => {
            button.setAttribute("tabindex", "-1");
            button.focus({ focusVisible: true });
            ok(button.matches(":focus-visible"), `#${button.id} has keyboard focus`);
          },
          async () => {
            button.blur();
            button.removeAttribute("tabindex");
          }
        )
      )
    );
  }
  await BrowserTestUtils.closeWindow(win);
});
// A panel is its own widget, which drawWindow doesn't draw, so the ☰ menu is read from styles: the
// element carrying each item's ring (the item, or its icon or text for the zoom controls), and
// whether that element's corners sit inside the panel's rounded corners, which clip it.
function ringCarrier(item) {
  const win = item.ownerDocument.defaultView;
  for (const el of [item, ...item.children]) {
    const s = win.getComputedStyle(el);
    if (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) {
      return { el, ring: `${el === item ? "item" : el.className} ${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.outlineOffset}` };
    }
  }
  return { el: null, ring: "none" };
}
function insideRoundedRect(x, y, rect, radius) {
  if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) {
    return false;
  }
  const cx = Math.min(Math.max(x, rect.left + radius), rect.right - radius);
  const cy = Math.min(Math.max(y, rect.top + radius), rect.bottom - radius);
  return Math.hypot(x - cx, y - cy) <= radius + 0.5;
}
function ringUnclipped(el, panel) {
  const win = el.ownerDocument.defaultView;
  const content = panel.shadowRoot.querySelector('[part~="content"]');
  const cs = win.getComputedStyle(content);
  const border = parseFloat(cs.borderTopWidth);
  const outer = content.getBoundingClientRect();
  const inner = { left: outer.left + border, top: outer.top + border, right: outer.right - border, bottom: outer.bottom - border };
  const radius = Math.max(0, parseFloat(cs.borderTopLeftRadius) - border);
  const s = win.getComputedStyle(el);
  const grow = parseFloat(s.outlineOffset) + parseFloat(s.outlineWidth);
  const r = el.getBoundingClientRect();
  const half = Math.min(r.width, r.height) / 2;
  const radiusCss = s.borderTopLeftRadius;
  const ownRadius = radiusCss.endsWith("%") ? (parseFloat(radiusCss) / 100) * 2 * half : parseFloat(radiusCss);
  const own = Math.max(0, Math.min(ownRadius, half) + grow);
  const inset = own * (1 - Math.SQRT1_2);
  const box = { left: r.left - grow + inset, top: r.top - grow + inset, right: r.right + grow - inset, bottom: r.bottom + grow - inset };
  return [
    [box.left, box.top],
    [box.right, box.top],
    [box.left, box.bottom],
    [box.right, box.bottom],
  ].every(([x, y]) => insideRoundedRect(x, y, inner, radius));
}
add_task(async function keyboard_focus_ring_in_the_app_menu() {
  const win = await BrowserTestUtils.openNewBrowserWindow();
  const panel = win.PanelUI.panel;
  const measure = async () => {
    const shown = BrowserTestUtils.waitForPopupEvent(panel, "shown");
    win.PanelUI.show();
    await shown;
    // Arrow down through the menu as a keyboard user does, until focus comes back round.
    const rings = {};
    for (let i = 0; i < 60; i++) {
      EventUtils.synthesizeKey("KEY_ArrowDown", {}, win);
      await frames(win, 1);
      const item = win.document.activeElement;
      if (!item || !within(panel, item) || item.id in rings) {
        break;
      }
      ok(item.matches(":focus-visible"), `☰ menu #${item.id} has keyboard focus`);
      const { el, ring } = ringCarrier(item);
      rings[item.id] = { ring, unclipped: el ? ringUnclipped(el, panel) : null };
    }
    const hidden = BrowserTestUtils.waitForPopupEvent(panel, "hidden");
    win.PanelUI.hide();
    await hidden;
    return rings;
  };
  const [withLook, without] = await bothLooks(win, measure);
  Assert.deepEqual(Object.keys(withLook), Object.keys(without), "the same items can take focus");
  for (const id of Object.keys(without)) {
    isnot(without[id].ring, "none", `☰ menu #${id}: Firefox draws a ring (${without[id].ring})`);
    is(withLook[id].ring, without[id].ring, `☰ menu #${id}: the same ring with the look`);
    ok(withLook[id].unclipped, `☰ menu #${id}: inside the look's 22px corners`);
  }
  await BrowserTestUtils.closeWindow(win);
});
// ---------- Increase Contrast ----------
async function withIncreasedContrast(win, fn) {
  await SpecialPowers.pushPrefEnv({ set: [["ui.useAccessibilityTheme", 1]] });
  await frames(win);
  try {
    ok(win.matchMedia("(prefers-contrast: more)").matches, "the chrome matches (prefers-contrast: more)");
    return await fn();
  } finally {
    await SpecialPowers.popPrefEnv();
    await frames(win);
  }
}
/** Pixels Increase Contrast adds in the tab's own text colour: Firefox's outline is currentColor. */
async function contrastOutline(win, tab, prepare = async () => {}) {
  await prepare();
  await frames(win);
  const rect = around(tab, 2);
  const before = snapshot(win, rect);
  return withIncreasedContrast(win, async () => {
    await prepare();
    await frames(win);
    const color = rgbOf(win.document.documentElement, win.getComputedStyle(tab.querySelector(".tab-background")).color);
    return newPixelsOf(before, snapshot(win, rect), color);
  });
}
add_task(async function increase_contrast_outlines_the_selected_and_hovered_tab() {
  await SpecialPowers.pushPrefEnv({ set: [["ui.useAccessibilityTheme", 0]] });
  const { win, other } = await openWindowWithTabs();
  const gb = win.gBrowser;
  await BrowserTestUtils.switchTab(gb, gb.tabs.at(-2));
  ringKept("Increase Contrast: the selected tab's outline", await bothLooks(win, () => contrastOutline(win, gb.selectedTab)));
  const hover = async () => {
    EventUtils.synthesizeMouseAtCenter(other, { type: "mousemove" }, win);
    await TestUtils.waitForCondition(() => other.matches(":hover"), "the other tab is hovered");
  };
  ringKept("Increase Contrast: the hovered tab's outline", await bothLooks(win, () => contrastOutline(win, other, hover)));
  await BrowserTestUtils.closeWindow(win);
  await SpecialPowers.popPrefEnv();
});
function luminance([r, g, b]) {
  const c = [r, g, b].map(v => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
/** The panel's border composited over its own background, against that background. */
function panelBorderContrast(panel) {
  const content = panel.shadowRoot.querySelector('[part~="content"]');
  const style = panel.ownerDocument.defaultView.getComputedStyle(content);
  const bg = style.backgroundColor.match(/[\d.]+/g).map(Number);
  const [r, g, b, a = 1] = style.borderTopColor.match(/[\d.]+/g).map(Number);
  const over = [r, g, b].map((v, i) => v * a + bg[i] * (1 - a));
  return contrast(over, bg.slice(0, 3));
}
add_task(async function increase_contrast_keeps_the_panel_border() {
  const win = await BrowserTestUtils.openNewBrowserWindow();
  const panel = win.PanelUI.panel;
  const read = () =>
    withIncreasedContrast(win, async () => {
      const shown = BrowserTestUtils.waitForPopupEvent(panel, "shown");
      win.PanelUI.show();
      await shown;
      const ratio = panelBorderContrast(panel);
      const hidden = BrowserTestUtils.waitForPopupEvent(panel, "hidden");
      win.PanelUI.hide();
      await hidden;
      return ratio;
    });
  const [withLook, without] = await bothLooks(win, read);
  Assert.greaterOrEqual(
    withLook,
    without,
    `the ☰ menu's border contrasts at least as much as Firefox's (${withLook.toFixed(2)}:1 against ${without.toFixed(2)}:1)`
  );
  await BrowserTestUtils.closeWindow(win);
});
registerCleanupFunction(async () => {
  accService = null;
  for (let i = 0; i < 5 && Services.appinfo.accessibilityEnabled; i++) {
    Cu.forceGC();
    Cu.forceCC();
    await new Promise(r => setTimeout(r, 100));
  }
});
