/**
 * GeoSpoof Browser addition (Apache-2.0). engine-bridge.ts builds the policy the browser's
 * engine module applies, and sends one call at a time with the newest settings.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import type { Settings } from "@/shared/types/settings";
import { DEFAULT_SETTINGS } from "@/shared/types/settings";
import type { EngineCommand, EnginePolicy } from "@/engine/types";
import {
  buildEnginePolicy,
  buildEngineDisplay,
  installEngineBridge,
  pushEnginePolicy,
  runEngineCommand,
  getEngineBridgeState,
  __resetEngineBridgeForTest,
} from "@/background/engine-bridge";
import { handleMessage } from "@/background/messages";
import { writeSiteGroupData, __resetSiteGroupStoreForTest } from "@/background/site-groups-store";
import { invalidSettingsField } from "@/engine/resolver-entry";
import {
  TOKYO,
  TOKYO_TZ,
  TOKYO_NAME,
  ENTRY_DUBLIN,
  makeSiteLocation,
} from "../helpers/site-locations";
// The browser's buttons run through the extension's own message handler (engine-bridge.ts,
// runEngineCommand); here it is a mock, so only the mapping is tested.
vi.mock("@/background/messages", () => ({ handleMessage: vi.fn() }));
const handle = vi.mocked(handleMessage);

function settingsWith(overrides: Partial<Settings>): Settings {
  return { ...DEFAULT_SETTINGS, enabled: true, location: TOKYO, timezone: TOKYO_TZ, ...overrides };
}

const engine = {
  setPolicy: vi.fn(),
  getState: vi.fn(),
  onCommand: { addListener: vi.fn() },
  reply: vi.fn(),
};

beforeEach(() => {
  __resetEngineBridgeForTest();
  __resetSiteGroupStoreForTest();
  engine.setPolicy.mockReset();
  engine.getState.mockReset();
  engine.onCommand.addListener.mockReset();
  engine.reply.mockReset();
  handle.mockReset();
  (browser as unknown as { geospoofEngine: typeof engine }).geospoofEngine = engine;
});

describe("buildEnginePolicy", () => {
  it("main location only", async () => {
    const p = await buildEnginePolicy(settingsWith({}));
    expect(p.version).toBe(1);
    expect(p.identities.main).toMatchObject({
      timezone: "Asia/Tokyo",
      languages: null,
      position: { latitude: TOKYO.latitude, longitude: TOKYO.longitude },
      geolocationPrompt: "none",
    });
    expect(p.identities.main?.position?.accuracy).toBeGreaterThan(0);
    expect(p.identities.sites).toEqual({});
    expect(p.siteGroups).toEqual({});
    expect(invalidSettingsField(p.settings)).toBeNull();
  });

  it("each site location gets its own identity", async () => {
    const p = await buildEnginePolicy(settingsWith({ siteLocations: [ENTRY_DUBLIN] }));
    expect(p.identities.sites[ENTRY_DUBLIN.id]).toMatchObject({
      timezone: "Europe/Dublin",
      position: { latitude: ENTRY_DUBLIN.location.latitude },
    });
    expect(p.identities.main?.timezone).toBe("Asia/Tokyo");
    expect(p.settings.siteLocations).toEqual([ENTRY_DUBLIN]);
  });

  it("carries only the referenced site groups, as stored", async () => {
    const group = { d: "\ngoogle.com\n", f: "\n", n: 1, skipped: 0, source: "catalog" as const, materializedAt: 1 };
    await writeSiteGroupData({ "geosite:google": group, "geosite:apple": { ...group, d: "\napple.com\n" } });
    const entry = makeSiteLocation({ id: "7", patterns: ["geosite:google"] });
    const p = await buildEnginePolicy(settingsWith({ siteLocations: [entry] }));
    expect(p.siteGroups).toEqual({ "geosite:google": { d: group.d, f: group.f, n: 1 } });
  });

  it("a null time zone stays null and the position still applies", async () => {
    const p = await buildEnginePolicy(settingsWith({ timezone: null }));
    expect(p.identities.main?.timezone).toBeNull();
    expect(p.identities.main?.position?.latitude).toBe(TOKYO.latitude);
  });

  it("locale spoofing gives the language list; off gives null", async () => {
    const on = await buildEnginePolicy(
      settingsWith({ localeSpoofing: { mode: "custom", locale: "fr-FR" } })
    );
    expect(on.identities.main?.languages?.[0]).toBe("fr-FR");
    const off = await buildEnginePolicy(settingsWith({}));
    expect(off.identities.main?.languages).toBeNull();
  });

  it("webrtcProtection follows the WebRTC Protection switch, whatever the master switch", async () => {
    expect((await buildEnginePolicy(settingsWith({ webrtcProtection: true }))).webrtcProtection).toBe(true);
    expect((await buildEnginePolicy(settingsWith({ webrtcProtection: false }))).webrtcProtection).toBe(false);
    const off = await buildEnginePolicy(settingsWith({ enabled: false, webrtcProtection: true }));
    expect(off.webrtcProtection).toBe(true);
  });
  it("no location and no zone is no identity; disabled is carried in settings", async () => {
    const p = await buildEnginePolicy(settingsWith({ enabled: false, location: null, timezone: null }));
    expect(p.settings.enabled).toBe(false);
    expect(p.identities.main).toBeNull();
  });
});

describe("pushEnginePolicy", () => {
  it("one call in flight; a queued push sends the newest settings", async () => {
    const calls: EnginePolicy[] = [];
    let release: () => void = () => {};
    engine.setPolicy.mockImplementation((policy: EnginePolicy) => {
      calls.push(policy);
      return calls.length === 1
        ? new Promise((resolve) => {
            release = () => resolve({ policyRevision: policy.revision });
          })
        : Promise.resolve({ policyRevision: policy.revision });
    });
    await browser.storage.local.set({ settings: settingsWith({ revision: 1 }) });
    const first = pushEnginePolicy();
    await vi.waitFor(() => expect(calls.length).toBe(1));
    await browser.storage.local.set({ settings: settingsWith({ revision: 2 }) });
    void pushEnginePolicy();
    await browser.storage.local.set({ settings: settingsWith({ revision: 3 }) });
    void pushEnginePolicy();
    release();
    await first;
    expect(calls.map((c) => c.revision)).toEqual([1, 3]);
    expect(getEngineBridgeState().lastError).toBeNull();
  });

  it("a rejection is kept as lastError", async () => {
    engine.setPolicy.mockRejectedValue(new Error("identities.main.timezone: not an IANA zone"));
    await browser.storage.local.set({ settings: settingsWith({}) });
    await pushEnginePolicy();
    expect(getEngineBridgeState().lastError).toBe("identities.main.timezone: not an IANA zone");
  });
});
describe("buildEngineDisplay", () => {
  it("the main place from locationName", async () => {
    const p = await buildEnginePolicy(settingsWith({ locationName: TOKYO_NAME }));
    expect(p.display).toEqual({
      main: { short: "Tokyo", full: "Tokyo, Japan" },
      vpnSync: false,
      sites: {},
    });
  });
  it("no name: the coordinates; a name without a city: its display name", () => {
    expect(buildEngineDisplay(settingsWith({ locationName: null })).main).toEqual({
      short: "35.67620, 139.65030",
      full: "35.67620, 139.65030",
    });
    const named = buildEngineDisplay(
      settingsWith({ locationName: { city: "", country: "Japan", displayName: "Kanto, Japan" } })
    );
    expect(named.main).toEqual({ short: "Kanto, Japan", full: "Kanto, Japan" });
  });
  it("vpnSync follows vpnSyncEnabled", () => {
    expect(buildEngineDisplay(settingsWith({ vpnSyncEnabled: true })).vpnSync).toBe(true);
    expect(buildEngineDisplay(settingsWith({})).vpnSync).toBe(false);
  });
  it("sites: full is the toolbar title's name, short the label or the city", () => {
    const labelled = makeSiteLocation({ id: "9", label: "Work" });
    const display = buildEngineDisplay(settingsWith({ siteLocations: [ENTRY_DUBLIN, labelled] }));
    expect(display.sites).toEqual({
      [ENTRY_DUBLIN.id]: { short: "Dublin", full: "Dublin" },
      "9": { short: "Work", full: "Work" },
    });
  });
  it("no location: main is null", () => {
    expect(buildEngineDisplay(settingsWith({ location: null, locationName: TOKYO_NAME })).main).toBeNull();
  });
});
describe("runEngineCommand", () => {
  const cmd = (type: string, payload: unknown, id = 1): EngineCommand => ({ id, type, payload });
  it("maps each command to the panel's message", async () => {
    handle.mockResolvedValue({ success: true });
    await runEngineCommand(cmd("setProtection", { enabled: true }));
    await runEngineCommand(cmd("geocode", { query: "Paris" }));
    await runEngineCommand(cmd("setLocation", { latitude: 48.8566, longitude: 2.3522 }));
    await runEngineCommand(cmd("syncVpn", {}));
    await runEngineCommand(cmd("completeOnboarding", {}));
    expect(handle.mock.calls.map(([m]) => m)).toEqual([
      { type: "SET_PROTECTION_STATUS", payload: { enabled: true } },
      { type: "GEOCODE_QUERY", payload: { query: "Paris" } },
      { type: "SET_LOCATION", payload: { latitude: 48.8566, longitude: 2.3522 } },
      { type: "SYNC_VPN", payload: { forceRefresh: false } },
      { type: "COMPLETE_ONBOARDING" },
    ]);
  });
  it("replies ok with the handler's value", async () => {
    handle.mockResolvedValue({ results: [{ name: "Paris" }] });
    expect(await runEngineCommand(cmd("geocode", { query: "Paris" }))).toEqual({
      ok: true,
      value: { results: [{ name: "Paris" }] },
    });
  });
  it("a throw or an { error } answer is { ok: false }", async () => {
    handle.mockRejectedValueOnce(new Error("boom"));
    expect(await runEngineCommand(cmd("setProtection", { enabled: false }))).toEqual({
      ok: false,
      error: "boom",
    });
    handle.mockResolvedValueOnce({ error: "VPN lookup failed" });
    expect(await runEngineCommand(cmd("syncVpn", {}))).toEqual({
      ok: false,
      error: "VPN lookup failed",
    });
  });
  it("a bad payload is refused without calling the handler", async () => {
    for (const [type, payload] of [
      ["setProtection", { enabled: "yes" }],
      ["setProtection", null],
      ["geocode", { query: 7 }],
      ["geocode", { query: "" }],
      ["setLocation", { latitude: NaN, longitude: 2 }],
      ["setLocation", { latitude: 91, longitude: 2 }],
      ["setLocation", { latitude: 48, longitude: 181 }],
      ["setLocation", { latitude: 48, longitude: Infinity }],
      ["syncVpn", { forceRefresh: "x" }],
    ] as const) {
      const r = await runEngineCommand(cmd(type, payload));
      expect(r.ok, `${type} ${JSON.stringify(payload)}`).toBe(false);
    }
    expect(handle).not.toHaveBeenCalled();
  });
  it("an unknown type is { ok: false }", async () => {
    expect((await runEngineCommand(cmd("deleteEverything", {}))).ok).toBe(false);
    expect(handle).not.toHaveBeenCalled();
  });
  it("installEngineBridge listens for commands and replies with the caller's id", async () => {
    const storage = browser.storage as unknown as { onChanged?: unknown };
    storage.onChanged ??= { addListener: vi.fn() };
    engine.setPolicy.mockResolvedValue({ policyRevision: 0 });
    handle.mockResolvedValue({ success: true });
    installEngineBridge();
    expect(engine.onCommand.addListener).toHaveBeenCalledTimes(1);
    const listener = engine.onCommand.addListener.mock.calls[0][0] as (c: EngineCommand) => void;
    listener(cmd("setProtection", { enabled: true }, 7));
    await vi.waitFor(() => expect(engine.reply).toHaveBeenCalledWith(7, { ok: true, value: { success: true } }));
  });
  it("an engine without onCommand is skipped silently", () => {
    const storage = browser.storage as unknown as { onChanged?: unknown };
    storage.onChanged ??= { addListener: vi.fn() };
    engine.setPolicy.mockResolvedValue({ policyRevision: 0 });
    const old = { setPolicy: engine.setPolicy, getState: engine.getState };
    (browser as unknown as { geospoofEngine: typeof old }).geospoofEngine = old;
    expect(() => installEngineBridge()).not.toThrow();
  });
});
