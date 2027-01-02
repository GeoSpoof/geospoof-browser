/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

"use strict";

// GeoSpoofEngine.sys.mjs: policy validation (docs/blueprint.md 4.3), whole-or-nothing swaps,
// the caller check, and the startup policy file (4.7).
const Engine = ChromeUtils.importESModule("resource:///modules/geospoof/GeoSpoofEngine.sys.mjs");
const Resolver = ChromeUtils.importESModule(
  "resource:///modules/geospoof/GeoSpoofResolver.sys.mjs"
);
const ADDON = "browser@geospoof.com";

do_get_profile();

function policyPath(name = Engine.POLICY_FILE) {
  return PathUtils.join(PathUtils.profileDir, Engine.POLICY_DIR, name);
}

function identity(timezone, latitude = 35.6762) {
  return {
    timezone,
    languages: ["ja-JP", "ja"],
    position: { latitude, longitude: 139.6503, accuracy: 30 },
    geolocationPrompt: "none",
  };
}

const [SYDNEY] = Resolver.validateSiteLocations([
  {
    id: "1",
    kind: "location",
    patterns: ["a.test"],
    location: { latitude: -33.8688, longitude: 151.2093, accuracy: 45 },
    timezone: { identifier: "Australia/Sydney", offset: 600, dstOffset: 660 },
    locationName: { city: "Sydney", country: "Australia", displayName: "Sydney, Australia" },
    label: null,
    updatedAt: 1700000000000,
  },
]);

function goodPolicy(revision = 1) {
  return {
    version: 1,
    revision,
    settings: {
      enabled: true,
      scopeMode: "all",
      allowlist: [],
      denylist: [],
      siteLocations: [SYDNEY],
      proFeaturesBlocked: false,
    },
    siteGroups: {},
    identities: { main: identity("Asia/Tokyo"), sites: { 1: identity("Australia/Sydney", -33.8688) } },
  };
}

add_setup(async function () {
  Engine._resetForTesting();
  await IOUtils.remove(policyPath(), { ignoreAbsent: true });
});

add_task(async function test_valid_policy_applies() {
  const state = await Engine.setPolicy(goodPolicy(1), ADDON);
  Assert.equal(state.policyRevision, 1);
  Assert.equal(state.lastError, null);
  Assert.equal(Engine.resolve("https://b.test/").timezone, "Asia/Tokyo");
  Assert.equal(Engine.resolve("https://a.test/").timezone, "Australia/Sydney");
  Assert.equal(Engine.resolve("about:blank"), null, "restricted URL: no identity");
});

// Only the browser's own pages are left alone (extension patch X6, docs/decisions.md "Every page a
// website's content runs in follows GeoSpoof"): the hosts extensions can't script in Firefox and
// Chrome, file:, data: and reader view are covered like any site.
add_task(async function test_browser_pages_only() {
  await Engine.setPolicy(goodPolicy(1), ADDON);
  for (const url of [
    "https://addons.mozilla.org/en-US/firefox/",
    "https://support.mozilla.org/kb/x",
    "https://accounts.firefox.com/",
    "https://chromewebstore.google.com/",
    "file:///tmp/page.html",
    "data:text/html,page",
    "blob:null/0b1c",
  ]) {
    Assert.equal(Engine.resolve(url)?.timezone, "Asia/Tokyo", `${url}: the main identity`);
  }
  const reader = "about:reader?url=" + encodeURIComponent("https://a.test/article");
  Assert.equal(Engine.resolve(reader)?.timezone, "Australia/Sydney", "reader view: its page's identity");
  for (const url of [
    "about:preferences",
    "about:newtab",
    "about:reader?url=" + encodeURIComponent("about:config"),
    "moz-extension://6e0a5f1c-3b7d-4c2e-9a8f-1d2c3b4a5e6f/popup/popup.html",
    "chrome://browser/content/browser.xhtml",
    "resource://gre/modules/AppConstants.sys.mjs",
    "view-source:https://b.test/",
    "blob:moz-extension://6e0a5f1c-3b7d-4c2e-9a8f-1d2c3b4a5e6f/0b1c",
  ]) {
    Assert.equal(Engine.resolve(url), null, `${url}: a browser page, no identity`);
  }
});

