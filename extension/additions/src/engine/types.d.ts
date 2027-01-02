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

/** A place's names for the browser's own screens: the city, and "City, Country". */
export interface EnginePlace {
  short: string;
  full: string;
}
/**
 * What the browser's new tab and toolbar show (GeoSpoof/geospoof-browser docs/decisions.md, "The
 * new tab shows where websites see you"). Display only: the engine drops a bad one with a warning
 * and keeps spoofing.
 */
export interface EngineDisplay {
  /** null exactly when the settings have no main location. */
  main: EnginePlace | null;
  vpnSync: boolean;
  /** By site location id. */
  sites: Record<string, EnginePlace>;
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
  display: EngineDisplay;
  /**
   * The WebRTC Protection switch. The engine turns on Firefox's
   * media.peerconnection.ice.proxy_only_if_behind_proxy with it (X8), and nothing else.
   */
  webrtcProtection: boolean;
}

export interface EngineState {
  policyRevision: number | null;
  appliedAt: number | null;
  openTabs: number;
  lastError: string | null;
  /** Reserved for a list of the build's engine patches; always empty, and nothing reads it. */
  capabilities: string[];
}

/**
 * A button in the browser asking the add-on to change a setting (GeoSpoofCommands.sys.mjs). The
 * add-on answers with `reply(id, result)`.
 */
export interface EngineCommand {
  id: number;
  type: string;
  payload: unknown;
}
export type EngineCommandResult = { ok: true; value: unknown } | { ok: false; error: string };
export interface GeoSpoofEngineApi {
  setPolicy(policy: EnginePolicy): Promise<EngineState>;
  getState(): Promise<EngineState>;
  /** Absent in an engine older than the command channel. */
  onCommand?: { addListener(listener: (command: EngineCommand) => void): void };
  reply?(id: number, result: EngineCommandResult): Promise<void>;
}
