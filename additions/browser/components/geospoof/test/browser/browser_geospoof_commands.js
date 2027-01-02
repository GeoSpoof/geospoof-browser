/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */
"use strict";
// The browser's buttons change settings through the built-in add-on's own messages
// (docs/decisions.md, "The browser's buttons change settings through the add-on's own
// messages"): GeoSpoofCommands.send() reaches the real add-on's background, which runs the
// popup's message and sends the engine its new policy. With the background asleep, send() wakes
// it first. completeOnboarding, which the welcome page sends, is read back from the add-on's
// storage.
const Engine = ChromeUtils.importESModule("resource:///modules/geospoof/GeoSpoofEngine.sys.mjs");
const { GeoSpoofCommands } = ChromeUtils.importESModule(
  "resource:///modules/geospoof/GeoSpoofCommands.sys.mjs"
);
const ADDON = "browser@geospoof.com";
const { ExtensionStorageIDB } = ChromeUtils.importESModule(
  "resource://gre/modules/ExtensionStorageIDB.sys.mjs"
);

async function setProtection(enabled) {
  await GeoSpoofCommands.send("setProtection", { enabled });
  await TestUtils.waitForCondition(
    () => Engine._policyForTesting()?.settings.enabled === enabled,
    `the add-on sent a policy with protection ${enabled ? "on" : "off"}`
  );
}

add_task(async function set_protection_through_the_addon() {
  ok(WebExtensionPolicy.getByID(ADDON), "the built-in add-on is running");
  await setProtection(true);
  await setProtection(false);
});

add_task(async function set_protection_wakes_the_background() {
  const extension = WebExtensionPolicy.getByID(ADDON).extension;
  await extension.terminateBackground({ disableResetIdleForTest: true });
  info(`background state after terminating: ${extension.backgroundState}`);
  await setProtection(true);
  await setProtection(false);
});

/** The add-on's stored settings (browser.storage.local's "settings"). */
async function storedSettings() {
  const extension = WebExtensionPolicy.getByID(ADDON).extension;
  const db = await ExtensionStorageIDB.open(ExtensionStorageIDB.getStoragePrincipal(extension));
  const { settings } = await db.get(["settings"]);
  return settings;
}

add_task(async function complete_onboarding_through_the_addon() {
  isnot(
    (await storedSettings())?.onboardingCompleted,
    true,
    "onboarding isn't completed before the command"
  );
  Assert.deepEqual(
    await GeoSpoofCommands.send("completeOnboarding", {}),
    { success: true },
    "the add-on answers COMPLETE_ONBOARDING's value"
  );
  is((await storedSettings())?.onboardingCompleted, true, "the add-on stored onboardingCompleted");
});
