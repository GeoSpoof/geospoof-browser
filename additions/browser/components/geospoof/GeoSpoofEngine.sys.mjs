/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * GeoSpoof Browser's engine module (docs/blueprint.md 4.2, 4.3, 4.7). Parent process only.
 *
 * Holds the policy the built-in GeoSpoof add-on sends, picks each top-level document's identity
 * with the extension's own resolver (GeoSpoofResolver.sys.mjs, bundled from the same extension
 * commit), and sets Firefox's per-tab BrowsingContext overrides: timezoneOverride,
 * languageOverride (a list, or "locale|list", engine patch E6) and the geolocation service
 * override through the GeoSpoofGeo window actor (which E4 makes behave like a current position).
 * Frames and workers follow their top context (Firefox's own DidSet hooks), so open pages change
 * with no reload.
 *
 * Navigation timing is by order, not by race: the engine patches call GeoSpoofEmulationPolicy
 * (nsIEmulationPolicy). E3 asks at every top-level navigation's process-switch decision and
 * gives a new document a new BrowsingContext when its identity differs, applying the identity
 * before the content process creates it; E1 lets a page restored from the back/forward cache
 * keep its own; E5 asks when a service worker starts. Two JavaScript hooks remain: the
 * navigation request's Accept-Language (sent before the decision) and a popup's opener identity.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  AddonManager: "resource://gre/modules/AddonManager.sys.mjs",
  AppConstants: "resource://gre/modules/AppConstants.sys.mjs",
  NetUtil: "resource://gre/modules/NetUtil.sys.mjs",
});
// The whole module namespace: defineESModuleGetters only takes named exports.
ChromeUtils.defineLazyGetter(lazy, "Resolver", () =>
  ChromeUtils.importESModule("resource:///modules/geospoof/GeoSpoofResolver.sys.mjs")
);
ChromeUtils.defineLazyGetter(lazy, "FirefoxLocales", () =>
  ChromeUtils.importESModule("resource:///modules/geospoof/FirefoxLocales.sys.mjs")
);
ChromeUtils.defineLazyGetter(lazy, "shippedLocales", () => new Set(lazy.FirefoxLocales.SHIPPED_LOCALES));
/** The languages Mozilla ships Firefox in, by language subtag (zh for zh-CN and zh-TW). */
ChromeUtils.defineLazyGetter(lazy, "shippedLanguages", () =>
  new Set(lazy.FirefoxLocales.SHIPPED_LOCALES.map(locale => locale.split("-")[0]))
);
/**
 * The languages Firefox's Settings ▸ Language dialog offers to add: the keys with `.accept = true`
 * in resource://gre/res/language.properties (browser/components/preferences/dialogs/languages.js),
 * lowercased. A missing key means not offered.
 */
ChromeUtils.defineLazyGetter(lazy, "offeredLanguages", () => {
  const offered = new Set();
  try {
    const bundle = Services.strings.createBundle("resource://gre/res/language.properties");
    for (const { key, value } of bundle.getSimpleEnumeration()) {
      const [code, property] = key.split(".");
      if (property === "accept" && value.trim() === "true") {
        offered.add(code.toLowerCase());
      }
    }
  } catch (e) {
    logError(`couldn't read the languages Firefox offers: ${e}`);
  }
  return offered;
});

export const ADDON_ID = "browser@geospoof.com";
/** The store GeoSpoof add-on: its page scripts would run on top of the engine (blueprint 4.5). */
export const STORE_ADDON_ID = "{a8f7e9c2-4d3b-4a1e-9f8c-7b6d5e4a3c2b}";
export const POLICY_DIR = "geospoof";
export const POLICY_FILE = "engine-policy.json";
export const BAD_POLICY_FILE = "engine-policy.bad.json";
export const MAX_POLICY_BYTES = 4 * 1024 * 1024;
export const MAX_SITE_GROUP_HOSTS = 200000;
const MAX_LANGUAGES = 10;
const MAX_ACCURACY_M = 100000;
const GEO_SHARED_KEY = "GeoSpoof:geo";
const ACTOR_NAME = "GeoSpoofGeo";

function logError(message) {
  console.error(`GeoSpoof engine: ${message}`);
}
function logWarning(message) {
  console.warn(`GeoSpoof engine: ${message}`);
}

// ─── Validation (blueprint 4.3, with nullable identity fields: plan finding 12) ───

class PolicyError extends Error {}
const fail = (field, why) => {
  throw new PolicyError(`${field}: ${why}`);
};
const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
const isInt = v => Number.isInteger(v);

function validTimeZone(tz) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function validateIdentity(raw, field) {
  if (!isObject(raw)) {
    fail(field, "not an object");
  }
  const out = {};
  if (raw.timezone === null || raw.timezone === undefined) {
    out.timezone = null;
  } else if (typeof raw.timezone !== "string" || !validTimeZone(raw.timezone)) {
    fail(`${field}.timezone`, "not an IANA time zone");
  } else {
    out.timezone = raw.timezone;
  }
  if (raw.languages === null || raw.languages === undefined) {
    out.languages = null;
  } else {
    if (
      !Array.isArray(raw.languages) ||
      raw.languages.length < 1 ||
      raw.languages.length > MAX_LANGUAGES
    ) {
      fail(`${field}.languages`, `not a list of 1 to ${MAX_LANGUAGES} tags`);
    }
    for (const tag of raw.languages) {
      try {
        if (typeof tag !== "string" || Intl.getCanonicalLocales(tag).length !== 1) {
          throw new Error();
        }
      } catch {
        fail(`${field}.languages`, "a tag is not a valid BCP 47 language tag");
      }
    }
    out.languages = [...raw.languages];
  }
  if (raw.position === null || raw.position === undefined) {
    out.position = null;
  } else {
    const p = raw.position;
    if (!isObject(p)) {
      fail(`${field}.position`, "not an object");
    }
    if (!Number.isFinite(p.latitude) || p.latitude < -90 || p.latitude > 90) {
      fail(`${field}.position.latitude`, "not a finite number from -90 to 90");
    }
    if (!Number.isFinite(p.longitude) || p.longitude < -180 || p.longitude > 180) {
      fail(`${field}.position.longitude`, "not a finite number from -180 to 180");
    }
    if (!Number.isFinite(p.accuracy) || p.accuracy <= 0 || p.accuracy > MAX_ACCURACY_M) {
      fail(`${field}.position.accuracy`, `not a finite number above 0 and at most ${MAX_ACCURACY_M}`);
    }
    out.position = { latitude: p.latitude, longitude: p.longitude, accuracy: p.accuracy };
  }
  if (raw.geolocationPrompt !== "none" && raw.geolocationPrompt !== "firefox") {
    fail(`${field}.geolocationPrompt`, 'not "none" or "firefox"');
  }
  out.geolocationPrompt = raw.geolocationPrompt;
  if (out.timezone === null && out.languages === null && out.position === null) {
    fail(field, "has no time zone, languages or position; send null instead");
  }
  return out;
}

