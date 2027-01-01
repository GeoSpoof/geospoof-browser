/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * What GeoSpoof Browser's own screens say about where websites see you (docs/decisions.md, "The
 * new tab shows where websites see you"). Parent process only.
 *
 * The pure half turns GeoSpoofEngine.displayFor()'s state into view models: newTabModel for the
 * new tab card, toolbarModel for the toolbar button's label, resultParts for a search result's
 * two lines. Strings are Fluent ids from browser/geospoof.ftl; localize() turns a model into text.
 *
 * startup() keeps the new tab's finished model in Services.ppmm.sharedData under
 * NEWTAB_SHARED_KEY ({ model, glyph }, or null for no card), which the GeoSpoofNewTab actor reads
 * in the content process, and re-publishes it when the policy changes (the engine's
 * "geospoof-display-changed") and at each minute while there is a display. Each publish
 * notifies REFRESH_TOPIC for the other screens, such as the toolbar (GeoSpoofToolbar.sys.mjs).
 * Nothing here reads Core Location or the network: every value comes from the policy the add-on
 * sent.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  GeoSpoofEngine: "resource:///modules/geospoof/GeoSpoofEngine.sys.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});
ChromeUtils.defineLazyGetter(lazy, "l10n", () => new Localization(["browser/geospoof.ftl"]));

export const NEWTAB_SHARED_KEY = "GeoSpoof:newtab";
export const DISPLAY_CHANGED_TOPIC = "geospoof-display-changed";
export const REFRESH_TOPIC = "geospoof-display-refresh";
export const GLYPH_URL = "chrome://geospoof-ui/content/geospoof-glyph.svg";

function logWarning(message) {
  console.warn(`GeoSpoof display: ${message}`);
}

/**
 * `date`'s time of day in `timeZone`, short style, for `locales` ("9:42 PM"; ICU puts U+202F
 * before PM). Null for a null or unknown zone.
 */
export function formatTime(date, timeZone, locales) {
  if (!timeZone) {
    return null;
  }
  try {
    return new Intl.DateTimeFormat(locales, { timeStyle: "short", timeZone }).format(date);
  } catch {
    return null;
  }
}

/**
 * The new tab card for a displayFor() state and the place's formatted time (or null), or null for
 * no card. `heading` is { text } (the place, from the add-on) or { id }; `line` is { id, args? }
 * or null; `action.kind` is what the button does: "change" and "choose" open the panel, "turnOn"
 * turns Location Protection on.
 */
export function newTabModel(display, time) {
  if (!display) {
    return null;
  }
  switch (display.state) {
    case "off":
      return {
        state: "off",
        off: true,
        heading: { id: "geospoof-newtab-off-heading" },
        line: { id: "geospoof-newtab-off-line" },
        action: { kind: "turnOn", id: "geospoof-newtab-turn-on" },
      };
    case "first":
      return {
        state: "first",
        off: false,
        heading: { id: "geospoof-newtab-first-heading" },
        line: { id: "geospoof-newtab-first-line" },
        action: { kind: "choose", id: "geospoof-newtab-choose" },
      };
    case "on":
    case "vpn":
    case "site": {
      if (!display.place) {
        return null;
      }
      const vpn = display.state === "vpn";
      let line = null;
      if (time) {
        line = { id: vpn ? "geospoof-newtab-local-time-vpn" : "geospoof-newtab-local-time", args: { time } };
      } else if (vpn) {
        line = { id: "geospoof-newtab-vpn" };
      }
      return {
        state: display.state,
        off: false,
        heading: { text: display.place.full },
        line,
        action: { kind: "change", id: "geospoof-newtab-change" },
      };
    }
    default:
      return null;
  }
}

/**
 * The toolbar button's label for a displayFor() state: `city` and `time` (either may be null),
 * `off`, and the tooltip as { id, args }, or null to leave the add-on's own tooltip. Null for no
 * label (no display, or no place chosen yet).
 */
export function toolbarModel(display, time) {
  if (!display || display.state === "first") {
    return null;
  }
  if (display.state === "off") {
    return {
      state: "off",
      city: null,
      time: null,
      off: true,
      tooltip: display.site
        ? { id: "geospoof-toolbar-tooltip-off-site", args: { site: display.site } }
        : { id: "geospoof-toolbar-tooltip-off" },
    };
  }
  if (!display.place) {
    return null;
  }
  const place = display.place.full;
  let tooltip = { id: "geospoof-toolbar-tooltip", args: { place } };
  if (display.state === "vpn") {
    tooltip = { id: "geospoof-toolbar-tooltip-vpn", args: { place } };
  } else if (display.state === "site" && display.site) {
    tooltip = { id: "geospoof-toolbar-tooltip-site", args: { place, site: display.site } };
  }
  return { state: display.state, city: display.place.short, time: time ?? null, off: false, tooltip };
}

