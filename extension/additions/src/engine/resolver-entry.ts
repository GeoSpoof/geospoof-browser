/**
 * GeoSpoof Browser addition (Apache-2.0, part of the extension copy built into the browser).
 *
 * Entry point of GeoSpoofResolver.sys.mjs, which scripts/build-extension.sh bundles with esbuild
 * from this extension commit and the browser's engine module imports in the parent process
 * (GeoSpoof/geospoof-browser docs/blueprint.md 4.1, 4.5). It re-exports the extension's own
 * pure resolver and validators, so the popup and the engine cannot disagree about which
 * identity a URL gets. Nothing here may touch `browser.*`, storage or a clock.
 */
import type { ScopeMode, Settings } from "@/shared/types/settings";
import { MAX_SITE_LOCATIONS } from "@/shared/types/settings";
import { validateSiteLocations } from "@/shared/utils/site-locations";
import { parseFilterEntry } from "@/shared/utils/filter-entries";

export {
  resolveSiteSettings,
  validateSiteLocations,
  parseSiteLocationPattern,
  matchSiteLocation,
} from "@/shared/utils/site-locations";
export { isRestrictedUrl } from "@/background/restricted-url";
export { pageUrlForScope } from "@/shared/utils/scope";
export { createSiteGroupLookup, NO_SITE_GROUPS } from "@/shared/site-groups/matcher";
export { parseFilterEntry } from "@/shared/utils/filter-entries";
export { MAX_SITE_LOCATIONS };

const SCOPE_MODES: ReadonlySet<ScopeMode> = new Set(["all", "allowlist", "denylist"]);

/**
 * `background/settings.ts`'s `sanitizeDomainList` (not exported there): drop non-strings and
 * entries the Filters grammar rejects, canonicalize, dedupe keeping the first.
 */
export function sanitizeFilterList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== "string") continue;
    const canonical = parseFilterEntry(entry);
    if (canonical === null || seen.has(canonical)) continue;
    seen.add(canonical);
    out.push(canonical);
  }
  return out;
}

/**
 * Check a policy's `settings` the way `background/settings.ts` validates stored settings, but
 * as a gate: a field its repairing validator would change counts as invalid. Returns the name
 * of the first bad field, or null when every field is valid.
 */
export function invalidSettingsField(value: unknown): string | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return "settings";
  const s = value as Record<string, unknown>;
  if (typeof s.enabled !== "boolean") return "settings.enabled";
  if (typeof s.proFeaturesBlocked !== "boolean") return "settings.proFeaturesBlocked";
  if (typeof s.scopeMode !== "string" || !SCOPE_MODES.has(s.scopeMode as ScopeMode)) {
    return "settings.scopeMode";
  }
  for (const key of ["allowlist", "denylist"] as const) {
    if (!Array.isArray(s[key])) return `settings.${key}`;
    if (JSON.stringify(sanitizeFilterList(s[key])) !== JSON.stringify(s[key])) {
      return `settings.${key}`;
    }
  }
  if (!Array.isArray(s.siteLocations) || s.siteLocations.length > MAX_SITE_LOCATIONS) {
    return "settings.siteLocations";
  }
  if (JSON.stringify(validateSiteLocations(s.siteLocations)) !== JSON.stringify(s.siteLocations)) {
    return "settings.siteLocations";
  }
  return null;
}

/** The fields of `Settings` the resolver reads, for callers that build a policy by hand. */
export type ResolverSettings = Pick<
  Settings,
  "enabled" | "scopeMode" | "allowlist" | "denylist" | "siteLocations" | "proFeaturesBlocked"
>;