/** The longest place name the display carries; a longer one is a bug, not a place. */
const MAX_DISPLAY_CHARS = 200;
const DISPLAY_CHANGED_TOPIC = "geospoof-display-changed";

function validPlace(raw) {
  return (
    isObject(raw) &&
    ["short", "full"].every(
      k => typeof raw[k] === "string" && raw[k].length > 0 && raw[k].length <= MAX_DISPLAY_CHARS
    )
  );
}

/**
 * The place names the browser's own screens show (docs/decisions.md, "The new tab shows where
 * websites see you"). Lenient, unlike the rest of the policy: display can't change what a page
 * sees, so a bad one becomes null (or loses only a bad site entry) with one warning, and never
 * stops the policy. A policy from an add-on older than display has none: null, no warning.
 */
function validateDisplay(raw, settings) {
  if (raw === undefined || raw === null) {
    return null;
  }
  const problems = [];
  let display = null;
  if (!isObject(raw)) {
    problems.push("not an object");
  } else if (raw.main !== null && !validPlace(raw.main)) {
    problems.push("main is not null or { short, full }");
  } else if (typeof raw.vpnSync !== "boolean") {
    problems.push("vpnSync is not a boolean");
  } else if (!isObject(raw.sites)) {
    problems.push("sites is not an object");
  } else {
    const ids = new Set(settings.siteLocations.map(e => e.id));
    const sites = {};
    for (const [id, place] of Object.entries(raw.sites)) {
      if (!ids.has(id)) {
        problems.push(`sites.${id} is not a site location in settings`);
      } else if (!validPlace(place)) {
        problems.push(`sites.${id} is not { short, full }`);
      } else {
        sites[id] = { short: place.short, full: place.full };
      }
    }
    display = {
      main: raw.main === null ? null : { short: raw.main.short, full: raw.main.full },
      vpnSync: raw.vpnSync,
      sites,
    };
  }
  if (problems.length) {
    logWarning(`display: ${problems.join("; ")}; ${display ? "dropped those entries" : "not shown"}`);
  }
  return display;
}

function countFramed(s) {
  return s.split("\n").filter(Boolean).length;
}

/**
 * Validate a policy and return a clean copy holding only the known fields. Throws a
 * PolicyError naming the first bad field. Unknown keys are ignored (a newer add-on).
 */
export function validatePolicy(raw) {
  let json;
  try {
    json = JSON.stringify(raw);
  } catch {
    fail("policy", "not serializable");
  }
  if (typeof json !== "string") {
    fail("policy", "not an object");
  }
  if (new TextEncoder().encode(json).length > MAX_POLICY_BYTES) {
    fail("policy", `larger than ${MAX_POLICY_BYTES} bytes`);
  }
  const p = JSON.parse(json);
  if (!isObject(p)) {
    fail("policy", "not an object");
  }
  if (p.version !== 1) {
    fail("version", "not 1");
  }
  if (!isInt(p.revision) || p.revision < 0) {
    fail("revision", "not an integer of 0 or more");
  }
  const bad = lazy.Resolver.invalidSettingsField(p.settings);
  if (bad !== null) {
    fail(bad, "invalid");
  }
  const s = p.settings;
  const settings = {
    enabled: s.enabled,
    scopeMode: s.scopeMode,
    allowlist: s.allowlist,
    denylist: s.denylist,
    siteLocations: s.siteLocations,
    proFeaturesBlocked: s.proFeaturesBlocked,
  };
  if (!isObject(p.siteGroups)) {
    fail("siteGroups", "not an object");
  }
  const siteGroups = {};
  let hosts = 0;
  for (const [token, g] of Object.entries(p.siteGroups)) {
    if (!isObject(g) || typeof g.d !== "string" || typeof g.f !== "string" || !isInt(g.n) || g.n < 0) {
      fail(`siteGroups.${token}`, "not { d, f, n }");
    }
    hosts += countFramed(g.d) + countFramed(g.f);
    siteGroups[token] = { d: g.d, f: g.f, n: g.n };
  }
  if (hosts > MAX_SITE_GROUP_HOSTS) {
    fail("siteGroups", `more than ${MAX_SITE_GROUP_HOSTS} hosts`);
  }
  if (!isObject(p.identities)) {
    fail("identities", "not an object");
  }
  const main =
    p.identities.main === null ? null : validateIdentity(p.identities.main, "identities.main");
  if (!isObject(p.identities.sites)) {
    fail("identities.sites", "not an object");
  }
  const ids = new Set(settings.siteLocations.map(e => e.id));
  const sites = {};
  for (const [id, identity] of Object.entries(p.identities.sites)) {
    if (!ids.has(id)) {
      fail(`identities.sites.${id}`, "not the id of a site location in settings");
    }
    sites[id] = validateIdentity(identity, `identities.sites.${id}`);
  }
  // Missing in a policy saved before the field existed: off until the add-on sends its own.
  if (p.webrtcProtection !== undefined && typeof p.webrtcProtection !== "boolean") {
    fail("webrtcProtection", "not a boolean");
  }
  return {
    version: 1,
    revision: p.revision,
    settings,
    siteGroups,
    identities: { main, sites },
    display: validateDisplay(p.display, settings),
    webrtcProtection: p.webrtcProtection === true,
  };
}

// ─── State ───

