/**
 * GeoSpoof Browser addition (Apache-2.0, part of the extension copy built into the browser).
 *
 * The policy the built-in add-on sends to the browser's engine module through the privileged
 * `browser.geospoofEngine` experiment API (GeoSpoof/geospoof-browser docs/blueprint.md 4.1,
 * 4.3). The engine validates every field again; these types only describe the wire shape.
 */
import type { ScopeMode, SiteLocation } from "@/shared/types/settings";

/** What one document sees. A `null` field leaves that value real. */
export interface EngineIdentity {
  timezone: string | null;
  languages: string[] | null;
  position: { latitude: number; longitude: number; accuracy: number } | null;
  /** "none": answer without a prompt (after E4); "firefox": Firefox's own prompt. */
  geolocationPrompt: "none" | "firefox";
}

/** One site group's data as the extension stores it (`StoredSiteGroup`'s matching fields). */
export interface EngineSiteGroup {
  d: string;
  f: string;
  n: number;
}

export interface EnginePolicy {
  version: 1;
  revision: number;
  /** Exactly what `resolveSiteSettings` reads. */
  settings: {
    enabled: boolean;
    scopeMode: ScopeMode;
    allowlist: string[];
    denylist: string[];
    siteLocations: SiteLocation[];
    proFeaturesBlocked: boolean;
  };
  /** Only the tokens the settings reference. */
  siteGroups: Record<string, EngineSiteGroup>;
  identities: {
    main: EngineIdentity | null;
    sites: Record<string, EngineIdentity>;
  };
}

export interface EngineState {
  policyRevision: number | null;
  appliedAt: number | null;
  openTabs: number;
  lastError: string | null;
  /** Reserved for a list of the build's engine patches; always empty, and nothing reads it. */
  capabilities: string[];
}

export interface GeoSpoofEngineApi {
  setPolicy(policy: EnginePolicy): Promise<EngineState>;
  getState(): Promise<EngineState>;
}
