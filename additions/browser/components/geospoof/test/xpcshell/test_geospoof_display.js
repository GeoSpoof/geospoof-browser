/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */
"use strict";
// What the browser's own screens show (docs/decisions.md, "The new tab shows where websites see
// you"): the display data the add-on sends in its policy, validated leniently so it can never
// stop spoofing; GeoSpoofEngine.displayFor()'s states; the formatting in GeoSpoofDisplay; and the
// command channel the buttons use (GeoSpoofCommands, "The browser's buttons change settings
// through the add-on's own messages").
const Engine = ChromeUtils.importESModule("resource:///modules/geospoof/GeoSpoofEngine.sys.mjs");
const Resolver = ChromeUtils.importESModule(
  "resource:///modules/geospoof/GeoSpoofResolver.sys.mjs"
);
const Display = ChromeUtils.importESModule("resource:///modules/geospoof/GeoSpoofDisplay.sys.mjs");
const { GeoSpoofCommands } = ChromeUtils.importESModule(
  "resource:///modules/geospoof/GeoSpoofCommands.sys.mjs"
);
// A local name: whether xpcshell's head defines TestUtils itself doesn't matter then.
const { TestUtils: Wait } = ChromeUtils.importESModule("resource://testing-common/TestUtils.sys.mjs");
const ADDON = "browser@geospoof.com";
do_get_profile();