let policy = null;
let lookup = null;
let appliedAt = null;
let lastError = null;
let started = false;
/**
 * False once the built-in add-on is disabled, uninstalled or missing: the policy is cleared and
 * setPolicy refuses until the add-on is enabled again, so no tab keeps an identity the user can
 * no longer see or change.
 */
let addonActive = true;
/** Top BrowsingContext id → key of the identity last applied to it ("" for none). */
const appliedKey = new Map();
/** Top BrowsingContext id → the identity last applied to it (null for none). */
const appliedIdentity = new Map();
/**
 * Top BrowsingContext id → geoOf(identity). Mirrored in sharedData for the GeoSpoofGeo actor,
 * which sets it as the tab's geolocation service override in each process.
 */
const geoByContext = new Map();
/** Service worker scope key (origin + partition) → key of the identity it started with (E5b). */
const workerKeys = new Map();
/**
 * Top BrowsingContext id → the URL of a navigation the identity was applied for whose document
 * doesn't exist yet. Until it does, the context's currentURI is the old page's (or about:blank),
 * so a policy change in that window must resolve this URL, not currentURI.
 */
const pendingSpec = new Map();

function keyOf(identity) {
  return identity ? JSON.stringify(identity) : "";
}

/**
 * The position a tab with `identity` gets, or null. `withoutPrompt` ("Preserve location prompts"
 * off) travels with it into the override, where engine patch E14 answers the tab's requests with
 * no prompt for exactly as long as the override is set. Nothing is written to the permission store.
 */
function geoOf(identity) {
  return identity?.position
    ? { ...identity.position, withoutPrompt: identity.geolocationPrompt === "none" }
    : null;
}

function isTopContent(bc) {
  return !!bc && bc.isContent && !bc.parent;
}

/**
 * The language override for an identity (engine patches E6, E8): its list, comma-separated, or
 * "locale|list" when its Intl locale isn't the list's first tag, and "locale|list|strings" when the
 * Firefox build its language maps to (firefoxLocaleFor) isn't en-US, the app's own: page-visible
 * strings then come from that build's copy packaged at resource://gre/res/page-l10n/<strings>/
 * (product patch B9), where Japanese is ja-JP-mac, Mozilla's macOS Japanese build.
 */
export function languageOverrideOf(identity) {
  const list = identity?.languages?.join(",") ?? "";
  if (!list) {
    return "";
  }
  const locale = identity.locale ?? identity.languages[0];
  const firefox = firefoxLocaleFor(locale);
  if (firefox && firefox !== "en-US") {
    return `${locale}|${list}|${firefox === "ja" ? "ja-JP-mac" : firefox}`;
  }
  return locale !== identity.languages[0] ? `${locale}|${list}` : list;
}

/** Accept-Language for a list of tags, as Firefox writes it for the pref (q-values 0.9, 0.8 …). */
export function acceptLanguageOf(languages) {
  return languages
    .map((tag, i) => (i === 0 ? tag : `${tag};q=0.${Math.max(10 - Math.min(10, i), 1)}`))
    .join(",");
}

/**
 * The identity for a top-level document at `spec`, or null for none (GeoSpoof off, out of
 * scope, restricted, no policy). Throws only on a resolver bug.
 */
export function resolve(spec) {
  if (!policy || !spec) {
    return null;
  }
  const r = lazy.Resolver.resolveSiteSettings(
    policy.settings,
    spec,
    lazy.Resolver.isRestrictedUrl,
    lookup
  );
  if (!r.enabled) {
    return null;
  }
  const site = r.siteLocation ? policy.identities.sites[r.siteLocation.id] : undefined;
  return site ?? policy.identities.main ?? null;
}

/**
 * What the browser's own screens show for a top-level document at `spec` (the toolbar, the
 * selected tab's URL) or for no document (null: the new tab). Reads only the policy: never Core
 * Location, the network or anything else that could hold the user's real place.
 *   null: no policy, or a policy without display (an older add-on);
 *   "first": no main place (also while off);
 *   "off": GeoSpoof off, or this page out of scope (`site` is its host, null for file: or data:);
 *   "site": a site location with a display entry covers the site;
 *   "vpn" / "on": the main place, synced with the VPN or not.
 * `timezone` is the identity's (the site's, else the main one's) and may be null.
 */
export function displayFor(spec) {
  if (!policy?.display) {
    return null;
  }
  const { display, settings, identities } = policy;
  const result = (state, place = null, timezone = null, site = null) => ({ state, place, timezone, site });
  if (!settings.enabled) {
    return result(display.main ? "off" : "first");
  }
  // A page the engine covers, judged as resolve() judges it (reader view by its article's page,
  // a blob: page by its site); the browser's own pages fall through to the main place.
  const page = typeof spec === "string" ? lazy.Resolver.pageUrlForScope(spec) : null;
  if (page && !lazy.Resolver.isRestrictedUrl(page)) {
    let host = null;
    try {
      host = /^https?:/i.test(page) ? Services.io.newURI(page).host || null : null;
    } catch {}
    const r = lazy.Resolver.resolveSiteSettings(settings, spec, lazy.Resolver.isRestrictedUrl, lookup);
    if (!r.enabled) {
      return result("off", null, null, host);
    }
    const id = r.siteLocation?.id;
    if (id !== undefined && Object.hasOwn(display.sites, id)) {
      const identity = identities.sites[id] ?? identities.main;
      return result("site", display.sites[id], identity?.timezone ?? null, host);
    }
  }
  if (!display.main) {
    return result("first");
  }
  return result(display.vpnSync ? "vpn" : "on", display.main, identities.main?.timezone ?? null);
}

function safeResolve(uri) {
  try {
    return { identity: resolve(uri?.spec) };
  } catch (e) {
    let host = "";
    try {
      host = uri.host;
    } catch {}
    logError(`resolver failed for a page on ${host || "(no host)"}: ${e}`);
    return null;
  }
}

function publishGeo() {
  Services.ppmm.sharedData.set(GEO_SHARED_KEY, new Map(geoByContext));
  Services.ppmm.sharedData.flush();
}

