/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

"use strict";

// The bundled extension resolver loads in the parent process and answers like the extension
// (catches a global the bundle needs that a system module doesn't have, such as URL,
// URLPattern or TextEncoder).
const Resolver = ChromeUtils.importESModule(
  "resource:///modules/geospoof/GeoSpoofResolver.sys.mjs"
);

add_task(function test_patterns() {
  Assert.equal(Resolver.parseSiteLocationPattern("  Twitch.TV  "), "twitch.tv");
  Assert.equal(Resolver.parseSiteLocationPattern("MÜNCHEN.de"), "münchen.de");
  Assert.equal(Resolver.parseSiteLocationPattern("https://Twitch.tv/"), "https://twitch.tv");
  Assert.equal(Resolver.parseSiteLocationPattern("*"), null);
});

add_task(function test_resolve_site_location_and_group() {
  const [entry] = Resolver.validateSiteLocations([
    {
      id: "1",
      kind: "location",
      patterns: ["a.test", "geosite:example"],
      location: { latitude: -33.8688, longitude: 151.2093, accuracy: 45 },
      timezone: { identifier: "Australia/Sydney", offset: 600, dstOffset: 660 },
      locationName: { city: "Sydney", country: "Australia", displayName: "Sydney, Australia" },
      label: null,
      updatedAt: 1700000000000,
    },
  ]);
  Assert.ok(entry, "the site location validates");
  const settings = {
    enabled: true,
    scopeMode: "all",
    allowlist: [],
    denylist: [],
    siteLocations: [entry],
    proFeaturesBlocked: false,
  };
  const lookup = Resolver.createSiteGroupLookup({
    "geosite:example": { d: "\nexample.org\n", f: "\n", n: 1 },
  });
  const at = url =>
    Resolver.resolveSiteSettings(settings, url, Resolver.isRestrictedUrl, lookup);
  Assert.equal(at("https://a.test/x").siteLocation?.id, "1");
  Assert.equal(at("https://www.example.org/").siteLocation?.id, "1");
  Assert.equal(at("https://b.test/").siteLocation, null);
  Assert.ok(at("https://b.test/").enabled);
  Assert.ok(!at("about:blank").enabled, "restricted URLs are off");
  Assert.equal(
    at("about:reader?url=" + encodeURIComponent("https://a.test/x")).siteLocation?.id,
    "1",
    "reader view follows its page"
  );
  Assert.equal(Resolver.pageUrlForScope("about:reader?url=" + encodeURIComponent("https://a.test/x?y=1")), "https://a.test/x?y=1");
  Assert.ok(Resolver.isRestrictedUrl("about:reader?url=" + encodeURIComponent("about:config")));
  Assert.ok(!Resolver.isRestrictedUrl("https://addons.mozilla.org/"), "no content-script limit in the browser");
});