// Each row breaks one field; the policy must be rejected naming it, and the old one kept.
const ROWS = [
  ["version", p => (p.version = 2)],
  ["revision", p => (p.revision = -1)],
  ["revision", p => (p.revision = 1.5)],
  ["settings.scopeMode", p => (p.settings.scopeMode = "some")],
  ["settings.denylist", p => (p.settings.denylist = ["B.TEST"])],
  ["settings.siteLocations", p => (p.settings.siteLocations = [{ id: 3 }])],
  ["settings.enabled", p => (p.settings.enabled = "yes")],
  ["siteGroups", p => (p.siteGroups = [])],
  ["siteGroups.geosite:x", p => (p.siteGroups = { "geosite:x": { d: 1, f: "", n: 0 } })],
  [
    "siteGroups",
    p => (p.siteGroups = { "geosite:x": { d: "\n" + "a.b\n".repeat(200001), f: "\n", n: 200001 } }),
  ],
  ["policy", p => (p.siteGroups = { "geosite:x": { d: "x".repeat(5 * 1024 * 1024), f: "", n: 0 } })],
  ["identities", p => (p.identities = null)],
  ["identities.main.timezone", p => (p.identities.main.timezone = "Mars/Olympus_Mons")],
  ["identities.main.languages", p => (p.identities.main.languages = [])],
  ["identities.main.languages", p => (p.identities.main.languages = Array(11).fill("en"))],
  ["identities.main.languages", p => (p.identities.main.languages = ["not a tag!"])],
  ["identities.main.position.latitude", p => (p.identities.main.position.latitude = 91)],
  ["identities.main.position.longitude", p => (p.identities.main.position.longitude = NaN)],
  ["identities.main.position.accuracy", p => (p.identities.main.position.accuracy = 0)],
  ["identities.main.position.accuracy", p => (p.identities.main.position.accuracy = 100001)],
  ["identities.main.geolocationPrompt", p => (p.identities.main.geolocationPrompt = "ask")],
  [
    "identities.main",
    p => (p.identities.main = { timezone: null, languages: null, position: null, geolocationPrompt: "none" }),
  ],
  ["identities.sites.zzz", p => (p.identities.sites.zzz = identity("Asia/Tokyo"))],
  ["identities.sites.1.timezone", p => (p.identities.sites[1].timezone = "Nowhere")],
  ["webrtcProtection", p => (p.webrtcProtection = "yes")],
];

add_task(async function test_validation_rows() {
  await Engine.setPolicy(goodPolicy(1), ADDON);
  for (const [field, breakIt] of ROWS) {
    const p = goodPolicy(2);
    breakIt(p);
    await Assert.rejects(
      Engine.setPolicy(p, ADDON),
      e => e.message.startsWith(`${field}:`),
      `rejected naming ${field}`
    );
    Assert.equal(Engine.getState().policyRevision, 1, `${field}: the old policy stays`);
    Assert.equal(Engine.resolve("https://b.test/").timezone, "Asia/Tokyo");
  }
});

add_task(async function test_nullable_fields_and_unknown_keys() {
  const p = goodPolicy(3);
  p.identities.main = { timezone: null, languages: null, position: { latitude: 1, longitude: 2, accuracy: 3 }, geolocationPrompt: "firefox", extra: true };
  p.futureKey = { anything: 1 };
  await Engine.setPolicy(p, ADDON);
  Assert.equal(Engine.resolve("https://b.test/").timezone, null);
  Assert.ok(!("extra" in Engine.resolve("https://b.test/")), "unknown keys are dropped");
  p.identities.main = null;
  p.revision = 4;
  await Engine.setPolicy(p, ADDON);
  Assert.equal(Engine.resolve("https://b.test/"), null);
  Assert.equal(Engine.resolve("https://a.test/").timezone, "Australia/Sydney");
});

add_task(async function test_whole_or_nothing() {
  await Engine.setPolicy(goodPolicy(5), ADDON);
  const p = goodPolicy(6);
  p.identities.main.timezone = "Europe/Paris";
  p.identities.sites[1].position.latitude = 1000;
  await Assert.rejects(Engine.setPolicy(p, ADDON), /identities\.sites\.1\.position\.latitude/);
  Assert.equal(Engine.getState().policyRevision, 5);
  Assert.equal(Engine.resolve("https://b.test/").timezone, "Asia/Tokyo", "main is not half-applied");
});