/** Ask every window global in the tab to re-read its position. */
function notifyGeoActors(bc) {
  for (const ctx of bc.getAllBrowsingContextsInSubtree()) {
    const wgp = ctx.currentWindowGlobal;
    if (!wgp) {
      continue;
    }
    try {
      wgp.getActor(ACTOR_NAME).sendAsyncMessage("apply");
    } catch {
      // A window global that is going away, or one the actor doesn't cover.
    }
  }
}

/** Key of what a context has now; "?" for overrides set by someone else (Firefox's copy). */
function currentKey(bc) {
  if (appliedKey.has(bc.id)) {
    return appliedKey.get(bc.id);
  }
  return bc.timezoneOverride || bc.languageOverride || geoByContext.has(bc.id) ? "?" : "";
}

/** Set (or, for null, clear) the identity on a top-level content context. */
export function applyIdentity(bc, identity) {
  if (!isTopContent(bc) || bc.isDiscarded) {
    return false;
  }
  const key = keyOf(identity);
  const tz = identity?.timezone ?? "";
  const lang = languageOverrideOf(identity);
  const geoBefore = JSON.stringify(geoByContext.get(bc.id) ?? null);
  const geoAfter = JSON.stringify(geoOf(identity));
  if (
    appliedKey.get(bc.id) === key &&
    bc.timezoneOverride === tz &&
    bc.languageOverride === lang &&
    geoBefore === geoAfter
  ) {
    return false;
  }
  try {
    if (bc.timezoneOverride !== tz) {
      bc.timezoneOverride = tz;
    }
    if (bc.languageOverride !== lang) {
      bc.languageOverride = lang;
    }
  } catch (e) {
    logError(`couldn't set the overrides on a tab: ${e}`);
    return false;
  }
  appliedKey.set(bc.id, key);
  appliedIdentity.set(bc.id, identity);
  if (geoBefore !== geoAfter) {
    if (identity?.position) {
      geoByContext.set(bc.id, geoOf(identity));
    } else {
      geoByContext.delete(bc.id);
    }
    publishGeo();
    notifyGeoActors(bc);
  }
  return true;
}

/** The browser's own Accept-Language for `uri`, with no tab override (plan finding 11). */
function defaultAcceptLanguage(uri) {
  try {
    const ch = lazy.NetUtil.newChannel({ uri, loadUsingSystemPrincipal: true }).QueryInterface(
      Ci.nsIHttpChannel
    );
    return ch.getRequestHeader("Accept-Language");
  } catch {
    return null;
  }
}

/**
 * A navigation request is sent with the tab's current context, so its Accept-Language would be
 * the last page's; it follows its destination instead (each redirect hop included).
 */
function setNavigationAcceptLanguage(ch, bc) {
  const r = safeResolve(ch.URI);
  if (!r) {
    return;
  }
  const languages = r.identity?.languages;
  if (languages) {
    if (bc.languageOverride !== languageOverrideOf(r.identity)) {
      ch.setRequestHeader("Accept-Language", acceptLanguageOf(languages), false);
    }
    return;
  }
  if (bc.languageOverride) {
    const value = defaultAcceptLanguage(ch.URI);
    if (value) {
      ch.setRequestHeader("Accept-Language", value, false);
    }
  }
}

function onAttached(bc) {
  if (!isTopContent(bc)) {
    return;
  }
  if (bc.opener && appliedIdentity.has(bc.opener.top.id)) {
    // A popup: the opener's identity at once, so its initial about:blank can't show the real
    // zone to the opener (blueprint 4.2). Its first real document gets its own through E3.
    applyIdentity(bc, appliedIdentity.get(bc.opener.top.id));
    return;
  }
  if (appliedIdentity.size && !appliedKey.has(bc.id)) {
    // A replacement context: Firefox copied the previous one's zone and language
    // (CanonicalBrowsingContext::ReplacedBy). Record it so identityDiffers compares correctly.
    const previous = [...appliedIdentity.entries()].find(([id]) => {
      const other = BrowsingContext.get(id);
      return other && other !== bc && other.browserId === bc.browserId && !other.isDiscarded;
    });
    if (previous && bc.timezoneOverride === (previous[1]?.timezone ?? "") &&
        bc.languageOverride === languageOverrideOf(previous[1])) {
      appliedKey.set(bc.id, keyOf(previous[1]));
      appliedIdentity.set(bc.id, previous[1]);
      // And its position, which lives in sharedData by context id: without it the new document's
      // actor finds none and the page gets the real service (PR #6 review, finding 2).
      if (geoByContext.has(previous[0])) {
        geoByContext.set(bc.id, geoByContext.get(previous[0]));
        publishGeo();
      }
    }
  }
}

function onWindowGlobal(wgp) {
  try {
    const bc = wgp.browsingContext;
    if (isTopContent(bc) && !wgp.isInitialDocument) {
      pendingSpec.delete(bc.id);
    }
  } catch (e) {
    logError(`window-global-created: ${e}`);
  }
}

function onDiscarded(bc) {
  pendingSpec.delete(bc.id);
  appliedKey.delete(bc.id);
  appliedIdentity.delete(bc.id);
  if (geoByContext.delete(bc.id)) {
    publishGeo();
  }
}

const observer = {
  observe(subject, topic) {
    if (topic === "browsing-context-attached") {
      onAttached(subject);
      return;
    }
    if (topic === "browsing-context-discarded") {
      onDiscarded(subject);
      return;
    }
    if (topic === "window-global-created") {
      onWindowGlobal(subject);
      return;
    }
    if (topic !== "http-on-modify-request" || !policy) {
      return;
    }
    let ch;
    try {
      ch = subject.QueryInterface(Ci.nsIHttpChannel);
    } catch {
      return;
    }
    const li = ch.loadInfo;
    if (!li || li.externalContentPolicyType !== Ci.nsIContentPolicy.TYPE_DOCUMENT) {
      return;
    }
    const bc = li.targetBrowsingContext || li.browsingContext;
    if (!isTopContent(bc)) {
      return;
    }
    try {
      setNavigationAcceptLanguage(ch, bc);
    } catch (e) {
      logError(`couldn't set a navigation's Accept-Language: ${e}`);
    }
  },
  QueryInterface: ChromeUtils.generateQI(["nsIObserver"]),
};

