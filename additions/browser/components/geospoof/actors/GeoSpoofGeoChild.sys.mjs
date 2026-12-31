/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Sets each tab's position as Firefox's geolocation service override (docs/blueprint.md 4.2).
 *
 * The override lives on the top BrowsingContext object in each content process, not in a synced
 * field (BrowsingContext::SetGeolocationServiceOverride asserts IsTop() and Geolocation reads
 * Top()'s), so every process that hosts a frame of the tab sets its own copy. The engine module
 * publishes each top context's position in sharedData, keyed by its id, before the context's
 * document is created, and asks the actors to re-read it when it changes; a new document reads
 * it when its window is created, before any page script. Engine patch E4 makes the override
 * behave like a current position (fresh timestamps, existing watches follow, no real device).
 * With "Preserve location prompts" off the position carries withoutPrompt, and engine patch E14
 * answers the tab's requests with no prompt while this override is set, and ends the watches it
 * answered that way when it is cleared. Engine patch E17 makes each request wait one of Core
 * Location's measured answer times (GeolocationTiming.sys.mjs), as Firefox's own provider does,
 * and brings Core Location's next fixes after each answer, a small step apart.
 */
const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  ANSWER_DELAYS_MS: "resource:///modules/geospoof/GeolocationTiming.sys.mjs",
  ANSWER_REPEATS_MS: "resource:///modules/geospoof/GeolocationTiming.sys.mjs",
  FIX_STEPS_UM: "resource:///modules/geospoof/GeolocationTiming.sys.mjs",
});
const GEO_SHARED_KEY = "GeoSpoof:geo";
/**
 * Top BrowsingContext → the position this process last set on it. Setting the override is a new
 * device position to Firefox: it answers the tab's waiting requests at once and calls its watches.
 * So a frame's new window, or a second frame told of the same change, doesn't set it again;
 * otherwise a page could cut E17's wait short by adding an iframe.
 */
const applied = new WeakMap();

export class GeoSpoofGeoChild extends JSWindowActorChild {
  handleEvent(event) {
    if (event.type === "DOMWindowCreated") {
      this.#apply();
    }
  }

  receiveMessage(message) {
    if (message.name === "apply") {
      this.#apply();
    }
  }

  #apply() {
    const top = this.browsingContext?.top;
    if (!top) {
      return;
    }
    const position = Services.cpmm.sharedData.get(GEO_SHARED_KEY)?.get(top.id);
    if (position) {
      const key = [position.latitude, position.longitude, position.accuracy, position.withoutPrompt === true].join();
      if (applied.get(top) === key) {
        return;
      }
      applied.set(top, key);
      top.setGeolocationServiceOverride({
        coords: {
          latitude: position.latitude,
          longitude: position.longitude,
          accuracy: position.accuracy,
          // As WebDriver BiDi passes them: NaN for "not available".
          altitude: NaN,
          altitudeAccuracy: NaN,
          heading: NaN,
          speed: NaN,
        },
        timestamp: Date.now(),
      }, position.withoutPrompt === true, lazy.ANSWER_DELAYS_MS, lazy.ANSWER_REPEATS_MS, lazy.FIX_STEPS_UM);
    } else {
      applied.delete(top);
      top.setGeolocationServiceOverride();
    }
  }
}
