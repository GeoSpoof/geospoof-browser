/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * about:geospoof-welcome (AboutGeoSpoofWelcome.sys.mjs). A city search through the add-on's own
 * lookup, then "Use <city>", "Sync with VPN" or "Not Now". Use and Sync turn Location Protection
 * on, because the page's purpose is that websites see the place. Every way out (Not Now too, as
 * the panel counts Escape on its own first-run dialog) then sends completeOnboarding, so the
 * panel doesn't show that dialog as a second welcome, and goes to about:home, where the new tab
 * card takes over. The page runs with the system principal and
 * sends the add-on commands through the shared GeoSpoofCommands module (imported with
 * ChromeUtils, so it is the instance the add-on listens on, not a copy in this window). Nothing is
 * looked up until the user types. Text from the add-on is set with textContent only.
 */

const { GeoSpoofCommands } = ChromeUtils.importESModule(
  "resource:///modules/geospoof/GeoSpoofCommands.sys.mjs"
);
const { resultParts } = ChromeUtils.importESModule(
  "resource:///modules/geospoof/GeoSpoofDisplay.sys.mjs"
);

// The GeoSpoof panel's search (src/popup/index.ts in the extension): at least 3 characters,
// 300 ms after the last keystroke.
const MIN_QUERY_LENGTH = 3;
const DEBOUNCE_MS = 300;
const HOME = "about:home";

const $ = id => document.getElementById(id);
const input = $("geospoof-welcome-search");
const list = $("geospoof-welcome-results");
const status = $("geospoof-welcome-status");
const useButton = $("geospoof-welcome-use");
const syncButton = $("geospoof-welcome-sync-vpn");
const notNowButton = $("geospoof-welcome-not-now");

let results = [];
let highlighted = -1;
/** Counts lookups, so an older answer never replaces a newer one. */
let lookup = 0;
/** Counts Use button labels, for the same reason. */
let labelling = 0;
let debounce = null;
let busy = false;

const unisolate = s => s.replace(/[\u2068\u2069]/g, "");

function showStatus(id) {
  if (id) {
    document.l10n.setAttributes(status, id);
  } else {
    status.removeAttribute("data-l10n-id");
    status.textContent = "";
  }
}

function isPlace(r) {
  return r && Number.isFinite(r.latitude) && Number.isFinite(r.longitude);
}

function render() {
  list.replaceChildren();
  results.forEach((result, i) => {
    const { city, detail } = resultParts(result);
    const row = document.createElement("li");
    row.id = `geospoof-welcome-result-${i}`;
    row.className = "geospoof-welcome-result";
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", "false");
    const cityEl = document.createElement("span");
    cityEl.className = "geospoof-welcome-city";
    cityEl.textContent = city;
    row.append(cityEl);
    if (detail) {
      const detailEl = document.createElement("span");
      detailEl.className = "geospoof-welcome-detail";
      detailEl.textContent = detail;
      row.append(detailEl);
    }
    // Keep the focus in the field, as a combobox does.
    row.addEventListener("mousedown", e => e.preventDefault());
    row.addEventListener("click", () => highlight(i));
    list.append(row);
  });
  const open = results.length > 0;
  list.hidden = !open;
  input.setAttribute("aria-expanded", String(open));
  highlight(open ? 0 : -1);
}

function highlight(i) {
  highlighted = i;
  for (const [j, row] of [...list.children].entries()) {
    row.setAttribute("aria-selected", String(j === i));
  }
  const row = list.children[i];
  if (row) {
    input.setAttribute("aria-activedescendant", row.id);
    row.scrollIntoView({ block: "nearest" });
  } else {
    input.removeAttribute("aria-activedescendant");
  }
  const result = results[i];
  const label = ++labelling;
  if (!result) {
    useButton.hidden = true;
    useButton.textContent = "";
    return;
  }
  document.l10n
    .formatValue("geospoof-welcome-use", { city: resultParts(result).city })
    .then(text => {
      if (label === labelling) {
        useButton.textContent = unisolate(text);
        useButton.hidden = false;
      }
    });
}