const TOPICS = [
  "http-on-modify-request",
  "browsing-context-attached",
  "browsing-context-discarded",
  "window-global-created",
];

// ─── Engine patches' policy service (nsIEmulationPolicy, E3 and E5) ───

/** The page URL whose identity a service worker of `principal` gets. */
function workerSpec(principal) {
  // A partitioned (third-party) worker follows its partition's top-level site, as its frames
  // follow their top document.
  const m = /^\((https?),([^,)]+)(?:,(\d+))?/.exec(principal.originAttributes?.partitionKey ?? "");
  if (m) {
    return `${m[1]}://${m[2]}${m[3] ? `:${m[3]}` : ""}/`;
  }
  return principal.isContentPrincipal ? `${principal.originNoSuffix}/` : null;
}

function workerKey(principal) {
  return `${principal.originNoSuffix}^${principal.originAttributes?.partitionKey ?? ""}`;
}

/**
 * Firefox calls this (docshell/base/nsIEmulationPolicy.idl) at every top-level navigation's
 * process-switch decision and when a service worker starts.
 */
export class GeoSpoofEmulationPolicy {
  identityDiffers(bc, uri) {
    const r = safeResolve(uri);
    if (!r || !isTopContent(bc)) {
      return false;
    }
    // The published position counts too, so a context that has the zone and language but not the
    // position (whatever the order of attach and this call) gets it from applyToContext.
    return (
      currentKey(bc) !== keyOf(r.identity) ||
      JSON.stringify(geoByContext.get(bc.id) ?? null) !== JSON.stringify(geoOf(r.identity))
    );
  }

  applyToContext(bc, uri) {
    const r = safeResolve(uri);
    if (r) {
      pendingSpec.set(bc.id, uri.spec);
      applyIdentity(bc, r.identity);
    }
  }

  workerOverridesFor(principal, timezone, locale, languages) {
    timezone.value = "";
    locale.value = "";
    languages.value = "";
    const spec = workerSpec(principal);
    if (!spec) {
      return;
    }
    const r = safeResolve(Services.io.newURI(spec));
    const identity = r?.identity ?? null;
    workerKeys.set(workerKey(principal), keyOf(identity));
    timezone.value = identity?.timezone ?? "";
    if (identity?.languages) {
      locale.value = identity.locale ?? identity.languages[0];
      languages.value = identity.languages.join(",");
    }
  }
}
GeoSpoofEmulationPolicy.prototype.QueryInterface = ChromeUtils.generateQI(["nsIEmulationPolicy"]);

/**
 * E5b: a running service worker whose identity changed is stopped; Firefox starts it again on
 * its next event, and the policy gives it the new overrides then. One key can cover several
 * registrations: other scopes on the same origin, and the same origin in a private window or a
 * container (workerKey has no origin attributes). Every one of them is stopped, and the key is
 * forgotten only after the loop, or the registrations after the first keep the old identity.
 */
function restartChangedServiceWorkers() {
  let swm;
  try {
    swm = Cc["@mozilla.org/serviceworkers/manager;1"].getService(Ci.nsIServiceWorkerManager);
  } catch {
    return 0;
  }
  let stopped = 0;
  const changed = new Map();
  const regs = swm.getAllRegistrations();
  for (let i = 0; i < regs.length; i++) {
    const reg = regs.queryElementAt(i, Ci.nsIServiceWorkerRegistrationInfo);
    const key = workerKey(reg.principal);
    if (!workerKeys.has(key) || !reg.activeWorker) {
      continue;
    }
    if (!changed.has(key)) {
      const spec = workerSpec(reg.principal);
      const r = spec ? safeResolve(Services.io.newURI(spec)) : null;
      changed.set(key, !!r && keyOf(r.identity) !== workerKeys.get(key));
    }
    if (changed.get(key)) {
      try {
        // Returns null when the worker isn't running; then its next start gets the new identity.
        reg.activeWorker.terminateWorker()?.catch(e => logWarning(`couldn't restart a service worker: ${e}`));
        stopped++;
      } catch (e) {
        logWarning(`couldn't restart a service worker: ${e}`);
      }
    }
  }
  for (const [key, isChanged] of changed) {
    if (isChanged) {
      workerKeys.delete(key);
    }
  }
  return stopped;
}

// ─── Open tabs ───

function* topContentContexts() {
  for (const win of Services.wm.getEnumerator("navigator:browser")) {
    for (const browser of win.gBrowser?.browsers ?? []) {
      const bc = browser.browsingContext;
      if (isTopContent(bc) && !bc.isDiscarded) {
        yield bc;
      }
    }
  }
}

function reapply() {
  const seen = new Set();
  const specOf = bc => {
    const pending = pendingSpec.get(bc.id);
    return pending ? Services.io.newURI(pending) : bc.currentURI;
  };
  for (const bc of topContentContexts()) {
    seen.add(bc.id);
    const r = safeResolve(specOf(bc));
    if (r) {
      applyIdentity(bc, r.identity);
    }
  }
  // Pages in the back/forward cache keep their own context (E1): bring them up to date too.
  for (const id of [...appliedKey.keys()]) {
    const bc = BrowsingContext.get(id);
    if (!seen.has(id) && bc && !bc.isDiscarded && isTopContent(bc)) {
      const r = safeResolve(specOf(bc));
      if (r) {
        applyIdentity(bc, r.identity);
      }
    }
  }
  try {
    restartChangedServiceWorkers();
  } catch (e) {
    logError(`couldn't update the service workers: ${e}`);
  }
}

function countTabs() {
  let tabs = 0;
  for (const _ of topContentContexts()) {
    tabs++;
  }
  return tabs;
}

// ─── Persistence ───

function policyFile(name = POLICY_FILE) {
  const file = Services.dirsvc.get("ProfD", Ci.nsIFile);
  file.append(POLICY_DIR);
  file.append(name);
  return file;
}

/**
 * Raw "latitude,longitude,accuracy" → the position pages get for it this session (gap ranks 2
 * and 11). A real fix has unrounded coordinates, so the configured digits would stand out; its
 * accuracy is whole metres, as Firefox's macOS provider gives it (Core Location: 39 of 39 answers,
 * measured 2026-12-30, docs/decisions.md "Delivered accuracy is whole metres, as Core Location's
 * is"). Drawn once per raw value, so every call agrees; the
 * extension's precision period changes the raw point, which brings a new draw. Holds only the
 * current policy's values. Math.random is fine: this is parent-process code no page can observe.
 */
