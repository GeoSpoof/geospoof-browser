# GeoSpoof Browser blueprint

2026-12-27: the design written before the first build, by the setup run that made this
repository. "This run" and "step 4" (the first build) refer to that run's plan; later changes are
noted where they happened, with their decisions in `docs/decisions.md`. "The spike" and "the
prototype" are the experiments that preceded this repository; they are not published, so their
results are described here rather than linked.

"GeoSpoof Browser" is a working name. It appears in one file, `config/product.toml`, and every
displayed string is generated from it (section 6). Internal identifiers use the company name,
not the product name, so a rename changes display strings only.

How claims are marked:

- **Measured**: run on the build Mac (Apple M4, 10 cores, 32 GB, macOS 27.0.1), with the run named.
- **Read**: read in source or in a document, with the file or URL.
- **Inferred**: reasoned, not run. Each inferred claim that a later step depends on has a test
  in section 8 that settles it.

Inputs: `timing.md` (this folder), the prototype's design research and the report of the first
spike (not published), the extension at `geospoof` `main` `2e5efc34`, and the sources in section
15.

---

## 1. Overview

GeoSpoof Browser is Firefox ESR with a small set of patches, built from Mozilla's source tarball
at build time. It looks and behaves like Firefox, with GeoSpoof branding and the GeoSpoof
toolbar button pinned. The GeoSpoof extension stays the UI. A copy of it, changed at build time
by patches kept in the new repo, ships inside the browser as a built-in add-on. When the user
changes location, time zone or language in the popup, the extension sends a **policy** (the
main identity, the per-site identities and the rules that pick one) to a browser module in the
parent process. That module sets Firefox's own per-tab overrides on each tab's top
`BrowsingContext`: time zone, language and location. Firefox's engine then reports those values
to the page, its frames and its workers, live, with no reload and no restart. The extension
injects no script into pages in this browser. Patches to Firefox's C++ close the places the
per-tab overrides don't reach yet (`document.lastModified`, XSLT dates, service workers, the
language list, the old page during navigation, back/forward restores, geolocation per site).

The long-term goal is that nothing inside the browser gives the spoofing away
(`docs/decisions.md`, "The goal is no tell inside the browser"); this design doesn't reach it yet. It removes the artifacts that
page-script spoofing leaves (wrapped functions, stack depth, call timing), and the leak suite
(section 8) reports what still differs from a real browser in the spoofed place.

## 2. What the timing test settled

Measured (`timing.md`, one run per configuration and build, ESR 153.9.0 and Developer Edition
163.0): with the zone set from the parent at OnStartRequest, on the replacement
`BrowsingContext` when Firefox creates one, and on the destination before a back/forward
restore, the new site's first `<head>` script read the new site's zone in 840 of 840 cross-site
navigations across 12 navigation kinds. So none of the decided points is blocked:

| Decided point              | Status                                                                                                                                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Runtime change, no restart | Holds. Live update measured on 163 (one run, in the prototype). On ESR, override at load is measured; **live update on ESR is not yet measured**, and it is the first test of step 4. |
| Per-site locations         | Holds for time zone and language (measured). Location per site needs the engine module to pick the identity per document (section 4.4, E4), which is inferred and tested in step 4.                    |
| Firefox ESR                | Holds. ESR 153.9.0 gave the same counts as 163 in every column that matters.                                                                                                                           |

What it changed in the design, all taken up below: hook OnStartRequest, not
`http-on-examine-response` (service-worker-answered navigations); never change the old page's
context (its `pagehide` learns the next zone); and add two C++ patches, for back/forward
restores (`CanonicalBrowsingContext::ReplacedBy`) and for a guaranteed order when Firefox keeps
one context.

## 3. What we take from other browsers and from Anthropic's guidance

### Reference browsers

