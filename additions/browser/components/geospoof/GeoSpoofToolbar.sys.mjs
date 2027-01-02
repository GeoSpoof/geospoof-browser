/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The toolbar button shows the city and its local time (docs/decisions.md, "The toolbar button
 * shows the city and its local time"). Parent process only.
 *
 * The GeoSpoof add-on's own action button (WIDGET_ID) keeps its pin and gains a label, "Paris
 * 9:42 PM", drawn inside the button's badge stack after the icon so the button's hover and focus
 * shapes cover it. The label follows the selected tab: GeoSpoofEngine.displayFor() of its URI,
 * turned into words by GeoSpoofDisplay.toolbarModel(). It shows only while the button is in a
 * toolbar (TOOLBAR_AREAS), never in the extensions panel or the overflow menu.
 *
 * While the label shows, the badge is hidden (the words carry the state) and the tooltip is ours
 * ("GeoSpoof: Paris, France"). The add-on writes its title into the button's tooltiptext through
 * ext-browserAction.js whenever it updates the button; a MutationObserver puts ours back and
 * remembers the add-on's, which goes back when the label goes away.
 *
 * Everything shown comes from the policy the add-on sent, through the engine. Nothing here reads
 * Core Location or the network.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  CustomizableUI: "moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs",
  GeoSpoofDisplay: "resource:///modules/geospoof/GeoSpoofDisplay.sys.mjs",
  GeoSpoofEngine: "resource:///modules/geospoof/GeoSpoofEngine.sys.mjs",
});
ChromeUtils.defineLazyGetter(lazy, "l10n", () => new Localization(["browser/geospoof.ftl"]));

/** ExtensionCommon.makeWidgetId("browser@geospoof.com") + "-browser-action"; toolbar.css uses it. */
export const WIDGET_ID = "browser_geospoof_com-browser-action";
export const TOOLBAR_CSS = "chrome://geospoof-ui/content/toolbar.css";
/** The toolbars the label shows in; toolbar.css lists the same ids. */
export const TOOLBAR_AREAS = Object.freeze(["nav-bar", "TabsToolbar", "PersonalToolbar", "toolbar-menubar"]);

const XHTML = "http://www.w3.org/1999/xhtml";
const REFRESH_TOPIC = "geospoof-display-refresh";

function logWarning(message) {
  console.warn(`GeoSpoof toolbar: ${message}`);
}

/** Strip Fluent's isolation marks, which a plain-text label and tooltip don't need. */
const unisolate = s => (typeof s === "string" ? s.replace(/[\u2068\u2069]/g, "") : s);

/** Per window: { generation, button, observer, tooltip (ours, or null), addonTooltip }. */
const windows = new WeakMap();

function stateFor(win) {
  let state = windows.get(win);
  if (!state) {
    state = { generation: 0, button: null, observer: null, tooltip: null, addonTooltip: null };
    windows.set(win, state);
  }
  return state;
}

function inToolbar(node) {
  const toolbar = node.closest("toolbar");
  return !!toolbar && TOOLBAR_AREAS.includes(toolbar.id) && !node.hasAttribute("overflowedItem");
}

/** Watch the button's tooltiptext and put ours back while the label shows. */
function guardTooltip(win, state, button) {
  if (state.button === button) {
    return;
  }
  state.observer?.disconnect();
  state.button = button;
  state.tooltip = null;
  state.addonTooltip = null;
  state.observer = new win.MutationObserver(() => {
    const value = button.getAttribute("tooltiptext");
    if (state.tooltip !== null && value !== state.tooltip) {
      state.addonTooltip = value;
      button.setAttribute("tooltiptext", state.tooltip);
    }
  });
  state.observer.observe(button, { attributes: true, attributeFilter: ["tooltiptext"] });
}

function setTooltip(state, button, tooltip) {
  if (tooltip === null) {
    if (state.tooltip !== null) {
      state.tooltip = null;
      if (state.addonTooltip === null) {
        button.removeAttribute("tooltiptext");
      } else {
        button.setAttribute("tooltiptext", state.addonTooltip);
      }
    }
    return;
  }
  if (state.tooltip === null) {
    state.addonTooltip = button.getAttribute("tooltiptext");
  }
  state.tooltip = tooltip;
  if (button.getAttribute("tooltiptext") !== tooltip) {
    button.setAttribute("tooltiptext", tooltip);
  }
}

/** The label element inside the badge stack, created on first use. */
function labelIn(doc, stack) {
  let place = stack.querySelector(":scope > .geospoof-toolbar-place");
  if (!place) {
    place = doc.createElementNS(XHTML, "span");
    place.className = "geospoof-toolbar-place";
    const city = doc.createElementNS(XHTML, "span");
    city.className = "geospoof-toolbar-city";
    const time = doc.createElementNS(XHTML, "span");
    time.className = "geospoof-toolbar-time";
    place.append(city, time);
    stack.append(place);
  }
  return place;
}