function clearResults() {
  results = [];
  render();
}

async function search(query) {
  const mine = ++lookup;
  let value;
  try {
    value = await GeoSpoofCommands.send("geocode", { query });
  } catch (e) {
    if (mine !== lookup) {
      return;
    }
    if (/NO_RESULTS/.test(e?.message)) {
      value = { results: [] };
    } else {
      console.error("GeoSpoof welcome: search failed:", e);
      clearResults();
      showStatus("geospoof-welcome-search-failed");
      return;
    }
  }
  if (mine !== lookup) {
    return;
  }
  if (typeof value?.error === "string" && value.error !== "NO_RESULTS") {
    clearResults();
    showStatus("geospoof-welcome-search-failed");
    return;
  }
  results = (Array.isArray(value?.results) ? value.results : []).filter(isPlace);
  render();
  showStatus(results.length ? null : "geospoof-welcome-no-results");
}

function onInput() {
  clearTimeout(debounce);
  const query = input.value.trim();
  // A lookup still running for an older query is now stale.
  lookup++;
  if (query.length < MIN_QUERY_LENGTH) {
    clearResults();
    showStatus(null);
    return;
  }
  showStatus("geospoof-welcome-searching");
  debounce = setTimeout(() => search(query), DEBOUNCE_MS);
}

function onKeyDown(e) {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    if (!results.length) {
      return;
    }
    e.preventDefault();
    const step = e.key === "ArrowDown" ? 1 : -1;
    highlight(Math.min(results.length - 1, Math.max(0, highlighted + step)));
  } else if (e.key === "Enter") {
    if (results[highlighted]) {
      e.preventDefault();
      usePlace(results[highlighted]);
    }
  } else if (e.key === "Escape" && results.length) {
    e.preventDefault();
    clearResults();
  }
}

function setBusy(value) {
  busy = value;
  for (const button of [useButton, syncButton, notNowButton]) {
    button.disabled = value;
  }
}

/**
 * The first run is done: tell the add-on, then go home. A failure only means the panel shows its
 * own first-run dialog once, so it is logged and the page leaves anyway.
 */
async function leave() {
  try {
    // Short timeouts: a failure here costs only the panel's own onboarding later, so a slow
    // background must not hold the page.
    await GeoSpoofCommands.send(
      "completeOnboarding",
      {},
      { timeoutMs: 3000, wakeTimeoutMs: 3000 }
    );
  } catch (e) {
    console.error("GeoSpoof welcome: completeOnboarding failed:", e);
  }
  location.replace(HOME);
}

/** Run an action once at a time, then leave; on failure show `failedId` and stay. */
async function act(failedId, action) {
  if (busy) {
    return;
  }
  setBusy(true);
  showStatus(null);
  try {
    await action();
  } catch (e) {
    console.error("GeoSpoof welcome:", e);
    showStatus(failedId);
    setBusy(false);
    return;
  }
  await leave();
}

function usePlace(result) {
  act("geospoof-welcome-set-failed", async () => {
    await GeoSpoofCommands.send("setLocation", {
      latitude: result.latitude,
      longitude: result.longitude,
    });
    await GeoSpoofCommands.send("setProtection", { enabled: true });
  });
}

function syncWithVpn() {
  act("geospoof-welcome-vpn-failed", async () => {
    const value = await GeoSpoofCommands.send("syncVpn", {});
    if (typeof value?.error === "string") {
      throw new Error(`syncVpn: ${value.error}`);
    }
    await GeoSpoofCommands.send("setProtection", { enabled: true });
  });
}

input.addEventListener("input", onInput);
input.addEventListener("keydown", onKeyDown);
useButton.addEventListener("click", () => {
  if (results[highlighted]) {
    usePlace(results[highlighted]);
  }
});
syncButton.addEventListener("click", syncWithVpn);
notNowButton.addEventListener("click", () => {
  if (!busy) {
    setBusy(true);
    leave();
  }
});