/**
 * A search result's two lines: the city, then the rest of its name (region and country). From
 * the add-on's GEOCODE_QUERY result, { name, city, country, latitude, longitude }.
 */
export function resultParts(result) {
  const name = typeof result?.name === "string" ? result.name : "";
  const segments = name.split(",").map(s => s.trim()).filter(Boolean);
  const city = (typeof result?.city === "string" && result.city) || segments[0] || "";
  const rest = segments.filter(s => s !== city);
  if (!rest.length && typeof result?.country === "string" && result.country && result.country !== city) {
    rest.push(result.country);
  }
  return { city, detail: rest.join(", ") };
}

/** Strip Fluent's isolation marks, which a plain-text label doesn't need. */
const unisolate = s => (typeof s === "string" ? s.replace(/[\u2068\u2069]/g, "") : s);

/** A new tab model with its strings formatted: { state, off, heading, line, action, actionLabel }. */
export async function localizeNewTab(model, l10n = lazy.l10n) {
  if (!model) {
    return null;
  }
  const keys = [model.heading.id ? { id: model.heading.id } : null, model.line, { id: model.action.id }];
  const wanted = keys.filter(Boolean);
  const values = await l10n.formatValues(wanted);
  const text = new Map(wanted.map((k, i) => [k, unisolate(values[i])]));
  return {
    state: model.state,
    off: model.off,
    heading: model.heading.text ?? text.get(keys[0]) ?? "",
    line: model.line ? (text.get(model.line) ?? "") : null,
    action: model.action.kind,
    actionLabel: text.get(keys[2]) ?? "",
  };
}

// ─── Publishing (parent process) ───

let started = false;
let timer = null;
let glyph = null;
let generation = 0;
let testNow = null;

/** The time every screen formats: now, or the date a test set with _tickForTesting. */
export function now() {
  return testNow ?? new Date();
}

async function readGlyph() {
  if (glyph === null) {
    try {
      glyph = await (await fetch(GLYPH_URL)).text();
    } catch (e) {
      logWarning(`couldn't read the pin (${GLYPH_URL}): ${e}`);
      glyph = "";
    }
  }
  return glyph;
}

function schedule(display) {
  if (timer) {
    lazy.clearTimeout(timer);
    timer = null;
  }
  // While there is a display at all: a site location's time can show in the toolbar when the
  // main place has none.
  if (!display) {
    return;
  }
  // The next minute, plus a little, so the label never shows the minute before.
  const now = Date.now();
  timer = lazy.setTimeout(() => {
    timer = null;
    refresh();
  }, 60000 - (now % 60000) + 50);
}

/** Re-read the state and publish the new tab's model; resolves once published. */
export async function refresh() {
  const mine = ++generation;
  let value = null;
  let display = null;
  try {
    display = lazy.GeoSpoofEngine.displayFor(null);
    const time = formatTime(now(), display?.timezone, Services.locale.appLocalesAsBCP47);
    const model = await localizeNewTab(newTabModel(display, time));
    if (model) {
      value = { model, glyph: await readGlyph() };
    }
  } catch (e) {
    logWarning(`couldn't build the new tab's card: ${e}`);
  }
  if (mine !== generation) {
    return;
  }
  schedule(display);
  Services.ppmm.sharedData.set(NEWTAB_SHARED_KEY, value);
  Services.ppmm.sharedData.flush();
  Services.obs.notifyObservers(null, REFRESH_TOPIC);
}

const observer = {
  observe(_subject, topic) {
    if (topic === DISPLAY_CHANGED_TOPIC) {
      refresh();
    }
  },
};

export function startup() {
  if (started) {
    return;
  }
  started = true;
  Services.obs.addObserver(observer, DISPLAY_CHANGED_TOPIC);
  refresh();
}

/**
 * Tests only: publish now, as the minute timer would. A `date` is the time every screen shows
 * from then on; null goes back to the clock.
 */
export function _tickForTesting(date) {
  testNow = date ?? null;
  return refresh();
}

/** For lazy getters (ChromeUtils.defineESModuleGetters takes named exports). */
export const GeoSpoofDisplay = {
  formatTime,
  newTabModel,
  toolbarModel,
  resultParts,
  localizeNewTab,
  now,
  refresh,
  startup,
};