const naturalPositions = new Map();
function openFraction() {
  let f = 0;
  while (f === 0) {
    f = Math.random();
  }
  return f;
}
function drawNaturalPosition({ latitude, longitude, accuracy }) {
  // Uniform in a disc of radius under 0.5 m, never exactly on the raw point.
  const r = 0.5 * Math.sqrt(openFraction()) * (1 - Number.EPSILON);
  const theta = 2 * Math.PI * Math.random();
  const dLat = (r * Math.cos(theta)) / 111320;
  const cos = Math.max(Math.cos((latitude * Math.PI) / 180), 1e-9);
  const dLon = (r * Math.sin(theta)) / (111320 * cos);
  let lat = latitude + dLat;
  if (lat > 90 || lat < -90) {
    lat = latitude - dLat;
  }
  let lon = longitude + dLon;
  if (lon > 180) {
    lon -= 360;
  } else if (lon < -180) {
    lon += 360;
  }
  const acc = Math.min(Math.max(Math.round(accuracy), 1), MAX_ACCURACY_M);
  return { latitude: lat, longitude: lon, accuracy: acc };
}
/**
 * The Firefox build whose language list an identity gets (gap rank 3): its first tag if Mozilla
 * ships Firefox in it, else that tag's language if Mozilla ships that, else the build in the same
 * language REGIONAL_FALLBACK names for the tag, or for its language when the tag has more than a
 * language (en-AU, not en; Spanish by whether the region is in the Americas), else none.
 */
function firefoxLocaleFor(tag) {
  if (lazy.shippedLocales.has(tag)) {
    return tag;
  }
  const [language, ...rest] = tag.split("-");
  if (lazy.shippedLocales.has(language)) {
    return language;
  }
  const { AMERICAS, REGIONAL_FALLBACK } = lazy.FirefoxLocales;
  const fallback = Object.hasOwn(REGIONAL_FALLBACK, tag)
    ? REGIONAL_FALLBACK[tag]
    : rest.length && Object.hasOwn(REGIONAL_FALLBACK, language)
      ? REGIONAL_FALLBACK[language]
      : null;
  if (typeof fallback === "object" && fallback) {
    const region = regionOf(rest);
    return region && AMERICAS.has(region) ? fallback.americas : fallback.elsewhere;
  }
  return fallback;
}
/** The region in a tag's subtags after the language: the first of two letters or three digits. */
function regionOf(subtags) {
  return subtags.find(t => /^([A-Za-z]{2}|[0-9]{3})$/.test(t))?.toUpperCase();
}
/** Firefox's default language list for a build, or null when it can't be read. */
function defaultListOf(firefox) {
  try {
    const languages = Services.locale.defaultAcceptLanguagesFor(firefox).split(", ").filter(Boolean);
    return languages.length ? languages : null;
  } catch (e) {
    logError(`couldn't read Firefox's language list for ${firefox}: ${e}`);
    return null;
  }
}
/**
 * `identity` with the language list that Firefox build sends (engine patch E9: Japanese is
 * "ja, en-US, en") and its own first tag kept as the Intl `locale`, as Mozilla's Japanese build
 * reports ja-JP. A tag with a region in a language Firefox isn't translated into (sw-KE) gets the
 * UNLOCALIZED_BASE build's list, with the language first when Firefox's Languages dialog offers it,
 * and the Intl locale en-<region>: an English (British) Firefox on a Mac set to English with that
 * region, whose user added the language (docs/decisions.md, 2026-12-30). Any other tag Firefox
 * doesn't ship (a bare sw, zh-SG) keeps the identity's own list.
 */
function withFirefoxLanguages(identity) {
  const tag = identity?.languages?.[0];
  if (!tag) {
    return identity;
  }
  const firefox = firefoxLocaleFor(tag);
  if (firefox) {
    const languages = defaultListOf(firefox);
    return languages ? { ...identity, languages, locale: tag } : identity;
  }
  const [language, ...rest] = tag.split("-");
  const region = regionOf(rest);
  if (!region || lazy.shippedLanguages.has(language.toLowerCase())) {
    return identity;
  }
  const base = lazy.FirefoxLocales.UNLOCALIZED_BASE;
  const languages = defaultListOf(base);
  if (!languages) {
    return identity;
  }
  const offered = lazy.offeredLanguages.has(language.toLowerCase());
  return {
    ...identity,
    languages: offered ? [language.toLowerCase(), ...languages] : languages,
    locale: `${base.split("-")[0]}-${region}`,
  };
}
/** `p` with withFirefoxLanguages applied to each identity; `p` itself is not changed. */
function withFirefoxLanguageLists(p) {
  const sites = {};
  for (const [id, identity] of Object.entries(p.identities.sites)) {
    sites[id] = withFirefoxLanguages(identity);
  }
  return { ...p, identities: { main: withFirefoxLanguages(p.identities.main), sites } };
}
/** `p` with each identity's position replaced by its natural one; `p` itself is not changed. */
function withNaturalPositions(p) {
  const kept = new Map();
  const natural = identity => {
    if (!identity?.position) {
      return identity;
    }
    const { latitude, longitude, accuracy } = identity.position;
    const key = `${latitude},${longitude},${accuracy}`;
    const position =
      kept.get(key) ?? naturalPositions.get(key) ?? drawNaturalPosition(identity.position);
    kept.set(key, position);
    return { ...identity, position };
  };
  const sites = {};
  for (const [id, identity] of Object.entries(p.identities.sites)) {
    sites[id] = natural(identity);
  }
  const identities = { main: natural(p.identities.main), sites };
  naturalPositions.clear();
  for (const [key, position] of kept) {
    naturalPositions.set(key, position);
  }
  return { ...p, identities };
}
/**
 * The pref WebRTC Protection turns on (docs/decisions.md, 2027-01-02, "WebRTC Protection sends
 * WebRTC through the proxy a page was loaded through, and is on by default"): a page loaded
 * through a proxy gets WebRTC only through that proxy (PeerConnectionImpl::ShouldForceProxy), so
 * WebRTC can't show it the address the proxy hides. Without a proxy it changes nothing a page
 * sees. The other prefs of Firefox's own `disable_non_proxied_udp` (no_host,
 * default_address_only) are left alone: no_host puts the raw LAN address in getStats() where
 * stock Firefox shows a .local name (measured on ESR 153.9.0).
 */