add_task(async function test_wrong_caller_refused() {
  await Engine.setPolicy(goodPolicy(7), ADDON);
  const p = goodPolicy(8);
  await Assert.rejects(Engine.setPolicy(p, "evil@example.com"), /refused/);
  await Assert.rejects(Engine.setPolicy(p, undefined), /refused/);
  Assert.equal(Engine.getState().policyRevision, 7);
});

add_task(async function test_disabled_is_no_identity() {
  const p = goodPolicy(9);
  p.settings.enabled = false;
  await Engine.setPolicy(p, ADDON);
  Assert.equal(Engine.resolve("https://b.test/"), null);
  Assert.equal(Engine.resolve("https://a.test/"), null);
});

add_task(async function test_persist_then_reload() {
  await Engine.setPolicy(goodPolicy(10), ADDON);
  Assert.ok(await IOUtils.exists(policyPath()), "policy saved");
  Engine._resetForTesting();
  Assert.equal(Engine.resolve("https://b.test/"), null);
  Assert.ok(Engine.loadPolicyFromDisk());
  Assert.equal(Engine.getState().policyRevision, 10);
  Assert.equal(Engine.resolve("https://a.test/").timezone, "Australia/Sydney");
});

// WebRTC Protection (docs/decisions.md, 2027-01-02, "WebRTC Protection sends WebRTC through the
// proxy a page was loaded through, and is on by default"): only proxy_only_if_behind_proxy, on the
// default branch, following the policy; the rest of disable_non_proxied_udp stays Firefox's.
const ICE = "media.peerconnection.ice.";
function icePrefs() {
  const defaults = Services.prefs.getDefaultBranch("");
  return Object.fromEntries(
    ["no_host", "default_address_only", "proxy_only", "proxy_only_if_behind_proxy"].map(n => [
      n,
      { value: defaults.getBoolPref(ICE + n), user: Services.prefs.prefHasUserValue(ICE + n) },
    ])
  );
}
function assertIcePrefs(proxyOnlyIfBehindProxy, label) {
  const p = icePrefs();
  Assert.deepEqual(
    p,
    {
      no_host: { value: false, user: false },
      default_address_only: { value: false, user: false },
      proxy_only: { value: false, user: false },
      proxy_only_if_behind_proxy: { value: proxyOnlyIfBehindProxy, user: false },
    },
    label
  );
}

add_task(async function test_webrtc_protection_pref() {
  Assert.equal(Engine.WEBRTC_PROXY_PREF, ICE + "proxy_only_if_behind_proxy");
  const on = goodPolicy(20);
  on.webrtcProtection = true;
  await Engine.setPolicy(on, ADDON);
  assertIcePrefs(true, "on: only proxy_only_if_behind_proxy, as a default");
  const off = goodPolicy(21);
  off.webrtcProtection = false;
  await Engine.setPolicy(off, ADDON);
  assertIcePrefs(false, "off: Firefox's defaults");
  await Engine.setPolicy(on, ADDON);
  await Engine.setPolicy(goodPolicy(22), ADDON);
  assertIcePrefs(false, "a policy without the field: off");
  // The saved policy brings it back at startup, before the add-on runs.
  await Engine.setPolicy(on, ADDON);
  Engine._resetForTesting();
  assertIcePrefs(false, "no policy: off");
  Assert.ok(Engine.loadPolicyFromDisk());
  assertIcePrefs(true, "the saved policy: on");
  // A user's own value wins over the default.
  Services.prefs.setBoolPref(ICE + "proxy_only_if_behind_proxy", false);
  Assert.ok(!Services.prefs.getBoolPref(ICE + "proxy_only_if_behind_proxy"), "the user's value wins");
  Services.prefs.clearUserPref(ICE + "proxy_only_if_behind_proxy");
  Engine._resetForTesting();
  assertIcePrefs(false, "reset: off");
});

add_task(async function test_missing_file() {
  await IOUtils.remove(policyPath(), { ignoreAbsent: true });
  Engine._resetForTesting();
  Assert.ok(!Engine.loadPolicyFromDisk());
  Assert.equal(Engine.resolve("https://b.test/"), null);
  Assert.equal(Engine.getState().lastError, null, "a missing file is not an error");
});

