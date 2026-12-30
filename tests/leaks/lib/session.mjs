// Copyright (c) 2026 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// Shared setup for the leak tests: launch a build, open the add-on's messenger, set the main
// location (and optionally a site location) through the add-on's own messages, and check the
// time-zone lookup worked (it needs cdn.geospoof.com).
import { Browser } from "./browser.mjs";
import { AddonMessenger } from "./extension.mjs";
import { sleep } from "./bidi.mjs";

export const PLACES = {
  paris: { lat: 48.8566, lon: 2.3522, tz: "Europe/Paris" },
  tokyo: { lat: 35.6762, lon: 139.6503, tz: "Asia/Tokyo", name: { city: "Tokyo", country: "Japan", displayName: "Tokyo, Japan" } },
  losAngeles: { lat: 34.0522, lon: -118.2437, tz: "America/Los_Angeles" },
  // regional-language-parity: places whose country's language Mozilla ships Firefox in, but not
  // for that region (docs/gap-audit.md rank 3). The zone decides the country, and so the locale.
  sydney: { lat: -33.8688, lon: 151.2093, tz: "Australia/Sydney", name: { city: "Sydney", country: "Australia", displayName: "Sydney, Australia" } },
  bogota: { lat: 4.711, lon: -74.0721, tz: "America/Bogota", name: { city: "Bogotá", country: "Colombia", displayName: "Bogotá, Colombia" } },
  malabo: { lat: 3.7504, lon: 8.7371, tz: "Africa/Malabo", name: { city: "Malabo", country: "Equatorial Guinea", displayName: "Malabo, Equatorial Guinea" } },
  luanda: { lat: -8.839, lon: 13.2894, tz: "Africa/Luanda", name: { city: "Luanda", country: "Angola", displayName: "Luanda, Angola" } },
  hongKong: { lat: 22.3193, lon: 114.1694, tz: "Asia/Hong_Kong", name: { city: "Hong Kong", country: "Hong Kong", displayName: "Hong Kong" } },
  mariehamn: { lat: 60.0973, lon: 19.9348, tz: "Europe/Mariehamn", name: { city: "Mariehamn", country: "Åland Islands", displayName: "Mariehamn, Åland Islands" } },
  longyearbyen: { lat: 78.2232, lon: 15.6267, tz: "Arctic/Longyearbyen", name: { city: "Longyearbyen", country: "Svalbard and Jan Mayen", displayName: "Longyearbyen, Svalbard and Jan Mayen" } },
  // regional-language-parity: places whose country's language Firefox isn't translated into.
  nairobi: { lat: -1.2921, lon: 36.8219, tz: "Africa/Nairobi", name: { city: "Nairobi", country: "Kenya", displayName: "Nairobi, Kenya" } },
  manila: { lat: 14.5995, lon: 120.9842, tz: "Asia/Manila", name: { city: "Manila", country: "Philippines", displayName: "Manila, Philippines" } },
};

/** The references live in the work dir (scripts/lib.sh's GSB_WORK), outside the repo. */
const REFERENCE_DIR = `${process.env.GSB_WORK || `${process.env.HOME}/Library/Caches/GeoSpoofBrowser`}/reference`;

/**
 * Mozilla's English Firefox ESR 153.9.0 for macOS (signed by Mozilla, team 43AQ936H96), the
 * oracle for stock-parity, native-surfaces and language-parity's meaningfulness check.
 */
export const STOCK_ESR = `${REFERENCE_DIR}/Firefox ESR.app/Contents/MacOS/firefox`;

/**
 * Mozilla's Japanese Firefox ESR 153.9.0 (mac/ja-JP-mac from archive.mozilla.org, GPG-checked
 * SHA512SUMS; docs/gap-audit.md's R1), the reference for language-parity.
 */
export const JA_REFERENCE = `${REFERENCE_DIR}/Firefox ESR ja.app/Contents/MacOS/firefox`;