function apply(win, state, node, button, model, text) {
  guardTooltip(win, state, button);
  if (!model) {
    button.querySelector(".geospoof-toolbar-place")?.remove();
    node.removeAttribute("geospoof-kind");
    setTooltip(state, button, null);
    return true;
  }
  const stack = button.querySelector(":scope > .toolbarbutton-badge-stack");
  if (!stack) {
    return false;
  }
  const place = labelIn(win.document, stack);
  const city = place.querySelector(".geospoof-toolbar-city");
  const time = place.querySelector(".geospoof-toolbar-time");
  const cityText = model.off ? text.off : (model.city ?? "");
  if (city.textContent !== cityText) {
    city.textContent = cityText;
  }
  const timeText = model.time ?? "";
  if (time.textContent !== timeText) {
    time.textContent = timeText;
  }
  time.hidden = !model.time;
  node.setAttribute("geospoof-kind", model.state);
  setTooltip(state, button, text.tooltip);
  return true;
}

/** The selected tab's label model, or null for none (or a button that isn't in a toolbar). */
function modelFor(win, node) {
  if (!inToolbar(node)) {
    return null;
  }
  const spec = win.gBrowser?.selectedBrowser?.currentURI?.spec ?? null;
  const display = lazy.GeoSpoofEngine.displayFor(spec);
  const time = lazy.GeoSpoofDisplay.formatTime(
    lazy.GeoSpoofDisplay.now(),
    display?.timezone,
    Services.locale.appLocalesAsBCP47
  );
  return lazy.GeoSpoofDisplay.toolbarModel(display, time);
}

async function localize(model) {
  const keys = [model.tooltip];
  if (model.off) {
    keys.push({ id: "geospoof-toolbar-off" });
  }
  const [tooltip, off = null] = (await lazy.l10n.formatValues(keys)).map(unisolate);
  return { tooltip, off };
}

/** Bring one window's button up to date with the selected tab. */
export async function update(win, retried = false) {
  if (win.closed || !win.gBrowser) {
    return;
  }
  const state = stateFor(win);
  const mine = ++state.generation;
  const node = win.document.getElementById(WIDGET_ID);
  const button = node?.querySelector(".unified-extensions-item-action-button");
  if (!button) {
    return;
  }
  let model = null;
  let text = null;
  try {
    model = modelFor(win, node);
    if (model) {
      text = await localize(model);
    }
  } catch (e) {
    logWarning(`couldn't build the label: ${e}`);
    model = null;
  }
  if (mine !== state.generation || win.closed || !button.isConnected) {
    return;
  }
  // A button not rendered yet has no badge stack; it renders when it's connected to a toolbar.
  if (!apply(win, state, node, button, model, text) && !retried) {
    win.requestAnimationFrame(() => update(win, true));
  }
}

function updateAll() {
  for (const win of Services.wm.getEnumerator("navigator:browser")) {
    if (windows.has(win)) {
      update(win);
    }
  }
}

const widgetListener = {
  onWidgetAfterCreation: updateAll,
  onWidgetAdded: updateAll,
  onWidgetMoved: updateAll,
  onWidgetRemoved: updateAll,
  onWidgetAfterDOMChange: updateAll,
  onWidgetOverflow: updateAll,
  onWidgetUnderflow: updateAll,
  onAreaNodeRegistered: updateAll,
};

let listening = false;

function track(win) {
  if (windows.has(win) || win.closed) {
    return;
  }
  // CustomizableUI is loaded by the first browser window; loading it at profile-after-change
  // would start it before Firefox does.
  if (!listening) {
    listening = true;
    lazy.CustomizableUI.addListener(widgetListener);
  }
  stateFor(win);
  win.windowUtils.loadSheetUsingURIString(TOOLBAR_CSS, Ci.nsIDOMWindowUtils.AUTHOR_SHEET);
  const onTabSelect = () => update(win);
  const progress = {
    onLocationChange(webProgress) {
      if (webProgress.isTopLevel) {
        update(win);
      }
    },
    QueryInterface: ChromeUtils.generateQI(["nsIWebProgressListener", "nsISupportsWeakReference"]),
  };
  win.gBrowser.tabContainer.addEventListener("TabSelect", onTabSelect);
  win.gBrowser.addProgressListener(progress);
  win.addEventListener(
    "unload",
    () => {
      const state = windows.get(win);
      state?.observer?.disconnect();
      windows.delete(win);
      win.gBrowser?.tabContainer?.removeEventListener("TabSelect", onTabSelect);
      win.gBrowser?.removeProgressListener(progress);
    },
    { once: true }
  );
  update(win);
}

const observer = {
  observe(subject, topic) {
    if (topic === "browser-window-before-show") {
      track(subject);
    } else if (topic === REFRESH_TOPIC) {
      updateAll();
    }
  },
};

let started = false;

export function startup() {
  if (started) {
    return;
  }
  started = true;
  Services.obs.addObserver(observer, "browser-window-before-show");
  Services.obs.addObserver(observer, REFRESH_TOPIC);
  for (const win of Services.wm.getEnumerator("navigator:browser")) {
    if (win.gBrowser) {
      track(win);
    }
  }
}

/** For lazy getters (ChromeUtils.defineESModuleGetters takes named exports). */
export const GeoSpoofToolbar = { WIDGET_ID, TOOLBAR_AREAS, update, startup };
