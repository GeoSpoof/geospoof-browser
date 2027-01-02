/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The new tab card's button (GeoSpoofNewTabChild.sys.mjs). "change" and "choose" open the
 * GeoSpoof panel from the toolbar, as a click on its button does; "turnOn" turns Location
 * Protection on through the add-on (GeoSpoofCommands.sys.mjs).
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  ADDON_ID: "resource:///modules/geospoof/GeoSpoofEngine.sys.mjs",
  GeoSpoofCommands: "resource:///modules/geospoof/GeoSpoofCommands.sys.mjs",
});

let warned = false;
function logOnce(message) {
  if (!warned) {
    warned = true;
    console.warn(`GeoSpoof new tab: ${message}`);
  }
}

export class GeoSpoofNewTabParent extends JSWindowActorParent {
  receiveMessage({ name, data }) {
    if (name !== "GeoSpoof:NewTabAction") {
      return;
    }
    const win = this.browsingContext.topChromeWindow;
    switch (data?.action) {
      case "change":
      case "choose":
        if (win) {
          openPanel(win).catch(e => logOnce(`couldn't open the GeoSpoof panel: ${e}`));
        }
        break;
      case "turnOn":
        lazy.GeoSpoofCommands.send("setProtection", { enabled: true }).catch(e =>
          logOnce(`couldn't turn Location Protection on: ${e.message ?? e}`)
        );
        break;
    }
  }
}

/** Open the built-in add-on's panel in `win`, from its toolbar button or the extensions panel. */
export async function openPanel(win) {
  const policy = WebExtensionPolicy.getByID(lazy.ADDON_ID);
  const action = win.gUnifiedExtensions?.browserActionFor(policy);
  if (!action) {
    throw new Error(`${lazy.ADDON_ID} has no toolbar button`);
  }
  await action.openPopup(win);
}