/**
 * Mozilla's Firefox ESR 153.9.0 for macOS in each locale scripts/fetch-references.sh fetches
 * (mac/<locale> on archive.mozilla.org, SHA-512 checked against the GPG-verified SHA512SUMS),
 * locale -> binary. en-US is STOCK_ESR and ja-JP-mac JA_REFERENCE.
 */
export const REFERENCES = Object.freeze(
  Object.fromEntries(
    ["en-US", "ja-JP-mac", "fr", "en-GB", "es-MX", "es-ES", "pt-PT", "zh-TW", "sv-SE", "nb-NO"].map(locale => [
      locale,
      locale === "en-US" ? STOCK_ESR : locale === "ja-JP-mac" ? JA_REFERENCE : `${REFERENCE_DIR}/Firefox ESR ${locale}.app/Contents/MacOS/firefox`,
    ])
  )
);
/**
 * Launch a browser (GeoSpoof Browser unless `bin` says otherwise) and register its cleanup.
 * `env` is added to its environment and `args` go on its command line before the start URL;
 * `url` null opens what the startup prefs say. `omitPrefs` leaves test prefs out.
 */
export async function launch(ctx, { bin = ctx.bin, kind = "geospoof", extraPrefs = {}, omitPrefs = [], onLine = null, env = {}, args = [], url = "about:blank" } = {}) {
  const browser = new Browser({ bin, log: ctx.log, logFile: ctx.logFile, serverPort: ctx.server.address().port, extraPrefs, omitPrefs, onLine, kind, env, args });
  ctx.onExit(() => browser.killNow());
  const bidi = await browser.start(url);
  return { browser, bidi };
}

/**
 * Configure GeoSpoof through its messages. `main` and `site` are PLACES entries; `site` is a
 * site location for a.test. `locale` is a LocaleSpoofing value. Returns the messenger, or null
 * after reporting `ERROR <test> setup` when the time-zone lookup failed.
 */
export async function configure(ctx, test, bidi, { main = PLACES.paris, site = null, locale = { mode: "match" }, enabled = true } = {}) {
  const chrome = await bidi.chromeContext();
  const addon = new AddonMessenger(bidi, chrome, ctx.log);
  await addon.open();
  await addon.send({ type: "COMPLETE_ONBOARDING" });
  await addon.send({ type: "SET_PROTECTION_STATUS", payload: { enabled } });
  await addon.send({ type: "SET_LOCALE_SPOOFING", payload: { localeSpoofing: locale } });
  await addon.send({ type: "SET_LOCATION", payload: { latitude: main.lat, longitude: main.lon } });
  let siteId = null;
  if (site) {
    const saved = await addon.send({ type: "SAVE_SITE_LOCATION", payload: { patterns: ["a.test"], latitude: site.lat, longitude: site.lon, locationName: site.name } });
    siteId = saved?.id ?? null;
  }
  const s = await addon.send({ type: "GET_SETTINGS" });
  const siteEntry = s.siteLocations?.find(e => e.id === siteId);
  if (s.timezone?.identifier !== main.tz || (site && siteEntry?.timezone?.identifier !== site.tz)) {
    ctx.error(test, "setup", `time zone lookup failed (network): main ${s.timezone?.identifier ?? "null"}${site ? `, a.test ${siteEntry?.timezone?.identifier ?? "null"}` : ""}`);
    return null;
  }
  await sleep(1000);
  addon.chrome = chrome;
  return addon;
}

/** The engine's identity for a URL, read in the parent (what the engine means to apply). */
export async function engineIdentity(bidi, chrome, url) {
  const json = await bidi.evaluate(
    chrome,
    `JSON.stringify(ChromeUtils.importESModule("resource:///modules/geospoof/GeoSpoofEngine.sys.mjs").resolve(${JSON.stringify(url)}))`
  );
  return JSON.parse(json);
}

/** Accept-Language for a list of tags, as Firefox writes it (q = 0.9, 0.8 … 0.1). */
export function acceptLanguageOf(languages) {
  return languages.map((t, i) => (i === 0 ? t : `${t};q=0.${Math.max(10 - Math.min(10, i), 1)}`)).join(",");
}

export const near = (a, b) => typeof a === "number" && Math.abs(a - b) < 1e-3;
