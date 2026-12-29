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

  it("isRestrictedUrl agrees", () => {
    for (const url of ["about:blank", "moz-extension://x/popup.html", "https://addons.mozilla.org/", "https://a.test/"]) {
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
