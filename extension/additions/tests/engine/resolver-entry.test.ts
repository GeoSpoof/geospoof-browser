/**
 * GeoSpoof Browser addition (Apache-2.0). The bundled GeoSpoofResolver.sys.mjs, which the
 * browser's engine runs, gives the same answers as the extension's source for every case in the
 * cross-language fixtures. scripts/build-extension.sh bundles it into dist-engine/ before this
 * suite runs; a missing bundle fails here.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { existsSync } from "fs";
import { resolve } from "path";
import type { SiteLocation } from "@/shared/types/settings";
import * as source from "@/engine/resolver-entry";
import { frameEntries, type SiteGroupData } from "@/shared/site-groups/matcher";
import { DEFAULT_SETTINGS } from "@/shared/types/settings";
import { makeSiteLocation } from "../helpers/site-locations";
import locationVectors from "../fixtures/site-location-vectors.json";
import groupVectors from "../fixtures/site-group-vectors.json";

// Vitest runs from the extension's root, where build-extension.sh writes the bundle.
const bundlePath = resolve(process.cwd(), "dist-engine/GeoSpoofResolver.sys.mjs");
let bundle: typeof source;

beforeAll(async () => {
  if (!existsSync(bundlePath)) {
    throw new Error(`${bundlePath} missing: run scripts/build-extension.sh`);
  }
  bundle = (await import(/* @vite-ignore */ bundlePath)) as typeof source;
});

interface PatternVector {
  input: string;
  expected: string | null;
}
const patternCases = [
  ...(locationVectors.valid as PatternVector[]),
  ...(locationVectors.invalid as PatternVector[]),
];
const entryCases = [
  ...(groupVectors.entries.valid as PatternVector[]),
  ...(groupVectors.entries.invalid as PatternVector[]),
];
const groupData: Record<string, SiteGroupData> = Object.fromEntries(
  Object.entries(groupVectors.lookup.groups as Record<string, { domains: string[]; full: string[] }>).map(
    ([token, g]) => [
      token,
      { d: frameEntries(g.domains), f: frameEntries(g.full), n: g.domains.length + g.full.length },
    ]
  )
);
interface PrecedenceCase {
  name: string;
  url: string;
  entries: { id: string; updatedAt: number; patterns: string[] }[];
  expected: string | null;
}

describe("GeoSpoofResolver.sys.mjs matches the source", () => {
  it.each(patternCases)("parseSiteLocationPattern($input)", ({ input, expected }) => {
    expect(bundle.parseSiteLocationPattern(input)).toBe(source.parseSiteLocationPattern(input));
    expect(bundle.parseSiteLocationPattern(input)).toBe(expected);
  });

  it.each(entryCases)("parseFilterEntry($input)", ({ input }) => {
    expect(bundle.parseFilterEntry(input)).toBe(source.parseFilterEntry(input));
  });

  it.each(groupVectors.lookup.cases)("lookup $token has $host", ({ token, host, expected }) => {
    expect(bundle.createSiteGroupLookup(groupData).has(token, host)).toBe(expected);
  });

  it.each(groupVectors.precedence.cases as PrecedenceCase[])("$name", ({ url, entries, expected }) => {
    const siteLocations: SiteLocation[] = entries.map((e) => makeSiteLocation(e));
    const settings = { ...DEFAULT_SETTINGS, enabled: true, siteLocations };
    const viaBundle = bundle.resolveSiteSettings(
      settings,
      url,
      bundle.isRestrictedUrl,
      bundle.createSiteGroupLookup(groupData)
    );
    const viaSource = source.resolveSiteSettings(
      settings,
      url,
      source.isRestrictedUrl,
      source.createSiteGroupLookup(groupData)
    );
    expect(viaBundle.siteLocation?.id ?? null).toBe(expected);
    expect(viaBundle.siteLocation?.id ?? null).toBe(viaSource.siteLocation?.id ?? null);
    expect(viaBundle.enabled).toBe(viaSource.enabled);
  });

  // Where the extension's content-script limits and the browser's pages agree; the hosts and
  // schemes where they differ by design (X6) are in the last block.
  it("isRestrictedUrl agrees", () => {
    for (const url of ["about:blank", "moz-extension://x/popup.html", "https://a.test/"]) {
      expect(bundle.isRestrictedUrl(url)).toBe(source.isRestrictedUrl(url));
    }
  });

  it("invalidSettingsField accepts stored settings and names a repaired field", () => {
    const entry = makeSiteLocation({ id: "1", patterns: ["a.test"] });
    const good = {
      enabled: true,
      scopeMode: "all",
      allowlist: [],
      denylist: ["b.test"],
      siteLocations: source.validateSiteLocations([entry]),
      proFeaturesBlocked: false,
    };
    expect(bundle.invalidSettingsField(good)).toBeNull();
    expect(bundle.invalidSettingsField({ ...good, scopeMode: "some" })).toBe("settings.scopeMode");
    expect(bundle.invalidSettingsField({ ...good, denylist: ["B.test"] })).toBe("settings.denylist");
    expect(bundle.invalidSettingsField({ ...good, siteLocations: [{ id: 3 }] })).toBe(
      "settings.siteLocations"
    );
  });
});