export const WEBRTC_PROXY_PREF = "media.peerconnection.ice.proxy_only_if_behind_proxy";

/**
 * Set WEBRTC_PROXY_PREF on the default branch, as the Safe Browsing defaults are: nothing is
 * written to the profile, and a value the user set in about:config wins. Off is Firefox's default.
 */
function applyWebrtcProtection(on) {
  Services.prefs.getDefaultBranch("").setBoolPref(WEBRTC_PROXY_PREF, on);
}

function install(next) {
  // A copy: the caller's object, which setPolicy saves, keeps the raw values.
  if (next) {
    next = withNaturalPositions(withFirefoxLanguageLists(next));
  } else {
    naturalPositions.clear();
  }
  policy = next;
  lookup = next ? lazy.Resolver.createSiteGroupLookup(next.siteGroups) : null;
  applyWebrtcProtection(next?.webrtcProtection === true);
  Services.obs.notifyObservers(null, DISPLAY_CHANGED_TOPIC);
}

/**
 * Read the policy saved by the last setPolicy, synchronously, so the first page after a restart
 * gets its identity before the add-on starts. A bad file is renamed engine-policy.bad.json and
 * no identity is used: no spoof for the first pages beats one we can't trust (blueprint 4.7).
 */
export function loadPolicyFromDisk() {
  const file = policyFile();
  if (!file.exists()) {
    install(null);
    return false;
  }
  try {
    if (file.fileSize > MAX_POLICY_BYTES) {
      throw new PolicyError(`policy: larger than ${MAX_POLICY_BYTES} bytes`);
    }
    install(validatePolicy(JSON.parse(Cu.readUTF8File(file))));
    return true;
  } catch (e) {
    install(null);
    lastError = `saved policy rejected: ${e.message ?? e}`;
    logError(`${lastError}; renamed to ${BAD_POLICY_FILE}`);
    try {
      const bad = policyFile(BAD_POLICY_FILE);
      if (bad.exists()) {
        bad.remove(false);
      }
      file.moveTo(null, BAD_POLICY_FILE);
    } catch (moveError) {
      logError(`couldn't rename the bad policy file: ${moveError}`);
    }
    return false;
  }
}

async function persist(p) {
  const file = policyFile();
  try {
    await IOUtils.makeDirectory(file.parent.path, { ignoreExisting: true });
    await IOUtils.writeJSON(file.path, p, { tmpPath: `${file.path}.tmp` });
  } catch (e) {
    logWarning(`couldn't save the policy (it is live until the browser quits): ${e}`);
  }
}

// ─── API (the experiment API's parent script calls these) ───

/**
 * Validate, swap in whole, persist, re-apply to open tabs. Rejects with a message naming the
 * field; the previous policy stays in force.
 */
export async function setPolicy(raw, callerId) {
  if (callerId !== ADDON_ID) {
    const message = `setPolicy refused: caller ${callerId} is not ${ADDON_ID}`;
    logError(message);
    throw new Error(message);
  }
  if (!addonActive) {
    const message = `setPolicy refused: ${ADDON_ID} is not enabled`;
    logError(message);
    throw new Error(message);
  }
  let next;
  try {
    next = validatePolicy(raw);
  } catch (e) {
    lastError = e.message;
    logError(`policy rejected: ${e.message}`);
    throw new Error(e.message);
  }
  install(next);
  lastError = null;
  await persist(next);
  if (!addonActive) {
    // Turned off while saving: deactivate() deleted the file before this write landed, so the
    // next start would apply it until checkAddon() ran. deactivate() already reset the tabs.
    await removePolicyFile();
    const message = `setPolicy refused: ${ADDON_ID} was turned off while saving`;
    logError(message);
    throw new Error(message);
  }
  reapply();
  appliedAt = Date.now();
  return getState();
}

export function getState() {
  return {
    policyRevision: policy ? policy.revision : null,
    appliedAt,
    openTabs: countTabs(),
    lastError,
    // Reserved for a list of the build's engine patches; nothing fills or reads it yet.
    capabilities: [],
  };
}

/**
 * GeoSpoof is off at the add-on level (disabled by privileged code, uninstalled, or missing;
 * about:addons doesn't list the built-in add-on): clear the policy, put every open tab and service
 * worker back to its real identity, and delete the saved policy so the next start doesn't bring it
 * back. The add-on sends a new policy when it starts again.
 */
export async function deactivate(reason) {
  addonActive = false;
  const hadPolicy = policy !== null;
  install(null);
  if (hadPolicy) {
    reapply();
  }
  appliedAt = null;
  await removePolicyFile();
  logWarning(`${reason}: policy cleared, every tab has its real identity`);
}

async function removePolicyFile() {
  try {
    await IOUtils.remove(policyFile().path, { ignoreAbsent: true });
  } catch (e) {
    logWarning(`couldn't delete the saved policy: ${e}`);
  }
}

const addonListener = {
  onEnabling(addon) {
    if (addon.id === ADDON_ID) {
      addonActive = true;
    }
  },
  onInstalling(addon) {
    if (addon.id === ADDON_ID) {
      addonActive = true;
    }
  },
  onDisabled(addon) {
    if (addon.id === ADDON_ID) {
      deactivate(`${ADDON_ID} was disabled`);
    }
  },
  onUninstalling(addon) {
    if (addon.id === ADDON_ID) {
      deactivate(`${ADDON_ID} is being uninstalled`);
    }
  },
  onOperationCancelled(addon) {
    // An undone uninstall: the add-on is running again and sends its policy.
    if (addon.id === ADDON_ID && addon.isActive) {
      addonActive = true;
    }
  },
};

