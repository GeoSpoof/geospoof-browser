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
 *
 * The policy also carries the place names the browser's own screens show (`display`), and the
 * bridge answers the browser's buttons (`onCommand`) by running each through this extension's
 * own message handler, so the browser changes a setting exactly as the popup does.
 */
import type { Location, LocationName, Settings } from "@/shared/types/settings";
import type {
  EngineCommand,
  EngineCommandResult,
  EngineDisplay,
  EngineIdentity,
  EnginePlace,
  EnginePolicy,
  EngineSiteGroup,
  EngineState,
  GeoSpoofEngineApi,
} from "@/engine/types";
import { createLogger } from "@/shared/utils/debug-logger";
import { resolveAccuracy } from "@/shared/accuracy/resolver";
import { detectDeviceClass } from "@/shared/accuracy/device-class";
import { readRevision } from "@/shared/settings-revision";
import { siteLocationDisplayName } from "@/shared/utils/site-locations";
import type { Message } from "@/shared/types/messages";
import { handleMessage } from "./messages";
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

/** "lat, lon" to five places, as SYNC_VPN names a place it has no name for. */
function coordinates(location: Location): string {
  return `${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}`;
}
function placeOf(location: Location, name: LocationName | null): EnginePlace {
  const short = name?.city || name?.displayName || coordinates(location);
  const full = name?.city && name.country ? `${name.city}, ${name.country}` : short;
  return { short, full };
}
/**
 * The names the browser's new tab and toolbar show. A site location's full name is the one the
 * toolbar title already uses (`siteLocationDisplayName`); its short name is the label or city.
 */
export function buildEngineDisplay(settings: Settings): EngineDisplay {
  const sites: Record<string, EnginePlace> = {};
  for (const entry of settings.siteLocations) {
    const full = siteLocationDisplayName(entry);
    sites[entry.id] = { short: entry.label || entry.locationName?.city || full, full };
  }
  return {
    main: settings.location ? placeOf(settings.location, settings.locationName) : null,
    vpnSync: settings.vpnSyncEnabled === true,
    sites,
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
    display: buildEngineDisplay(settings),
    // WebRTC Protection is the engine's too (X8): it sets Firefox's proxy_only_if_behind_proxy.
    // Like the extension's switch, it doesn't follow the master switch.
    webrtcProtection: settings.webrtcProtection === true,
  };
}
const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
const inRange = (v: unknown, limit: number): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= -limit && v <= limit;
/** The popup's message for a browser command, or a reason to refuse it. */
function messageFor(type: string, payload: unknown): Message | string {
  const p = isRecord(payload) ? payload : null;
  switch (type) {
    case "setProtection":
      return typeof p?.enabled === "boolean"
        ? { type: "SET_PROTECTION_STATUS", payload: { enabled: p.enabled } }
        : "setProtection: enabled is not a boolean";
    case "geocode":
      return typeof p?.query === "string" && p.query.trim().length > 0 && p.query.length <= 200
        ? { type: "GEOCODE_QUERY", payload: { query: p.query } }
        : "geocode: query is not a string of 1 to 200 characters";
    case "setLocation":
      return inRange(p?.latitude, 90) && inRange(p?.longitude, 180)
        ? { type: "SET_LOCATION", payload: { latitude: p.latitude, longitude: p.longitude } }
        : "setLocation: latitude or longitude out of range";
    case "syncVpn":
      return p && (p.forceRefresh === undefined || typeof p.forceRefresh === "boolean")
        ? { type: "SYNC_VPN", payload: { forceRefresh: p.forceRefresh === true } }
        : "syncVpn: forceRefresh is not a boolean";
    case "completeOnboarding":
      // The welcome page's exits: the first run is done, so the popup skips its own dialog.
      return { type: "COMPLETE_ONBOARDING" };
    default:
      return `${type}: not a command`;
  }
}
/**
 * Run one browser command through the extension's own message handler (as the popup sends it),
 * answering `{ ok: false, error }` for a bad payload, a throw, or the handler's `{ error }`.
 */
export async function runEngineCommand(command: EngineCommand): Promise<EngineCommandResult> {
  const message = messageFor(String(command?.type), command?.payload);
  if (typeof message === "string") return { ok: false, error: message };
  try {
    const value = await handleMessage(message, {} as browser.runtime.MessageSender);
    if (isRecord(value) && typeof value.error === "string") return { ok: false, error: value.error };
    return { ok: true, value };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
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
  const api = engineApi();
  if (api?.onCommand && typeof api.reply === "function") {
    const reply = api.reply.bind(api);
    api.onCommand.addListener((command: EngineCommand) => {
      void runEngineCommand(command)
        .then((result) => reply(command.id, result))
        .catch((error: unknown) => logger.error("[engine] command reply failed:", error));
    });
  }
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
