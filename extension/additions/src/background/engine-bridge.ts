/**
 * GeoSpoof Browser addition (Apache-2.0, part of the extension copy built into the browser).
 *
 * Sends the settings to the browser's engine module as one policy (GeoSpoof/geospoof-browser
 * docs/blueprint.md 4.1 and 4.3). The engine resolves each document's identity with this
 * extension's own resolver, bundled from the same commit, and sets Firefox's per-tab overrides,
 * so open pages, their frames and workers change with no reload. Nothing here touches a page.
 *
 * Each identity comes from the page payload builder (`page-payload.ts`, and `content/index.ts`
 * for the accuracy), so a site sees in GeoSpoof Browser what it would see with the extension.
 */
import type { Settings } from "@/shared/types/settings";
import type {
  EngineIdentity,
  EnginePolicy,
  EngineSiteGroup,
  EngineState,
  GeoSpoofEngineApi,
} from "@/engine/types";
import { createLogger } from "@/shared/utils/debug-logger";
import { resolveAccuracy } from "@/shared/accuracy/resolver";
import { detectDeviceClass } from "@/shared/accuracy/device-class";
import { readRevision } from "@/shared/settings-revision";
import { loadSettings } from "./settings";
import { buildPagePayload } from "./page-payload";
import { PRECISION_ROLLOVER_ALARM } from "./precision-cadence";
import {
  SITE_GROUP_DATA_KEY,
  currentSiteGroupData,
  onSiteGroupCacheLoaded,
  referencedSiteGroupTokens,
} from "./site-groups-store";

const logger = createLogger("BG");

/** `precision-cadence.ts`'s held-bucket key in `storage.session`: it changes on a rollover. */
const PRECISION_BUCKET_KEY = "precisionCadence:bucket";

/**
 * The identity a page gets under `s`, the effective settings `resolveSiteSettings` returns (for
 * a site location, the entry's place and zone over the main settings). Built from
 * `buildPagePayload`, the one builder of page-bound values (`precision-payload.test.ts` pins
 * that), with no URL: the policy carries one identity per location, and the engine picks one
 * per document with the same resolver. The accuracy is resolved as `content/index.ts` does.
 */
async function buildIdentity(s: Settings): Promise<EngineIdentity | null> {
  const payload = await buildPagePayload(s, undefined, { withoutSiteLocation: true });
  const point = payload.location;
  const timezone = payload.timezone?.identifier ?? null;
  const position = point
    ? {
        latitude: point.latitude,
        longitude: point.longitude,
        accuracy: resolveAccuracy({
          setting: payload.accuracySetting,
          deviceClass: detectDeviceClass(navigator),
          seed: payload.accuracySeed,
          latitude: point.latitude,
          longitude: point.longitude,
        }),
      }
    : null;
  const languages = payload.locale ? [...payload.locale.languages] : null;
  if (timezone === null && languages === null && position === null) return null;
  return {
    timezone,
    languages,
    position,
    geolocationPrompt: payload.preserveGeolocationPrompt ? "firefox" : "none",
  };
}

/** The policy for `settings`, with the site group data currently cached. */
export async function buildEnginePolicy(settings: Settings): Promise<EnginePolicy> {
  const data = currentSiteGroupData();
  const siteGroups: Record<string, EngineSiteGroup> = {};
  for (const token of referencedSiteGroupTokens(settings)) {
    const group = Object.hasOwn(data, token) ? data[token] : undefined;
    if (group) siteGroups[token] = { d: group.d, f: group.f, n: group.n };
  }
  const sites: Record<string, EngineIdentity> = {};
  for (const entry of settings.siteLocations) {
    // As resolveSiteSettings: the entry's place and zone, every other field from the main settings.
    const identity = await buildIdentity({
      ...settings,
      location: entry.location,
      timezone: entry.timezone,
    });
    if (identity) sites[entry.id] = identity;
  }
  return {
    version: 1,
    revision: readRevision(settings.revision) ?? 0,
    settings: {
      enabled: settings.enabled,
      scopeMode: settings.scopeMode,
      allowlist: [...settings.allowlist],
      denylist: [...settings.denylist],
      siteLocations: settings.siteLocations,
      proFeaturesBlocked: settings.proFeaturesBlocked === true,
    },
    siteGroups,
    identities: { main: await buildIdentity(settings), sites },
  };
}

function engineApi(): GeoSpoofEngineApi | null {
  const api = (browser as unknown as { geospoofEngine?: GeoSpoofEngineApi }).geospoofEngine;
  return api && typeof api.setPolicy === "function" ? api : null;
}

let inFlight: Promise<void> | null = null;
let queued = false;
let lastError: string | null = null;
let lastState: EngineState | null = null;

async function pushOnce(): Promise<void> {
  const api = engineApi();
  if (!api) {
    lastError = "browser.geospoofEngine is not available";
    logger.error(`[engine] ${lastError}`);
    return;
  }
  try {
    // Built when it is sent, so a queued push carries the newest settings.
    const policy = await buildEnginePolicy(await loadSettings());
    lastState = await api.setPolicy(policy);
    lastError = null;
    logger.debug(`[engine] policy revision ${policy.revision} applied`);
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error);
    logger.error("[engine] setPolicy failed:", lastError);
  }
}

/**
 * Send the current policy. One call in flight at a time; a request during a call queues one
 * more, which builds the policy from the settings stored when it starts. Never rejects.
 */
export function pushEnginePolicy(): Promise<void> {
  if (inFlight) {
    queued = true;
    return inFlight;
  }
  inFlight = (async () => {
    do {
      queued = false;
      await pushOnce();
    } while (queued);
  })().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

/** For the popup's status and tests: the last error and the engine's last answer. */
export function getEngineBridgeState(): { lastError: string | null; state: EngineState | null } {
  return { lastError, state: lastState };
}

let installed = false;

/**
 * Register the listeners and send the policy once. Call synchronously at the top level of the
 * background script so the listeners survive an event-page respawn. Idempotent.
 */
export function installEngineBridge(): void {
  if (installed) return;
  installed = true;
  browser.storage.onChanged.addListener((changes: Record<string, unknown>, area: string) => {
    if (area === "local" && ("settings" in changes || SITE_GROUP_DATA_KEY in changes)) {
      void pushEnginePolicy();
    } else if (area === "session" && PRECISION_BUCKET_KEY in changes) {
      void pushEnginePolicy();
    }
  });
  browser.alarms.onAlarm.addListener((alarm: { name: string }) => {
    if (alarm.name === PRECISION_ROLLOVER_ALARM) void pushEnginePolicy();
  });
  onSiteGroupCacheLoaded(() => void pushEnginePolicy());
  void pushEnginePolicy();
}

/** Test hook. */
export function __resetEngineBridgeForTest(): void {
  inFlight = null;
  queued = false;
  lastError = null;
  lastState = null;
  installed = false;
}