let watching = false;
/** Follow the built-in add-on's enabled state (AddonManager listener). Idempotent. */
export function watchAddon() {
  if (!watching) {
    watching = true;
    lazy.AddonManager.addAddonListener(addonListener);
  }
}

/**
 * Once the UI is up (the add-on starts before the first window): if the built-in add-on is
 * missing or not active, the policy loaded from disk at startup must not stay in force.
 */
export async function checkAddon() {
  let addon = null;
  try {
    addon = await lazy.AddonManager.getAddonByID(ADDON_ID);
  } catch (e) {
    logWarning(`couldn't check ${ADDON_ID}: ${e}`);
    return;
  }
  if (!addon || !addon.isActive) {
    await deactivate(`${ADDON_ID} is ${addon ? "not enabled" : "not installed"}`);
  }
}

async function disableStoreAddon() {
  try {
    const addon = await lazy.AddonManager.getAddonByID(STORE_ADDON_ID);
    if (addon && addon.isActive) {
      await addon.disable();
      logWarning("disabled the GeoSpoof store add-on: GeoSpoof is built into this browser");
    }
  } catch (e) {
    logWarning(`couldn't check for the GeoSpoof store add-on: ${e}`);
  }
}

/** What configure writes into AppConstants when a build has no Google Safe Browsing key. */
const NO_SAFE_BROWSING_KEY = "no-google-safebrowsing-api-key";
/**
 * The default-branch Safe Browsing prefs for a build's Google Safe Browsing key
 * (AppConstants.MOZ_GOOGLE_SAFEBROWSING_API_KEY; docs/decisions.md, 2026-12-28, "Safe Browsing is
 * on exactly when the build has a key"). Without a key every check is off: SafeBrowsing.sys.mjs
 * clears the Google providers' URLs then, so Settings would claim protection the build can't
 * give. With one, malware and phishing keep Firefox's defaults. The download checks are off
 * either way: GeoSpoof LLC's key can't fetch goog-badbinurl-proto (measured), and the
 * download-reputation service isn't part of Google's public Safe Browsing API (read). Pure: the
 * key goes in, pref names and values come out, and the key is never logged.
 */
export function safeBrowsingDefaults(key, { official = false } = {}) {
  const trimmed = typeof key === "string" ? key.trim() : "";
  const prefs = {};
  if (!trimmed || trimmed === NO_SAFE_BROWSING_KEY) {
    prefs["browser.safebrowsing.malware.enabled"] = false;
    prefs["browser.safebrowsing.phishing.enabled"] = false;
  }
  prefs["browser.safebrowsing.downloads.enabled"] = false;
  prefs["browser.safebrowsing.downloads.remote.enabled"] = false;
  // Safe Browsing v5 has one social-engineering list (se-4b). An official build (MOZILLA_OFFICIAL,
  // the release build) knows it only as goog-phish-proto, a development build only as
  // googpub-phish-proto (nsUrlClassifierUtils.cpp, THREAT_NAME_CONV_TABLE_V5), so in an official
  // build branding/geospoof-prefs.js's googpub-phish-proto names a list v5 can't fetch and phishing
  // pages load (measured on the first release build, 2026-12-29). The names are local; the list is
  // whatever GeoSpoof LLC's key fetches.
  if (official) {
    prefs["urlclassifier.phishTable"] = "goog-phish-proto,moztest-phish-simple";
    prefs["browser.safebrowsing.provider.google5.lists"] = "goog-phish-proto,goog-malware-proto,goog-unwanted-proto";
  }
  return prefs;
}
/** Write safeBrowsingDefaults() for this build to the default branch (a user's choice wins). */
function applySafeBrowsingDefaults() {
  const defaults = Services.prefs.getDefaultBranch("");
    const prefs = safeBrowsingDefaults(lazy.AppConstants.MOZ_GOOGLE_SAFEBROWSING_API_KEY, {
    official: lazy.AppConstants.MOZILLA_OFFICIAL,
  });
  for (const [name, value] of Object.entries(prefs)) {
    if (typeof value === "boolean") {
      defaults.setBoolPref(name, value);
    } else {
      defaults.setStringPref(name, value);
    }
  }
}
/** Load the saved policy, register the hooks and the geolocation actor. Idempotent. */
export function startup() {
  if (started) {
    return;
  }
  started = true;
  // Before BrowserGlue's idle-task SafeBrowsing.init() reads these (profile-after-change).
  applySafeBrowsingDefaults();
  loadPolicyFromDisk();
  publishGeo();
  for (const topic of TOPICS) {
    Services.obs.addObserver(observer, topic);
  }
  ChromeUtils.registerWindowActor(ACTOR_NAME, {
    parent: { esModuleURI: "resource:///modules/geospoof/actors/GeoSpoofGeoParent.sys.mjs" },
    child: {
      esModuleURI: "resource:///modules/geospoof/actors/GeoSpoofGeoChild.sys.mjs",
      events: { DOMWindowCreated: {} },
    },
    allFrames: true,
    messageManagerGroups: ["browsers"],
  });
  const onUiReady = () => {
    Services.obs.removeObserver(onUiReady, "browser-delayed-startup-finished");
    watchAddon();
    checkAddon();
    disableStoreAddon();
  };
  Services.obs.addObserver(onUiReady, "browser-delayed-startup-finished");
}

/** Tests only: forget everything (doesn't touch the file). */
export function _resetForTesting() {
  install(null);
  appliedAt = null;
  lastError = null;
  addonActive = true;
  appliedKey.clear();
  appliedIdentity.clear();
  geoByContext.clear();
  workerKeys.clear();
  pendingSpec.clear();
}

/** Tests only: a copy of the policy in force (after install's changes), or null. */
export function _policyForTesting() {
  return policy ? JSON.parse(JSON.stringify(policy)) : null;
}

export const GeoSpoofEngine = { setPolicy, getState, resolve, displayFor, startup, validatePolicy };

/** XPCOM entry point: components.conf registers this for profile-after-change. */
export class GeoSpoofEngineStartup {
  observe(_subject, topic) {
    if (topic === "profile-after-change") {
      startup();
    }
  }
}
GeoSpoofEngineStartup.prototype.QueryInterface = ChromeUtils.generateQI(["nsIObserver"]);
