/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */
"use strict";
// The new tab shows where websites see you (docs/decisions.md, "The new tab shows where websites
// see you"): a card with the GeoSpoof pin, the place and one button, in place of Firefox's logo
// row, on about:newtab and about:home. It shows only what the policy's display says, and nothing
// at all for a policy without display.
const Engine = ChromeUtils.importESModule("resource:///modules/geospoof/GeoSpoofEngine.sys.mjs");
const ADDON = "browser@geospoof.com";
const PARIS = { short: "Paris", full: "Paris, France" };
const LOCAL_TIME = /^\d{1,2}:\d{2}[\s\u202f]?[AP]M local time$/;
const VPN_TIME = /^\d{1,2}:\d{2}[\s\u202f]?[AP]M local time, synced with your VPN$/;

function policy({ enabled = true, main = PARIS, vpnSync = false, display = true } = {}) {
  const p = {
    version: 1,
    revision: 1,
    settings: {
      enabled,
      scopeMode: "all",
      allowlist: [],
      denylist: [],
      siteLocations: [],
      proFeaturesBlocked: false,
    },
    siteGroups: {},
    identities: {
      main: main
        ? {
            timezone: "Europe/Paris",
            languages: null,
            position: { latitude: 48.8566, longitude: 2.3522, accuracy: 30 },
            geolocationPrompt: "none",
          }
        : null,
      sites: {},
    },
  };
  if (display) {
    p.display = { main, vpnSync, sites: {} };
  }
  return p;
}

async function setDisplay(options) {
  const published = TestUtils.topicObserved("geospoof-display-refresh");
  await Engine.setPolicy(policy(options), ADDON);
  await published;
}

/**
 * Wait until the page shows `expected` ({ heading, line, action } with strings or RegExp sources
 * for line, or null for no card), then describe the card and the logo row.
 */
function waitForCard(browser, expected) {
  return SpecialPowers.spawn(browser, [expected], async want => {
    const doc = content.document;
    const read = () => {
      const card = doc.querySelector("section.geospoof-place");
      if (!card) {
        return null;
      }
      return {
        heading: card.querySelector("h2")?.textContent ?? null,
        line: card.querySelector(".geospoof-place-line")?.textContent ?? null,
        action: card.querySelector("button")?.textContent ?? null,
        text: card.textContent,
      };
    };
    const matches = got => {
      if (!want) {
        return got === null;
      }
      return (
        got &&
        got.heading === want.heading &&
        (want.line === null ? got.line === null : new RegExp(want.line).test(got.line ?? "")) &&
        got.action === want.action
      );
    };
    await ContentTaskUtils.waitForCondition(
      () => doc.querySelector("h1.logo-and-wordmark-wrapper"),
      "Activity Stream drew its logo row"
    );
    await ContentTaskUtils.waitForCondition(
      () => matches(read()),
      `the card is ${JSON.stringify(want)}`
    );
    const card = doc.querySelector("section.geospoof-place");
    const logo = doc.querySelector("h1.logo-and-wordmark-wrapper");
    const pin = card?.querySelector("svg.geospoof-place-pin");
    return {
      ...(read() ?? {}),
      card: !!card,
      beforeLogo: !!card && card.nextElementSibling === logo,
      logoVisible: logo.checkVisibility(),
      pin: !!pin,
      pinFilter: pin ? content.getComputedStyle(pin).filter : null,
      pinWidth: pin ? pin.getBoundingClientRect().width : null,
    };
  });
}

const ON = { heading: "Paris, France", line: LOCAL_TIME.source, action: "Change" };
const VPN = { heading: "Paris, France", line: VPN_TIME.source, action: "Change" };
const OFF = {
  heading: "Location Protection is off",
  line: "^Websites see your real time zone and language\\.$",
  action: "Turn On",
};
const FIRST = {
  heading: "Choose where websites see you",
  line: "^Pick a city to set your location, time zone and language\\.$",
  action: "Choose a Place",
};

add_setup(async function () {
  registerCleanupFunction(() => Engine._resetForTesting());
});

for (const url of ["about:newtab", "about:home"]) {
  add_task(async function card_states() {
    info(url);
    await setDisplay();
    // about:newtab may come from the preloaded browser, which fires no load; about:home loads
    // after a process switch, and spawning into it before then loses the actor.
    const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, url, url === "about:home");
    const browser = tab.linkedBrowser;
    let got = await waitForCard(browser, ON);
    ok(got.beforeLogo, "the card is right before the logo row");
    ok(!got.logoVisible, "the logo row is hidden");
    ok(got.pin, "the pin is drawn");
    is(got.pinWidth, 44, "the pin is 44 px");
    ok(!/grayscale/.test(got.pinFilter), "the pin is green while on");
    is(got.text, `${got.heading}${got.line}${got.action}`, "nothing else is in the card");

    await setDisplay({ vpnSync: true });
    got = await waitForCard(browser, VPN);
    is(got.text, `${got.heading}${got.line}${got.action}`, "VPN: nothing else is in the card");

    await setDisplay({ enabled: false });
    got = await waitForCard(browser, OFF);
    ok(/grayscale/.test(got.pinFilter), `off: the pin is grey (${got.pinFilter})`);
    is(got.text, `${got.heading}${got.line}${got.action}`, "off: nothing else is in the card");

    await setDisplay({ main: null });
    got = await waitForCard(browser, FIRST);
    is(got.text, `${got.heading}${got.line}${got.action}`, "first: nothing else is in the card");

    await setDisplay({ display: false });
    got = await waitForCard(browser, null);
    ok(!got.card, "no display: no card");
    ok(got.logoVisible, "no display: Firefox's logo row shows");
    BrowserTestUtils.removeTab(tab);
  });
}

// A new page drawn with a policy already in force gets the card too (not only a live update).
add_task(async function card_on_a_new_page() {
  await setDisplay({ vpnSync: true });
  await BrowserTestUtils.withNewTab("about:home", async browser => {
    await waitForCard(browser, VPN);
  });
});

add_task(async function change_opens_the_panel() {
  await setDisplay();
  await BrowserTestUtils.withNewTab("about:home", async browser => {
    await waitForCard(browser, ON);
    const shown = BrowserTestUtils.waitForEvent(
      window.document,
      "WebExtPopupLoaded",
      true,
      event => event.detail.extension.id === ADDON
    );
    await SpecialPowers.spawn(browser, [], () => {
      content.document.querySelector("section.geospoof-place button").click();
    });
    const { originalTarget: popupBrowser } = await shown;
    ok(popupBrowser, "the GeoSpoof panel opened");
    const panel = popupBrowser.closest("panel");
    const hidden = BrowserTestUtils.waitForEvent(panel, "popuphidden");
    panel.hidePopup();
    await hidden;
  });
});
