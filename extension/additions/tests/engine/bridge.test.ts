/**
 * GeoSpoof Browser addition (Apache-2.0). engine-bridge.ts builds the policy the browser's
 * engine module applies, and sends one call at a time with the newest settings.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import type { Settings } from "@/shared/types/settings";
import { DEFAULT_SETTINGS } from "@/shared/types/settings";
import type { EnginePolicy } from "@/engine/types";
import {
  buildEnginePolicy,
  pushEnginePolicy,
  getEngineBridgeState,
  __resetEngineBridgeForTest,
} from "@/background/engine-bridge";
import { writeSiteGroupData, __resetSiteGroupStoreForTest } from "@/background/site-groups-store";
import { invalidSettingsField } from "@/engine/resolver-entry";
import {
  TOKYO,
  TOKYO_TZ,
  ENTRY_DUBLIN,
  makeSiteLocation,
} from "../helpers/site-locations";

function settingsWith(overrides: Partial<Settings>): Settings {
  return { ...DEFAULT_SETTINGS, enabled: true, location: TOKYO, timezone: TOKYO_TZ, ...overrides };
}

const engine = { setPolicy: vi.fn(), getState: vi.fn() };

beforeEach(() => {
  __resetEngineBridgeForTest();
  __resetSiteGroupStoreForTest();
  engine.setPolicy.mockReset();
  engine.getState.mockReset();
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