add_task(async function test_bad_file_renamed() {
  await IOUtils.makeDirectory(PathUtils.parent(policyPath()), { ignoreExisting: true });
  for (const content of ["{not json", JSON.stringify({ ...goodPolicy(11), version: 9 })]) {
    await IOUtils.writeUTF8(policyPath(), content);
    Engine._resetForTesting();
    Assert.ok(!Engine.loadPolicyFromDisk());
    Assert.equal(Engine.resolve("https://b.test/"), null, "no identity from a bad file");
    Assert.ok(!(await IOUtils.exists(policyPath())), "bad file moved away");
    Assert.equal(await IOUtils.readUTF8(policyPath(Engine.BAD_POLICY_FILE)), content);
    Assert.ok(Engine.getState().lastError.startsWith("saved policy rejected"));
  }
});

// Gap ranks 2 and 11: a page never gets the configured digits. Each raw position becomes an
// unrounded point under 0.5 m away, drawn once per raw value per session, with the accuracy in
// whole metres, as Core Location gives it (measured 2026-12-30); the saved file keeps the raw
// values.
const M_PER_DEG = 111320;
function decimals(x) {
  return (String(x).split(".")[1] ?? "").length;
}
function assertNatural(got, raw, label) {
  Assert.greaterOrEqual(decimals(got.latitude), 7, `${label}: latitude ${got.latitude} is unrounded`);
  Assert.greaterOrEqual(decimals(got.longitude), 7, `${label}: longitude ${got.longitude} is unrounded`);
  Assert.less(Math.abs(got.latitude - raw.latitude), 0.5 / M_PER_DEG, `${label}: latitude within 0.5 m`);
  Assert.less(
    Math.abs(got.longitude - raw.longitude),
    0.5 / (M_PER_DEG * Math.cos((raw.latitude * Math.PI) / 180)),
    `${label}: longitude within 0.5 m`
  );
  Assert.equal(got.accuracy, Math.max(Math.round(raw.accuracy), 1), `${label}: accuracy in whole metres`);
}
add_task(async function test_natural_positions() {
  Engine._resetForTesting();
  const raw = goodPolicy(50).identities.main.position;
  await Engine.setPolicy(goodPolicy(50), ADDON);
  const first = Engine.resolve("https://b.test/").position;
  assertNatural(first, raw, "main");
  assertNatural(Engine.resolve("https://a.test/").position, goodPolicy(50).identities.sites[1].position, "site");
  await Engine.setPolicy(goodPolicy(51), ADDON);
  Assert.deepEqual(Engine.resolve("https://b.test/").position, first, "the same raw position: the same values");
  const moved = goodPolicy(52);
  moved.identities.main.position.latitude = 35.6763;
  await Engine.setPolicy(moved, ADDON);
  const next = Engine.resolve("https://b.test/").position;
  assertNatural(next, moved.identities.main.position, "moved");
  Assert.notEqual(next.longitude - 139.6503, first.longitude - 139.6503, "a new raw point: a new draw");
  const saved = await IOUtils.readJSON(policyPath());
  Assert.deepEqual(saved.identities.main.position, moved.identities.main.position, "the file keeps the raw values");
  const cap = goodPolicy(53);
  cap.identities.main.position.accuracy = 100000;
  await Engine.setPolicy(cap, ADDON);
  assertNatural(Engine.resolve("https://b.test/").position, cap.identities.main.position, "at the accuracy cap");
  for (const [accuracy, n] of [[30.6, 54], [0.3, 55]]) {
    const fractional = goodPolicy(n);
    fractional.identities.main.position.accuracy = accuracy;
    await Engine.setPolicy(fractional, ADDON);
    assertNatural(Engine.resolve("https://b.test/").position, fractional.identities.main.position, `accuracy ${accuracy}`);
  }
});
add_task(async function test_emulation_policy_service() {
  await Engine.setPolicy(goodPolicy(40), ADDON);
  Assert.equal(Engine.acceptLanguageOf(["fr-FR", "fr"]), "fr-FR,fr;q=0.9", "q-values as Firefox's");
  Assert.equal(Engine.acceptLanguageOf(["ja-JP"]), "ja-JP");
  const service = Cc["@geospoof.com/emulation-policy;1"].getService(Ci.nsIEmulationPolicy);
  const ask = principal => {
    const tz = {}, locale = {}, langs = {};
    service.workerOverridesFor(principal, tz, locale, langs);
    return [tz.value, locale.value, langs.value];
  };
  const ssm = Services.scriptSecurityManager;
  Assert.deepEqual(
    ask(ssm.createContentPrincipal(Services.io.newURI("https://a.test/"), {})),
    ["Australia/Sydney", "ja-JP", "ja,en-US,en"],
    "a worker of a site location's origin gets its identity"
  );
  Assert.deepEqual(
    ask(ssm.createContentPrincipal(Services.io.newURI("https://b.test/"), {})),
    ["Asia/Tokyo", "ja-JP", "ja,en-US,en"],
    "another origin gets the main identity"
  );
  Assert.deepEqual(
    ask(ssm.createContentPrincipal(Services.io.newURI("https://b.test/"), { partitionKey: "(https,a.test)" })),
    ["Australia/Sydney", "ja-JP", "ja,en-US,en"],
    "a partitioned worker follows its top-level site"
  );
  Assert.deepEqual(ask(ssm.getSystemPrincipal()), ["", "", ""], "no identity for the system principal");
});