function identity(timezone, latitude = 48.8566) {
  return {
    timezone,
    languages: ["fr-FR", "fr"],
    position: { latitude, longitude: 2.3522, accuracy: 30 },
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
const PARIS = { short: "Paris", full: "Paris, France" };
function goodPolicy({ enabled = true, main = PARIS, vpnSync = false, denylist = [] } = {}) {
  return {
    version: 1,
    revision: 1,
    settings: {
      enabled,
      scopeMode: denylist.length ? "denylist" : "all",
      allowlist: [],
      denylist,
      siteLocations: [SYDNEY],
      proFeaturesBlocked: false,
    },
    siteGroups: {},
    identities: {
      main: main ? identity("Europe/Paris") : null,
      sites: { 1: identity("Australia/Sydney", -33.8688) },
    },
    // Copies, so a row that breaks a field can't change PARIS for the rows after it.
    display: { main: main && { ...main }, vpnSync, sites: { 1: { short: "Sydney", full: "Sydney" } } },
  };
}

add_setup(async function () {
  Engine._resetForTesting();
  await IOUtils.remove(PathUtils.join(PathUtils.profileDir, Engine.POLICY_DIR, Engine.POLICY_FILE), {
    ignoreAbsent: true,
  });
});

add_task(function test_valid_display_kept() {
  const clean = Engine.validatePolicy(goodPolicy());
  Assert.deepEqual(clean.display, {
    main: PARIS,
    vpnSync: false,
    sites: { 1: { short: "Sydney", full: "Sydney" } },
  });
  const first = Engine.validatePolicy(goodPolicy({ main: null }));
  Assert.equal(first.display.main, null, "main: null is valid");
  const old = goodPolicy();
  delete old.display;
  Assert.equal(Engine.validatePolicy(old).display, null, "no display: null");
});

// A bad display never rejects the policy: it becomes null, or loses only the bad site key, and
// the identities and settings stay.
add_task(function test_malformed_display_is_dropped_not_rejected() {
  const rows = [
    ["main.full not a string", p => (p.display.main.full = 3), null],
    ["main.short too long", p => (p.display.main.short = "x".repeat(201)), null],
    ["vpnSync not a boolean", p => (p.display.vpnSync = "yes"), null],
    ["display not an object", p => (p.display = []), null],
    ["sites not an object", p => (p.display.sites = 7), null],
    [
      "a site key that isn't a site location",
      p => (p.display.sites.zzz = { short: "Z", full: "Z" }),
      { main: PARIS, vpnSync: false, sites: { 1: { short: "Sydney", full: "Sydney" } } },
    ],
    [
      "a site's full name too long",
      p => (p.display.sites[1].full = "y".repeat(201)),
      { main: PARIS, vpnSync: false, sites: {} },
    ],
  ];
  for (const [what, breakIt, expected] of rows) {
    const p = goodPolicy();
    breakIt(p);
    let clean;
    try {
      clean = Engine.validatePolicy(p);
    } catch (e) {
      Assert.ok(false, `${what}: the policy was rejected (${e.message})`);
      continue;
    }
    Assert.deepEqual(clean.display, expected, `${what}: display is ${JSON.stringify(expected)}`);
    Assert.equal(clean.identities.main.timezone, "Europe/Paris", `${what}: the identity stays`);
    Assert.equal(clean.settings.enabled, true, `${what}: the settings stay`);
  }
});

add_task(async function test_display_saved_with_the_policy() {
  await Engine.setPolicy(goodPolicy(), ADDON);
  const saved = await IOUtils.readJSON(
    PathUtils.join(PathUtils.profileDir, Engine.POLICY_DIR, Engine.POLICY_FILE)
  );
  Assert.deepEqual(saved.display.main, PARIS, "the saved file carries display");
  Assert.deepEqual(Engine._policyForTesting().display.main, PARIS);
});

// The state order (plan "Approach, decided"): no display → null; off → first or off; out of
// scope → off with the host; a site location → site; no main place → first; vpn; on.
add_task(async function test_display_for_states() {
  Engine._resetForTesting();
  Assert.equal(Engine.displayFor(null), null, "no policy: null");
  const old = goodPolicy();
  delete old.display;
  await Engine.setPolicy(old, ADDON);
  Assert.equal(Engine.displayFor(null), null, "no display: null");

  await Engine.setPolicy(goodPolicy(), ADDON);
  Assert.deepEqual(Engine.displayFor(null), {
    state: "on",
    place: PARIS,
    timezone: "Europe/Paris",
    site: null,
  });
  Assert.deepEqual(Engine.displayFor("https://b.test/"), {
    state: "on",
    place: PARIS,
    timezone: "Europe/Paris",
    site: null,
  });
  Assert.deepEqual(Engine.displayFor("https://a.test/x"), {
    state: "site",
    place: { short: "Sydney", full: "Sydney" },
    timezone: "Australia/Sydney",
    site: "a.test",
  });

  await Engine.setPolicy(goodPolicy({ vpnSync: true }), ADDON);
  Assert.equal(Engine.displayFor(null).state, "vpn");

  await Engine.setPolicy(goodPolicy({ main: null }), ADDON);
  Assert.deepEqual(Engine.displayFor(null), { state: "first", place: null, timezone: null, site: null });

  await Engine.setPolicy(goodPolicy({ enabled: false }), ADDON);
  Assert.deepEqual(Engine.displayFor(null), { state: "off", place: null, timezone: null, site: null });
  await Engine.setPolicy(goodPolicy({ enabled: false, main: null }), ADDON);
  Assert.equal(Engine.displayFor(null).state, "first", "off with no place: first");

  await Engine.setPolicy(goodPolicy({ denylist: ["b.test"] }), ADDON);
  Assert.deepEqual(Engine.displayFor("https://b.test/"), {
    state: "off",
    place: null,
    timezone: null,
    site: "b.test",
  });
  Assert.equal(Engine.displayFor("https://c.test/").state, "on", "another site is still on");
  // Reader view is its page; a file: page is a page the engine covers, with no host (X6).
  const reader = "about:reader?url=" + encodeURIComponent("https://a.test/x");
  Assert.equal(Engine.displayFor(reader).state, "site", "reader view shows its page's place");
  Assert.equal(Engine.displayFor("about:preferences").state, "on", "a browser page: the main place");
  const listed = goodPolicy();
  Object.assign(listed.settings, { scopeMode: "allowlist", allowlist: ["a.test"] });
  await Engine.setPolicy(listed, ADDON);
  Assert.deepEqual(Engine.displayFor("file:///tmp/page.html"), {
    state: "off",
    place: null,
    timezone: null,
    site: null,
  });
});

add_task(async function test_display_changed_is_notified() {
  const notified = Wait.topicObserved("geospoof-display-changed");
  await Engine.setPolicy(goodPolicy({ vpnSync: true }), ADDON);
  await notified;
  Assert.ok(true, "setPolicy notifies geospoof-display-changed");
});

const norm = s => s?.replace(/[\u202f\u00a0]/g, " ");
add_task(function test_format_time() {
  const at = new Date("2026-12-31T20:42:00Z");
  Assert.equal(norm(Display.formatTime(at, "Europe/Paris", ["en-US"])), "9:42 PM");
  Assert.equal(norm(Display.formatTime(at, "Asia/Tokyo", ["en-US"])), "5:42 AM");
  Assert.equal(Display.formatTime(at, null, ["en-US"]), null, "no zone: null");
  Assert.equal(Display.formatTime(at, "Mars/Olympus_Mons", ["en-US"]), null, "a bad zone: null");
});

add_task(function test_new_tab_model() {
  Assert.equal(Display.newTabModel(null, "9:42 PM"), null, "no display: no card");
  const on = { state: "on", place: PARIS, timezone: "Europe/Paris", site: null };
  Assert.deepEqual(Display.newTabModel(on, "9:42 PM"), {
    state: "on",
    off: false,
    heading: { text: "Paris, France" },
    line: { id: "geospoof-newtab-local-time", args: { time: "9:42 PM" } },
    action: { kind: "change", id: "geospoof-newtab-change" },
  });
  Assert.equal(Display.newTabModel(on, null).line, null, "no time: no line");
  const vpn = { ...on, state: "vpn" };
  Assert.deepEqual(Display.newTabModel(vpn, "9:42 PM").line, {
    id: "geospoof-newtab-local-time-vpn",
    args: { time: "9:42 PM" },
  });
  Assert.deepEqual(Display.newTabModel(vpn, null).line, { id: "geospoof-newtab-vpn" });
  Assert.deepEqual(Display.newTabModel({ state: "off", place: null, timezone: null, site: null }, null), {
    state: "off",
    off: true,
    heading: { id: "geospoof-newtab-off-heading" },
    line: { id: "geospoof-newtab-off-line" },
    action: { kind: "turnOn", id: "geospoof-newtab-turn-on" },
  });
  Assert.deepEqual(Display.newTabModel({ state: "first", place: null, timezone: null, site: null }, null), {
    state: "first",
    off: false,
    heading: { id: "geospoof-newtab-first-heading" },
    line: { id: "geospoof-newtab-first-line" },
    action: { kind: "choose", id: "geospoof-newtab-choose" },
  });
});

// A search result's two lines on the welcome page: the city, then the rest of the name.
add_task(function test_result_parts() {
  Assert.deepEqual(Display.resultParts({ name: "Lisbon, Lisboa, Portugal" }), {
    city: "Lisbon",
    detail: "Lisboa, Portugal",
  });
  Assert.deepEqual(
    Display.resultParts({ name: "Lisboa, Portugal", city: "Lisbon", country: "Portugal" }),
    { city: "Lisbon", detail: "Lisboa, Portugal" },
    "the city comes from result.city when it is set"
  );
  Assert.deepEqual(
    Display.resultParts({ name: "Lisbon, Portugal", city: "Lisbon", country: "Portugal" }),
    { city: "Lisbon", detail: "Portugal" },
    "the city isn't repeated in the detail"
  );
  Assert.deepEqual(
    Display.resultParts({ name: "Monaco", city: "Monaco", country: "Monaco" }),
    { city: "Monaco", detail: "" },
    "a city-state has no detail"
  );
  Assert.deepEqual(
    Display.resultParts({ name: "Lisbon", city: "", country: "Portugal" }),
    { city: "Lisbon", detail: "Portugal" },
    "the country fills an empty detail"
  );
  Assert.deepEqual(Display.resultParts(null), { city: "", detail: "" }, "nothing: empty");
});

// ─── GeoSpoofCommands ───

add_task(async function test_commands_unknown_type_rejects() {
  await Assert.rejects(GeoSpoofCommands.send("deleteEverything", {}), /not a command/);
});

add_task(async function test_commands_reply_resolves_and_checks_caller() {
  const seen = [];
  const remove = GeoSpoofCommands.addListener(cmd => seen.push(cmd));
  const sent = GeoSpoofCommands.send("setProtection", { enabled: true }, { timeoutMs: 2000 });
  await Wait.waitForCondition(() => seen.length === 1, "the listener got the command");
  Assert.equal(seen[0].type, "setProtection");
  Assert.deepEqual(seen[0].payload, { enabled: true });
  Assert.ok(Number.isInteger(seen[0].id), "the command has an id");
  Assert.equal(
    GeoSpoofCommands.reply(seen[0].id, "evil@example.com", { ok: true, value: "forged" }),
    false,
    "a reply from another caller is ignored"
  );
  Assert.equal(GeoSpoofCommands.reply(seen[0].id, ADDON, { ok: true, value: 42 }), true);
  Assert.equal(await sent, 42, "send resolves with the reply's value");

  const failing = GeoSpoofCommands.send("geocode", { query: "Paris" }, { timeoutMs: 2000 });
  await Wait.waitForCondition(() => seen.length === 2, "the second command arrived");
  GeoSpoofCommands.reply(seen[1].id, ADDON, { ok: false, error: "no network" });
  await Assert.rejects(failing, /no network/, "{ ok: false } rejects with its error");

  await Assert.rejects(
    GeoSpoofCommands.send("syncVpn", {}, { timeoutMs: 50 }),
    /timed out/,
    "no reply: rejects at the timeout"
  );
  remove();
});

add_task(async function test_commands_no_listener_no_addon_rejects() {
  const started = Date.now();
  await Assert.rejects(
    GeoSpoofCommands.send("setProtection", { enabled: true }, { wakeTimeoutMs: 200 }),
    /not running/,
    "no listener and no add-on: rejects"
  );
  Assert.less(Date.now() - started, 5000, "within the wake-up wait");
});
