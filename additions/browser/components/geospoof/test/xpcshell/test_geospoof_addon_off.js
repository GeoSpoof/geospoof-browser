/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */
"use strict";
// GeoSpoofEngine.sys.mjs: when the built-in add-on is disabled, uninstalled or missing, the
// engine clears its policy and deletes the saved file, so no tab keeps an identity the user can
// no longer see or change (review finding 1, 2026-12-27).
const { AddonTestUtils } = ChromeUtils.importESModule(
  "resource://testing-common/AddonTestUtils.sys.mjs"
);
const { ExtensionTestUtils } = ChromeUtils.importESModule(
  "resource://testing-common/ExtensionXPCShellUtils.sys.mjs"
);
AddonTestUtils.init(this);
AddonTestUtils.overrideCertDB();
AddonTestUtils.createAppInfo("xpcshell@tests.mozilla.org", "XPCShell", "1", "1");
ExtensionTestUtils.init(this);
const { TestUtils } = ChromeUtils.importESModule("resource://testing-common/TestUtils.sys.mjs");
const Engine = ChromeUtils.importESModule("resource:///modules/geospoof/GeoSpoofEngine.sys.mjs");
const ADDON = Engine.ADDON_ID;
function policyPath() {
  return PathUtils.join(PathUtils.profileDir, Engine.POLICY_DIR, Engine.POLICY_FILE);
}
function policy(revision) {
  return {
    version: 1,
    revision,
    settings: {
      enabled: true,
      scopeMode: "all",
      allowlist: [],
      denylist: [],
      siteLocations: [],
      proFeaturesBlocked: false,
    },
    siteGroups: {},
    identities: {
      main: {
        timezone: "Asia/Tokyo",
        languages: ["ja-JP", "ja"],
        position: { latitude: 35.6762, longitude: 139.6503, accuracy: 30 },
        geolocationPrompt: "none",
      },
      sites: {},
    },
    webrtcProtection: true,
  };
}
function webrtcProxyPref() {
  return Services.prefs.getDefaultBranch("").getBoolPref(Engine.WEBRTC_PROXY_PREF);
}
function loadAddon() {
  return ExtensionTestUtils.loadExtension({
    useAddonManager: "permanent",
    manifest: { browser_specific_settings: { gecko: { id: ADDON } } },
  });
}
async function assertCleared(label) {
  await TestUtils.waitForCondition(
    async () => !(await IOUtils.exists(policyPath())),
    `${label}: saved policy deleted`
  );
  Assert.equal(Engine.getState().policyRevision, null, `${label}: no policy in memory`);
  Assert.equal(Engine.resolve("https://b.test/"), null, `${label}: no identity`);
  Assert.equal(webrtcProxyPref(), false, `${label}: WebRTC Protection's pref back to Firefox's default`);
}
add_setup(async function () {
  await AddonTestUtils.promiseStartupManager();
  Engine._resetForTesting();
  Engine.watchAddon();
});
add_task(async function test_disable_clears_and_enable_accepts() {
  const ext = loadAddon();
  await ext.startup();
  await Engine.setPolicy(policy(1), ADDON);
  Assert.ok(await IOUtils.exists(policyPath()), "policy saved");
  Assert.equal(Engine.resolve("https://b.test/").timezone, "Asia/Tokyo");
  Assert.equal(webrtcProxyPref(), true, "WebRTC Protection's pref on");
  await ext.addon.disable();
  await assertCleared("disabled");
  await Assert.rejects(
    Engine.setPolicy(policy(2), ADDON),
    /is not enabled/,
    "setPolicy refused while the add-on is disabled"
  );
  Assert.ok(!(await IOUtils.exists(policyPath())), "a refused setPolicy saves nothing");
  await ext.addon.enable();
  await ext.awaitStartup();
  const state = await Engine.setPolicy(policy(3), ADDON);
  Assert.equal(state.policyRevision, 3, "accepted again once enabled");
  await ext.unload();
  await assertCleared("uninstalled");
});
add_task(async function test_startup_check_without_the_addon() {
  // A policy saved by an earlier session, and no GeoSpoof add-on this time.
  Engine._resetForTesting();
  await IOUtils.writeJSON(policyPath(), Engine.validatePolicy(policy(4)));
  Assert.ok(Engine.loadPolicyFromDisk(), "loaded at profile-after-change");
  Assert.equal(Engine.getState().policyRevision, 4);
  await Engine.checkAddon();
  await assertCleared("missing add-on");
});
add_task(async function test_startup_check_with_the_addon_active() {
  Engine._resetForTesting();
  const ext = loadAddon();
  await ext.startup();
  await Engine.setPolicy(policy(5), ADDON);
  await Engine.checkAddon();
  Assert.equal(Engine.getState().policyRevision, 5, "kept while the add-on is active");
  Assert.ok(await IOUtils.exists(policyPath()), "file kept");
  await ext.unload();
});

add_task(async function test_disable_while_saving_leaves_no_file() {
  // A settings change still being saved when the add-on goes off: the write lands after
  // deactivate() deleted the file, and the next start would apply it (review 2026-12-27, LOW 3).
  Engine._resetForTesting();
  const saving = Engine.setPolicy(policy(6), ADDON).then(
    () => "resolved",
    e => e.message
  );
  const off = Engine.deactivate("disabled during the save");
  const outcome = await saving;
  await off;
  Assert.ok(!(await IOUtils.exists(policyPath())), "no saved policy after the interrupted save");
  Assert.equal(Engine.getState().policyRevision, null, "no policy in memory");
  Assert.stringMatches(outcome, /turned off while saving/, "the interrupted setPolicy rejects");
  Engine._resetForTesting();
});