// X6: the bundle is built with __GEOSPOOF_BROWSER__, so only the browser's own pages are
// restricted and reader view follows its page. The source, built without it (this suite's define
// is false), keeps the extension's content-script list.
describe("GeoSpoofResolver.sys.mjs restricts only browser pages (X6)", () => {
  const reader = (page: string) => `about:reader?url=${encodeURIComponent(page)}`;
  it.each([
    "https://addons.mozilla.org/en-US/firefox/",
    "https://support.mozilla.org/kb/x",
    "https://accounts.firefox.com/",
    "https://testpilot.firefox.com/",
    "https://chrome.google.com/webstore",
    "https://chromewebstore.google.com/",
    "file:///tmp/page.html",
    "data:text/html,page",
    "blob:null/0b1c",
    "blob:https://a.test/0b1c",
    reader("https://a.test/x"),
  ])("%s is covered", (url) => {
    expect(bundle.isRestrictedUrl(url)).toBe(false);
  });
  it.each([
    "",
    "about:blank",
    "about:preferences",
    reader("about:config"),
    "moz-extension://6e0a5f1c-3b7d-4c2e-9a8f-1d2c3b4a5e6f/popup/popup.html",
    "chrome://browser/content/browser.xhtml",
    "resource://gre/modules/AppConstants.sys.mjs",
    "view-source:https://a.test/",
    "blob:moz-extension://6e0a5f1c-3b7d-4c2e-9a8f-1d2c3b4a5e6f/0b1c",
  ])("%s is a browser page", (url) => {
    expect(bundle.isRestrictedUrl(url)).toBe(true);
  });
  it("the extension itself keeps its content-script list", () => {
    expect(source.isRestrictedUrl("https://addons.mozilla.org/")).toBe(true);
    expect(source.isRestrictedUrl("file:///tmp/page.html")).toBe(true);
    expect(source.pageUrlForScope(reader("https://a.test/x"))).toBe(reader("https://a.test/x"));
  });
  it("a file: or data: page names no site: covered unless Filters lists the sites", () => {
    const lookup = bundle.createSiteGroupLookup({});
    for (const url of ["file:///tmp/page.html", "data:text/html,page"]) {
      const at = (over: object) =>
        bundle.resolveSiteSettings({ ...DEFAULT_SETTINGS, enabled: true, ...over }, url, bundle.isRestrictedUrl, lookup).enabled;
      expect(at({ scopeMode: "all" })).toBe(true);
      expect(at({ scopeMode: "denylist", denylist: ["a.test"] })).toBe(true);
      expect(at({ scopeMode: "allowlist", allowlist: ["a.test"] })).toBe(false);
    }
  });
  it("reader view is judged by its page", () => {
    expect(bundle.pageUrlForScope(reader("https://a.test/x?y=1"))).toBe("https://a.test/x?y=1");
    const [entry] = source.validateSiteLocations([makeSiteLocation({ id: "a", updatedAt: 1, patterns: ["a.test"] })]);
    const settings = { ...DEFAULT_SETTINGS, enabled: true, siteLocations: [entry] };
    const r = bundle.resolveSiteSettings(settings, reader("https://a.test/x"), bundle.isRestrictedUrl, bundle.createSiteGroupLookup({}));
    expect(r.enabled).toBe(true);
    expect(r.siteLocation?.id).toBe("a");
  });
});