// Gap rank 3: a language Firefox ships gets the list that Firefox build sends
// (Services.locale.defaultAcceptLanguagesFor, engine patch E9), and the identity's first tag stays
// the Intl locale ("locale|list" in languageOverride, E6). A regional tag Mozilla doesn't ship
// gets the list of its build in the same language (docs/decisions.md, 2026-12-28, "Regional tags
// use a Mozilla build in the same language"). A tag with a region in a language Firefox isn't
// translated into gets the English (British) build's list, with the language first when Firefox's
// Languages dialog offers it, and the Intl locale en-<region> (docs/decisions.md, 2026-12-30,
// "Languages Firefox isn't translated into use the English (British) build with the place's
// language added"). Any other unshipped tag keeps the identity's own list.
add_task(async function test_firefox_language_lists() {
  const listOf = locale => Services.locale.defaultAcceptLanguagesFor(locale).split(", ").join(",");
  // [identity languages, the build whose list it gets]: the list is that build's, the locale the tag,
  // and the override names that build's page strings (engine patch E8).
  const regional = [
    [["en-AU", "en"], "en-GB"],
    [["es-CO", "es"], "es-MX"],
    [["es-PE", "es"], "es-MX"],
    [["es-GQ", "es"], "es-ES"],
    [["pt-AO", "pt"], "pt-PT"],
    [["zh-HK", "zh"], "zh-TW"],
    [["zh-MO", "zh"], "zh-TW"],
    [["sv-AX", "sv"], "sv-SE"],
    [["nb-SJ", "nb"], "nb-NO"],
  ].map(([languages, build]) => {
    const list = listOf(build);
    return [languages, languages[0], list, `${languages[0]}|${list}|${build}`];
  });
  const cases = [
    // Japanese's page strings are Mozilla's macOS Japanese build's, ja-JP-mac.
    [["ja-JP", "ja"], "ja-JP", "ja,en-US,en", "ja-JP|ja,en-US,en|ja-JP-mac"],
    [["fr-FR", "fr"], "fr-FR", "fr,fr-FR,en-US,en", "fr-FR|fr,fr-FR,en-US,en|fr"],
    [["de-DE", "de"], "de-DE", "de,en-US,en", "de-DE|de,en-US,en|de"],
    [["en-GB", "en"], "en-GB", "en-GB,en", "en-GB|en-GB,en|en-GB"],
    // The app's own strings are en-US's: no strings part.
    [["en-US", "en"], "en-US", "en-US,en", "en-US,en"],
    ...regional,
    // A language Firefox isn't translated into, with a region: the en-GB build, the language added
    // first if language.properties has <language>.accept = true (fil has no entry), and the
    // Accept-Language Firefox writes for that list.
    [["sw-KE", "sw"], "en-KE", `sw,${listOf("en-GB")}`, `en-KE|sw,${listOf("en-GB")}|en-GB`, "sw,en-GB;q=0.9,en;q=0.8"],
    [["wo-SN", "wo"], "en-SN", `wo,${listOf("en-GB")}`, `en-SN|wo,${listOf("en-GB")}|en-GB`, "wo,en-GB;q=0.9,en;q=0.8"],
    [["fil-PH", "fil"], "en-PH", listOf("en-GB"), `en-PH|${listOf("en-GB")}|en-GB`, "en-GB,en;q=0.9"],
    // Unchanged: a bare tag with no region, and a regional tag whose language Firefox ships (zh-CN,
    // zh-TW) with no mapping.
    [["sw"], "sw", "sw", "sw"],
    [["zh-SG", "zh"], "zh-SG", "zh-SG,zh", "zh-SG,zh"],
  ];
  const service = Cc["@geospoof.com/emulation-policy;1"].getService(Ci.nsIEmulationPolicy);
  const principal = Services.scriptSecurityManager.createContentPrincipal(
    Services.io.newURI("https://b.test/"),
    {}
  );
  let revision = 60;
  for (const [languages, locale, list, override, acceptLanguage] of cases) {
    const p = goodPolicy(revision++);
    p.identities.main.languages = languages;
    await Engine.setPolicy(p, ADDON);
    const tz = {}, loc = {}, langs = {};
    service.workerOverridesFor(principal, tz, loc, langs);
    Assert.deepEqual([loc.value, langs.value], [locale, list], `${languages}: a worker's locale and list`);
    const identity = Engine.resolve("https://b.test/");
    Assert.equal(identity.languages.join(","), list, `${languages}: the identity's list`);
    Assert.equal(Engine.languageOverrideOf(identity), override, `${languages}: languageOverride`);
    if (acceptLanguage) {
      Assert.equal(Engine.acceptLanguageOf(identity.languages), acceptLanguage, `${languages}: Accept-Language`);
    }
  }
});
// Safe Browsing is on exactly when the build has a Google Safe Browsing key (docs/decisions.md,
// 2026-12-28, "Safe Browsing is on exactly when the build has a key"). The helper maps the
// build's AppConstants key to the default-branch prefs startup() writes; a dummy key stands in
// for a real one, which this test never reads.
add_task(function test_safe_browsing_defaults() {
  const off = {
    "browser.safebrowsing.malware.enabled": false,
    "browser.safebrowsing.phishing.enabled": false,
    "browser.safebrowsing.downloads.enabled": false,
    "browser.safebrowsing.downloads.remote.enabled": false,
  };
  for (const key of ["", "  ", "no-google-safebrowsing-api-key", undefined, null]) {
    Assert.deepEqual(Engine.safeBrowsingDefaults(key), off, `no key (${JSON.stringify(key)}): every check off`);
  }
  // With a key: malware and phishing keep Firefox's defaults; the key can't fetch
  // goog-badbinurl-proto, and the download-reputation endpoint isn't part of Google's public API.
  Assert.deepEqual(
    Engine.safeBrowsingDefaults("dummy-key-for-tests"),
    {
      "browser.safebrowsing.downloads.enabled": false,
      "browser.safebrowsing.downloads.remote.enabled": false,
    },
        "a key: only the download checks off"
  );
  // An official build (the release build, MOZILLA_OFFICIAL) maps Safe Browsing v5's one
  // social-engineering list, se-4b, to the local name goog-phish-proto, and a development build to
  // googpub-phish-proto (nsUrlClassifierUtils.cpp, THREAT_NAME_CONV_TABLE_V5), so the release build
  // names the phishing list goog-phish-proto, as stock ESR does, or it never fetches it.
  const officialLists = {
    "urlclassifier.phishTable": "goog-phish-proto,moztest-phish-simple",
    "browser.safebrowsing.provider.google5.lists": "goog-phish-proto,goog-malware-proto,goog-unwanted-proto",
  };
  Assert.deepEqual(
    Engine.safeBrowsingDefaults("dummy-key-for-tests", { official: true }),
    {
      "browser.safebrowsing.downloads.enabled": false,
      "browser.safebrowsing.downloads.remote.enabled": false,
      ...officialLists,
    },
    "a key, official build: the download checks off, v5's phishing list under its official name"
  );
  Assert.deepEqual(
    Engine.safeBrowsingDefaults("", { official: true }),
    { ...off, ...officialLists },
    "no key, official build: every check off, the same list names"
  );
  Assert.deepEqual(
    Engine.safeBrowsingDefaults("dummy-key-for-tests", { official: false }),
    {
      "browser.safebrowsing.downloads.enabled": false,
      "browser.safebrowsing.downloads.remote.enabled": false,
    },
    "a key, development build: branding/geospoof-prefs.js's googpub-phish-proto names stand"
  );
});