| Project                                                                                                                         | How it is built and kept current (read)                                                                                                                                                                                                                                                                                                                                                                                                                                                               | What we take                                                                                                                                                                                                                                                                                                                                                              | What we don't                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **LibreWolf** ([codeberg.org/librewolf/source](https://codeberg.org/librewolf/source))                                          | Tracks Firefox release (`VERSION = 162.0.2` in its `Makefile`). Downloads Mozilla's source tarball from `archive.mozilla.org`, verifies it with Mozilla's GPG key (`assets/MOZILLA_PUBKEY.asc`), copies it, runs `scripts/patch.sh`, which copies branding and files in and applies `assets/patches.txt` in order. 49 entries in `patches/`, one concern each (`firefox-in-UA.patch`, `updater.patch`, `vendor-name.patch`…). Its own MAR keys replace `release_primary.der`/`release_secondary.der`. | Tarball plus GPG check, an ordered patch list, one concern per patch, branding as copied files, `--with-app-name`/`--with-branding`/`--with-distribution-id` in a mozconfig, keeping the `Firefox` token in the user agent (its `firefox-in-UA.patch` sets `MOZ_APP_UA_NAME` to `Firefox`), our own MAR key.                                                              | `MOZ_REQUIRE_SIGNING=` (it turns off add-on signature checks; we keep them). The hardened privacy prefs: we are a normal browser. Rapid release. |
| **Mullvad Browser** ([gitlab.torproject.org/…/mullvad-browser](https://gitlab.torproject.org/tpo/applications/mullvad-browser)) | A full fork of Firefox ESR, one branch per ESR point release (`mullvad-browser-153.9.0esr-16.0-1`, and one for each of 153.0 to 153.9, read from GitLab's API), built by Tor's reproducible `tor-browser-build`. Shares the `base-browser` patch layer with Tor Browser.                                                                                                                                                                                                                              | ESR as the base, rebuilt for every ESR point release. Version naming that keeps the Firefox version visible.                                                                                                                                                                                                                                                              | A full fork of the Firefox tree (decided against: we keep a patch set). Reproducible builds (worth it later, too heavy now).                     |
| **Tor Browser** ([gitlab.torproject.org/…/tor-browser](https://gitlab.torproject.org/tpo/applications/tor-browser))             | ESR fork, branch per point release (`tor-browser-153.9.0esr-16.0-1`). Each step is a checklist issue template: "061 Rebase - Stable" (get the Firefox tag, cherry-pick, autosquash, self-review with `git range-diff`, lint, tag), "080 Security Backports" (go through Mozilla's advisories for fixes in Rapid Release but not ESR), "110 Firefox Release Review" (Bugzilla triage of each new Firefox version by three reviewers).                                                                  | Written runbooks as checklists for rebase and security releases; `git range-diff` review of every rebase; reading Mozilla's advisories for each release.                                                                                                                                                                                                                  | Backporting Rapid Release fixes into ESR: it needs a security team. We ship what Mozilla ships in ESR.                                           |
| **Zen** ([github.com/zen-browser/desktop](https://github.com/zen-browser/desktop))                                              | Tracks Firefox release (`surfer.json`: `"version": "162.0.2"`). The `surfer` tool keeps patches as files mirroring the Firefox tree (`src/browser/…`, `src/dom/…`), new UI code in `src/zen/`. Workflows `sync-upstream.yml` and `check-candidate-release.yml` automate version bumps. Updates are Firefox's own MAR updater against its own host (`"updateHostname": "updates.zen-browser.app"`, per-platform `.mar` archives).                                                                      | Firefox's built-in updater with our own update host. Automated detection of a new upstream version that opens a PR. Product identity in one config file.                                                                                                                                                                                                                  | Heavy UI changes (Zen's product is the UI; ours is the engine). Rapid release.                                                                   |
| **Camoucat**, formerly Camoufox ([github.com/daijro/camoucat](https://github.com/daijro/camoucat))                              | Firefox beta/release (`browser/upstream.sh`: `version=159.0`, `release=beta.35`). 93 entries in `browser/patches/`, plus `patch-dependencies.md`, `browser/additions/` for new files, `browser/tests/`. `AGENTS.md` holds the agent rules (`CLAUDE.md` is only `@AGENTS.md`); decisions with their evidence live in `ci/tribal-rules.yml`, several checked by a test. Its `timezone-spoofing.patch` formats `lastModified` and XSLT dates with ICU.                                                   | `patches/` + `additions/` split; one agent-instructions file that other tools import; decisions recorded with evidence and checked by tests where possible; "every bug gets a regression test that failed first"; "no flakes, never retry to get green"; "fallbacks are a last resort: a silent wrong answer is a fingerprint". The ICU approach for document dates (E2). | Set-at-launch spoofing: its time zone is set once per container. A beta base.                                                                    |

The pattern across the long-lived projects (Tor since 2008, Mullvad, LibreWolf) is the same:
stay close to Mozilla, keep each change small and labelled, rebuild on every Mozilla security
release, and write the rebase down as a procedure. The projects that patch most (Camoucat) are
the ones whose instructions spend most words on tests.

### Anthropic's guidance on agent-maintained code

Read on 2026-12-27:

- [Effective harnesses for long-running agents](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)
  (2025-11-26): a feature list in JSON that agents may only change by flipping a `passes`
  field ("the model is less likely to inappropriately change or overwrite JSON files compared to
  Markdown files"); one feature at a time; commit with descriptive messages and keep a progress
  file so the next session can orient; test end to end as a user would.
- [Building a C compiler with a team of parallel Claudes](https://www.anthropic.com/engineering/building-c-compiler)
  (2026-02-05): "the task verifier is nearly perfect, otherwise Claude will solve the wrong
  problem"; CI that stops new commits breaking old behaviour; a test harness that prints a few
  lines and logs the rest to a file, with `ERROR` and the reason on one line so grep finds it;
  a fast deterministic sample of the suite; a known-good oracle to compare against.
- [Harness design for long-running application development](https://www.anthropic.com/engineering/harness-design-long-running-apps)
  (2026-03-24): separate the agent doing the work from the agent judging it; agents grade their
  own work too kindly.
- [Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
  (2025-09-29): keep the always-loaded instructions short and load detail when needed.

How these become rules for this repo is section 12. The oracle for us is stock Firefox ESR of
the same version: every leak test compares GeoSpoof Browser with it.

---

## 4. Architecture

Four layers, each with one owner:

| Layer               | Where                                                                                                    | Language                                        | License                                                                | Owns                                                                                                              |
| ------------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| **Engine patches**  | `patches/engine/*.patch`, applied to Mozilla's files                                                     | C++, WebIDL, XPIDL                              | MPL-2.0, published at ship                                             | Making the per-tab overrides complete and ordered. Knows nothing about GeoSpoof's settings.                       |
| **Engine module**   | `additions/browser/components/geospoof/` (new files in the Firefox tree)                                 | JavaScript (`.sys.mjs`), parent process         | Proprietary                                                            | Holding the policy, picking the identity for each document, setting overrides, persisting the policy for startup. |
| **Built-in add-on** | The extension at a pinned commit, plus `extension/patches/` and `extension/additions/` from the new repo | TypeScript, built with the extension's own Vite | Apache-2.0 (the extension's license; our patches carry change notices) | The UI, the settings, VPN sync, WebRTC protection, building the policy.                                           |
| **Product**         | `config/`, `mozconfigs/`, `patches/product/`, `branding/`, `scripts/`                                    | shell, TOML, mozconfig                          | Proprietary (branding is GeoSpoof trademark)                           | Branding, build, prefs, updater settings.                                                                         |

### 4.1 How the extension drives the engine (decided)

**The extension builds a policy and hands it to the engine module through a privileged
experiment API in the built-in add-on. The engine module resolves each document's identity
synchronously in the parent process, using the extension's own resolver compiled from the same
commit, and sets Firefox's overrides.** The extension never touches pages.

Alternatives considered:

1. _The extension pushes a resolved identity per navigation, as Chromium debugger mode does._
   Rejected: the identity has to be on the `BrowsingContext` before the new document exists
   (`timing.md`), and a round trip from the parent to the extension's background page and back
   is asynchronous, so it races. The debugger mode's own docs say its calls "narrow the
   cold-start race but don't close it" (`src/background/debugger-spoof.ts`).
2. _The engine module reads the extension's storage and reimplements per-site matching._
   Rejected: two implementations of `resolveSiteSettings` drift, and Camoucat's rule holds
   here: "a fingerprint built from two drifting copies is detectable".
3. _Chosen: the policy carries the inputs, the resolver is the extension's code._ The browser
   build bundles `resolveSiteSettings` and its pure dependencies from the pinned extension
   commit into `GeoSpoofResolver.sys.mjs` (section 4.5). The extension and the engine run the
   same source, compiled from the same commit, in the same build, so they cannot disagree about
   which identity a URL gets. `resolveSiteSettings` is documented as "Pure: no `browser.*`, no
   storage, no clock" (`src/shared/utils/site-locations.ts`).

Why a built-in add-on with an experiment API (read in ESR 153.9.0's `omni.ja`): ESR ships
built-in add-ons listed in `chrome/browser/content/browser/built_in_addons.json`
(`formautofill`, `ipp-activator`, `newtab`, `pictureinpicture`, `search-detection`,
`webcompat`). An add-on in that location is privileged (`XPIProvider.sys.mjs`: `isPrivileged`
uses `builtIn: this.location.isBuiltin`), and `Extension.sys.mjs` `canUseAPIExperiment()` allows
`experiment_apis` for privileged extensions. `ipp-activator` uses exactly this: an
`experiment_apis` entry with a parent script and `"events": ["startup"]`. No check on
`manifest_version` was found next to that gate, so an MV3 built-in add-on should be able to use
an experiment API (inferred; first thing step 4b checks). Fallback if it can't: register
`geospoofEngine` as a browser WebExtension API in `browser/components/extensions/ext-browser.json`
behind the `mozillaAddons` permission, which `Extension.sys.mjs` grants only to privileged
add-ons. That is a small MPL patch.

The flow when the user changes something:

1. The popup saves settings, as today (`src/background/settings.ts`).
2. The bridge (`engine-bridge.ts`, new) sees the change in `storage.onChanged`, on the
   extension's precision rollover alarm (`PRECISION_ROLLOVER_ALARM`), and when site-group data
   loads. It builds the policy (section 4.3) and calls `browser.geospoofEngine.setPolicy()`.
   One call in flight at a time; a change during a call queues one more, carrying the newest
   policy.
3. The experiment API's parent script passes it to the engine module, which validates it,
   swaps it in whole, persists it, and re-applies it to every open tab (section 4.2).
4. Firefox's existing `DidSet` hooks update the open page, its frames and its workers (measured
   on 163, one run). The promise resolves after re-apply.

### 4.2 The engine module

Files (new, in the Firefox tree):

- `browser/components/geospoof/GeoSpoofEngine.sys.mjs`: the module.
- `browser/components/geospoof/GeoSpoofResolver.sys.mjs`: generated at build time (section 4.5),
  not committed.
- `browser/components/geospoof/actors/GeoSpoofGeoChild.sys.mjs` and `GeoSpoofGeoParent.sys.mjs`:
  the interim location path, deleted when E4 lands.
- `browser/components/geospoof/components.conf`: registers the module at `profile-after-change`
  (category entry) and, once E3 lands, as the service `@geospoof.com/emulation-policy;1`
  implementing `nsIEmulationPolicy`.
- `browser/components/geospoof/moz.build`, `jar.mn` (if needed), and `test/` with xpcshell and
  browser-chrome tests.
- One line in `browser/components/moz.build` (`DIRS += ["geospoof"]`): part of patch
  `product/0003-geospoof-components.patch`.

What it does:

- **Startup.** Loaded at `profile-after-change`, before any window. Reads
  `<profile>/geospoof/engine-policy.json` synchronously (an `nsIFileInputStream` read of a file
  capped at 4 MB), so the first page after a restart gets the identity before the add-on has
  started. The spike's first-restart failure (its report: the add-on "never started" on the
  first restart after a sideload) cannot happen here, because nothing waits for the add-on.
  Grants the built-in add-on private-browsing access through `ExtensionPermissions` so its popup
  works in private windows; the overrides apply in private windows regardless, because the
  module applies them, not the add-on.
- **Identity for a URL.** `resolve(url)` calls the bundled `resolveSiteSettings(policy.settings,
url, isRestrictedUrl, siteGroupLookup)`. Out of scope, restricted, or GeoSpoof off: `null`
  (no overrides, stock Firefox behaviour). Otherwise the site location's id picks
  `policy.identities.sites[id]`, else `policy.identities.main`.
- **Navigation, before E3 lands** (the measured `start + defer + history` timing, ported from
  the prototype's timing add-on): at `http-on-modify-request` for a top-level document
  load, install an `nsITraceableChannel` listener; at OnStartRequest resolve the final URL; if
  Firefox attached a replacement `BrowsingContext` (`browsing-context-attached`), set the
  identity on that one, otherwise set it on the current one from a runnable dispatched right
  after OnStartRequest; on `nsISHistoryListener.OnHistoryGotoIndex`, set the destination
  entry's identity before the restore. This is a race Firefox happened to lose to us 101 of 101
  times per build in the no-replacement case (measured), not an ordering guarantee. E3 replaces
  it.
- **Navigation, after E3.** C++ calls `nsIEmulationPolicy.identityKeyFor(uri)` and
  `applyToContext(browsingContext, uri)` at fixed points (section 4.4). The JS hooks above are
  deleted in the same PR.
- **The navigation request's own `Accept-Language`.** At `http-on-modify-request` for a
  top-level document load, set `Accept-Language` from the identity of the request's URL, on
  every redirect hop. Without this the new site's server would receive the previous site's
  language, because the tab's override still holds the old identity when the request leaves
  (inferred from the order of events; not measured, test `nav-accept-language` in section 8).
- **Popups.** When a new top-level content `BrowsingContext` with an opener is attached, copy the
  opener's top identity onto it at once, so the opener can't read the real zone through the
  popup's initial `about:blank` (inferred risk; test `popup-about-blank`).
- **Re-apply** (on `setPolicy`): for every non-discarded top-level content `BrowsingContext`,
  resolve its current top URL and set its fields. Tabs whose identity didn't change are left
  alone, so their pages see no change.
- **Setting an identity** on a `BrowsingContext`: `timezoneOverride`, `languageOverride` (first
  tag; the full list after E6), and the location (E4 fields, or the interim actor). `null` clears
  all of them.
- **Location, interim until E4.** A built-in `JSWindowActor` pair registered by the module, with
  the child in every content process. At the navigation hook the parent writes the identity's
  location into `Services.ppmm.sharedData` under the top `BrowsingContext`'s id and flushes; the
  child, on `DOMWindowCreated`, reads it and calls `browsingContext.setGeolocationServiceOverride()`.
  That the flush arrives before the new document is created is inferred and tested
  (`geo-first-call-cross-site`). With "Preserve location prompts" on (the default, X5) the
  permission prompt is Firefox's own: a site gets the spoofed position after the user allows it,
  and never a real one while the identity is set. Off, the published position carries
  `withoutPrompt`, the child passes it as `setGeolocationServiceOverride`'s second argument, and
  E14 answers the tab's requests in `Geolocation` with no prompt (`permissions.query` says
  `granted`) only while that override is set and only when the user has stored no decision for the
  site or the tab; nothing is written to the permission store (`docs/decisions.md`, 2026-12-28). The research expects built-in actors to run in web content processes, unlike the
  spike's add-on actor, which never did (the prototype's design research, §5; not yet tested, covered
  by the same test).
- **Status.** `getState()` returns `{ policyRevision, appliedAt, openTabs, lastError,
capabilities }`. `capabilities` is reserved for a list of the engine patches the build has (for
  example `["documentDates", "historyRestore"]`), so the popup could say what the build covers; in
  this build it is always `[]` and nothing reads it (2026-12-27).

### 4.3 The policy and its validation

The extension is ours and built in, but the policy still crosses a boundary into the parent
process, so the module validates it. The API exists only in the built-in add-on, and the module
also refuses a call whose extension id isn't `browser@geospoof.com`. That id check only filters
GeoSpoof's own parent script: it is not the trust boundary (4.6 says what is).

```
{
  version: 1,
  revision: <settings revision from src/shared/settings-revision.ts, for diagnostics>,
  settings: {            // exactly what resolveSiteSettings reads
    enabled, scopeMode, allowlist, denylist, siteLocations, proFeaturesBlocked
  },
  siteGroups: { "<token>": { domains: [..], full: [..] } },   // only tokens the settings use
  identities: {
    main: Identity | null,
    sites: { "<siteLocation id>": Identity }
  }
}
Identity = {
  timezone: "Asia/Tokyo",
  languages: ["ja-JP", "ja"] | null,       // null: leave the language alone
  latitude, longitude, accuracy,           // the point the page sees this period
  geolocationPrompt: "none" | "firefox"    // from preserveGeolocationPrompt
}
```

The bridge computes each identity with the extension's own resolvers: the point with
`resolveCurrentPageLocation` (precision offset for the current cadence period), the language
with `resolvePageLocale` and `buildLanguageList(tag, "gecko")`, the accuracy with
`computeEffectiveAccuracySetting`. A site location's identity takes the entry's location and
time zone and every other field from the main settings, as `resolveSiteSettings` does.

| Field                    | Rule                                                                                                                           | On failure |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| `version`                | required, integer, `=== 1`                                                                                                     | reject     |
| `revision`               | required, integer ≥ 0                                                                                                          | reject     |
| `settings`               | required; run through the bundled `validateSiteLocations` and the filter validators; at most `MAX_SITE_LOCATIONS` (50) entries | reject     |
| `siteGroups`             | object of token → arrays of strings; at most 200,000 hosts in total                                                            | reject     |
| whole policy             | at most 4 MB serialized                                                                                                        | reject     |
| `identities.main`        | `null` or an `Identity`                                                                                                        | reject     |
| `identities.sites`       | keys must be ids present in `settings.siteLocations`; values `Identity`                                                        | reject     |
| `timezone`               | IANA name that `new Intl.DateTimeFormat("en", { timeZone })` accepts                                                           | reject     |
| `languages`              | `null` or 1–10 tags, each accepted by `Intl.getCanonicalLocales`                                                               | reject     |
| `latitude` / `longitude` | finite, −90…90 / −180…180                                                                                                      | reject     |
| `accuracy`               | finite, > 0, ≤ 100,000 m                                                                                                       | reject     |
| `geolocationPrompt`      | `"none"` or `"firefox"`                                                                                                        | reject     |
| unknown keys             | ignored, for a newer extension writing to an older browser                                                                     | —          |

"Reject" means the promise rejects with a message naming the field, the previous policy stays
in force untouched, and the module logs one error to the Browser Console. A policy is applied
whole or not at all.

### 4.4 Engine patches

Each is one concern, with its own test inside the patch, small enough to read in one sitting.
Line counts are estimates (inferred) from reading the code; step 4 records the real ones.
Function names are from Firefox `main` (`research-engine-design.md`) and `timing.md` (ESR); the
implementer confirms each against the ESR 153.9.0 tree.

| Id  | Patch                                                | What it changes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Why (evidence)                                                                                                                                                                                                                                          | Est. lines (code / test) | Priority |
| --- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | -------- |
| E1  | `engine/0001-keep-overrides-on-restore.patch`        | In `CanonicalBrowsingContext::ReplacedBy`, don't copy `LanguageOverride`/`TimezoneOverride` (and E4's location fields) onto a context restored from the back/forward cache (`aNewContext->EverAttached()`); after E3, call `nsIEmulationPolicy.applyToContext` for it instead                                                                                                                                                                                                                        | Measured: restored page read the leaving page's zone 10/10 per build; the workaround leaks the destination zone to the leaving page's `pagehide` 20/20. ESR lines 322–328 (`timing/source/esr153.9.0_CanonicalBrowsingContext.cpp`)                     | 10 / 80                  | P1       |
| E2  | `engine/0002-document-dates-in-override-zone.patch`  | Keep `document.lastModified` as a `PRTime` and format it at read time in the document's effective zone (`Top()->GetTimezoneOverride()`, else the system zone) with `mozilla::intl::TimeZone`; same for XSLT `date:date-time()` (`txEXSLTFunctions.cpp`)                                                                                                                                                                                                                                              | Measured: both report the real zone; TorZillaPrint counted 24 time-zone lies from them (`report.md`). Camoucat's ICU approach (read)                                                                                                                    | 150 / 120                | P1       |
| E3  | `engine/0003-emulation-policy-navigation-hook.patch` | New `nsIEmulationPolicy.idl` (`identityKeyFor(uri)`, `applyToContext(bc, uri)`, `workerOverridesFor(principal)`). In `DocumentLoadListener`'s process-switch decision for top-level content loads: if the policy's key for the final URI differs from the current context's, replace the `BrowsingContext` (as Firefox already does for back/forward-cache-eligible loads and COOP), then call `applyToContext` on the target before the content process is told to create the document              | Measured: the no-replacement path is a race (101/101 won, no guarantee) and lets the old page's `unload` see the new zone 0–1 of 80. Forcing replacement on an identity change means the old document keeps its own context while it unloads (inferred) | 120 / 150                | P1       |
| E4  | `engine/0004-geolocation-override-fields.patch`      | Synced top-level `BrowsingContext` fields for an override position (latitude, longitude, accuracy, active, prompt mode), set only by the parent. `Geolocation` reads `Top()`'s fields: when active, it never starts the real provider, stamps each position at delivery, re-delivers to `watchPosition` callers when the fields change (`DidSet`), and with prompt mode `none` answers without a prompt and reports `granted` to `navigator.permissions.query`, without writing the permission store (the prompt mode was built as E14, 2026-12-28) | Per-site location needs the value per document, with the same ordering as the time zone. Measured: the override timestamp was 394–1,525 ms old at delivery (`report.md`, research)                                                                      | 250 / 200                | P1       |
| E5  | `engine/0005-service-worker-overrides.patch`         | Fill `timezoneOverride` and `languageOverride` in `RemoteWorkerData` from `nsIEmulationPolicy.workerOverridesFor(principal)` when a service worker starts (`ServiceWorkerPrivate.cpp`). Identity keyed by the worker's origin, or its partition's top-level site for a third-party worker                                                                                                                                                                                                            | Measured: service workers report the real zone and locale. Upstream bugs 2039330 and 2040904 are open                                                                                                                                                   | 120 / 120                | P2       |
| E5b | `engine/0006-service-worker-override-updates.patch`  | Update messages for running service workers, like `PSharedWorker`'s `UpdateTimezoneOverride`                                                                                                                                                                                                                                                                                                                                                                                                         | Until then a running service worker keeps its zone until it next starts                                                                                                                                                                                 | 150 / 100                | P2       |
| E6  | `engine/0007-language-list-override.patch`           | New synced field `AcceptLanguagesOverride` (comma-separated tags) feeding `navigator.languages`, the `Accept-Language` q-list (`nsHttpHandler`) and SVG `systemLanguage` (`SVGTests.cpp`); `languageOverride` stays the realm locale                                                                                                                                                                                                                                                                 | Measured: `navigator.languages` and `Accept-Language` collapse to one tag                                                                                                                                                                               | 120 / 100                | P2       |
| E7  | `engine/0008-worker-accept-language.patch`           | `Accept-Language` for shared- and service-worker requests from their override                                                                                                                                                                                                                                                                                                                                                                                                                        | Measured: shared-worker requests send the real list. Upstream bug 2103073 is assigned: take Mozilla's fix if it lands in ESR first                                                                                                                      | 60 / 60                  | P2       |
| E8  | `engine/0009-per-document-strings.patch`             | Browser-generated strings (`validationMessage` and the others in `docs/BACKGROUND.md`) in the identity's language                                                                                                                                                                                                                                                                                                                                                                                    | Measured: stay English. Needs language string files shipped; weak signal per the extension's own docs                                                                                                                                                   | larger, not estimated    | P3       |

Budget: engine patches stay under 1,500 changed lines of code in total (raised to 1,700, then 1,800,
on 2026-12-30, to 1,950, then 2,050, on 2026-12-31, and to 2,100 on 2027-01-02, `docs/decisions.md`), excluding tests, and no single patch over 400. Going over either
needs a written decision in `docs/decisions.md`.

What was built (step 4, 2026-12-27; measured line counts are changed lines in `patches/engine/`,
tests excluded, comments included). Where the build differs from the table above, the reason is
in `docs/decisions.md`:

| Id | Patch as built | Code / test lines | Differs from the plan |
| --- | --- | --- | --- |
| E1 | `engine/0001-keep-overrides-on-restore` | 7 / 76 | no |
| E2 | `engine/0002-document-dates-in-override-zone` | 121 / 85 | `lastModified` stored as a UTC string and formatted at read time, not a new `PRTime` member (no `Document.h` change) |
| E3 | `engine/0003-emulation-policy-navigation-hook` | 108 / 116 | a context with an opener or popups is kept and given the overrides in place |
| E4 | `engine/0004-geolocation-override-delivery` | 55 / 118 | no new `BrowsingContext` fields; prompt-free mode is E14 |
| E5 | `engine/0005-service-worker-overrides` | 26 / 109 | no |
| E5b | in the engine module | – | a running service worker is restarted instead of updated |
| E6 | `engine/0006-language-list-override` | 116 / 118 | the list lives in `languageOverride`, no new field; since 2026-12-28 it may be `locale\|list` (an `Intl` locale that isn't the list's first tag; it was 74 / 66) |
| E7 | `engine/0007-worker-accept-language` | 352 / 596 | every worker request with no `BrowsingContext`, not only `fetch()`: also `XMLHttpRequest`, `importScripts`, `EventSource`, `WebSocket`, redirect hops, the CORS preflights of `fetch()` and `XMLHttpRequest`, and the scripts of shared, nested and service workers (2026-12-28; it was 55 / 56, `fetch()` only, then 256 / 355 before the preflights); the redirect hops of a service worker's imported scripts during an update check (2026-12-30; it was 314 / 478) |
| E8 | `engine/0008-browser-strings-language` | 192 / 131 | new shape (2026-12-28): a third `languageOverride` part names the strings locale (`locale\|list\|strings`); the `.properties` strings pages read (`HtmlForm`, `dom`, `MediaDocument`, `xmlparser`) come from Mozilla's copy packaged by B9 (`nsContentUtils::GetPageStringsBundle`); the Fluent ones are E13 |
| E9 | `engine/0009-default-accept-languages` | 13 / 39 | new (2026-12-28): `mozILocaleService.defaultAcceptLanguagesFor(locale)`, Firefox's default language list for any locale |
| E10 | `engine/0010-unlabelled-text-font-language` | 50 / 86 | new (2026-12-28): text not labelled with a CJK language takes its CJK fallback from the first CJK language of the override list (`FontVisibilityProvider::GetLanguageOverrideCJKLang`, `nsPresContext`, `gfxFontGroup::WhichPrefFontSupportsChar`); Latin text's default font unchanged (gap rank 9) |
| E11 | `engine/0011-xslt-sort-language` | 28 / 75 | new (2026-12-28): `xsl:sort` without `lang` collates in the override's locale (`txNodeSorter.cpp`; gap rank 10) |
| E12 | `engine/0012-ua-widget-locale` | 11 / 74 | new (2026-12-28): `getWebExposedLocales()` is the override's locale, so the date and time widgets lay out for it (gap rank 1) |
| E13 | `engine/0013-fluent-page-strings` | 262 / 161 | new (2026-12-28): the XSLT error text and the XML pretty-print header (Fluent) come from a private `L10nRegistry` over B9's copy of the strings locale (`L10nRegistry::GetPageStrings`), never the global one; the header's `lang` is that locale (gap rank 1) |
| E14 | `engine/0014-geolocation-without-prompt` | 99 / 359 | new (2026-12-28): E4's prompt mode as its own patch. The flag is `setGeolocationServiceOverride`'s second argument, kept on the tab's override service in each process, not a synced field; `Geolocation::AnswersWithoutPrompt` decides for the request and for `permissions.query`; requests answered that way end when the override is cleared (PR #6 review) |
| E15 | `engine/0015-webtransport-accept-language` | 52 / 118 | new (2026-12-30): a WebTransport session's request sends the page's or worker's `Accept-Language`; the content side passes it as a `CreateWebTransportParent` argument and `WebTransportSessionProxy` sets it before `AsyncOpen` (gap rank 12) |
| E16 | `engine/0016-default-speech-voice` | 193 / 116 | new (2026-12-30): the voice `speechSynthesis.getVoices()` marks default in a tab with a language override is the one macOS makes default for the override's locale; the macOS speech service records them (`MarkLanguageDefaults`, from the `com.apple.voice.compact` voices), the registry sends them to content with the voices (`nsISynthVoiceRegistry.setLanguageDefaultVoice`, `PSpeechSynthesis`), and `SpeechSynthesisVoice::Default` reads the one for the tab's locale; no AVFoundation, whose answers differ from macOS's default for 66 of 398 tags (gap rank 5) |
| E17 | `engine/0017-geolocation-answer-delay` | 239 / 444 | new (2026-12-30): a request the tab's geolocation override answers waits a delay drawn between two neighbouring times of `setGeolocationServiceOverride`'s third argument, Core Location's 39 measured answer times from the engine module (`GeolocationTiming.sys.mjs`), with the page's `timeout` running and `maximumAge` honoured; every request waits, not only a cold one, because Core Location's warm calls were as slow as its cold ones (gap rank 6); requests made while one waits are answered with it, as one device update answers them (2026-12-31, `geo-answer-together`); an answer time is delivered once to the tab's shown documents, so a background tab waits for a later one, as with Core Location (2026-12-31, `geo-hidden-tab`, `geo-hidden-tab-shown`); a `maximumAge` hit keeps the answer's timestamp, as Firefox's cache does; an answer brings Core Location's one or two next fixes at its measured times, each a measured step from the last, and a request made before they come moves the position it is answered with instead (2026-12-31, `geo-watch-repeat`) |
| E18 | `engine/0018-crash-reporter-environment` | 90 / 118 | new (2026-12-31, gap rank 8): a macOS build without the crash reporter sets in the parent the environment variables Mozilla's crash reporter sets there, with its values (`nsAppRunner.cpp`), and gives each child `GEOSPOOF_CRASH_REPORTER_ARGS`, as long as the crash reporter's four child arguments (`GeckoChildProcessHost.cpp`), so a content process's script stack starts where stock's does (`recursion-depth`) |
| E19 | `engine/0019-pdf-sandbox-overrides` | 12 / 104 | new (2027-01-02): a PDF's own scripts (pdf.js's scripting sandbox, `PdfSandbox.sys.mjs`, Apache-2.0 with a change notice) take the tab's time zone and the override's locale when the sandbox is created; its null principal kept them out (leak-matrix `restricted-pdf-script`) |
| E20 | `engine/0020-reader-view-accept-language` | 54 / 70 | new (2027-01-02): reader view's article download (`ReaderMode._downloadDocument`, an `XMLHttpRequest` with no tab) sends the Accept-Language a channel loaded for the reader document gets, when the tab has a language override (leak-matrix `restricted-reader-view`) |

Total 2,080 lines of code (E8 and E12 added 203 on 2026-12-28, E13 262, E14 99, E15 52, E7's update-check redirect sink 38, E16 193 and E17 95 on 2026-12-30, E17's shared answer time 13, its one delivery per answer time 6 and Core Location's next fixes 126 on 2026-12-31, less 1 for the `maximumAge` timestamp, and E18 90 the same day; E19 12 and E20 54 on 2027-01-02), over the 1,500 budget and under the 2,100 it was raised to on 2027-01-02 (`docs/decisions.md`, "The engine patch budget is 1,700 lines", "The engine patch budget is 1,800 lines", "The engine patch budget is 1,950 lines", "The engine patch budget is 2,050 lines" and "The engine patch budget is 2,100 lines"); the largest patch (E7) is 352, under the 400 limit. Counted 2026-12-28 from the exported `patches/engine/` of the from-scratch build: `+`/`-` lines of each patch, files under a `test/` or `tests/` directory counted as tests (E13 was first recorded as 274 / 165; the exported patch counts 262 / 161).

Product patches (`patches/product/`), each small:

| Id  | Patch                                         | What                                                                                                                                                                                        |
| --- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | `product/0001-user-agent-firefox-token.patch` | `MOZ_APP_UA_NAME` default `Firefox` in `toolkit/moz.configure`, as LibreWolf does, so the user agent matches stock Firefox ESR on the same OS. A different UA token would be a fingerprint. |
| B2  | `product/0002-builtin-geospoof-addon.patch`   | `DIRS += ["geospoof"]` in `browser/extensions/moz.build`, so the built add-on is packaged and listed in `built_in_addons.json`.                                                             |
| B3  | `product/0003-geospoof-components.patch`      | `DIRS += ["geospoof"]` in `browser/components/moz.build`.                                                                                                                                   |
| B4  | `product/0004-updater-keys.patch`             | Our MAR certificates in place of `toolkit/mozapps/update/updater/release_primary.der` and `release_secondary.der`. Release automation step only; local builds use `--disable-updater`.      |
| B6  | `product/0006-about-geospoof.patch`           | The About dialog, about:license and about:rights describe GeoSpoof Browser: GeoSpoof LLC's terms, privacy policy and source URL, the not-associated-with-Mozilla notice, no mozilla.org links (2026-12-28). |
| B7  | `product/0007-search-without-partner-codes.patch` | Search engines built from Mozilla's search config, bundled or from Remote Settings, report an empty `partnerCode` and leave out every `{partnerCode}` parameter (`ConfigSearchEngine.sys.mjs`); literal attribution parameters stay (`docs/mozilla-services.md`, 2026-12-28). |
| B8  | `product/0008-hide-mozilla-promos.patch`      | Hides Settings > Home's "Support { -brand-product-name }" sponsored-content group, which no pref hides (`docs/mozilla-services.md`, 2026-12-28). |
| B9  | `product/0009-package-page-strings.patch`     | Packages Mozilla's localizations of the strings pages can read at `resource://gre/res/page-l10n/<locale>/` (7 lines): `dom/locales/moz.build` includes the `page-l10n.mozbuild` that `scripts/prepare-tree.sh` generates from Mozilla's signed macOS langpacks, and the package manifest ships the directory (2026-12-28). |
| B10 | `product/0010-update-url.patch`               | application.ini's `[AppUpdate]` URL comes from a `MOZ_APPUPDATE_URL` configure option set from `config/product.toml`, not Mozilla's balrog server (2026-12-29). |
| B11 | `product/0011-report-broken-site-hidden.patch` | Report Broken Site's menu items (main menu, Help menu, protections panel) are hidden while `ui.new-webcompat-reporter.enabled` is false, our default; upstream, false only swaps Mozilla's form for a webcompat.com tab (2026-12-29). |
| B12 | `product/0012-newtab-wallpapers-without-firefox-category.patch` | The new tab's wallpaper picker leaves out Mozilla's "firefox" category (Firefox's artwork, titled with the product name), in `WallpaperFeed.sys.mjs` (2026-12-31). |
| B13 | `product/0013-data-collection-description.patch` | Settings > Privacy's data collection description says the build sends no telemetry, usage pings or crash reports, in place of Mozilla's "We strive to… collect only the minimal data" (en-US, 2026-12-31). |
| B14 | `product/0014-app-vendor.patch`               | The app's vendor is GeoSpoof: `MOZ_APP_VENDOR` implied as `GeoSpoof` in `browser/moz.configure`, so `application.ini`'s `Vendor`, `--version` and the macOS update folder (`~/Library/Caches/GeoSpoof/updates`) no longer say Mozilla; `--version` prints the vendor only when it differs from the name, in `nsAppRunner.cpp` (2026-12-31). |
| B15 | `product/0015-sync-strings.patch`             | With Mozilla-account Sync on (2026-12-31), eight en-US account strings say what they mean: "Sign in to sync" and "Reconnect to your account…" (a Mozilla account), "Firefox" where they meant Mozilla's phone browser, "Your tabs on all your devices", "on all your devices" for "everywhere you use GeoSpoof". |
| B16 | `product/0016-display-safe-area-compatibility.patch` | Info.plist sets `NSPrefersDisplaySafeAreaCompatibilityMode`, the camera-housing mode macOS gives Firefox ESR's bundle id, and a child gets `_NS_SAFE_APERTURE_COMPATIBILITY_MODES=2` when the parent has `APPLE_DISPLAY_SAFE_AREA_COMPATIBILITY_MODE` without it, as Firefox's children do (`GeckoChildProcessHost.cpp`, 2026-12-31, gap rank 8). Dropped at the rebase onto an ESR that sets the key (Firefox 155 sets it to NO). |

Default prefs go in a new file, `additions/browser/app/profile/geospoof-prefs.js`, installed to
the app's `defaults/pref/` (Firefox reads every `.js` file there as default prefs): no
telemetry upload, no studies (Normandy, Nimbus), no sponsored new-tab content, our update URL
(release builds only), and nothing that changes web-visible behaviour from stock Firefox ESR.
Add-on signature checks stay on, unlike LibreWolf, so users can install signed add-ons from AMO
and nothing unsigned.

### 4.5 Build-time changes to the extension

The extension's repo doesn't change in this run. The browser build takes a copy and changes it:

1. `git -C <geospoof> archive <commit>` into the work dir, where `<commit>` is pinned in
   `config/upstream.toml` (`extension.commit = "2e5efc34085857dd8f1d25b761be6872c35e4c75"` to
   start).
2. Copy `extension/additions/` over it (new files only; the script fails if one already exists).
3. `git apply --3way` each patch in `extension/patches/series`, in order; any conflict fails the
   build and names the patch.
4. `npm ci`, then `BROWSER=geospoof-browser npx vite build --mode production`, then `tsc
--noEmit` and the extension's own `vitest run`, so a change in the extension that breaks our
   additions fails here, loudly, and not in a user's browser.
5. esbuild `extension/additions/src/engine/resolver-entry.ts` (re-exports
   `resolveSiteSettings`, `isRestrictedUrl`, the site-group lookup builder and the validators)
   to `GeoSpoofResolver.sys.mjs` in the Firefox tree.
6. Check the built `dist/manifest.json`: no `content_scripts`, no `world: "MAIN"` anywhere, no
   `update_url`, id `browser@geospoof.com`, `experiment_apis.geospoofEngine` present, and the
   `LICENSE` and `NOTICE` files present. Any miss fails the build.
7. Copy `dist/` into `browser/extensions/geospoof/` in the Firefox tree, with its `moz.build`.

Patches (to existing extension files; kept to these, each with a header saying why):

| Id  | Files                                                                             | Change                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| X1  | `src/build/manifest.ts`, `vite.config.ts`, the global `declare` for build defines | New target `geospoof-browser`: defines `__FIREFOX__` and a new `__GEOSPOOF_BROWSER__` true (false for every other target). Its manifest is the Firefox manifest with no `content_scripts` and no `injected.js` resource, without `webRequestBlocking` and `webRequestFilterResponse*`, without `update_url`, with id `browser@geospoof.com`, `experiment_apis.geospoofEngine`, and `action.default_area: "navbar"` so the button is pinned. |
| X2  | `src/background/index.ts`                                                         | Under `__GEOSPOOF_BROWSER__`: don't install the worker request filter, the Accept-Language rewriter, the early-seed registrations (`updateBootstrapRegistration`) or the tab injection checks; call `installEngineBridge()`.                                                                                                                                                                                                                |
| X3  | popup files that show the reload hint and the early-protection toggle             | Hidden under `__GEOSPOOF_BROWSER__`: changes apply at once and there is nothing to inject early.                                                                                                                                                                                                                                                                                                                                            |
| X4  | `src/popup/index.ts` | Under `__GEOSPOOF_BROWSER__`: remove the promotion elements (the App Store link, the Proton VPN slot, the donation row, the store-review link and dialog) before any handler looks them up. `docs/decisions.md`, 2026-12-28, "No promotion in the built-in popup (X4)". |
| X5  | `src/shared/types/settings.ts` | Under `__GEOSPOOF_BROWSER__`: "Preserve location prompts" is on by default |
| X6  | `src/background/restricted-url.ts`, `src/shared/utils/scope.ts`, `src/popup/settings.ts`, `src/popup/active-tab.ts` | Under `__GEOSPOOF_BROWSER__`: only the browser's own pages are restricted (`about:`, extension pages, `chrome:`, `resource:`, `view-source:`); the hosts extensions can't script, `file:`, `data:` and `blob:` pages are covered; reader view is judged by its page; the popup never shows "Extensions cannot run on this page". `docs/decisions.md`, 2027-01-02, "Every page a website's content runs in follows GeoSpoof (X6)" |
| X7  | `src/popup/ui.ts`, `src/popup/site-locations.ts`, `src/popup/this-site-card.ts` | Under `__GEOSPOOF_BROWSER__`: no "Overridden APIs" list in Details, and no "Reload affected pages" announcement |
| X8  | `src/background/webrtc.ts`, `src/shared/types/settings.ts` | Under `__GEOSPOOF_BROWSER__`: WebRTC Protection is on by default, and the switch sets no `webRTCIPHandlingPolicy` (it clears one an earlier build set); the engine module turns on `media.peerconnection.ice.proxy_only_if_behind_proxy` alone from the policy's `webrtcProtection`. `docs/decisions.md`, 2027-01-02, "WebRTC Protection sends WebRTC through the proxy a page was loaded through, and is on by default (X8)" |

The implementer checks whether the Pro activation responder in `src/content/` is used on Firefox
builds. If it is, X1 keeps `content/content.js` with `matches` limited to the activation pages
(`ACTIVATION_ORIGINS`); otherwise the browser target has no content scripts at all.

New files (`extension/additions/`): `src/background/engine-bridge.ts`,
`src/engine/schema.json`, `src/engine/parent.js` (the experiment API's parent script: validates
the caller and forwards to `GeoSpoofEngine.sys.mjs`), `src/engine/resolver-entry.ts`, and their
tests under `tests/engine/`.

The new files import extension internals (`loadSettings`, the resolvers). That is deliberate:
when those change, `tsc` fails in step 4 instead of the browser silently disagreeing with the
extension. A daily job (release automation step) builds the browser's extension copy against
the tip of the extension's `main`, as GeoSpoof's iOS app does for its submodule, so drift shows up
within a day.

Later, if the maintainer wants: the `geospoof-browser` target could move into the extension repo
itself, which removes X1–X5. That makes the browser visible in the public repo, so it's his call
and not part of this run.

Settings migration from a user's existing GeoSpoof extension in another Firefox profile is out of
scope. If a user installs the store GeoSpoof add-on into GeoSpoof Browser, it would inject page
scripts on top of the engine. The engine module disables an installed copy of the store add-on
id `{a8f7e9c2-4d3b-4a1e-9f8c-7b6d5e4a3c2b}` at startup and the built-in add-on's popup explains
why once.

### 4.6 Invariants and who enforces them

| Invariant                                                                               | Enforced by                                                                      | Why there                                                                                                                                                                             |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A page, its frames and its workers report one identity, the top-level page's            | Firefox's synced `BrowsingContext` fields, set on the top context                | Frames and workers already follow `Top()` (read); doing it anywhere else re-creates the extension's per-frame races                                                                   |
| Turning the add-on off (disabled, uninstalled, missing) restores every real value        | The engine module's AddonManager listener and its check at `browser-delayed-startup-finished`: the policy is cleared, open tabs reset, the saved file deleted, and `setPolicy` refused until the add-on is enabled | The saved policy is loaded before any add-on starts; without this, a disabled add-on would leave tabs spoofed with no UI to change them |
| GeoSpoof is on only where Filters say so, and a site location applies only to its sites | The extension's `resolveSiteSettings`, bundled; nothing else matches URLs        | One implementation, so the popup and the engine can't disagree                                                                                                                        |
| The page leaving never sees the next site's identity                                    | E3 (replace the context on an identity change) and E1 (restores keep their own)  | Only the navigation code knows the target context before the document exists                                                                                                          |
| A GeoSpoof grant never delivers a real position                                         | E14, in `Geolocation`: a request is answered without a prompt only while its tab's override is set with `withoutPrompt` and the user decided nothing for the site or the tab, and it ends when the override does | The permission prompt bypass and the position source must be decided in one place; a stored permission would outlive spoofing being turned off and hand the real position to the site |
| No GeoSpoof code runs in a page                                                         | The manifest check in 4.5 step 6, and the `native-surfaces` leak test            | Page-world code is the detectable part of the extension                                                                                                                               |
| Only the built-in add-on can set the policy                                             | Who can run privileged code: for another add-on, `extensions.experiments.enabled` false (an unsigned add-on isn't privileged, so `xpinstall.signatures.required` alone isn't the gate); release builds make both prefs constants with `MOZ_REQUIRE_SIGNING=1`; and who can write the profile's `geospoof/engine-policy.json` | A second add-on must not be able to move a user's location. The caller-id check isn't the gate: any code privileged enough to call the API can import the module and pass any id (review 2026-12-27; `docs/decisions.md`) |
| Web-visible values not about location, time or language match stock Firefox ESR         | B1, the prefs file review, and the `stock-parity` leak test                      | Anything GeoSpoof-specific is a fingerprint                                                                                                                                           |
| A policy is applied whole or not at all                                                 | The engine module (validate, then swap one object)                               | A half-applied policy shows two identities                                                                                                                                            |

### 4.7 Failures

| Operation                 | Failure                                                            | Recoverable?                        | Caller gets                                                                                         | Logged                                                                                                                                                                                                   |
| ------------------------- | ------------------------------------------------------------------ | ----------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setPolicy`               | validation fails                                                   | yes                                 | rejected promise naming the field; previous policy kept                                             | Browser Console, error, once per call                                                                                                                                                                    |
| `setPolicy`               | caller isn't the built-in add-on                                   | no                                  | rejected promise                                                                                    | error                                                                                                                                                                                                    |
| `setPolicy`               | the built-in add-on is disabled, uninstalled or missing            | yes, when it is enabled again       | rejected promise; the policy was already cleared and the saved file deleted                        | error |
| Persist policy            | write fails (disk full, permissions)                               | yes                                 | promise still resolves; the policy is live in memory                                                | warning; retried on the next `setPolicy`                                                                                                                                                                 |
| Load policy at startup    | file missing                                                       | yes                                 | no identity until the add-on pushes one                                                             | none (first run)                                                                                                                                                                                         |
| Load policy at startup    | unreadable, unparsable or fails validation                         | yes                                 | treated as no identity until the add-on pushes one; the file is renamed `engine-policy.bad.json`    | error. "No spoof for the first pages" is chosen over "an identity we can't trust", matching the extension's rule that early protection "may be absent but must never be wrong" (`bootstrap-register.ts`) |
| Resolve at navigation     | resolver throws (a bug)                                            | yes                                 | the context's fields are left as they are                                                           | error with the URL's host only                                                                                                                                                                           |
| Apply to a context        | context discarded or gone                                          | yes                                 | skipped                                                                                             | debug                                                                                                                                                                                                    |
| Bridge → `setPolicy`      | rejected                                                           | yes                                 | the bridge keeps the error (`getEngineBridgeState()`) and tries again on the next change; no retry loop. The popup doesn't show it yet: it shows the new settings while pages keep the old policy (`docs/decisions.md`, 2026-12-27) | extension logger, error |
| Service worker start (E5) | policy service throws                                              | yes                                 | worker starts with no override, the real values                                                     | error                                                                                                                                                                                                    |
| `fetch-source.sh`         | network error                                                      | fatal                               | exit 1                                                                                              | `ERROR fetch: <url> <reason>`                                                                                                                                                                            |
| `fetch-source.sh`         | GPG signature or SHA-512 mismatch, or `gpg` missing                | fatal                               | exit 1; the partial download is deleted and nothing is extracted                                    | `ERROR verify: …`                                                                                                                                                                                        |
| `prepare-tree.sh`         | a patch doesn't apply                                              | fatal                               | exit 2; the tree is kept for inspection; rejects listed                                             | `ERROR patch <name>: <file list>`                                                                                                                                                                        |
| `build-extension.sh`      | missing commit, patch conflict, `tsc`, tests, Vite, manifest check | fatal                               | exit 1                                                                                              | `ERROR extension <step>: …`                                                                                                                                                                              |
| `build.sh`                | `mach build` fails                                                 | fatal                               | exit 1; full log path printed                                                                       | `ERROR build:` plus the first compiler error line                                                                                                                                                        |
| Leak suite                | a probe errors or times out (30 s per page)                        | the test fails, the suite continues | non-zero exit at the end                                                                            | `ERROR <test> <case>: …` in the summary                                                                                                                                                                  |

Every script prints at most a few lines and writes the rest to `$GSB_WORK/logs/<script>-<time>.log`,
with `ERROR` and the reason on one line (section 3, Anthropic's compiler post).

### 4.8 Edge cases

- **New tab opened straight at a site**: no previous page, so nothing leaks; identity set at the
  hook (measured 0/20 wrong on ESR).
- **Session restore at startup**: the policy is already loaded from the profile file; lazy tabs
  get their identity when they load.
- **Private windows**: same overrides; the add-on gets private access at startup.
- **Containers**: one identity per site across containers, as in the extension.
- **`about:`, `moz-extension:`, `chrome:`, `resource:`, `view-source:`**: `isRestrictedUrl` → no
  identity (a `view-source:` tab's request gets the site's identity from the navigation hook, and
  its page runs no script). Reader view (`about:reader?url=`) is judged by its page, and `file:`,
  `data:` and `blob:` pages and the hosts extensions can't script are covered like any site
  (extension patch X6, 2027-01-02); a `file:` or `data:` page names no site, so Filters'
  allowlist mode leaves it out.
- **Redirects**: resolved on the final URL; `Accept-Language` re-set on every hop.
- **Service-worker-answered navigations**: covered by hooking OnStartRequest (measured: 0/40
  wrong) and by E3.
- **Iframes navigating inside a page**: they follow the top (measured for the top's cross-site
  frame; navigations inside frames not measured).
- **Two tabs on the same origin with different identities**: can't happen through site
  locations, whose patterns have hosts and ports but no paths, so identity is a function of the
  origin. It can through Filters, which accept paths: a shared worker of that origin then keeps
  the identity of the tab that created it. Documented, not fixed.
- **Policy change while a navigation is in flight**: the hook reads whichever policy object is
  current; the re-apply that follows corrects the tab.
- **The user turns GeoSpoof off**: every tab's fields are cleared; open pages see their real
  values on the next read; geolocation follows Firefox's normal permissions from then on. A watch
  or request that was answered without a prompt ends with no callback, and the page's next request
  goes through Firefox's prompt (E14); one the user allowed in Firefox's prompt follows the real
  position, as it does in Firefox. The same holds when the site is excluded or the add-on disabled.
- **Precision cadence rollover**: the bridge pushes new points; pages already open see the new
  point on their next request, which is what the extension does today.
- **Visible change on an open page**: a page that reads its zone twice sees it change, with no
  `timezonechange` event. That is the price of "no reload"; a traveller looks the same, but a
  page can log it.

---

## 5. Technology stack (locked)

| Part                         | Choice                                                                                                                                                                                                                                           |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Base                         | Firefox ESR, from `firefox-<version>esr.source.tar.xz` on `archive.mozilla.org`, verified with Mozilla's release GPG key and `SHA512SUMS`. Start: **153.9.0esr** (released 2026-12-08; 153.10 is due 2027-01-12, read from whattrainisitnow.com) |
| Build                        | Mozilla's `./mach` with its bootstrapped toolchains in `~/.mozbuild`; `sccache` for rebuilds                                                                                                                                                     |
| Engine patches               | C++, WebIDL, XPIDL, as git patches (`git format-patch`)                                                                                                                                                                                          |
| Engine module                | Gecko privileged JavaScript (`.sys.mjs`), XPCOM via `components.conf`                                                                                                                                                                            |
| Built-in add-on              | The extension's own stack: TypeScript, Vite, Node ≥ 24.15 per its `package.json`                                                                                                                                                                 |
| Scripts                      | POSIX `sh`/bash 3.2 compatible (macOS default), plus Python 3 only where `mach` already needs it                                                                                                                                                 |
| Leak suite                   | Node 24, no npm dependencies, WebDriver BiDi over Node's built-in `WebSocket` (as the spike's timing test did)                                                                                                                             |
| Unit tests                   | Vitest for the bridge and resolver entry (in the extension copy); xpcshell and browser-chrome tests through `./mach test` for the engine module and patches                                                                                      |
| Updates (release step)       | Firefox's own updater with MAR files signed by our key, a static update feed on `cdn.geospoof.com`                                                                                                                                               |
| macOS signing (release step) | Developer ID (GeoSpoof LLC) with Mozilla's hardened-runtime entitlements, `./mach macos-sign`, `notarytool`                                                                                                                                      |

## 6. Repository layout

```
geospoof-browser/
  README.md                 what it is; build and test commands that run as written
  AGENTS.md                 the agent rules, for every tool; CLAUDE.md is "@AGENTS.md"
  CLAUDE.md
  SECURITY_AND_MAINTENANCE.md   controls, as in the other private repos
  LICENSE                   MPL-2.0; NOTICE lists the Apache-2.0 and reserved-artwork exceptions
  NOTICE
  (.kiro/steering/          agents' local steering, not in the repo since 2026-12-28 (docs/decisions.md))
  .githooks/pre-commit      gitleaks
  .gitleaks.toml
  .gitignore                work dir, logs, *.tar.xz, node_modules
  config/
    upstream.toml           firefox.version, tarball URL pattern, sha512, GPG fingerprint; extension.commit
    product.toml            display name "GeoSpoof Browser", short name, vendor "GeoSpoof LLC",
                            bundle id com.geospoof.browser, MOZ_APP_NAME geospoof, profile dir name,
                            update channel, release number
    public-allowlist.txt    reviewed exceptions for scripts/check-public.sh, each with a reason
  mozconfigs/
    common.mozconfig        --enable-application=browser, --enable-release, --enable-optimize,
                            --disable-debug, --with-app-name, --with-branding=browser/branding/geospoof,
                            --with-distribution-id=com.geospoof, --disable-crashreporter,
                            --disable-default-browser-agent, MOZ_TELEMETRY_REPORTING= , sccache
    macos-aarch64.mozconfig dev: --disable-updater, tests enabled
    macos-release.mozconfig release step: universal or per-arch, --enable-update-channel=release, MOZILLA_OFFICIAL=1
  patches/
    series                  ordered list; a patch not listed is never applied
    engine/0001-….patch …   E1–E11 (0008, E8, reserved and not written)
    product/0001-….patch …  B1–B8 (0004, B4, and 0005, B5, reserved and not written)
  additions/                new files copied into the Firefox tree, mirroring its paths
    browser/components/geospoof/…
      GeoSpoofLook.sys.mjs, jar.mn, look/   the look: WaveFox (MIT) and Lepton (MPL-2.0) subset,
                            chrome://geospoof-look/content/, a user sheet per browser window
    browser/extensions/geospoof/moz.build
    browser/app/profile/geospoof-prefs.js
  branding/
    assets/                 AppIcon.icon (the green pin on dark) and its flat rendition
    generate.sh             writes browser/branding/geospoof/ from product.toml and assets
  extension/
    series, patches/        X1–X5
    additions/              engine-bridge.ts, src/engine/*, tests/engine/*
  scripts/
    fetch-source.sh  prepare-tree.sh  build-extension.sh  build.sh  run.sh
    export-patches.sh  rebase.sh  source-tarball.sh  doctor.sh
    check-public.sh         the gate before publishing: private paths, names, addresses, gitleaks
  tests/
    leaks/                  server, pages, drivers (runtime-switch, timing, stock-parity, language-parity, native-surfaces, …)
    leak-matrix.json        every surface, its expected status, and the test that proves it
  docs/
    blueprint.md            this file
    decisions.md            decisions with date, reason and evidence (Camoucat's tribal-rules idea)
    rebase.md               the rebase runbook (checklist)
    security-releases.md    the security release runbook (checklist)
    leak-report.md          the latest leak suite summary, regenerated by the suite
```

No `.github/workflows/` and no `dependabot.yml` in this run: either would start GitHub Actions
runs, which this run must not do. They arrive with the release automation step.

The work dir is outside the repo: `$GSB_WORK`, default `~/Library/Caches/GeoSpoofBrowser/`
(tarballs, the extracted and patched tree, the object dir, the extension copy, logs). Its size
is inferred at 40–60 GB; step 4 records the real figure. The build Mac had 168 GB free on
2026-12-27 (measured, `df`).

The Firefox tree in the work dir is a git repository: `prepare-tree.sh` extracts the tarball,
commits it as `upstream 153.9.0esr`, then applies each patch in `series` as its own commit and
copies `additions/` as a final commit. An agent edits there and runs `export-patches.sh`, which
regenerates `patches/` from those commits with `git format-patch`. Nobody hand-edits a hunk.

Each patch starts with a header:

```
Subject: [engine] Format document.lastModified in the document's override zone
GeoSpoof-Patch: engine/0002-document-dates-in-override-zone
Why: lastModified and XSLT dates used the process zone (measured in the spike)
Upstream: none
Tests: dom/base/test/browser_geospoof_lastmodified.js
Leak-matrix: document.lastModified, xslt.date-time
```

## 7. Building on the build Mac (this run, step 4)

```sh
cd geospoof-browser           # the checkout
scripts/doctor.sh            # checks Xcode, SDK, gpg, uv, node, disk; prints what's missing
scripts/fetch-source.sh      # download + verify 153.9.0esr
scripts/prepare-tree.sh      # extract, apply patches/series, copy additions, generate branding
scripts/build-extension.sh   # extension copy → built-in add-on + GeoSpoofResolver.sys.mjs
scripts/build.sh             # mach build (configure bootstraps toolchains), mach package; in the background, logged
scripts/run.sh               # launch the built app with -no-remote and a throwaway profile under /tmp
node tests/leaks/run.mjs     # the leak suite; writes docs/leak-report.md
```

Step 4a's plain build (`scripts/build.sh --plain`) ran on 2026-12-27 (measured, Apple M4, 10 cores,
32 GB; moved here from the README on 2026-12-28):

| Step | Time | Disk |
| --- | --- | --- |
| `fetch-source.sh` | 11 s | tarball 769 MB |
| `prepare-tree.sh` | 8.5 min (extract 3, `git add` of 469,114 files 4) | tree 7.3 GB just after, 5.6 GB by `du` after the build, `.git` 2.8 GB of it |
| `build.sh --plain`, cold | 46 min (configure 1.5 including toolchain download, package under 1) | objdir 12 GB, toolchains 2.1 GB, sccache 3.1 GB |
| all of `$GSB_WORK` | | 24 GB |

Output: `$GSB_WORK/obj-macos-aarch64/dist/Nightly.app` (`--version`: Mozilla Firefox
153.9.0esr), clang 21.1.8 and rustc 1.93.1 against the macOS 26.5 SDK, and
`dist/firefox-153.9.0.en-US.mac.dmg`. The plain build's `application.ini` says `Vendor=Mozilla`,
`Name=Firefox`, so with no `-profile` it would use Firefox's own profile folder: launch it only
through `scripts/run.sh`.

The branded build's output is `$GSB_WORK/obj-macos-aarch64/dist/GeoSpoof Browser.app` (bundle id
`com.geospoof.browser`, profiles under `~/Library/Application Support/GeoSpoof/`) and
`dist/geospoof-153.9.0.en-US.mac.dmg`. The extension's Vitest suite has property tests that time out
at 5 s when the Mac is loaded; `build-extension.sh` passed all 6,171 with the 1-minute load under 6.
Round two's integration pass (measured 2026-12-28): `prepare-tree.sh --replace` with 16 patches
took 11 min; the `build.sh` after it 1 min 19 s, because untouched files keep the tarball's times
and only the patched files recompile (sccache warm); `$GSB_WORK` 33 GB (sccache 8.5 GB). After
`scripts/mach.sh clobber objdir`, the same tree built in 4 min (mach build 3), because sccache
answered 5,071 of the 5,138 compiles it could cache (67 misses); objdir 13 GB again.
Step 4b's branded build ran the same day (measured): the first branded `build.sh` took 22 min with
the plain build's sccache warm, a rebuild after a `components.conf` change 17 min, and `$GSB_WORK`
grew to 27 GB (objdir 13 GB). `build-extension.sh` takes about 65 s. JS-only changes to the engine
module or the add-on need no rebuild in this dev layout: `dist/` links to the work tree's files,
so copying them there (or re-running `build-extension.sh`) is enough for the next launch. Details
in `docs/decisions.md`.

Facts about the build Mac that the scripts handle (measured 2026-12-27, during step 4a):

- A bare `xcrun --show-sdk-path` names the Command Line Tools' SDK, and `xcrun --show-sdk-version`
  fails, even with `DEVELOPER_DIR` pointing at Xcode 27.3. The scripts set
  `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer` for their own processes, pass the SDK
  explicitly, and never run `xcode-select -s`.
- The macOS 27 SDK risk was real: with Xcode 27.3's SDK 27.3, configure failed because ESR 153's
  lld rejects the `arm64e.x1` architecture in the SDK's `.tbd` files. `build.sh` uses the SDK
  version Mozilla's own builds use (26.5, `mac_sdk_min_version`), which the Command Line Tools on
  the build Mac carry. A Mac or CI runner without it needs the Command Line Tools package that has it.
- mach fails on the build Mac's Python 3.15 (its taskgraph virtualenv doesn't install, so toolchain
  bootstrap fails). `build.sh` runs mach with Python 3.12 from `uv`, the newest mach lists as
  known to work.
- `gpg` wasn't installed; `brew install gnupg` (2.5.24) fixed it. `fetch-source.sh` never skips
  the signature check.

Order, as decided:

- **4a. Plain ESR.** `patches/series` empty (B1 moves to 4b, where the app name changes; the
  plain build is unmodified Mozilla source), no additions, Mozilla's unofficial branding. It must run and pass `stock-parity` against Mozilla's own ESR 153.9.0 build (from
  archive.mozilla.org). Record build time and disk use.
- **4b. Branding and the built-in add-on.** B2, B3, the engine module with the measured JS
  timing hooks and the interim location actor, the extension copy. First checks: the MV3
  experiment API loads; live update on ESR (the runtime-switch test); then the timing suite.
- **4c. C++ patches in priority order**: E1, E2, E3, E4, then E5–E7 as time allows. Each lands
  with its own test and a leak-matrix update; whatever isn't done is listed in the final report.

Long builds run with `nohup … > $GSB_WORK/logs/… 2>&1 &`. The scripts launch only the built
app, only with profiles under `/tmp/gsb-*`, record the PIDs they start, and kill only those.
They never touch `/Applications/Firefox.app`, its profile or its processes, and install nothing
into `/Applications`.

## 8. Testing

| Level   | What                                                                                                                                                                                                                     | Where                                                  | Runs with                                                                     |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Unit    | The bridge builds the right policy from settings; the resolver entry gives the same answers as the extension for every case in the extension's `tests/fixtures/site-location-vectors.json` and `site-group-vectors.json` | `extension/additions/tests/engine/`                    | `build-extension.sh` (Vitest)                                                 |
| Unit    | Policy validation, persistence, load failures, caller check                                                                                                                                                              | `additions/browser/components/geospoof/test/xpcshell/` | `./mach xpcshell-test browser/components/geospoof`                            |
| Engine  | One test per patch, inside the patch, in Mozilla's harness                                                                                                                                                               | the patch's own test files                             | `./mach test <path>`                                                          |
| Product | The leak suite against the built app and stock ESR side by side                                                                                                                                                          | `tests/leaks/`                                         | `node tests/leaks/run.mjs` (full) or `--quick` (a fixed sample for iteration) |

The leak suite is the product-level oracle. It ports the spike's harness
and its timing suite, and changes settings the way a
user does: through the add-on's own messages (`SET_LOCATION` and the others in
`src/background/messages.ts`) from a privileged WebDriver BiDi session in the add-on's
background, plus one test that clicks through the popup. It never sends BiDi `emulation.*`
commands, which would set the same fields behind GeoSpoof's back. Under BiDi
`navigator.webdriver` is true (measured in the spike), so one chain runs without WebDriver, as
the spike's timing suite did.

Tests the step 4 build must have:

| Test                                  | Shows                                                                                                                                                                                                                                                                                             |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `runtime-switch`                      | One open tab switches New York → Tokyo → Paris with no reload and no restart: page, cross-origin iframe, dedicated, shared and (after E5b) service worker, `getCurrentPosition`, `watchPosition`, `navigator.language(s)`, `Accept-Language` on the next fetch. **The "done" test for this run.** |
| `timing`                              | The 12 navigation kinds from `timing.md`, first script and `pagehide`/`unload`/`pageshow`, including back/forward, service-worker-answered and no-store/unload pages                                                                                                                              |
| `nav-accept-language`                 | The server sees the new site's `Accept-Language` on a cross-site navigation and on each redirect hop                                                                                                                                                                                              |
| `popup-about-blank`                   | An opener reading `w.Intl` in its popup's initial `about:blank` sees the opener's identity                                                                                                                                                                                                        |
| `geo-prompt` (2026-12-28)             | With the real default (ask): prompts off, a covered page is answered with no prompt and `permissions.query` `granted`, a page a path entry excludes is asked; prompts on, asked as stock ESR; a same-identity link keeps the spoofed point; a watch answered without a prompt gets nothing real when spoofing stops (`tests/leaks/README.md`) |
| `geo-first-call-cross-site`           | The first `getCurrentPosition` after a cross-site navigation returns the new site's point, with a timestamp under 50 ms old (after E4)                                                                                                                                                            |
| `native-surfaces`                     | `toString`, stack depth and call timing match stock ESR; no GeoSpoof script in any page                                                                                                                                                                                                           |
| `stock-parity`                        | With GeoSpoof off, the probe page's full output equals stock ESR 153.9.0's, except build-identity fields listed in the test                                                                                                                                                                       |
| `language-parity` (2026-12-28)        | At Tokyo, language "match", the language list, `Intl` locale, `Accept-Language` (page, `fetch()`, worker), unlabelled CJK widths and `xsl:sort` order equal Mozilla's Japanese ESR 153.9.0's (`tests/leaks/README.md`) |
| `fingerprint-pages` (opt-in, network) | geospoof.com/test, TorZillaPrint, CreepJS, as in the spike; results stay out of the repo because they can hold the machine's IP                                                                                                                                                                   |

`tests/leak-matrix.json` lists every surface with `expected` (`spoofed`, `real`, `known-gap`) and
the test and case that prove it. The suite fails when a result differs from `expected` in
either direction, so a fix that starts passing must update the matrix in the same PR. Agents
change only `expected`, and only with the test result as evidence; removing an entry needs a
decision in `docs/decisions.md`.

Starting statuses (from the spike and the timing test; ESR-specific rows are confirmed in 4a/4b):

| Surface                                                         | Before patches                                 | After                          |
| --------------------------------------------------------------- | ---------------------------------------------- | ------------------------------ |
| `Intl`/`Date` zone, page, iframes, dedicated and shared workers | spoofed (measured)                             | —                              |
| First script after a cross-site navigation                      | spoofed, by a race in 1 path (measured)        | E3: by order                   |
| Old page's `pagehide` on back/forward                           | known-gap, 20/20 (measured)                    | E1                             |
| Restored page's zone on back/forward                            | spoofed with the workaround (measured)         | E1                             |
| `document.lastModified`, XSLT `date:date-time()`                | real (measured)                                | E2                             |
| Service worker zone and locale                                  | real (measured)                                | E5, E5b                        |
| `navigator.languages`, `Accept-Language` list                   | one tag (measured)                             | E6                             |
| Shared- and service-worker `Accept-Language`                    | real (measured)                                | E7                             |
| Worker `XMLHttpRequest`/`importScripts`/`EventSource`/`WebSocket` `Accept-Language`, redirect hops, worker scripts | real (measured 2026-12-27, after the first E7) | E7, extended 2026-12-28 (spoofed, measured) |
| Old page's `pagehide`/`unload` when a popup with an opener navigates cross-site | unload not leaking, 0/10 in two runs (measured 2026-12-27, after E3); pagehide received 0 and 1 times | E3 keeps the context (in place) |
| Navigation request `Accept-Language`                            | unknown                                        | module rewrite                 |
| Location per site, first call                                   | unknown (interim actor)                        | E4                             |
| Position timestamp age                                          | 394–1,525 ms (measured)                        | E4                             |
| Prompt-free geolocation                                         | Firefox's prompt (interim)                     | E14 (spoofed, measured by `geo-prompt`) |
| `validationMessage` and other browser strings                   | English (measured)                             | E8                             |
| `toString`, stack depth, call timing                            | native (measured with the spike's add-on)      | —                              |
| IP address, WebRTC                                              | WebRTC Protection: `proxy_only_if_behind_proxy` only (X8, measured by `webrtc-parity`); IP needs a VPN | not this product's engine work |

## 9. Release process

**0.1 beta (2026-12-29):** built, signed, notarized and packaged on the build Mac by
`scripts/release.sh`, with its own update feed; no CI and no GitHub Actions (`docs/release.md`;
`docs/decisions.md`, "0.1 is built, signed and notarized on the build Mac by scripts/release.sh").
Publishing stays the maintainer's go-ahead. The CI design below (the self-hosted runner, the `release`
environment, the OIDC publish job) is unchanged and still to be set up.

- **Versions.** The app version stays Mozilla's (`153.9.0esr`), so add-on compatibility and the
  user agent match stock ESR. Our own releases have a label (`config/product.toml`
  `release.label`, "0.1 beta"), shown in About as "0.1 beta · 153.9.0esr" and as the update's
  `displayVersion`, a release number for respins of the same Firefox version
  (`release.number`), and a new build id. Firefox's updater accepts an update with an equal version and
  a newer build id (Nightly relies on this), inferred for our setup and checked in the release
  step. Tags: `browser-v153.9.0esr-2`, protected like `gps-v*`.
- **Build machines.** One Firefox build on a hosted macOS runner is inferred at 100–150
  minutes, and ESR ships every two weeks plus emergency releases, so hosted macOS runners don't
  fit. Decision: macOS builds on a **self-hosted macOS runner** registered to
  this repo only, labelled `gsb-macos`, taking only `workflow_dispatch` and release-tag jobs from
  `main`, never pull requests. Windows and Linux on GitHub-hosted runners when those platforms
  come. Which machine runs it is the maintainer's to provide (section 14).
- **macOS.** `./mach build` → `./mach macos-sign` with the GeoSpoof LLC Developer ID and
  Mozilla's hardened-runtime production entitlements → `notarytool submit --wait` → staple →
  DMG. Secrets in a `release` environment limited to `main` and `browser-v*` tags, as GeoSpoof's
  other products keep their macOS secrets.
- **Updates.** Firefox's built-in updater, not Sparkle: one updater for macOS, Windows and Linux,
  partial updates, and it already knows how to replace a signed app bundle. Complete MARs (later
  partials) signed with our MAR key; the public certs ship in the build (B4). Feed: static
  `update.xml` per channel and build target on `cdn.geospoof.com/browser/update/…`, published by
  a job with no environment that uses OIDC. A `staging`
  channel lets the maintainer take an update before users do.
- **Windows** later: Azure Artifact Signing through OIDC, an installer, and
  the same MAR feed. **Linux** after that: a tarball, then Flatpak.
- **Source publication** (MPL, section 11): each release also publishes a source archive made by
  `scripts/source-tarball.sh` (Mozilla's tarball name and checksum, our MPL patches and MPL new
  files, the mozconfigs) at a public URL linked from About and the download page.
- **Release checklist** in `docs/security-releases.md` (below), run by an agent and finished by
  the maintainer's go-ahead to publish.

## 10. Security updates

Mozilla ships an ESR point release every two weeks, with emergency dot releases between (read:
153.0 on 2026-07-21, then every two weeks to 153.9.0 on 2026-12-08, plus 153.5.1 on 2026-10-20).

- **Detect.** A scheduled job reads `FIREFOX_ESR` from
  `product-details.mozilla.org/1.0/firefox_versions.json` daily. On a new version it opens a PR
  that bumps `config/upstream.toml`, runs `fetch-source`, `prepare-tree` (patches apply?),
  `build`, the engine tests and the leak suite on the self-hosted runner.
- **Target.** A GeoSpoof Browser release within 3 days of each Mozilla ESR release, within 1 day
  for one whose advisory lists a vulnerability exploited in the wild. Until automation exists,
  the same steps by hand.
- **Point releases** rarely touch our patches (inferred: the patched files are stable engine
  code), so most are "bump, build, test, release".
- **ESR major rebase** (the next ESR is expected around mid-2027; read the date from
  whattrainisitnow.com when it's announced): Mozilla keeps the old ESR patched for about ten
  weeks after the new one ships (read: 140.17.0 on 2026-09-29, ten weeks after 153.0). Rebase in
  that window with `scripts/rebase.sh`, which reapplies `series` on the new tree and reports
  each patch as clean, fuzzed or failed; review with `git range-diff` as Tor does; ship on the
  new ESR before the old one's last release.
- **We don't backport** Rapid Release fixes into ESR as Tor does: that needs a security team.
  Each release's notes link Mozilla's advisory.
- **Our own code**: GeoSpoof patches are reviewed like any change (section 12); new
  dependencies follow GeoSpoof's dependency policy (exact pins, permissive licenses
  only).

## 11. Licensing

Decided, pending the legal review in section 14:

- **Changes to Mozilla's files and new files that are part of the engine seam** (the E patches,
  `nsIEmulationPolicy.idl`, any new C++ file, tests in Mozilla's harness): MPL-2.0. They stay
  in the private repo during development, and each shipped release publishes their source
  (section 9), as MPL-2.0 §3.2 requires for the executable form.
- **GeoSpoof's own new files** (the engine module, build scripts, leak suite, config): MPL-2.0,
  decided 2026-12-27 (`docs/decisions.md`). The browser is free and open source. The names and the
  artwork under `branding/assets/` stay reserved (`NOTICE`).
- **The built-in add-on** is the extension, Apache-2.0, with its `LICENSE` and `NOTICE` (the
  extension's build already copies both into `dist/`). X1–X5 and the additions under
  `extension/` are Apache-2.0 too, with change notices, since they may move into the public
  extension later.
- **Branding**: GeoSpoof trademarks, no Firefox name or logo anywhere a user sees the product
  name (`--with-branding`, generated strings). The user agent keeps the `Firefox` token (B1): it
  is an identifier sites parse, not branding, and LibreWolf does the same. Whether that is
  acceptable under Mozilla's trademark terms is one of the legal questions.
- **Third-party code** in what we add: permissive licenses only.

## 12. How agents maintain it

The rules, which `AGENTS.md` states for every tool (the agents' local steering, `.kiro/steering/`,
not in the repo, adds detail):

1. **Tests are the verifier.** Every engine change starts as a failing test: a patch test in
   Mozilla's harness and, for anything web-visible, a leak-suite case. Fix, see it pass, land
   both. Never loosen, skip or retry a test to get green; a flaky result is a bug in the browser
   or the test, and gets found.
2. **The leak matrix is JSON and agents only flip `expected`** with the run as evidence (the
   harness post's feature list).
3. **Stock ESR is the oracle.** A difference from stock Firefox ESR that isn't location, time or
   language is a bug until a decision says otherwise.
4. **One concern per patch, one patch per PR** where possible. Patches change through
   `export-patches.sh`, never by hand. Each carries its header (section 6).
5. **Stay inside the budgets** in 4.4, or write the decision down.
6. **Decisions live in `docs/decisions.md`** with date, reason and evidence; don't reopen one
   without new evidence.
7. **Output stays small.** Scripts print a few lines; logs go to `$GSB_WORK/logs/`; errors are
   one `ERROR` line each; the leak suite writes a summary with counts. `--quick` for iteration,
   the full suite before a PR.
8. **Long work leaves a trail.** A run longer than one session keeps a progress file under
   `.agents/tasks/<name>/` (gitignored) and commits as it goes, so the next session reads the
   file and `git log` first.
9. **A separate reviewer** checks each change (one review, then a re-review
   of fixes only). For a patch the reviewer reads the patch, its test and the leak-matrix diff.
10. **Runbooks are checklists** (`docs/rebase.md`, `docs/security-releases.md`), copied into the
    PR description and ticked, as Tor's issue templates are.
11. **Safety on the build Mac**: never touch the maintainer's own Firefox or its profile; throwaway profiles in
    `/tmp/gsb-*`; kill only PIDs you started; long builds in the background; no Actions runs
    until the release step exists; gitleaks pre-commit, never `--no-verify`.
12. **Undetectable inside the browser is the goal**, not a claim about a build. Say what the leak
    suite measured.

## 13. Risks and what isn't verified

| Risk                                                                              | Status                                                           | How it's settled                                                                                                |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Live update on ESR (only measured on 163)                                         | inferred                                                         | `runtime-switch` in 4b, first test                                                                              |
| MV3 built-in add-on may not load an experiment API                                | inferred from the shipped code                                   | 4b; fallback in 4.1                                                                                             |
| ESR 153 with the macOS 27 SDK                                                     | unknown                                                          | 4a build                                                                                                        |
| Build time and disk (estimates 45–90 min first build on this M4, 40–60 GB)        | inferred                                                         | 4a records them                                                                                                 |
| E3: forcing a context replacement on an identity change has side effects on sites | inferred low (Firefox already does it for most cross-site loads) | `timing` and `stock-parity`                                                                                     |
| Interim location ordering (`sharedData` flush before document creation)           | inferred                                                         | `geo-first-call-cross-site`                                                                                     |
| Patch sizes                                                                       | inferred                                                         | step 4 counts them                                                                                              |
| Equal-version updates with a newer build id                                       | inferred                                                         | release step                                                                                                    |
| Not covered by any test yet                                                       | open                                                             | prerender and speculative loads, navigations inside iframes, Temporal after a runtime change, Windows and Linux |

## 14. Open items for the maintainer

**Open decisions (not decided in this run):**

1. **Product name and branding**: decided 2026-12-27. The name is GeoSpoof Browser and the icon
   is the two-tone green pin on a dark tile since 2026-12-28 (`docs/decisions.md`).
2. **Merge policy**: decided 2026-12-28. Agents merge their own green PRs (`docs/decisions.md`);
   the policy file is local to each checkout, not in the repo.

**Legal questions:**

1. MPL-2.0 obligations for a commercial Firefox build: the per-file boundary in section 11, what
   "make the source available" must look like, and the timing (with each release).
2. Mozilla's trademark terms: the `Firefox` token in the user agent, "based on Firefox" wording in
   About and on the site, and anything left of Mozilla's names in the UI.
3. Widevine (DRM video): whether a Firefox derivative may use Mozilla's Widevine download, or
   needs its own agreement with Google. Without it, Netflix-type sites won't play.
4. Mozilla services a fork uses by default: Firefox Accounts and Sync (on since 2026-12-31 under
   Mozilla's terms for third-party Sync clients, `docs/decisions.md` "Mozilla-account Sync is on
   (B15)"), add-on updates from AMO,
   Remote Settings, Safe Browsing (Mozilla's Google API key is Mozilla's; since 2026-12-28 the build
   uses GeoSpoof LLC's own key, under Google's non-commercial terms, which want a lawyer's reading),
   the search engines and their partner codes.

**Needed for CI, signing and updates (the release automation step):**

1. A macOS machine for the self-hosted runner (a dedicated Mac, or a separate macOS user on
   the build Mac), with Xcode, about 100 GB free, and on when releases run.
2. Approval to add the `release` environment, its secrets and the release-tag rulesets to the new
   repo (GitHub settings beyond the protected `main` are outside this run's approval).
3. The Developer ID certificate and App Store Connect key in that environment (GeoSpoof
   LLC's existing ones, or new ones).
4. A MAR signing key pair, generated offline, private half kept by the maintainer or in the runner's
   keychain.
5. AWS: a `browser/` path on `cdn.geospoof.com` and the publish role's trust for this repo's
   OIDC subject, both prod changes that need his go-ahead.
6. Safe Browsing: **decided 2026-12-28.** The maintainer created GeoSpoof LLC's own Google Safe Browsing
   API key; a build with the key file has Safe Browsing on with Google's public lists, one without
   has it off (`docs/decisions.md`, "Safe Browsing is on exactly when the build has a key"; the
   options are in `docs/mozilla-services.md`, "Safe Browsing: the options"). For releases the key
   becomes a secret of the `release` environment, written to the key file before configure; how
   the configure line in `about:buildconfig` should show it is still to decide (`--with-google-safebrowsing-api-keyfile`
   names the file's path, not the key).
7. For Windows later: the Azure Artifact Signing setup extended to this repo.

## 15. Sources

Read on 2026-12-27 unless noted.

- `docs/timing.md`; the prototype's design research, spike report, timing suite and add-on (not published).
- Firefox ESR 153.9.0's `omni.ja` (from Mozilla's ESR 153.9.0 dmg): `chrome/browser/content/browser/built_in_addons.json`, `chrome/browser/builtin-addons/ipp-activator/manifest.json`, `modules/Extension.sys.mjs` (`canUseAPIExperiment`), `modules/addons/XPIProvider.sys.mjs` (`isPrivileged`).
- The extension at `2e5efc34`: `src/build/manifest.ts`, `vite.config.ts`, `src/background/{index,debugger-spoof,page-payload,bootstrap-register,worker-request-filter,accept-language,precision-cadence}.ts`, `src/shared/utils/site-locations.ts`, `src/shared/precision/cadence.ts`, `src/content/injected/settings-listener.ts`.
- LibreWolf: `Makefile`, `scripts/patch.sh`, `assets/mozconfig.new`, `patches/` (49 entries), `patches/firefox-in-UA.patch` at codeberg.org/librewolf/source `main`.
- Zen: `surfer.json`, `src/`, `.github/workflows/` at github.com/zen-browser/desktop.
- Camoucat: `AGENTS.md`, `CLAUDE.md`, `browser/upstream.sh`, `browser/patches/` (93 entries) at github.com/daijro/camoucat.
- Tor Browser and Mullvad Browser: branch lists from the gitlab.torproject.org API; issue templates "061 Rebase - Stable", "080 Security Backports", "110 Firefox Release Review" on `tor-browser-153.9.0esr-16.0-1`.
- Mozilla: product-details `firefox_versions.json` (`FIREFOX_ESR` 153.9.0esr); `archive.mozilla.org/pub/firefox/releases/153.9.0esr/` (source tarball, `SHA512SUMS.asc`, `KEY`); whattrainisitnow.com ESR release dates and calendar.
- Anthropic engineering posts linked in section 3.
- GeoSpoof's conventions for its other repositories (GitHub organisation, rulesets, pre-commit hook, merge policy; not published).
