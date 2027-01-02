# Decisions

Each entry: date, the decision, the reason, the evidence. Don't reopen one without new evidence;
when evidence changes a decision, add a new entry that names the old one rather than editing it.
"Measured", "Read" and "Inferred" mean what they mean in `blueprint.md`.

Prepared for publication on 2026-12-29 (the entry "Tracked text loses private paths and names for
publication", below): a personal name became "the maintainer", "this Mac" became "the build Mac",
and pointers to unpublished notes, scripts and repositories became a description of what they
held. No decision changed. Entries whose wording changed beyond that carry "(Reworded for
publication, 2026-12-29.)".

## 2026-12-27: Firefox ESR only, as a patch set over Mozilla's source tarball

- **Decision:** Base on Firefox ESR (153.9.0esr to start). macOS first, then Windows, then Linux.
  Keep our changes as patches and new files; download Mozilla's source tarball at build time. No
  copy of Firefox in the repo, no Chromium.
- **Reason:** agreed with the maintainer. ESR gets Mozilla's security fixes every two weeks with few
  engine changes between, so a small patch set rebases cheaply. LibreWolf works the same way.
- **Evidence:** blueprint section 3; ESR release cadence read from whattrainisitnow.com.

## 2026-12-27: The extension stays the UI; the engine applies the overrides

- **Decision:** The GeoSpoof extension ships inside the browser as a built-in add-on and sends a
  policy to a parent-process engine module, which sets Firefox's per-tab `BrowsingContext`
  overrides. No GeoSpoof script runs in pages. The extension's own resolver is bundled into the
  engine, so they can't disagree. The extension's public repo doesn't change for this.
- **Reason:** runtime changes with no restart and no page-world code; one implementation of
  per-site matching.
- **Evidence:** blueprint sections 4.1 and 4.2; live update measured on Developer Edition 163
  (one run).

## 2026-12-27: Hook OnStartRequest, never change the old page's context

- **Decision:** Set the identity at OnStartRequest, on the replacement `BrowsingContext` when
  Firefox makes one, on the current one otherwise, and on the destination before a back/forward
  restore. Never at `http-on-examine-response`.
- **Reason:** `http-on-examine-response` doesn't fire for navigations a service worker answers,
  and setting the old context tells the page being left the next site's zone.
- **Evidence:** measured, `docs/timing.md` (840/840 first scripts right with this timing).

## 2026-12-27: Licensing per file

- **Decision:** Everything under `patches/` is MPL-2.0, because every patch there changes
  Mozilla's files, `patches/product/` included. Blueprint section 4's table lists the product
  layer as proprietary; for patches that is overridden here by section 11's rule ("changes to
  Mozilla's files ... MPL-2.0"). A file under `additions/` is MPL-2.0 only if it carries the
  MPL-2.0 header (engine-seam files such as `nsIEmulationPolicy.idl` and new C++); the rest is
  proprietary. `extension/` is Apache-2.0. MPL source is published with each shipped release.
- **Reason:** MPL-2.0's copyleft is per file; closed by default because opening later is easy.
- **Evidence:** blueprint section 11; pending the maintainer's legal review (blueprint section 14).

## 2026-12-27: Internal identifiers use the company name

- **Decision:** `app_name = "geospoof"`, `bundle_id = "com.geospoof.browser"`,
  `profile_dir = "GeoSpoof"`, `distribution_id = "com.geospoof"` (`config/product.toml`). The
  display name "GeoSpoof Browser" is a working name and lives only in `config/product.toml`.
- **Reason:** a later rename then changes display strings only, not the profile folder.
- **Evidence:** blueprint section 1. Which build variable sets the macOS profile folder on ESR 153
  is unconfirmed (step 4b).

## 2026-12-27: `unmeasured` is a leak-matrix status

- **Decision:** `tests/leak-matrix.json` allows `expected: "unmeasured"` beside `spoofed`,
  `real` and `known-gap`. Every entry starts there, with the spike or timing result in
  `evidence`; the first run of this repo's suite replaces it.
- **Reason:** no build from this repo has been tested yet, and the starting values were measured
  on other builds (Developer Edition 163, stock ESR with an add-on). Writing them as `expected`
  would assert results nobody has measured here.
- **Evidence:** blueprint section 8's starting-status table.

## 2026-12-27: The pre-commit hook refuses to commit without gitleaks

- **Decision:** Unlike the hook in GeoSpoof's other repositories, `.githooks/pre-commit` fails when
  gitleaks is missing.
- **Reason:** this repo has no CI yet, so the hook is the only secret check.

## 2026-12-27: No merge policy file

- **Decision:** No `.kiro/merge-policy.json`. Agents open PRs; the maintainer merges.
- **Reason:** whether agents may merge their own PRs here is the maintainer's open decision.

## 2026-12-27: Build toolchain on macOS: Mozilla's SDK version, mach's Python, configure's bootstrap

- **Decision:** `scripts/build.sh` builds with the macOS SDK version Mozilla's own builds use
  (`mac_sdk_min_version`, 26.5 on 153.9.0), runs mach with the newest Python mach lists as known
  to work (`MAX_PYTHON_VERSION_TO_CONSIDER`, 3.12) from `uv`, and fetches toolchains through
  configure's `--enable-bootstrap` instead of `mach bootstrap`. Both versions are read from the
  tree, so an ESR bump picks up Mozilla's new values.
- **Reason:** the same SDK as Mozilla's builds keeps stock ESR a fair oracle; Xcode's newest
  SDK and the build Mac's Python both failed. `mach bootstrap` without `--no-system-changes` upgrades
  rustup, a change to the whole machine.
- **Evidence:** measured 2026-12-27: SDK 27.3 failed configure (lld: "unknown architecture",
  `arm64e.x1` in `libSystem.tbd`); Python 3.15 failed mach's taskgraph virtualenv, so bootstrap
  failed ("Cannot find ccache"); with SDK 26.5 and Python 3.12.13 the plain build succeeded in 46
  min.

## 2026-12-27: The plain ESR build carries no patches; B1 moves to step 4b

- **Decision:** step 4a builds Mozilla's source unmodified (`patches/series` empty). B1 (keep the
  `Firefox` user-agent token) lands with 4b's branding.
- **Reason:** the plain build keeps Mozilla's unofficial branding and `Name=Firefox`
  (`application.ini`), so it has nothing for B1 to correct (inferred from `application.ini`; the
  user-agent string itself wasn't checked). B1 matters once `--with-app-name=geospoof` applies.

## 2026-12-27: The macOS profile folder comes from `--with-app-basename=GeoSpoof`
- **Decision:** the branded block of `mozconfigs/common.mozconfig` adds
  `--with-app-basename=GeoSpoof`, so `application.ini` has `Name=GeoSpoof` and the profile folder
  is `~/Library/Application Support/GeoSpoof` (`config/product.toml` `profile_dir`).
- **Reason:** on macOS the profile folder is `application.ini`'s `Profile`, else `Name`; the vendor
  is ignored. `--with-app-name` alone leaves `Name=Firefox`, so a branded build would open the
  folder of the user's own Firefox and share its remoting name. `MOZ_APP_PROFILE` can't be set from
  a mozconfig: it is a `project_flag` that only `imply_option` can set.
- **Evidence:** read in 153.9.0esr: `toolkit/xre/nsXREDirProvider.cpp` 1566-1574 ("MacOS ignores
  the vendor"), `build/moz.configure/init.configure` 1285-1304, `build/moz.configure/util.configure`
  529. Measured: `config.status` after `scripts/mach.sh configure` has `MOZ_APP_BASENAME: GeoSpoof`,
  `MOZ_APP_NAME: geospoof`, `MOZ_APP_DISPLAYNAME: GeoSpoof Browser`,
  `MOZ_MACBUNDLE_ID: com.geospoof.browser`, `MOZ_APP_UA_NAME: Firefox`.

## 2026-12-27: B1 is an `imply_option` in `browser/moz.configure`
- **Decision:** B1 is one line, `imply_option("MOZ_APP_UA_NAME", "Firefox")`, after
  `MOZ_APP_VENDOR` in `browser/moz.configure` (the blueprint named `toolkit/moz.configure`).
- **Reason:** with `Name=GeoSpoof` the user agent would end `GeoSpoof/153.0`: `nsHttpHandler`
  takes the UA app name from `MOZ_APP_UA_NAME`, else appinfo's name, and writes it unless it is
  exactly `Firefox`. `MOZ_APP_UA_NAME` is implied-only, like `MOZ_APP_PROFILE`.
- **Evidence:** read: `netwerk/protocol/http/nsHttpHandler.cpp` 448-456 and 1077-1087,
  `toolkit/moz.configure` 26-31. The user agent itself is checked by the `runtime-switch` leak test.

## 2026-12-27: Default prefs go in the branding's pref file
- **Decision:** GeoSpoof's default prefs live in `branding/geospoof-prefs.js`, which
  `branding/generate.sh` appends to the generated branding's `pref/firefox-branding.js` (after
  unofficial's prefs, minus its nightly.mozilla.org URLs). No new `defaults/pref/` file. This
  replaces blueprint 4.4's `additions/browser/app/profile/geospoof-prefs.js`.
- **Reason:** `browser/installer/package-manifest.in` 272-273 lists pref files by name
  (`firefox.js`, `firefox-branding.js`), so a new file would need a packaging patch; the branding
  file is already ours.
- **Evidence:** read in 153.9.0esr.

## 2026-12-27: Branding is generated from `browser/branding/unofficial`; macOS assets only
- **Decision:** `branding/generate.sh` copies Mozilla's unofficial branding and replaces the
  names (`configure.sh`, `brand.ftl`, `brand.properties`), the wordmarks (SVG text of the display
  name), every PNG icon and the macOS app icon: `firefox.icns` (`CFBundleIconFile`) and
  `Assets.car` (`CFBundleIconName` `AppIcon`, built with Xcode's `actool`), from
  `branding/assets/icon-1024.png`, GeoSpoof's own icon copied from the extension at commit
  `2e5efc34`. `-brand-product-name` stays `Firefox` (Mozilla's strings use it for the engine).
  `MOZ_MACBUNDLE_ID=browser`, since the bundle id is `<distribution id>.<MOZ_MACBUNDLE_ID>`.
  Windows `.ico`/`.bmp`, MSIX assets, the DMG background and document icons stay unofficial's
  until the Windows port; replace them before any Windows build ships.
- **Reason:** the icon on macOS comes from `Assets.car` first; unofficial's files are Mozilla's
  generic Nightly art, and none of the Firefox logo is used. The icon is a placeholder until
  the maintainer settles the name and art (Open, below).
- **Evidence:** read: `browser/app/macbuild/Contents/Info.plist.in` 193-194,
  `browser/app/Makefile.in` 87, `toolkit/moz.configure` 3833-3851.

## 2026-12-27: The browser target has no content scripts and no `scripting` permission
- **Decision:** X1's `geospoof-browser` manifest is the Firefox one without `content_scripts`,
  `web_accessible_resources`, `scripting`, `webRequestBlocking`, `webRequestFilterResponse*` and
  `update_url`; with id `browser@geospoof.com`, `granted_host_permissions: true`,
  `action.default_area: "navbar"` and `experiment_apis.geospoofEngine`. Its Vite build has no
  content-script entries. `build-extension.sh` fails if the built manifest has content scripts,
  `world: "MAIN"`, `update_url`, `scripting`, or any reference into `content/`.
- **Reason:** no GeoSpoof code may run in a page (blueprint 4.6). Dropping `scripting` goes
  further than the blueprint: the extension registers early seeds with
  `scripting.registerContentScripts` from `saveSettings`' write window
  (`bootstrap-register.ts`), not only from `index.ts`, and `earlyProtection` defaults to true,
  so a flag in `index.ts` alone would still have registered page scripts. Without the
  permission `getSeedApi()` finds no API and registers nothing, and `executeScript` injection
  can't happen either. MV3 grants host permissions only at install with
  `granted_host_permissions` (`Extension.sys.mjs` 4392-4400). The Pro activation responder is
  MAIN-world code (`src/content/injected/index.ts` 274-290), so it isn't kept: geospoof.com's
  activation page gets no answer in GeoSpoof Browser (known gap).
- **Evidence:** read at extension commit `2e5efc34` and in 153.9.0esr. Measured: the manifest
  check passes on the built add-on.

## 2026-12-27: Site groups go in the policy as the extension stores them
- **Decision:** `policy.siteGroups` is `{ "<token>": { d, f, n } }`, the `"\n"`-framed strings and
  entry count of `StoredSiteGroup`, only for tokens the settings reference. The host cap
  (200,000) counts framed entries.
- **Reason:** the bundled `createSiteGroupLookup` takes that shape, and `n` decides precedence
  ("the smaller group wins"), so the engine needs it to pick the same site location.
- **Evidence:** `site-groups-store.ts` 40-60, `matcher.ts` 86; the resolver test runs the
  `site-group-vectors.json` precedence cases against the bundle.

## 2026-12-27: The policy's identity fields are nullable
- **Decision:** `Identity = { timezone: string | null, languages: string[] | null, position:
  { latitude, longitude, accuracy } | null, geolocationPrompt }`; `null` leaves that value real,
  and an identity is `null` only when all three are. This replaces blueprint 4.3's required
  `timezone` and flat coordinates.
- **Reason:** the extension stores `timezone: Timezone | null` and `location: Location | null`,
  and a failed zone lookup saves `null`; a required zone would make `setPolicy` reject an
  ordinary setting.
- **Evidence:** `src/shared/types/settings.ts`, `handleSetLocation` in `messages.ts`.

## 2026-12-27: The bridge builds identities with `buildPagePayload`
- **Decision:** `engine-bridge.ts` gets each identity from `buildPagePayload(settings, undefined,
  { withoutSiteLocation: true })` (for a site location, the entry's location and zone over the
  main settings), then resolves the accuracy as `content/index.ts` does.
- **Reason:** the extension pins "page-bound payloads are built only in page-payload.ts"
  (`tests/unit/background/precision-payload.test.ts`); an earlier draft that called
  `resolveCurrentPageLocation` itself failed it. One builder means the precision offset and
  locale can't drift between the extension and the browser.
- **Evidence:** measured: the extension's suite passes with the bridge.

## 2026-12-27: The built-in add-on uses an MV3 experiment API; B5 isn't needed
- **Decision:** `browser.geospoofEngine` is an `experiment_apis` entry in the built-in add-on's
  MV3 manifest, listed in `browser.jar`'s `builtin-addons/` by B2. The blueprint 4.1 fallback
  (B5, an `ext-browser.json` entry behind `mozillaAddons`) is not written.
- **Reason:** `canUseAPIExperiment()` checks only `type == "extension"` and `isPrivileged`, and
  add-ons in `built_in_addons.json` (the `app-builtin-addons` location) are privileged.
  Firefox already grants such add-ons private-browsing access (`Extension.sys.mjs` 4317-4324), so
  the engine module doesn't.
- **Evidence:** measured 2026-12-27: the engine received `setPolicy` calls from the add-on in the
  branded build, and `runtime-switch` passed 62/62.

## 2026-12-27: The interim geolocation path sets the override on the top context in each process
- **Decision:** the `GeoSpoofGeo` window actor (child in every frame, `allFrames`) reads the
  tab's position from `Services.ppmm.sharedData` (`GeoSpoof:geo`, keyed by `browserId`, which
  survives context replacement) on `DOMWindowCreated` and on an `apply` message, and calls
  `browsingContext.top.setGeolocationServiceOverride()`. A minimal parent actor exists so the
  module can send through it.
- **Reason:** the override is stored per process on the top `BrowsingContext` object, not
  synced (`BrowsingContext.cpp` 3822-3847 asserts `IsTop()`; `Geolocation` reads `Top()`'s), so
  an out-of-process iframe's process needs its own copy. A `watchPosition` started before an
  override existed stays on the real provider (`Geolocation::Init`); E4 fixes that.
- **Evidence:** read in 153.9.0esr; measured: `getCurrentPosition` followed every change in
  `runtime-switch`, and a `watchPosition` started at load kept delivering the real position.

## 2026-12-27: The navigation request's Accept-Language is rewritten by the engine module
- **Decision:** at `http-on-modify-request` for a top-level document, the module sets
  `Accept-Language` to the destination identity's first language, or, when the destination has no
  identity and the tab has a language override, to the browser's own value, read from a fresh
  channel made with no browsing context.
- **Reason:** with an override the header is the override tag exactly (`nsHttpHandler.cpp`
  789-792), and a navigation's channel reads the old context's override (`HttpBaseChannel.cpp`
  397-405). Reading Firefox's own default means nothing reimplements its q-list.
- **Evidence:** read; the `nav-accept-language` test (Part B) measures it.

## 2026-12-27: The leak suite sends messages from the popup through a frame script
- **Decision:** `tests/leaks/lib/extension.mjs` opens the add-on's popup in a tab from BiDi's
  chrome scope (`--remote-allow-system-access`) and loads a frame script into it that calls
  `browser.runtime.sendMessage`. `extensions.webextensions.remote` stays default.
- **Reason:** ESR 153's BiDi skips extension pages (`BrowsingContextUtils.sys.mjs` 239-244, bug
  1755014), so the spike's `script.evaluate` in the popup tab can't run here.
- **Evidence:** measured: every message in `runtime-switch` was answered this way.

## 2026-12-27: runtime-switch uses Los Angeles, Tokyo, Paris
- **Decision:** the main-location sequence is Los Angeles → Tokyo → Paris, not blueprint 8's New
  York → Tokyo → Paris.
- **Reason:** the build Mac's real zone is New York (`docs/timing.md`), so a New York reading can't be
  told apart from the real one.

## 2026-12-27: Branded xpcshell tests carry `geospoof-appdir`
- **Decision:** xpcshell manifests in `additions/` set `geospoof-appdir = "browser"` beside
  `firefox-appdir`.
- **Reason:** the harness reads `<mozinfo appname>-appdir` (`runxpcshelltests.py` 2113-2114), and
  this build's appname is `geospoof`, so a test with only `firefox-appdir` runs without the
  browser app dir and crashes on start.
- **Evidence:** measured: our tests and stock `browser/modules/test/unit/test_Dedupe.js` returned
  -11 with `firefox-appdir` only; ours passed with `geospoof-appdir`. Stock browser xpcshell tests
  (and any Part B patch test that relies on `firefox-appdir`) need the same key, or a harness
  change, to run against this build.

## 2026-12-27: Part B scope: every engine leak E1-E7, by the maintainer's priority change
- **Decision:** E1-E7 are all in this run, not "as time allows": no web page should be able to
  tell the location is faked from what this suite measures, service workers included. E8
  (browser strings in the identity's language) stays out; see its entry.
- **Reason:** the maintainer's decision, 2026-12-27.

## 2026-12-27: E3 replaces the BrowsingContext on an identity change; reachable contexts are kept
- **Decision:** `nsIEmulationPolicy` (`docshell/base/nsIEmulationPolicy.idl`, contract
  `@geospoof.com/emulation-policy;1`, implemented by `GeoSpoofEmulationPolicy` in the engine
  module). In `DocumentLoadListener::MaybeTriggerProcessSwitch`, a top-level content document
  load whose overrides differ from the current context's sets `mReplaceBrowsingContext`, as a COOP
  mismatch does, and the policy applies the overrides to the new context when `ChangeRemoteness`
  resolves, before `TriggerRedirectToRealChannel`. A context that had an opener, or whose group
  has other top-level windows (popups it opened), is kept, and OnStartRequest applies the
  overrides in place. The module's JS navigation hooks (`nsITraceableChannel`, `deferApply`,
  `OnHistoryGotoIndex`) are deleted.
- **Reason:** the JS path was a race won every time it was measured but with no guarantee, and on
  navigations that keep one context the old page's `unload`/`pagehide` could read the new zone
  (`docs/timing.md`). Replacing the context means the old document keeps its own while it
  unloads. Replacing a context with an opener would sever `window.opener` (OAuth popups and the
  like), so those keep the in-place path and its old-page leak.
- **Evidence:** read in 153.9.0esr (`DocumentLoadListener.cpp` 1955-2062,
  `ProcessIsolation.cpp` 694 and 886-908); the patch's test and the `timing` test measure it.

## 2026-12-27: E4 without new BrowsingContext fields
- **Decision:** E4 (`engine/0004-geolocation-override-delivery`) keeps Firefox's per-process
  geolocation service override, set by the `GeoSpoofGeo` actor from sharedData, and changes
  `Geolocation.cpp` and `BrowsingContext::SetGeolocationServiceOverride` so that an override
  behaves like a current position: positions are stamped at delivery, a tab's existing
  `watchPosition` callers move to the override when it is set, and requests the override answers
  never start the real device. Blueprint 4.4's synced fields are not added. Prompt-free
  geolocation (prompt mode `none`) is not done. (Done since 2026-12-28 as E14, without fields
  either: "The browser asks for location by default; turned off, Geolocation answers spoofed tabs".)
- **Reason:** the actor already sets the override before the page's first script
  (`DOMWindowCreated`) and sharedData is flushed before the content process is told to create the
  document, so synced fields would add ordering we already have. New fields in
  `BrowsingContext.h` would recompile most of the tree on every rebuild and rebase. The prompt
  needs a way to pass the mode to content and a `permissions.query` change; it is a UX
  difference (Firefox's own prompt), not a wrong value.
- **Evidence:** read in 153.9.0esr (`Geolocation.cpp` 395-520, 990-1040); the patch's test.
  The sharedData key is now the top context's id, so a page in the back/forward cache keeps its
  own position.

## 2026-12-27: E5b by restarting the service worker, not by an update message
- **Decision:** when a policy change gives a running service worker another identity, the engine
  module calls `nsIServiceWorkerInfo.terminateWorker()`; Firefox starts it again on its next
  event, and E5 gives it the new overrides then. No IPC message for running service workers.
- **Reason:** Firefox already stops idle service workers after about 30 s, so a stop is normal
  service worker behaviour, and it needs no change to `PRemoteWorker`. The cost (inferred): the
  worker loses its in-memory state when the user changes location, and an event in flight at that
  moment can be cut off.
- **Evidence:** read (`dom/interfaces/base/nsIServiceWorkerManager.idl` 110); measured by
  `runtime-switch` (the service worker is asked after each change).

## 2026-12-27: E6 puts the language list in languageOverride
- **Decision:** `BrowsingContext.languageOverride` may hold a comma-separated list. The first
  tag (`LanguageOverrideLocale`, `dom/base/LanguageOverride.h`) is the realm locale and
  `navigator.language` (window, workers, shared workers); the list is `navigator.languages`, SVG
  `systemLanguage` and `Accept-Language` with Firefox's own q-values (`PrepareAcceptLanguages`).
  The engine module writes `languages.join(",")`. No new `AcceptLanguagesOverride` field.
- **Reason:** `Navigator::GetAcceptLanguages` already splits the field on commas, so the list
  reaches every reader that matters by changing the few that need one locale; a new synced field
  would recompile most of the tree. WebDriver BiDi's `emulation.setLocaleOverride` writes one tag
  and behaves as before.
- **Evidence:** read in 153.9.0esr (`Navigator.cpp` 354-400, `nsHttpHandler.cpp` 789,
  `netwerk/base/rust-helper/src/lib.rs` for the q-values); the patch's test.

## 2026-12-27: E7 in FetchDriver, for fetch() only
- **Decision:** a worker's `fetch()` takes the worker's language override (read on the worker
  thread when the fetch starts) and `FetchDriver` sets `Accept-Language` before the Request's own
  headers. ESR 153 sends worker fetches over PFetch to the parent, so the value travels in
  `FetchOpArgs.acceptLanguageOverride`; the main-thread runnable path carries it too. It is never
  added to the Request's headers, so a service worker intercepting the request doesn't see it.
  `XMLHttpRequest`, `importScripts`, `EventSource` and `WebSocket` from workers are not changed.
- **Reason:** worker requests have no `BrowsingContext`, so `HttpBaseChannel::Init` sends the
  pref value. `fetch()` is the one the leak suite measures and the one scripts use most; the
  others are a known gap (inferred, not measured).
- **Evidence:** measured on the unpatched build: the dedicated worker's fetch sent
  `en-US,en;q=0.9` with a `fr-FR,fr` override (the patch's test).

## 2026-12-27: E8 (browser strings) is not done
- **Decision:** `validationMessage` and other strings the browser writes stay in the build's UI
  language (English).
- **Reason:** it needs the language's string files in the build and a per-document choice of
  bundle; blueprint 4.4 didn't estimate it. The extension's own docs rate it a weak signal.
- **Evidence:** measured: `validationMessage` English with `fr-FR` (`runtime-switch`).

## 2026-12-27: Engine patch tests run with `mach test` on the branded build
- **Decision:** each engine patch's browser-chrome test is run with
  `scripts/mach.sh test <path>`; no manifest key or harness change was needed for mochitests.
- **Evidence:** measured: the 7 patch tests ran on the unpatched build (27 failures, as expected)
  and on the patched build (59 passed, 0 failed).

## 2026-12-27: A policy change resolves an in-flight navigation's destination, not currentURI
- **Decision:** the engine module remembers the URL `applyToContext` applied an identity for
  until that context's first real document exists (`window-global-created`), and a policy change
  re-resolves that URL rather than the context's `currentURI`.
- **Reason:** in the full `timing` run, the first page after a restart (`chain-nobidi`) read the
  real zone 1 of 41 times, twice in a row: the add-on's startup push re-applied identities while
  the navigation's new context still showed `about:blank`, which resolves to no identity, and
  cleared the zone E3 had just set.
- **Evidence:** measured: 1/41 wrong in two full runs before, 0/41 in two full runs after.
  The cause is inferred from the order of events; the fix is what changed.

## 2026-12-27: native-surfaces records recursion depth but doesn't assert it
- **Decision:** the test reports recursion depth with GeoSpoof on, off and in stock ESR, and
  asserts only `toString`, call cost and the absence of extension URLs.
- **Reason:** between two launches of the same build, plain recursion depth moved 9% and
  `getTimezoneOffset` recursion 2.6%, more than one wrapper frame could change it; a threshold
  would test that noise. GeoSpoof Browser runs no script in pages, so there is no wrapper to find.
- **Evidence:** measured: two full runs, 2026-12-27 (values in the leak report's notes).

## 2026-12-27: The engine follows the built-in add-on's enabled state
- **Decision:** the engine module registers an AddonManager listener once the first window is up
  and checks the built-in add-on at `browser-delayed-startup-finished`. When `browser@geospoof.com`
  is disabled, uninstalled or missing, the module clears its policy, resets every open tab and
  service worker to the real values, deletes `engine-policy.json`, and refuses `setPolicy` until
  the add-on is enabled again (`onEnabling`); the add-on sends its policy when it starts.
- **Reason:** the policy loads at `profile-after-change`, before any add-on starts, so a user who
  disabled GeoSpoof in about:addons kept a spoofed identity in every tab with no UI left to change
  it. Fail toward the real values: turning GeoSpoof off must restore them, as in the extension.
  Troubleshoot Mode doesn't disable it: built-in add-ons run in safe mode
  (`canRunInSafeMode`, `XPIProvider.sys.mjs` 325-338), so the policy stays there.
- **Evidence:** review finding 1, 2026-12-27 (read: no listener existed); measured:
  `test_geospoof_addon_off.js` (disable, refused `setPolicy`, enable, uninstall, startup check with
  the add-on missing and with it active).

## 2026-12-27: Release builds enforce add-on signing (`MOZ_REQUIRE_SIGNING=1`)
- **Decision:** `mozconfigs/macos-release.mozconfig` sets `MOZ_REQUIRE_SIGNING=1`, so
  `extensions.experiments.enabled` and `xpinstall.signatures.required` are constants, as in
  Firefox Release. Local development builds keep ESR's default (both are prefs). The trust
  boundary is described by who can run privileged code and who can write the profile
  (`SECURITY_AND_MAINTENANCE.md`, blueprint 4.6), not by the `callerId` check, which stays as a
  filter on GeoSpoof's own parent script.
- **Reason:** on ESR, `require_signing` is false (`toolkit/moz.configure` 2034), so about:config,
  a `user.js` or an enterprise policy can turn on experiments or unsigned add-ons, and then any
  add-on runs chrome code and can call the engine module with any caller id. Making the prefs
  constants closes that for every user who hasn't got chrome access some other way. The cost:
  users can't install unsigned add-ons, which is Firefox Release's behaviour; stock ESR allows it.
  The built-in add-on is privileged by its location (`app-builtin-addons`), so it is unaffected.
- **Evidence:** read in 153.9.0esr (`toolkit/moz.configure` 2032-2043, `AddonSettings.sys.mjs`
  103-116, which keeps the pref live under `Cu.isInAutomation`, so Mozilla's harness still works);
  review finding 3, 2026-12-27. **Not built yet**: the release step's first build must run the
  leak suite against it.

## 2026-12-27: Every content process holds every tab's spoofed position
- **Decision:** keep `publishGeo()` writing the whole context-id → position map to
  `Services.ppmm.sharedData` for now. Recorded as a known trade-off.
- **Reason:** the `GeoSpoofGeo` child needs a synchronous read at `DOMWindowCreated`, before the
  page's first script, and sharedData is broadcast to every content process. So a site's process
  holds the positions of unrelated tabs, per-site locations included. They are values the user
  chose, not the real position, but a compromised renderer could link two sites' per-site
  identities. Keying the data per process would need a per-process channel that is still ordered
  before the document exists; the planned E4 synced fields (blueprint 4.4) would remove the map
  altogether, and are the better fix if this matters.
- **Evidence:** read (`GeoSpoofEngine.sys.mjs` `publishGeo`); review finding 4, 2026-12-27.

## 2026-12-27: A rejected policy isn't shown in the popup yet
- **Decision:** blueprint 4.7 is corrected: the bridge keeps `setPolicy`'s error
  (`getEngineBridgeState()`) and retries on the next change, but the popup doesn't show it. A
  popup status line is follow-up work for the extension UI.
- **Reason:** showing it changes the extension's popup, a UI decision beyond the review fix, and
  a rejection needs a bug to happen: the bridge builds the policy with the same code the engine
  validates against (`buildPagePayload`, the bundled resolver's `invalidSettingsField`). Until
  then a rejection shows the new location in the popup while pages keep the old one.
- **Evidence:** read: `getEngineBridgeState()` is used only by `bridge.test.ts`; review finding 5.

## 2026-12-27: `capabilities` in `getState()` is reserved
- **Decision:** `getState().capabilities` stays `[]`; the blueprint and `types.d.ts` say it is
  reserved and nothing reads it.
- **Reason:** nothing in the popup reads it, and filling it truthfully needs the build to record
  which engine patches it applied. Add it with the popup feature that needs it.
- **Evidence:** review finding 8, 2026-12-27.

## 2026-12-27: `prepare-tree.sh --replace` refuses to delete unexported work
- **Decision:** besides uncommitted changes, `--replace` refuses when a work-tree commit after
  `upstream-<version>` exports differently from its file in `patches/`, when a commit has no
  `GeoSpoof-Patch:` line and isn't an `additions:`/`branding:` commit, or when the tree's copy of
  an `additions/` file differs from both the repo's and the copy the script made.
- **Reason:** those commits were deleted without a warning (review finding 6).
- **Evidence:** measured 2026-12-27 with the guard on its own: it passed on the current tree,
  and refused a commit without the line, an edited additions file, and a changed patch file.

## 2026-12-27: Two leak-matrix entries for gaps that were only in this log
- **Decision:** `worker-other-accept-language` (a dedicated worker's `XMLHttpRequest`,
  `importScripts`, `EventSource` and `WebSocket`, measured by `runtime-switch`) and
  `opener-navigation-old-page` (the leaving page's `pagehide`/`unload` when a popup that keeps its
  opener navigates cross-site, measured by `popup-about-blank`) are in `tests/leak-matrix.json`, so
  the generated leak report lists them. The README says E7 covers `fetch()` only.
- **Reason:** the E3 and E7 entries above named both as gaps, inferred; the report showed only what
  the suite measured (review finding 2).
- **Evidence:** measured 2026-12-27: all four worker requests sent the real `en-US,en;q=0.9` with a
  `fr-FR` identity (E7's inference confirmed). In the opener case, over two full runs, the leaving page's
  `unload` read its own zone 10 of 10 each time (the E3 entry's "old-page leak" was not seen), but its
  `pagehide` beacon arrived only 0 and 1 times of 10, as in the `timing` test's `nostore-unload`
  kinds, so `pagehide` is barely measured there.
  Inferred: with the context kept, the order is set by IPC, not guaranteed by E3.

## 2026-12-27: The goal is no tell inside the browser

- **Decision:** the long-term bar is that a page can't tell GeoSpoof Browser set to a place from
  stock Firefox ESR on a computer really there, network and hardware aside. It replaces the earlier
  wording that the browser "stays detectable in principle". Public claims still follow what was
  measured.
- **Reason:** the maintainer's statement of why the browser exists.
- **Evidence:** none; this is a target. Known gaps are in `docs/leak-report.md`.

## 2026-12-27: GeoSpoof Browser is free
- **Decision:** GeoSpoof Browser is free to download and use (the maintainer, 2026-12-27).
- **Reason:** a free browser fits the company's ethos. (Reworded for publication,
  2026-12-29.)
- **Evidence:** none; this is a product decision.

## 2026-12-28: E7 covers every worker request, not only fetch()
- **Decision:** supersedes "E7 in FetchDriver, for fetch() only". `WorkerPrivate` keeps the
  `Accept-Language` its language override gives (navigator.languages with Firefox's q-values),
  under its mutex so main-thread code can read it, and every worker request with no
  `BrowsingContext` sets it on the channel before the request's own headers: `fetch()`,
  `XMLHttpRequest` (and each redirect), `importScripts` and module imports (a redirect sink sets it
  on each hop, then hands the redirect to the load group's sink), `EventSource` (each connection
  and redirect), `WebSocket` (a new `PWebSocket` `AsyncOpen` argument, set again on a redirect),
  the script of a shared or nested worker, and a service worker's script, which the parent fetches
  with the languages `nsIEmulationPolicy.workerOverridesFor` gives its principal (as E5 does for
  its `navigator.languages`). A header the page sets itself still wins. With no override nothing
  changes. Three leak-matrix entries were added for what the suite didn't measure:
  `shared-worker-other-accept-language`, `worker-redirect-accept-language` and
  `worker-script-accept-language`.
- **Reason:** each of these sent the real list while the worker's `navigator.languages` said
  otherwise, which a site's own server sees with no script at all. Rejected: setting
  `loadInfo.associatedBrowsingContextID` on these requests so `HttpBaseChannel::Init` finds a
  context (anti-tracking, storage-access and local-network-access code read that field, so stock
  behaviour would change), and a new `LoadInfo` field (`nsILoadInfo.idl` and the positional
  `LoadInfoArgs`: a near-full rebuild and a larger diff in shared code).
- **Not covered (inferred, read):** the redirect hop of a script a service worker imports, when
  the parent fetches it again during an update check (`ServiceWorkerScriptCache` has no redirect
  hook; a service worker's main script can't redirect).
- **Evidence:** measured. The patch tests failed first on the E1-E7 build: 14 failures (all four
  request kinds and three redirects, dedicated and shared workers), then 3 (shared, nested and
  service worker scripts) on the build before the script part; now
  `browser_geospoof_worker_accept_language.js` 58/0 and
  `browser_geospoof_sw_script_accept_language.js` 2/0. Leak suite 2026-12-28: all five worker
  entries spoofed. E7 is 256 lines of code (was 55), the engine total 647.

## 2026-12-28: A worker's CORS preflight sends the worker's override
- **Decision:** adds to "E7 covers every worker request". Where E7 sets a worker's override on a
  `fetch()` or `XMLHttpRequest` channel (`FetchDriver::SetRequestHeaders`,
  `XMLHttpRequestMainThread::InitiateFetch`), it also records the value as a channel property
  through `nsCORSListenerProxy::SetPreflightAcceptLanguage`. `HttpChannelChild` sends it to the
  parent in `CorsPreflightArgs` (a new `acceptLanguage` field, also on a redirect), and
  `nsCORSListenerProxy::StartCORSPreflight` sets it as the `OPTIONS` request's `Accept-Language`.
  The property is copied to a redirect's channel with the rest of the property bag. A header the
  page set is never sent on a preflight, as in stock Firefox. With no override nothing is recorded
  and the preflight is stock's.
- **Reason:** a preflight is a new channel built from a clone of the request's `LoadInfo`, so for a
  worker it has no `BrowsingContext` and `HttpBaseChannel::Init` gave it the real list, while the
  request after it sent the override. A document's preflight takes the override from its context,
  so only GeoSpoof Browser sent two lists, and the API server saw it with no script (review
  2026-12-28, MEDIUM 1). Rejected: copying the request's `Accept-Language` to the preflight (it may
  be one the page set, which stock never sends there); asking `nsIEmulationPolicy` for the
  worker's principal in the parent (a worker in a cross-site iframe takes the top page's override,
  which the policy for its own principal doesn't give); a `LoadInfo` field (rejected above).
- **Not covered (read, unmeasured):** WebTransport, from pages and workers alike: its session
  channel has no `BrowsingContext` either (`docs/gap-audit.md`, gap 12).
- **Evidence:** measured. Before the change, on the E1-E7 build:
  `browser_geospoof_worker_accept_language.js` failed 6 of 115 (the dedicated and shared workers'
  `fetch()`, `XMLHttpRequest` and author-header preflights sent `en-US,en;q=0.9` under
  `fr-FR,fr`; the document's sent `fr-FR,fr;q=0.9`, which confirms stock's behaviour), and the leak
  suite's new `worker-preflight-accept-language` measured real (runtime-switch 03:41:55Z: all four
  preflights `en-US,en;q=0.9` at Paris). After, on a build from
  `prepare-tree.sh --replace`: the patch test 115/0 (headless), the other seven patch tests
  59/0, the engine's three xpcshell tests passed, and the full leak suite passed (04:35:47Z) with
  `worker-preflight-accept-language` spoofed (all four `fr-FR,fr;q=0.9`). E7 is 314 lines of code
  (256 before this), the engine total 705.

## 2026-12-28: Correction: about:addons doesn't list the built-in add-on
- **Decision:** the docs no longer name about:addons as the way to turn GeoSpoof off. The engine's
  add-on-off handling (2026-12-27) stays: it covers privileged code that disables the add-on with
  `allowSystemAddons`, a failed start and a build without it.
- **Reason:** review LOW 1 (2026-12-27): `app-builtin-addons` is a hidden location.
- **Evidence:** measured on the branded build (a one-off script of the 2026-12-27 gap audit, not
  published): the extension view lists nothing, AddonManager reports the add-on `hidden` and
  `isBuiltin`, and a plain `addon.disable()` throws "Cannot disable system add-on". Whether an
  enterprise policy can block it was not tried.

## 2026-12-28: A save interrupted by a disable leaves no policy file
- **Decision:** after `setPolicy` awaits the write, it checks `addonActive` again; if the add-on
  went off meanwhile it deletes the file and rejects.
- **Reason:** review LOW 3: `deactivate()` deleted the file before the write landed, so the next
  start applied the policy until `checkAddon()` ran.
- **Evidence:** measured: the new xpcshell task failed on the old module ("no saved policy after
  the interrupted save - false == true") and passes now (16 tasks, 141 checks, 0 failures).

## 2026-12-28: After a disable, an open tab's geolocation times out (found, not fixed)
- **Decision:** `addon-disabled-live-tab` (review LOW 4's test) is `partial` in the matrix until
  the cause is found. Zone, language list and `Accept-Language` go back to the real values within
  3 ms; `getCurrentPosition` in the same tab times out, and again 3 s later.
  **Changed the same day** (review LOW 2: `partial` also absorbed a tab that stayed spoofed): the
  zone in the page, iframe and workers, the language list and `Accept-Language` going real are
  hard cases in `runtime-switch`, as is a position that is still GeoSpoof's. The entry covers only
  the position and is `known-gap` while it times out (runtime-switch 03:41:55Z, 72/72 cases).
- **Reason:** a one-tab reduction gets the real position every time, so the cause isn't known;
  fixing it blind could break E4. Possibly the same fault as E4's intermittent
  `test_existing_watch_follows_the_override` timeout (a watch that never gets the real position
  after an override; 1 of 4 runs, 2026-12-28), inferred from the symptom only.
- **Evidence:** measured: three `runtime-switch` runs, 2026-12-28; the reduction is a
  one-off script of the 2026-12-27 gap audit (not published), 4 of 4 real positions.
- **Follow-up, 2026-12-30: the cause was the test, not the engine.** `runtime-switch` read the
  position in a tab that had been in the background since its per-site part opened the a.test tab
  (`document.hidden` true, measured). Firefox gives a hidden document no position from the device:
  `Geolocation::Update` returns early for a hidden or not fully active document and leaves its
  requests waiting (read), and Mozilla's ESR 153.9.0 times out there too (measured, below). Brought
  to the front, the same tab got the real position at once (measured). The test now selects the tab
  before the disable, and `addon-disabled-live-tab` is spoofed; the engine doesn't change.
  `browser_geospoof_addon_disabled_geo.js` (the engine module's browser tests) repeats the leak
  test's order of events in Mozilla's harness and passes on the unchanged build: a tab in front gets
  the real position after the disable, a tab in the background waits as Firefox's does and gets it
  once selected. E4's intermittent `test_existing_watch_follows_the_override` timeout isn't explained
  by this, since that test's tab is selected (read). Looking for the cause found a difference that is
  real, `geo-hidden-tab` (below). Evidence: runtime-switch 2026-12-30 22:46:49Z (78/78 cases; also 22:37:46Z); the oracle is a one-off script
  (not published), two launches each: stock ESR timed out after 8.1 s in a background tab both times
  and gave the real position once the tab was selected; GeoSpoof Browser with GeoSpoof off did the
  same (8.5 and 8.9 s).

## 2026-12-27: The name is GeoSpoof Browser; the icon stays open; the repo goes public later
- **Decision (the maintainer, 2026-12-27):**
  1. The product name is **GeoSpoof Browser**. It is no longer a working name.
  2. The icon is still open. It should be the browser's own, not the GeoSpoof app's primary logo
     (the placeholder in `branding/assets/icon-1024.png` is that logo, so it gets replaced).
  3. The repo is expected to become public later. Its visibility doesn't change now.
  4. A test build may ask macOS for location access to measure CoreLocation (gap list, gaps 6 and
     11). That measurement is for a later run.
- **Reason:** the maintainer's product decisions.
- **Evidence:** none; these are decisions.

## 2026-12-27: Open source under MPL-2.0

- **Decision:** the browser is free and open source. `LICENSE` is MPL-2.0 and covers every file
  except `extension/` (Apache-2.0). The names and the artwork under `branding/assets/` are
  reserved. Replaces "Licensing per file" above.
- **Reason:** the maintainer: open source fits the company's brand and helps it. The patches are MPL
  anyway, and users of a browser can check what it does.
- **Evidence:** read: the legal research (2026-12-27) recommends MPL-2.0. A lawyer has not yet
  confirmed it.

## 2026-12-27: The icon is the amber pin

- **Decision:** the GeoSpoof pin and shield in two ambers (`#C47825`, `#E9AB50`), as a layered
  Icon Composer file, `branding/assets/AppIcon.icon`, with light and dark backgrounds. Green is the
  app, indigo GPS, amber the browser.
- **Reason:** the maintainer chose it over cobalt (too close to GPS's indigo) and graphite (faint in dark
  mode).
- **Evidence:** none; a design choice.

## 2026-12-28: Agents merge their own green PRs

- **Decision:** `.kiro/merge-policy.json` says `"merge": "agent"`. Squash merge, only when every
  check has passed and GitHub reports the PR mergeable, never `--admin`. Replaces "No merge policy
  file" above.
- **Reason:** the maintainer approved it.
- **Evidence:** none; a decision.

## 2026-12-28: `.kiro/` is local, not in the repo
- **Decision:** `.kiro/` (the agents' steering and `merge-policy.json`) is untracked and listed in
  `.gitignore`. Tracked text no longer sends readers there: it cites `AGENTS.md`, the blueprint or
  the decision entry that states the same rule, or calls the folder the agents' local steering.
  The merge policy ("Agents merge their own green PRs", above) stays in force as a local file.
  Entries above that name `.kiro/` keep their history.
- **Reason:** the maintainer, 2026-12-28: the repo will be public, and the steering is written
  for agents on the build Mac.
- **Evidence:** `git ls-files .kiro` prints nothing; the six files stay on disk in each checkout.
## 2026-12-28: The brand terms are GeoSpoof Browser and Mozilla
- **Decision:** `-brand-product-name = GeoSpoof Browser`, `-vendor-short-name = Mozilla`,
  `trademarkInfo = Firefox is a trademark of the Mozilla Foundation in the U.S. and other
  countries.` Replaces the premise in "Branding is generated from `browser/branding/unofficial`"
  that `-brand-product-name` stays `Firefox`. Strings that would now say something false are hidden:
  by prefs in `branding/geospoof-prefs.js` where a pref exists (More from Mozilla, the mobile-app and
  VPN promos, the private window's Focus and pin promos, CFR, about:welcome, new-tab stories and
  their toggles, Report Broken Site), else by `product/0008-hide-mozilla-promos` (Settings > Home's
  "Support GeoSpoof Browser" sponsored-content group, which has no pref).
- **Reason:** the audit in `docs/mozilla-services.md` ("Strings") found most of the 152 messages use
  the product term to name the browser the user is running ("GeoSpoof Browser blocked 5 trackers"),
  so `Firefox` there called our build Firefox, which Mozilla's trademark guidelines don't allow
  (legal research 2026-12-27, checklist item 4). Every message left using the vendor term names a
  Mozilla service (AMO abuse reports, quarantined domains, Glean, about:processes), so `GeoSpoof`
  there was false ("GeoSpoof is designed by GeoSpoof"). `feeds.system.topstories` was added to the
  plan's list because it is the gate on the "curated by the GeoSpoof Browser family" toggles.
- **Evidence:** read: the audit. Measured 2026-12-28: `browser_geospoof_defaults.js` 24/24 (failing
  run before, 12 and then 1 unexpected), `browser_geospoof_no_support_firefox.js` 6/6 (4 failures
  before), and `stock-parity` 152 fields equal stock ESR with every pref set. Mozilla's
  `browser_homepage_firefox_home_support_firefox.js` now fails on this build (it expects the group).
## 2026-12-28: About, about:license and about:rights describe GeoSpoof Browser (B6)
- **Decision:** `product/0006-about-geospoof`. The About dialog's Terms and Privacy links go to
  `https://geospoof.com/terms` and `https://geospoof.com/privacy`; the "designed by" and
  donate/get-involved lines are replaced by one origin notice ("GeoSpoof Browser is built from the
  open source code of Mozilla's Firefox ESR web browser. GeoSpoof Browser and GeoSpoof LLC are not
  officially associated with Mozilla or its products."); about:rights opens
  `https://geospoof.com/terms`; about:license says GeoSpoof LLC makes the binaries available under
  the MPL 2.0, carries the not-associated and trademark sentences, and gives
  `https://geospoof.com/browser/source` in place of about:buildconfig and Mozilla's build
  instructions. The experimental-build community line (`community-exp`, shown only on a version
  ending `aN`) goes as well, rather than staying as the plan had it, so no build of the dialog links
  mozilla.org and the test can say so without exceptions; `aboutDialog.js` no longer hides the old
  line on such builds.
- **Reason:** legal research 2026-12-27, checklist items 1 and 2. `/browser/source` doesn't exist
  yet: release blocker 8 makes it.
- **Evidence:** measured: `browser_geospoof_about_pages.js` 13 failures before, 13/13 after
  (2026-12-28).
## 2026-12-28: Branding images keep official Firefox's sizes
- **Decision:** `branding/generate.sh` writes every image a page can load from
  `chrome://branding/content/` at the intrinsic size of Mozilla's official branding, read from
  `browser/branding/official` at generation time: the wordmarks in its `viewBox` (`0 0 359 80`,
  our name as text with `textLength`), `about.png` at 300x236 (the icon at 236 px, centred on a
  transparent canvas), the rest at their own sizes. Fixes `docs/gap-audit.md` rank 7.
- **Reason:** the jar.mn marks the folder `contentaccessible`, so a page can read the sizes, and
  stock ESR's differ from what the generator wrote (wordmarks 300x42 against 300x67, `about.png`
  300x300 against 300x236).
- **Evidence:** measured: `stock-parity` with a `branding` field for the 15 images official's jar.mn
  lists failed on those three before and passed with 152 fields equal after (2026-12-28).
## 2026-12-28: The harness keeps its artifacts in the work dir
- **Decision:** `mach_env` sets `MOZ_UPLOAD_DIR=$GSB_WORK/logs/upload`, and `GSB_MOZCONFIG`
  overrides the mozconfig.
- **Reason:** a timed-out mochitest's profiler dump went to `~/Downloads/profile_0_<pid>.json`
  without `MOZ_UPLOAD_DIR` (`tools/profiler/core/platform.cpp`, 2026-12-27). FEAT-002's
  release-mozconfig configure check needs the override.
- **Evidence:** measured: `scripts/mach.sh python` prints both values (2026-12-28).
## 2026-12-28: The release build keeps MOZILLA_OFFICIAL
- **Decision:** `mozconfigs/macos-release.mozconfig` keeps `MOZILLA_OFFICIAL=1`, sets
  `MOZ_TELEMETRY_REPORTING=` empty, and passes `--with-macos-sdk="$GSB_MACOS_SDK"` as the
  development mozconfig does. What `MOZILLA_OFFICIAL` would do for Mozilla is neutralised by prefs
  that apply to every build: the Safe Browsing client id and phishing list, the Terms of Use
  prompt and preonboarding (`branding/geospoof-prefs.js`). `common.mozconfig`'s comment on
  `MOZ_TELEMETRY_REPORTING` is corrected.
- **Reason:** `MOZILLA_OFFICIAL` also turns on release hardening stock ESR has (devtools chrome and
  remote debugging off, `dump()` off, Widevine host verification in `ChromiumCDMAdapter.cpp`, the
  e10s guard in `nsAppRunner.cpp`), so dropping it would make the build differ from the oracle in
  more ways. `MOZ_TELEMETRY_REPORTING` defaults to `MOZILLA_OFFICIAL` (`toolkit/moz.configure`), the
  contradiction the legal research found (checklist item 3). Without the SDK line configure takes
  Xcode's SDK 27.3, which ESR 153's lld rejects. Remaining: Glean's upload code is compiled in under
  official (`gkrust-features.mozbuild`) and off only through
  `datareporting.healthreport.uploadEnabled` false (inferred; check on the first release build).
- **Evidence:** measured: release configure exits 0 with `MOZILLA_OFFICIAL` 1 and
  `MOZ_TELEMETRY_REPORTING` unset in `config.status`; `MOZ_DATA_REPORTING`,
  `MOZ_SERVICES_HEALTHREPORT` and `MOZ_NORMANDY` are 1, as in the development build
  (`docs/mozilla-services.md`, "Release build"). Configure only; no release build yet.
## 2026-12-28: Safe Browsing is off by default
- **Decision:** `browser.safebrowsing.malware.enabled`, `.phishing.enabled`, `.downloads.enabled`
  and `.downloads.remote.enabled` default to false; `browser.safebrowsing.id` is `GeoSpoofBrowser`
  and `urlclassifier.phishTable` the public `googpub-phish-proto,moztest-phish-simple`, should a
  user turn it on. Enhanced Tracking Protection stays on. An interim: the real choice is
  the maintainer's (options A-E in `docs/mozilla-services.md`, "Safe Browsing: the options").
- **Reason:** the build has no Google Safe Browsing key and must not use Mozilla's, so Safe
  Browsing could protect against nothing but Mozilla's built-in test entries while Settings showed
  it on. Off says so. Never Mozilla's client id (legal research, checklist item 7).
- **Evidence:** measured: before, the build fetched no Google list in 120 s (no key, so
  `SafeBrowsing.sys.mjs` skips every Google provider), while stock ESR fetched from
  `safebrowsing.googleapis.com`; after, none either. The page-visible cost is the new leak-matrix
  entry `safe-browsing-test-entries`: a new window on a listed itisatrap.org page loads where
  stock blocks it (known-gap; spoofed before the change); scripts and iframes load in both, as ESR
  classifies only top-level loads. `browser_geospoof_defaults.js` failed before and passes after.
## 2026-12-28: A new leak-matrix entry: safe-browsing-test-entries
- **Decision:** `safe-browsing-test-entries`, measured by `stock-parity` in two launches of its own
  (stock ESR and GeoSpoof Browser) that clear the remote agent's Safe Browsing prefs, so each build
  keeps its own defaults, and blank Google's list URLs, so neither fetches lists.
  `itisatrap.org` resolves to the test server (`network.dns.localDomains`), so nothing leaves the
  machine; a not-listed page on the same host is the control.
- **Reason:** turning a service off must not change what a page sees without the change being
  measured (AGENTS.md rule 3). The remote agent's recommended prefs
  (`remote/shared/RecommendedPreferences.sys.mjs`) turn Safe Browsing off in any browser it
  drives, so the main comparison can't see it, and a probe of scripts and iframes alone, as the
  plan had it, would have read equal in every build.
- **Evidence:** measured: spoofed with Safe Browsing on (both builds block both windows, the
  control loads), known-gap with it off.
## 2026-12-28: No search partner codes (B7)
- **Decision:** `product/0007-search-without-partner-codes`. Every engine built from Mozilla's
  search config, bundled or from Remote Settings, has an empty `partnerCode` and no parameter whose
  `value` or `enterpriseValue` is `{partnerCode}`. Fixed strings that name Mozilla or Firefox stay
  (Bing `form=MOZLBR`, Google `client=firefox`, Wikipedia `sourceid=Mozilla-search` and others,
  listed in `docs/mozilla-services.md` for the letter to Mozilla). Mozilla's four search tests
  that expected the codes expect none.
- **Reason:** the codes credit Mozilla's search agreements, which don't cover this build (legal
  research, checklist item 5). Dropping them at engine construction covers Remote Settings configs
  as well as the bundled dump. The fixed strings select response formats or are plain strings,
  not revenue codes. The search provider can see the change: its result page reads its own URL
  and its server the request, which lack stock ESR's codes (`client=firefox-b-1-e` on Google). That
  is a deliberate difference from stock that the legal requirement forces, recorded in
  `docs/gaps.md` ("Searches carry no partner code"); other sites see nothing.
- **Evidence:** measured: `test_geospoof_no_partner_codes.js` failed before (`pc-test-code`) and
  passes after; `browser_geospoof_defaults.js` found codes on google, bing, ddg, ebay and
  perplexity before and none after. Mozilla's search xpcshell directory, `--sequential`: the same
  56 files fail with and without B7 (found, not fixed). The test's enterprise task was dropped:
  an ESR build is always enterprise, and the harness's `enableEnterprise()` crashes xpcshell on
  this build, in Mozilla's own `test_config_engine_params.js` as well.
## 2026-12-28: Mozilla-account Sync and the Terms of Use prompt are off
- **Decision:** `identity.fxaccounts.enabled` false; `termsofuse.bypassNotification` true and
  `browser.preonboarding.enabled` false in every build.
- **Reason:** Sync stores users' data with Mozilla under Mozilla's terms, which don't cover this
  build, and its sign-in is Mozilla-branded; the prompt asks users to accept Mozilla's terms for
  it (legal research, checklist items 3 and 6). Ask Mozilla before turning Sync back on.
- **Evidence:** measured: `browser_geospoof_defaults.js` failing before, passing after;
  `stock-parity` 152 fields equal with these prefs set.
## 2026-12-28: Delivered positions are unrounded, with a fractional accuracy (gap ranks 2, 11)
- **Decision:** the engine module's `install()` replaces each identity's position with one drawn
  once per raw `(latitude, longitude, accuracy)` per session: a uniform point in a disc of radius
  under 0.5 m, unrounded, and the accuracy plus a fraction in (0, 1) (minus it at the 100 km cap).
  The draws live in a module-level `Map` holding only the current policy's values, so every call
  for one raw value agrees and the extension's precision period, which changes the raw point,
  brings a new draw. The saved policy file keeps the raw values; `buildPagePayload` is untouched.
  `Math.random()` (parent process; no page can observe it). New matrix entry
  `geo-coordinate-precision` (plan decision 8), measured by `geo-first-call-cross-site`.
- **Reason:** a position with the configured 4 decimals and a whole-metre accuracy differs from
  any real fix. Half a metre is below what a page can act on and keeps the point "the set point".
  A per-session draw matches the extension's per-context padding. The real CoreLocation digit
  format is unmeasured (gap 6), so this targets "unrounded and fractional", not a device's format.
- **Evidence:** measured. `test_geospoof_engine.js` `test_natural_positions` failed on the build
  without it (`latitude 35.6762 … 4 >= 7`) and passes with it; the leak entry measured known-gap
  before (0/40, 4/4 decimals, accuracy 90) and spoofed after (40/40, offset 0.23 m, accuracy
  76.07…, first and later calls agree 20/20). `runtime-switch` 72/72 and
  `browser_geospoof_override_delivery.js` 7/7 pass with it.
## 2026-12-28: The language list is Firefox's own (gap rank 3)
- **Decision:** a new engine patch E9 (`engine/0009-default-accept-languages`) adds
  `mozILocaleService.defaultAcceptLanguagesFor(locale)`, which returns the `intl.accept_languages`
  default Firefox ships for any locale through the same `locale_service_default_accept_languages`
  the app locale uses. E6 now takes `"<locale>|<list>"` in `languageOverride`: the part before
  `|` is the realm locale (windows, workers, sandboxes), the part after is `navigator.languages`,
  SVG `systemLanguage` and `Accept-Language`, and `navigator.language` is the list's first tag; a
  single tag or a plain list behaves as before, so WebDriver BiDi is unchanged. The engine module's
  `install()` maps an identity's first tag to a locale Mozilla ships (`SHIPPED_LOCALES` in the new
  `FirefoxLocales.sys.mjs`: the tag, else its language subtag, else none), replaces the list with
  that locale's default and keeps the first tag as the `Intl` locale. Japanese becomes
  `ja-JP|ja,en-US,en`, French `fr-FR|fr,fr-FR,en-US,en`, German `de-DE|de,en-US,en`, British English
  `en-GB,en`; `es-CO` (no Firefox build is `es-CO` or `es`) keeps the identity's own `es-CO,es`,
  as do 118 more of the extension's 247 country locales (`en-AU`, `zh-HK`, `pt-AO`, and every
  language Firefox isn't localized in; listed in `docs/gap-audit.md` rank 3). A same-language fallback
  for them changes those places' `navigator.language` and is left open.
  `scripts/prepare-tree.sh` fails when `SHIPPED_LOCALES` isn't the tree's
  `browser/locales/l10n-changesets.json` keys plus `en-US`, and gained `--check-locales` to run only
  that check (used by `docs/rebase.md`). `runtime-switch` now expects each step's Firefox list
  (`navigator.language` the list's first tag, the `Intl` locale the custom locale, worker and
  service-worker `Accept-Language` equal to the list's header rather than starting with the
  locale): a changed contract, not a loosened test.
- **Reason:** Mozilla's Japanese build reports `navigator.language` "ja" and
  `["ja","en-US","en"]` while its `Intl` locale is `ja-JP`; the old one-list override could only
  give `ja-JP` and `["ja-JP","ja"]`, which no Firefox build sends. A method on Firefox's own table,
  rather than a copy of it, can't drift on a rebase; the shipped-locale list can, so it is checked.
- **Evidence:** measured by `language-parity` against R1 (`docs/gap-audit.md`), `TZ=Asia/Tokyo`: before,
  7 of 9 fields differed (known-gap); after, all 9 equal (spoofed). E9's xpcshell test, E6's
  browser test and the engine module's xpcshell test each failed first. Other languages' `Intl`
  locale in Mozilla's builds is unmeasured (only Japanese has a reference build). Engine budget:
  E6 74 → 116 code lines, E9 13, total 760 of 1,500.
## 2026-12-28: A new leak-matrix entry: language-list-firefox-default
- **Decision:** `language-list-firefox-default`, measured by the new `language-parity` test:
  `navigator.language`, `navigator.languages` and the `Intl` locale in a page with no `lang` and in
  a dedicated worker, and the `Accept-Language` of the navigation and of a `fetch()` from each, at
  Tokyo with the language "match", compared with Mozilla's Japanese ESR 153.9.0 (R1) launched with
  `TZ=Asia/Tokyo` (the `Browser` launcher gained an `env` option for it). Browser-written strings
  (gap rank 1, E8) are not compared.
- **Reason:** plan decision 8; gap rank 3 had no leak test, so a regression would go unseen.
- **Evidence:** measured: known-gap on the build without E9 (2026-12-28 06:50Z), spoofed with it.
## 2026-12-28: Unlabelled CJK text and xsl:sort follow the language override (gap ranks 9, 10)
- **Decision:** two engine patches. E10 (`engine/0010-unlabelled-text-font-language`): a virtual
  `FontVisibilityProvider::GetLanguageOverrideCJKLang` (default: none) that `nsPresContext`
  implements from its document's top browsing context's `languageOverride` (the list after `|`,
  first CJK tag), read on the main thread outside a Servo traversal, the last answer kept for style
  threads; `gfxFontGroup::WhichPrefFontSupportsChar` puts it first, as `intl.accept_languages`
  would, when the text's own language isn't CJK. E11 (`engine/0011-xslt-sort-language`):
  `txNodeSorter` gives an `xsl:sort` with no `lang` (always, since upstream never copies the
  attribute's value; left as stock) the locale of the source document's top override, or its
  window's for a document without a browsing context (DOMParser), when fingerprinting resistance
  is off; no override, the app locale as before.
- **Not covered (inferred, from reading the code):** Latin text's default font stays stock's
  (Mozilla's Japanese build picks the `ja` group's default fonts for unlabelled text; its Latin
  widths measured equal to English in the gaps run, but other glyphs were not compared); an
  OffscreenCanvas in a worker (its provider has no override); a font group that already picked a
  CJK fallback before the override changed; and for an override with no CJK language, the CJK
  order still starts with any CJK language in the real `intl.accept_languages`.
- **Reason:** both read the real language where a page can measure them (TorZillaPrint does).
  The plan asked for CJK fallback only, which is what an English build with Japanese first in its
  languages does (R3 in the gaps run), so Latin layout can't drift from stock.
- **Evidence:** measured. `language-parity`: before, sans-serif and system-ui widths 209.67 and
  canvas 131 against R1's 208, 208 and 130, sort `a,z,α,я,あ,漢,` against R1's `a,z,あ,漢,α,я,`
  (stock English ESR equals the unpatched build in all four). The patch tests
  (`browser_geospoof_cjk_fallback.js`, `browser_geospoof_xslt_sort.js`) failed on the build without
  the patches and pass with them. Their first versions reloaded the tab after setting the
  override by hand; the engine module's navigation policy then saw an override it hadn't applied
  and reset it (`currentKey` reads "?"), so they set it and load a new frame instead, and the
  failing run was repeated on a build without the two patches (2026-12-28). Engine budget: E10
  50, E11 28, total 838 of 1,500.
## 2026-12-28: Two leak-matrix entries: unlabelled-cjk-font and xslt-sort-language
- **Decision:** `language-parity` also reads, on the same page, the width of unlabelled Japanese
  text in sans-serif, system-ui and a canvas's default font (`unlabelled-cjk-font`) and the order
  of an `xsl:sort` without `lang` through `XSLTProcessor` (`xslt-sort-language`), compared with R1.
  It launches stock English ESR (`TZ=Asia/Tokyo`) as well: each comparison fails unless R1 differs
  from stock there, so a Mac whose fonts or collation can't tell the languages apart fails rather
  than passes.
- **Reason:** plan decision 8; gap ranks 9 and 10 had no leak test.
- **Evidence:** measured known-gap on the build without E10 and E11 (2026-12-28 07:17Z, 14/18
  cases), spoofed with them.
## 2026-12-28: The Safe Browsing key goes in at configure time, only when the file exists
- **Decision:** GeoSpoof LLC's Google Safe Browsing API key lives in
  `~/.config/geospoof-browser/safebrowsing.key` (mode 0600) on the build machine, never in the
  repo. `mozconfigs/common.mozconfig` passes `--with-google-safebrowsing-api-keyfile=<file>` when
  `GSB_SAFEBROWSING_KEYFILE` (default that path) names a non-empty file; set it empty to build
  without. No file means no option: the build is round two's, with Safe Browsing off.
  `scripts/build.sh` prints `Safe Browsing key: yes|no`, never the value.
- **Reason:** Mozilla's own builds take their keys the same way (`build/moz.configure/keyfiles.configure`,
  `toolkit/moz.configure` `simple_keyfile("Google Safebrowsing API")`), so the value reaches
  `AppConstants.MOZ_GOOGLE_SAFEBROWSING_API_KEY` with no patch. A public clone without the key
  still builds and still tells the truth in Settings.
- **Evidence:** measured 2026-12-28: `GSB_SAFEBROWSING_KEYFILE= scripts/mach.sh configure` exited 0
  with `checking for the Google Safebrowsing API key... no`; `scripts/mach.sh configure` exited 0
  with `... yes`. Google answered 200 to `v4/threatLists` and `v5/hashLists` with the key
  (the round-three run's saved responses, not published).
## 2026-12-28: The Safe Browsing key never leaves the key file and the objdir
- **Decision:** `scripts/check-key-absent.sh <path>…` (or `-` for piped text such as
  `git diff main`) reads the key file and prints only how many files contain the key and their
  names, exiting 1 when any does. It runs on `$GSB_WORK/logs`, the task's artifact directory,
  `tests/leaks/results/` and `git diff main` before every commit after a keyed build, and on a PR
  body before the merge. curl gets the key through `-K -` on stdin, never argv or a file. Nothing
  from the objdir, `config.status`, `omni.ja` or the built app is copied anywhere, and
  `browser.safebrowsing.debug` is never set (it logs the formatted update URL,
  `SafeBrowsing.sys.mjs` `updateProviderURLs`).
- **Reason:** the key is GeoSpoof LLC's and bound to its Google Cloud project; the repo goes
  public. Anyone with the built app can read it (as with every browser's keys), but it must not
  be published by us in source, logs or reports.
- **Evidence:** the script found a planted dummy key in a test directory and through stdin
  (exit 1), and reported 0 files for the work dir's logs and the artifact directory (measured
  2026-12-28).
## 2026-12-28: A new leak-matrix entry: safe-browsing-google-lists
- **Decision:** `safe-browsing-google-lists`, measured by `stock-parity` in two launches of its own
  (stock ESR and GeoSpoof Browser) that clear the remote agent's Safe Browsing values and keep
  Google's list URLs, so each build fetches Google's lists with its own key. The test waits up to
  180 s for `browser.safebrowsing.provider.google5` (or `google4`) `.lastupdatetime`, then opens
  Google's test pages (`testsafebrowsing.appspot.com/s/malware.html`, `/s/phishing.html`,
  `/s/unwanted.html`) and the site's front page (the control) in new windows and reads each
  window's `documentURI` in chrome. Spoofed means equal to stock, which blocks all three. A build
  without a key reports known-gap with "built without a Safe Browsing key". These launches turn
  off chrome console output and never log URLs, and a case checks the run's logs for the key
  (found / not found only).
- **Reason:** `safe-browsing-test-entries` uses entries built into Firefox and fetches nothing, so
  it can't show whether Google's lists arrive with GeoSpoof LLC's key.
- **Evidence:** measured 2026-12-28 15:30Z on round two's build (no key): known-gap, stock blocked
  all three (`malwareBlocked`, `deceptiveBlocked`, `unwantedBlocked`) after its lists updated through
  google5 in 88 s, ours loaded all three and never fetched; the control loaded in both; 6/6 cases.
## 2026-12-28: Safe Browsing is on exactly when the build has a key
Supersedes "Safe Browsing is off by default" (option B in `docs/mozilla-services.md`, "Safe
Browsing: the options").
- **Decision:** `branding/geospoof-prefs.js` stops setting the four checks false (it isn't
  preprocessed, so it can't test the key). `GeoSpoofEngine.sys.mjs` `startup()` (category
  `profile-after-change`, before BrowserGlue's idle-task `SafeBrowsing.init`) writes
  `safeBrowsingDefaults(AppConstants.MOZ_GOOGLE_SAFEBROWSING_API_KEY)` to the default branch: with
  no key (empty or `no-google-safebrowsing-api-key`) malware, phishing, downloads and
  downloads.remote are false, as in round two; with a key malware and phishing keep Firefox's
  defaults (true) and only the two download checks are false. A user's own setting wins either way.
  `browser.safebrowsing.id` stays `GeoSpoofBrowser` and `urlclassifier.phishTable` Google's public
  `googpub-phish-proto`. `provider.google4.lists` and `google5.lists` name only
  `googpub-phish-proto,goog-malware-proto,goog-unwanted-proto`. The phishing report and the
  "this isn't a deceptive site" links point at Google's own forms
  (`safebrowsing.google.com/safebrowsing/report_phish/?url=` and `/report_error/?url=`), not
  Mozilla's redirects.
- **Reason:** the maintainer created GeoSpoof LLC's own key (2026-12-28). Downloads stay off because the
  key can't fetch `goog-badbinurl-proto` (v4 doesn't list `MALICIOUS_BINARY`; v5 `mwb-4b` answers
  404), and the download-reputation endpoint (`sb-ssl.google.com/safebrowsing/clientreport/download`)
  isn't in Google's public v4 or v5 API reference (read). Mozilla's report URLs redirect to Google
  with `tpl=mozilla` (which says the report came from Firefox) or to stopbadware.org, which didn't
  answer (measured). Lists the key can't fetch would only fail on every update.
- **Evidence:** measured 2026-12-28. Google: 200 for `v4/threatLists` and `v5/hashLists`, macOS
  lists malware, social engineering (public) and unwanted software; Google's two forms 200.
  `test_geospoof_engine.js` `test_safe_browsing_defaults` failed before (no helper) and passes;
  `browser_geospoof_defaults.js` failed 46/9 on round two's build and passes 55/0 on the keyed
  build. `node tests/leaks/run.mjs stock-parity` on the keyed build (16:37:25Z, 7/7 cases):
  `safe-browsing-google-lists` and `safe-browsing-test-entries` equal to stock (spoofed; before:
  known-gap), GeoSpoof Browser's lists updated through google5 in 9 s, Google's malware, phishing
  and unwanted test pages blocked, the control loaded, the key in neither log; `stock-parity`
  152 fields equal. The keyless path, measured 2026-12-29 on an incremental build with
  `GSB_SAFEBROWSING_KEYFILE=` (configure "... key... no", `AppConstants` holding Mozilla's
  `no-google-safebrowsing-api-key` placeholder): `run.sh --smoke` passed,
  `browser_geospoof_defaults.js` passed 55/0 ("This build has no Safe Browsing key", the four
  checks false on the default branch), and `stock-parity` (02:06:38Z, 7/7 cases) measured
  `safe-browsing-test-entries` and `safe-browsing-google-lists` known-gap: Google's three test
  pages and the two built-in entries loaded where stock blocked them, and no list was fetched.
  The keyed build was then rebuilt and measured again.
## 2026-12-28: No promotion in the built-in popup (X4)
- **Decision:** extension patch X4 (`extension/patches/X4-popup-no-promotions.patch`, edits
  `src/popup/index.ts` only, under `__GEOSPOOF_BROWSER__`) removes from the built-in add-on's popup
  `#iosPromoLink` (App Store link to GeoSpoof's paid iOS app), `#vpnPromoLink` (the Proton VPN
  affiliate slot, hidden but present), `#coffeeRow` (donation), `#reviewLink` with the separator
  before it and `#reviewDialog` (a review request for a store listing the built-in add-on doesn't
  come from), and the `.ecosystem-link` row once it is empty. Their handlers find nothing and do
  nothing. The Need help and Verify links stay: they are help, not promotion. Chrome, Safari and
  Firefox builds of the extension are unchanged (the define is false there and in Vitest).
- **Reason:** GeoSpoof Browser is free and built for non-commercial use ("GeoSpoof Browser is
  free"), which is also what Google's Safe Browsing terms ask of a key's use.
- **Looked through the rest of the browser (read 2026-12-28):** the popup's onboarding dialog has
  no links; the Pro notes are Safari-only (`proLocked = __SAFARI__ && …`); the About pages (B6)
  link only to `geospoof.com/`, `/browser/source`, `/privacy` and `/terms`. The new tab's default
  top sites are Mozilla's (`DefaultSites.sys.mjs`: Wikipedia, YouTube, Reddit, a regional news
  site, and addons.mozilla.org in some regions) with sponsored tiles off, and the default
  bookmarks are Mozilla's (`default-bookmarks.html`: support.mozilla.org and mozilla.org pages);
  both are as in stock ESR, nothing paid and nothing of GeoSpoof's, so they stay.
- **Not changed (the maintainer's call):** the Need help and Verify links go to geospoof.com, whose
  pages also sell GeoSpoof's iOS app.
- **Evidence:** `browser_geospoof_popup.js` (new) failed on round two's build (measured
  2026-12-28: the App Store link rendered and all five ids were present, 6/8) and passes with X4
  (below).
## 2026-12-28: Stock ESR's position can time out in stock-parity (found, not fixed)
- **Decision:** none yet; recorded so the next failure isn't read as a GeoSpoof regression.
- **What happened:** `node tests/leaks/run.mjs stock-parity` at 17:39:07Z failed 6/7: in the stock
  ESR launch the probe's `getCurrentPosition` (`timeout: 8000`) reported "3 Position acquisition
  timed out" and the watch reported nothing, while GeoSpoof Browser's got the test server's
  position. The same run three minutes later (17:42:39Z, same build, 1-minute load 10) passed
  7/7. The browser log shows stock's network provider answered the first request and then served
  later ones from its cache ("Use request cache:true"), so the timeout is the oracle's, not the
  build's. One earlier occurrence in this work dir's logs, also stock-side. Not investigated
  further in this step (inferred: the provider's Wi-Fi scan timeout plus load can exceed the 8 s
  budget).
## 2026-12-28: Mozilla's ESR builds as references: scripts/fetch-references.sh
- **Decision:** the reference builds the leak suite compares with come from one script,
  `scripts/fetch-references.sh [locale…]` (default `en-US ja-JP-mac fr en-GB es-MX es-ES pt-PT zh-TW
  sv-SE nb-NO`). For each app not yet in `$GSB_WORK/reference/` it downloads
  `mac/<locale>/Firefox 153.9.0esr.dmg` from archive.mozilla.org, checks its SHA-512 against that
  file's line in the `SHA512SUMS` `scripts/fetch-source.sh` verified with Mozilla's GPG key, mounts
  it read-only at `/tmp/gsb-ref-<locale>` with `-nobrowse`, copies the app out with `ditto`, detaches
  and deletes the dmg. Nothing is installed or put in `~/Downloads`. `en-US` stays `Firefox ESR.app`
  and `ja-JP-mac` `Firefox ESR ja.app`; others are `Firefox ESR <locale>.app`.
  `tests/leaks/lib/session.mjs` exports them as `REFERENCES` (locale → binary). The `Browser`
  launcher gained an `args` option (command-line arguments before the start URL), for
  `-AppleLanguages` and `-AppleLocale`.
- **Reason:** round three's plan; round two fetched two references by hand, and round three needs eight more.
- **Evidence:** measured 2026-12-28: the script exited 0, every app's `CFBundleShortVersionString` is
  153.9.0, no `/tmp/gsb-ref-*` mount remained, `~/Downloads` unchanged; 5.0 GB for ten apps.
## 2026-12-28: Regional tags use a Mozilla build in the same language (gap rank 3)
- **Decision (the maintainer's, round two's recommendation):** `firefoxLocaleFor(tag)` in the engine module
  returns the tag if Mozilla ships it, else its bare language if shipped, else the build
  `REGIONAL_FALLBACK` (`FirefoxLocales.sys.mjs`) names: `en-*` → `en-GB`; `es-*` → `es-MX` when the
  region is in `AMERICAS` (`AR BO CL CO CR CU DO EC GT HN MX NI PA PE PR PY SV US UY VE 419`), else
  `es-ES`; `pt-*` → `pt-PT`; `zh-HK`, `zh-MO` → `zh-TW`; `sv-AX` → `sv-SE`; `nb-SJ` → `nb-NO`. The
  language-wide entries apply only to a tag with a subtag (a bare `en`, `es` or `pt` keeps its own
  list, as before). Anything else keeps the identity's own list: the 37 country locales in languages
  Firefox isn't localized in, and other unshipped tags such as `zh-SG`, are not decided. The `Intl`
  locale stays the identity's first tag (`en-AU|en-GB,en`).
- **Reason:** a list such as `["en-AU","en"]` is one no Firefox build sends. Someone in Sydney or
  Luanda most likely runs the British English or Portuguese (Portugal) build (inferred). The `Intl`
  locale is the place's because Firefox gives a page the Mac's region when the region's language is
  the build's (`LocaleService::GetRegionalPrefsLocales`, read).
- **Evidence:** the extension's 247 country locales: 128 covered before, 82 mapped now, 37
  unchanged (counted 2026-12-28; `docs/gap-audit.md` rank 3). The engine module's xpcshell test gained
  `en-AU`, `es-CO`, `es-PE`, `es-GQ`, `pt-AO`, `zh-HK`, `zh-MO`, `sv-AX`, `nb-SJ` (each with
  `defaultAcceptLanguagesFor(<mapped>)`) and `sw-KE`, `zh-SG` unchanged; it failed first (`en-AU`:
  `en-AU,en` where `en-GB,en` was expected) and passes with the change. `regional-language-parity`
  before: all 7 list fields differed in all 7 places (known-gap, 21/70 cases, 17:59Z); after: all
  equal (spoofed, 70/70, 18:15:44Z). **`Intl` differs from the references in every place, measured, and is left as
  decided:** the reference pages report their build's own locale (`es-MX`, `zh-Hant-TW`, …) or
  `en-US` for en-GB, because `-AppleLocale` reaches only the parent process and the content process
  reads the real Mac's region (`en_US`). The parent of the same launches reports `en-AU` (en-GB
  build, `en_AU`) and `es-CO` (es-MX build, `es_CO`), and `en-US` with no region argument, which
  supports the place's tag for a Mac really set to that region (inferred for pages, not measured).
## 2026-12-28: A new leak-matrix entry: language-list-regional-fallback
- **Decision:** `language-list-regional-fallback`, measured by the new `regional-language-parity`
  test: at Sydney (`en-AU`), Bogotá (`es-CO`), Malabo (`es-GQ`), Luanda (`pt-AO`), Hong Kong
  (`zh-HK`), Mariehamn (`sv-AX`) and Longyearbyen (`nb-SJ`) with the language "match", language-parity's
  list fields (`navigator.language` and `navigator.languages` in the page and a worker, and the
  navigation's, the page's and the worker's `Accept-Language`) compared with Mozilla's ESR in the
  same language (`en-GB`, `es-MX`, `es-ES`, `pt-PT`, `zh-TW`, `sv-SE`, `nb-NO`), launched with the
  place's `TZ`, `-AppleLanguages '(<tag>)'` and `-AppleLocale <ll_RR>`. The `Intl` fields are
  compared and written into the value and a note, and don't decide the surface (previous entry).
- **Reason:** plan decision 10; the mapping needs a test against Mozilla's own builds, or a
  regression would go unseen.
- **Evidence:** measured: known-gap on the build without the mapping (2026-12-28 17:59Z, 21/70
  cases); spoofed with the mapping (18:11:49Z and 18:15:44Z, 70/70 cases; `language-parity` 18/18 and
  `runtime-switch` 77/77 in the same runs).
## 2026-12-28: Three leak-matrix entries for the strings browsers write into pages (gap rank 1)
- **Decision:** `language-parity` gains three surfaces, each read by the probe page's new
  `window.browserStrings()` (`tests/leaks/server.mjs`) and compared at Tokyo with Mozilla's
  Japanese ESR (R1, `TZ=Asia/Tokyo`) and at Paris with its French ESR (`TZ=Europe/Paris`,
  `-AppleLanguages '(fr-FR)' -AppleLocale fr_FR`), GeoSpoof Browser set to each place with the
  language "match". A surface is spoofed only when every field equals the reference's in both
  places and each reference differs from stock English ESR (the meaningfulness check
  `unlabelled-cjk-font` uses). The French build's language list and `Intl` locale go in the values.
  - `browser-strings-properties` (Mozilla's `.properties` files): eight `validationMessage`s
    (valueMissing on a text input, a checkbox and a select; typeMismatch email and url;
    patternMismatch; rangeUnderflow; stepMismatch), the widths of `<input type=submit>`, `reset`,
    `file` and a closed `<details>` (their labels aren't readable, their widths are), an image
    document's title and an invalid image's alt text in same-origin frames, a `DOMParser` parse
    error's text, and the messages of the deprecation reports a `ReportingObserver` gets.
  - `ua-widget-locale`: the widths of `<input type=time>` and `<input type=datetime-local>`.
  - `browser-strings-fluent` (Fluent files): the error document of an XML file whose
    `xml-stylesheet` has an empty `href`, and the height of an unstyled XML file's pretty-print
    view in a 20 px frame.
  `stock-parity`'s probe also loads `resource://gre/res/page-l10n/ja-JP-mac/dom/dom.properties`
  with `fetch()`, an image and a stylesheet (the app's own `res/locale/dom/dom.properties` as the
  control), and a case requires all three to fail exactly as in stock ESR, which has no such file.
- **Reason:** plan decision 10 and item 10. The fields are what TorZillaPrint reads, so the
  suite measures what a real fingerprinting page sees. Read (not run) in arkenfox/TZP at commit
  `c237ce7d7f6b`, `js/region.js`: `get_l10n_validation_messages` (validationMessage of 13 inputs),
  `get_l10n_media_messages` (frames `tzpInvalidImage` and `tzpScaledImage` on
  `images/InvalidImage.png` and `images/ScaledImage.png`: the img's `alt` and the document's
  `title`, MediaDocument.properties), `get_l10n_reporting_messages` (a buffered
  `ReportingObserver` for `deprecation`, up to ten `body.message`s; they come from
  `dom.properties` through `nsContentUtils::GetMaybeLocalizedString` with the document,
  `dom/bindings/BindingUtils.cpp` `ReportDeprecation`, read), `get_l10n_xml_messages`
  (`js/generic.js` `get_isXML`: 13 `DOMParser` parse errors' text), `get_l10n_xslt_messages`
  (`xml/xslterror.xml`, an `xml-stylesheet` with `href=""`, read as `children[0].textContent`) and
  `get_l10n_xml_prettyprint` (`xml/xmlunstyled.xml` in a 20 px frame, the root's height). The
  probe reproduces each with fewer inputs; TorZillaPrint's own page is not run (fingerprint pages
  stay opt-in and out of the repo).
- **Evidence:** measured 2026-12-28 18:44:55Z on round three's build before B9, E8 and E12
  (`$ART/evidence/strings-before.txt`): all three known-gap; 26/44 language-parity cases (every
  string and width differs from R1 and from the French ESR, e.g. `validationMessage` "Please fill
  out this field." where R1 has "このフィールドは入力必須です。" and the French ESR "Veuillez
  compléter ce champ."; `<input type=time>` 90 px against 60 in both references); stock-parity
  8/8, the packaged-strings check passing because the files don't exist yet (fetch `NetworkError`,
  image and stylesheet `error` in both builds).
## 2026-12-28: Mozilla's page-visible strings come from its signed macOS langpacks (B9)
- **Decision:** `scripts/fetch-source.sh` downloads every `mac/xpi/<locale>.xpi` the GPG-verified
  `SHA512SUMS` lists (103 for 153.9.0esr, en-US included) into `$GSB_DOWNLOADS/xpi/` and checks each
  against its line; a mismatch deletes the file and is an error, a complete earlier download is
  kept and checked again. `scripts/prepare-tree.sh` extracts from each, after the additions commit
  and before branding, `global/dom/dom.properties`, `global/layout/{HtmlForm,MediaDocument,xmlparser}.properties`
  and `localization/<locale>/dom/{xslt,XMLPrettyPrint}.ftl` into
  `$GSB_TREE/dom/locales/page-l10n/<locale>/{dom,layout}/`, writes `locales.properties` (the locale index E8 reads) and `page-l10n.mozbuild`
  (`RESOURCE_FILES["page-l10n"][<locale>][<dir>]`), and commits it as `page-l10n: Mozilla's
  localizations of page-visible strings` (no `GeoSpoof-Patch:` line, never exported; the
  `--replace` check accepts it like `branding:`). **en-US is left out**: its strings are the app's
  own (`chrome://global/locale/`), so a document with no strings part, or an en-US identity, needs
  no copy. The locale set must be `SHIPPED_LOCALES` minus `en-US` and `ja` (on macOS Mozilla's
  Japanese build is `ja-JP-mac`, also in the list), 102 locales, or the script stops; so must every
  file. Product patch B9 (`product/0009-package-page-strings`, 7 lines) includes the generated file
  from `dom/locales/moz.build` and adds `@RESPATH@/res/page-l10n/*` to
  `browser/installer/package-manifest.in`. Mozilla's files keep their MPL-2.0 headers; nothing is
  committed to the repo.
- **Reason:** plan decision 7. The strings are Mozilla's own translations for the same version, from
  files Mozilla signs; a page then reads exactly what that language's build writes. Langpacks are
  half a megabyte each (`ja-JP-mac` 553,455 bytes), the full builds 140 MB.
- **Evidence:** measured 2026-12-28: `fetch-source.sh` verified 103 langpacks; every one of the 102
  has all six files (counted); `sco` and `szl` ship empty `.ftl` files (Mozilla's, nothing
  translated: Fluent falls back to en-US). The packaged app's `omni.ja` lists 612 files under
  `res/page-l10n/` in 102 locale directories (613 with the index, from the second build). `test_geospoof_page_l10n.js` (additions xpcshell)
  passes: one directory per shipped locale but en-US and ja, each `.properties` loads through
  `Services.strings` with content, every file opens, the Japanese `FormValidationValueMissing` is
  "このフィールドは入力必須です。", and a web page's principal may not load the files
  (`NS_ERROR_DOM_BAD_URI`); stock-parity's case finds `fetch()`, an image and a stylesheet of
  `resource://gre/res/page-l10n/ja-JP-mac/dom/dom.properties` failing exactly as in stock ESR.
## 2026-12-28: The strings locale is a third part of languageOverride (E8)
- **Decision:** `languageOverride` may be `"<Intl locale>|<list>|<strings locale>"`
  (`"ja-JP|ja,en-US,en|ja-JP-mac"`). E6's `LanguageOverrideList` stops at the second `|`; the new
  `LanguageOverrideStrings` returns the third part when it matches
  `[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}`, else nothing. Every other reader of the field goes
  through `LanguageOverrideLocale`/`LanguageOverrideList` or copies it whole (checked: `BrowsingContext.cpp`,
  `Navigator.cpp`, `nsGlobalWindowInner.cpp`, `nsGlobalWindowOuter.cpp`, `SVGTests.cpp`,
  `RuntimeService.cpp`, `WorkerPrivate.cpp`, `Sandbox.cpp`, `nsPresContext.cpp`, `txNodeSorter.cpp`,
  `nsHttpHandler.cpp`; `HttpBaseChannel.cpp` and `CanonicalBrowsingContext.cpp` pass the raw value
  on). Engine patch E8 (`engine/0008-browser-strings-language`, the reserved number) adds
  `nsContentUtils::GetPageStringsBundle(document, path)`: the bundle of
  `resource://gre/res/page-l10n/<strings locale>/<path>` for the document's browsing context's top
  (or its scope window's, for a `DOMParser` document), kept in a main-thread map by URL with a
  failed load kept as null and cleared at shutdown; null under Resist Fingerprinting's `JSLocale`. It loads only a locale listed in `page-l10n/locales.properties`, which `prepare-tree.sh` generates beside the files: a missing `resource:` file is a deliberate crash under automation (`CheckForBrokenChromeURL`, `netwerk/base/nsNetUtil.cpp`; measured: the first build's patch test crashed its content process on `zz-ZZ`).
  `Get/FormatMaybeLocalizedString` use it for `HtmlForm.properties` and `dom.properties` (form
  labels, `<details>`, `validationMessage`, the file input's text, and the deprecation reports'
  messages, which already pass the document), `MediaDocument::FormatStringFromName` for
  `MediaDocument.properties` (image and media titles, the invalid-image text), and
  `nsExpatDriver::HandleError` for `xmlparser.properties`. A key the localized copy lacks falls back
  to the app's string. The engine module's `languageOverrideOf` writes the third part when the
  identity's Firefox build (`firefoxLocaleFor`, gap rank 3) isn't en-US, naming the packaged locale
  (`ja` → `ja-JP-mac`), and then always writes the locale part. One tag or two parts (WebDriver
  BiDi, older policies), a malformed part (`../x`) and an unpackaged one (`zz-ZZ`, `ja`) keep the
  app's strings, as stock does.
- **Reason:** plan decisions 8 and 9. A separate part keeps the strings language explicit and
  validated where the C++ reads it, and keeps engine patches free of GeoSpoof's settings: the
  module chooses which build's strings an identity gets, as it chooses the list.
- **Evidence:** measured 2026-12-28. `browser_geospoof_page_strings.js` before E8 (build with B9):
  10 of 20 checks failed (every string English, and `navigator.languages` read
  `["ja","en-US","en|ja-JP-mac"]`); after: 21 of 21 (Japanese `validationMessage`, summary, submit value and label, reset label, file input text and button, image title, `DOMParser` error, equal to the packaged strings; English for two parts, one tag, `../x`, `zz-ZZ`, `ja`, and under Resist Fingerprinting with `privacy.spoof_english` 2, which `JSLocale` needs). E6's, E7's (both files), E9's and E10's patch tests and the engine module's xpcshell directory still pass (`$ART/evidence/strings-patch-tests-after.txt`). `language-parity` 2026-12-28 21:56:00Z: `browser-strings-properties` spoofed at Tokyo and Paris; `runtime-switch` 77/77 with `browser-strings` spoofed ("Veuillez compléter ce champ."). E8 is 192 code lines, 123 test lines.
## 2026-12-28: The date and time widgets follow the override's locale (E12)
- **Decision:** engine patch E12 (`engine/0012-ua-widget-locale`, 11 code lines):
  `nsGlobalWindowInner::GetWebExposedLocales` returns the override's `Intl` locale
  (`LanguageOverrideLocale`) for a window whose tab has a language override, unless Resist
  Fingerprinting's `JSLocale` applies (the same context-free check `LocaleService` makes, so it then
  answers as today with its spoofed locale; the window's own check missed a pref change made after
  the document was created, measured in the patch test). Only UA widgets and chrome call it (`[Func="IsChromeOrUAWidget"]`); the date and
  time inputs lay out their fields from it (`datetimebox.js` `this.mLocales`).
- **Reason:** plan decision 9. The widgets' widths showed the app's 12-hour layout (90 px) where
  Mozilla's Japanese and French builds give 60. The ja and fr placeholders equal en-US's, so the
  locale alone fixes the layout (read in the langpacks' `datetimebox.ftl`).
- **Evidence:** measured 2026-12-28. `browser_geospoof_widget_locale.js` before E12: 4 of 9 checks
  failed (`getWebExposedLocales()` `["en-US"]` and three fields under `ja-JP|…` and `fr-FR,fr`);
  after: 9 of 9 (`["ja-JP"]`, two fields, 60 px against 90; `["en-US"]` under RFP with
  `privacy.spoof_english` 2). `language-parity` 21:56:00Z: `ua-widget-locale` spoofed, `time` 60 and
  `datetime-local` 187 px in both places, as both references.
## 2026-12-28: The browser-strings fields decide their surfaces, not cases of their own
- **Decision:** in `language-parity`, the fields of `browser-strings-properties`, `ua-widget-locale`
  and `browser-strings-fluent` set each surface's measured status and are logged when they differ;
  they are not separate cases. The meaningfulness checks (each reference differs from stock English)
  stay cases. The matrix holds each surface to `expected` in both directions, so a regression in
  any field still fails the run.
- **Reason:** with per-field cases, `browser-strings-fluent`, a gap the matrix records as known
  until E13, failed the run four more times (measured 21:56:00Z), so no run could pass while a
  recorded gap is open. Unlabelled-CJK and `xsl:sort` keep their per-field cases (both spoofed).
- **Evidence:** `node tests/leaks/run.mjs language-parity runtime-switch` 2026-12-28 22:02:47Z:
  passed, 26/26 and 77/77, every surface equal to `expected`.
## 2026-12-28: The Fluent strings pages read come from a registry of their own (E13)
- **Decision:** engine patch E13 (`engine/0013-fluent-page-strings`, 262 code lines by the count in blueprint 4.4; first recorded as 274). The XSLT
  processor's error text (`dom/xslt.ftl`) and the XML pretty-print header (`dom/XMLPrettyPrint.ftl`)
  use the document's strings locale (E8's third `languageOverride` part) when it is packaged,
  through `L10nRegistry::GetPageStrings`: a private `L10nRegistry` per process, created lazily on
  the main thread, holding one source per strings locale asked for
  (`resource://gre/res/page-l10n/<locale>/`, the locale's own directory because the source maps
  `ja-JP-mac` to `ja-JP-macos`) and the app's own strings (`resource://gre/localization/{locale}/`)
  in its default locale; the locale chain is the canonical strings locale, then that default
  locale. It is never the global registry, whose `register_sources` alone broadcasts available
  locales (`broadcast_settings_if_parent`, `l10nregistry-ffi/src/registry.rs`, read), so
  `Services.locale.availableLocales` and the app locale don't change. `Localization::Create`,
  `DOMLocalization` and `DocumentL10n::Create` take an optional registry. A `DOMLocalization` made
  with one gives its roots that locale's `lang` and `dir` (`SetRootInfo`) instead of the app's.
  Which locales are packaged comes from B9's `locales.properties`, read by E8's lookup, now
  `nsContentUtils::GetPageStringsLocale`; `prepare-tree.sh` writes nothing new. Resist
  Fingerprinting's en-US still wins.
- **Reason:** plan decision 9 (the smallest route that leaves the global registry alone:
  `localization_new_with_locales` already takes a registry, `l10nregistry_new` makes one; no Rust
  change). The header's `lang` was found during the work: with the Japanese strings in place the
  Tokyo pretty-print height was 807 against R1's 954, because `SetRootInfo` marked the header with
  the app locale (`en-US`, R1 `ja`) and `XMLPrettyPrint.css` sets it in `monospace`, 13 px for
  `x-western` and 16 px for `ja` (`font.size.monospace.ja`, `all.js`, read). Page-level monospace
  text measured the same in R1 and here (one-off probe, 13 px; 16 px with `lang=ja` in both).
- **Evidence:** measured 2026-12-28. `browser_geospoof_fluent_strings.js` before E13: 3 checks
  failed (the XSLT error, its message, the header English); after the registry alone, the header's
  `lang` check failed (`en-US`); after E13: 15 passed, 0 unexpected (Japanese text and `lang`
  `ja-JP-macos`; two parts, one tag and RFP keep English; parent `availableLocales` `en-US` and app
  locale `en-US` unchanged before and after, content app and regional locales unchanged). E8's test
  21 passed and E12's 9, the engine xpcshell directory 4 of 4. `node tests/leaks/run.mjs
  language-parity stock-parity` 23:23:53Z: `browser-strings-fluent` spoofed (Tokyo Japanese error,
  954; Paris French error, 375; stock English 407), stock-parity 8/8; 23:27:42Z with the matrix
  updated: passed, 26/26 and 8/8.
## 2026-12-28: The icon is copied from GeoSpoof's brand masters
- **Decision:** `branding/assets/AppIcon.icon` is a copy of the browser's Icon Composer master in
  GeoSpoof's brand repository (not published), and `branding/assets/icon-1024.png` a copy of its
  iOS Default rendition at 1024 px. The pin is a flat SVG layer in the same two ambers; the
  background is Apple's system fill (`"fill": "automatic"`: white in light, the system dark in
  dark) instead of the white-to-cream and near-black gradients, with no custom shadow or
  translucency. Change the icon in the brand repository and copy both files again; its drift check
  reports any copy here that differs. Amends "The icon is the amber pin" above. The colours and
  fill were changed again later the same day, below. (Reworded for publication, 2026-12-29.)
- **Reason:** the maintainer, 2026-12-28: one home for the masters of all three products, drawn the way
  Icon Composer expects (flat vector layers, Apple's standard fills), with no gradients sampled from
  the AI-made image. The about-logo and `default*.png` images keep official Firefox's sizes, since
  `branding/generate.sh` still derives them from `icon-1024.png`.
- **Evidence:** read: the brand repository's decision record (item 7, the light fill). Measured: the build
  and renders in this change's PR.
## 2026-12-28: The icon is a two-tone green pin on dark
- **Decision:** the pin is in two greens (`#4CAF50`, `#81C784`): the left half is GeoSpoof's brand
  green, the right half a lighter green, replacing the two ambers. The background is Apple's system
  dark fill (`"fill": "system-dark"`) in light and dark mode, instead of `automatic`; glass and
  lighting stay Apple's defaults, including the small bright spot at the pin's tip. Both files under
  `branding/assets/` are copied again from the brand repository (its decision record, same date), so
  `icon-1024.png`, and the about-logo and `default*.png` images `branding/generate.sh` derives from
  it, now show the dark tile. Replaces the colours of "The icon is the amber pin" and the light fill
  of "The icon is copied from GeoSpoof's brand masters" above.
- **Reason:** the maintainer chose it (option "3, two-tone brighter") after comparing options against other
  browsers' icons: a white tile looked empty beside them, a dark tile in both modes sets the browser
  apart from the GeoSpoof app (green on white), and the green keeps it in the GeoSpoof family.
- **Evidence:** read: the brand repository's decision record. Measured: the brand repository's
  drift check with this branch's copies enforced, in this change's PR. (Reworded for
  publication, 2026-12-29.)
## 2026-12-28: The browser asks for location by default; turned off, Geolocation answers spoofed tabs (E14)

- **Decision:** "Preserve location prompts" is on by default in the browser (extension patch X5), so
  it asks as stock Firefox does. Turned off, the tab's position carries `withoutPrompt`, the
  `GeoSpoofGeo` actor passes it as the second argument of
  `BrowsingContext.setGeolocationServiceOverride(position, withoutPrompt)`, and engine patch E14
  (`engine/0014-geolocation-without-prompt`) decides in `Geolocation`, with one function
  (`Geolocation::AnswersWithoutPrompt`) for both the request and `permissions.query`: a request is
  answered with no prompt, and the query says `granted`, only while the document's tab has an
  override set with the flag **and** the user has stored no decision for the site or the tab
  (`PermissionDelegateHandler::GetPermissionForPermissionsAPI` is `UNKNOWN`, which includes the
  tab's temporary permissions and, for frames, the top-level page's). Nothing is written to the
  permission store, so nothing can outlive the override, be wider than the tab, or come back after
  the user clears it; the site panel shows no location permission for such a tab, and a user who
  wants to be asked turns the switch on or chooses Block (review finding 5). When the override is cleared (GeoSpoof off, the site excluded, the add-on
  disabled), every request it answered without a prompt ends with no callback, before the tab's
  locators move back to the real service, and a request decided but not yet allowed is sent to
  Firefox's prompt instead. When the flag's effective value changes, the tab's `PermissionStatus`
  objects re-read their state through the notification Firefox sends when a tab's temporary
  permissions are cleared (`browser-perm-changed`, `cleared`, the tab's browser id). A stored or
  tab-scoped Allow or Block, and `permissions.default.geo`, take Firefox's normal path. A request the
  user allowed in Firefox's prompt keeps Firefox's model (blueprint 4.8): its watch follows the
  real position once spoofing stops for the tab, as in Firefox. With macOS location access denied
  for the app, Firefox's own "turn on location in System Settings" dialog still appears, but with
  the switch off it appears with no site prompt before it, where stock Firefox shows it only after
  the user's Allow (`geo.prompt.open_system_prefs` is true, so it also opens System Settings). It
  is kept: skipping it to answer at once would be page-visible behaviour stock Firefox on that Mac
  never shows (review, 2026-12-29) (read: `GeolocationSystemMac.mm` and
  `nsGeolocationRequest::Allow`; not measured, tests never reach it).
  E14 is its own patch, not an amended E4: E4 is delivery and E14 is consent (one concern per
  patch), and amending E4 means an autosquash rebase under nine later engine commits.
  Replaces PR #6's session permission written by the engine module, which was never merged.
- **Reason:** the switch did nothing (the maintainer's test, 2026-12-28). PR #6 gave each spoofed origin
  a session permission; its review (2026-12-28, not published) found the failure
  blueprint 4.6 predicts for a stored permission: it outlived the override and was wider than it
  (findings 1, 3, 5, 6), and the docs didn't say why the invariant was dropped (finding 4).
  Deciding in `Geolocation` is the design 4.6 asks for, and every finding's test passes with it.
  A shared or service worker's `permissions.query` has no tab, so it reads the stored permission
  (`prompt`) while the tab reads `granted`; stock Firefox does the same after a not-remembered
  Allow, which is also tab-scoped (read: `PermissionStatusSink::ComputeStateOnMainThread`; not
  measured).
- **Evidence:** measured 2026-12-29. Each test was written first and run on the PR #6 build (its engine
  module and main's E4) before any fix. `browser_geospoof_prompt.js` (engine module and E14 together):
  33 passed, 21 failed before (the store held a `geo` entry; all three watch variants received
  `36,37,37,37`, the real latitude, and started the device; the path-split origin read `prompt` on
  the covered page in one tab order and `granted` with the real position on the excluded page in
  the other; a tab-scoped Block read `granted` and got the spoofed point); 58 passed, 0 failed after.
  `browser_geospoof_without_prompt.js` (E14's own test): 17 passed, 5 failed before (no `granted`, no
  answer without a prompt, the watch waited for a prompt, the cross-origin frame was asked); 22
  passed, 0 failed after. Its race task (20 requests cleared one task later) passes before and
  after and can't be timed to fail first. Its requests most likely reach the decision after the
  clear (the decision waits on `SendGetSystemGeolocationPermissionBehavior`), so they go to
  Firefox's prompt; the guard it is meant to cover, the `mAllowedWithoutPrompt && !isOverride`
  branch in `nsGeolocationRequest::Allow` that re-queues a request decided with the override and
  allowed after it is cleared, is verified by reading only (review LOW, 2026-12-29). The leak test `geo-prompt`: before, on the PR #6 build
  (04:44Z), `geo-watch-after-spoofing-off` real; after (05:36Z), 10/10 cases, all three surfaces
  spoofed, with `runtime-switch` 77/77 and `geo-first-call-cross-site` 2/2 on the same build.
  E14 is 99 code lines (blueprint 4.4's count), total 1,402 of 1,500. On a build from a freshly prepared tree (`prepare-tree.sh --replace`,
  the export round trip unchanged, `build-extension.sh` 6171/6171, `mach clobber objdir`,
  `build.sh`): every patch's test and the three geospoof browser tests passed with 0 failures (E14's
  22, the prompt test 58), the three xpcshell tests 4, 10 and 5 of the same, and the full leak suite
  (2026-12-29 07:01Z) passed, 239/239 cases, `geo-prompt` 10/10.

## 2026-12-28: A replaced context carries the tab's position (review finding 2)

- **Decision:** when Firefox replaces a tab's top `BrowsingContext` for a navigation that keeps
  the identity (a link from a page that can enter the back/forward cache, `ProcessIsolation.cpp`
  886-910), the engine module's `onAttached` copies the old context's position to the new one and
  publishes it, as it already did for the zone and language. `identityDiffers` also reports a
  difference when the context's published position isn't the identity's, so E3 applies it whatever
  the order of `browsing-context-attached` and the process-switch callback.
- **Reason:** the new document's actor found no position for the new context id and cleared the
  override, so the page got the real service. This was in main before PR #6: with prompts on, a
  user who clicked Allow and then followed a same-site link gave that site the real position.
  Nothing measured it: every navigation in `geo-first-call-cross-site` and `runtime-switch` changes
  identity.
- **Evidence:** measured 2026-12-29. `browser_geospoof_prompt.js`'s `same_identity_link_navigation`, before:
  the link replaced the context and the page got latitude 37 (the harness's real provider) and
  started the device, prompts off and with Firefox's prompt answered Allow; after the engine module
  change alone, the Allow case passed. Leak test `geo-prompt`, before (PR #6 build, whose
  `onAttached` is main's, 04:44Z): prompts on, after clicking Allow, context 17 -> 18 and the page
  got 40.7128,-74.006 from `/real-geo`; after (05:36Z): the spoofed point in both modes.

## 2026-12-28: Two leak-matrix entries: geo-same-identity-navigation and geo-watch-after-spoofing-off

- **Decision:** new test `geo-prompt` (`tests/leaks/tests/geo-prompt.mjs`), the first leak test
  that runs with the real default, `permissions.default.geo` 0 (the rest of the suite allows every
  request), and reads prompts and clicks Allow in the chrome scope. It measures `geo-prompt`, which
  moves from `runtime-switch` (which never measured it), and two new entries:
  `geo-same-identity-navigation` (finding 2) and `geo-watch-after-spoofing-off` (finding 1). Each
  phase uses its own tab, because a not-remembered Allow is for that tab only.
- **Reason:** the review's findings had no product-level test, and `runtime-switch` notes that it
  can't measure the prompt.
- **Evidence:** `node tests/leaks/run.mjs geo-prompt runtime-switch geo-first-call-cross-site`, 2026-12-29
  05:36Z: passed; before values in the entries' evidence. A first version of the test reused one
  tab: the tab's not-remembered Allow then answered the later phases (measured 04:43Z).

## 2026-12-29: The look is WaveFox's attached tabs with Lepton's icons, built in
- **Decision:** the browser ships the look the maintainer approved on 2026-12-28: a subset of WaveFox
  v1.99.153 (commit cdb4d9c, MIT) with attached tabs (shape 1), roundings 3, tab separators, drag
  space, the softer shadow (11% light, 45% dark; upstream 25% and 100%) and Lepton's icons
  (Firefox-UI-Fix as bundled in that commit, MPL-2.0), with native macOS right-click menus and no
  see-through window frame. The files are in `additions/browser/components/geospoof/look/`, only
  what is used (`node tests/look/check-assets.mjs`: 9 stylesheets, 163 icons), each change listed in
  `look/geospoof-look.css`'s header, attribution in `NOTICE`.
  - **How it loads:** `GeoSpoofLook.sys.mjs` (a `profile-after-change` component) adds
    `look/geospoof-look.css` to each browser window as a **user sheet** on
    `browser-window-before-show`, through `nsIStyleSheetService.preloadSheet` and
    `windowUtils.addSheet`. User origin is the origin a profile's `userChrome.css` has, so the
    approved stylesheet's `!important` and `@layer` order cascade as they did there; a per-window
    sheet styles that chrome document only, never a page; before-show means no restyle after the
    first paint. Nothing goes in the user's profile folder.
  - **Its own chrome package:** `chrome://geospoof-look/content/`, registered in `jar.mn` without
    `contentaccessible`. The plan put it under `chrome://browser/content/`, but that package is
    content-accessible (`browser/base/jar.mn` line 5, `contentaccessible=yes`, read), so a page
    could have loaded the file and told this browser from stock ESR. stock-parity now checks that a
    page's `fetch()`, image and stylesheet loads of it fail exactly as in stock ESR, which has no
    such package (measured 2026-12-29 09:01Z: equal, 9/9 cases).
  - **When it applies:** `geospoof.look.enabled` (default true) is on, `sidebar.verticalTabs` is
    off, and `extensions.activeThemeID` is one of the three themes WaveFox's stylesheet tests for
    (`default-theme@mozilla.org`, `firefox-compact-light@mozilla.org`,
    `firefox-compact-dark@mozilla.org`; unset counts as the default theme). Any other theme or
    vertical tabs gets Firefox's own look, so a user's theme never meets a half-styled window. The
    module adds and removes the sheet live when any of those prefs changes. WaveFox's vertical-tab
    modules aren't shipped.
  - **Settings are default prefs** in `branding/geospoof-prefs.js`, read only by `-moz-pref()` in the
    stylesheet, which pages can't use. `svg.context-properties.content.enabled` is **not** set,
    unlike the approved profile copy: it changes how pages' SVG images render, and chrome:// icons
    get context paint without it (`SVGContextPaint::IsAllowedForImageFromURI`, read).
  - **Two changes from the approved copy, so a page gets the same size:** WaveFox's per-density tab
    heights (36, 32, 40px) are removed so Firefox's (36, 29, 41px) apply: with them, compact gave the
    page 3px less and touch 1px more. The drag space is
    `WaveFox.HorizontalTabs.AttachedTabs.DragSpace` 3 instead of 2, so it applies in full screen
    too: with 2, a full-screen window with its toolbars shown (macOS's default,
    `browser.fullscreen.autohide` false) gave the page 8px more height (the full-screen CSS state set
    by hand, 963.5 against 955.5 CSS px). Normal and maximized windows look the same either way.
- **Reason:** the maintainer approved the look (2026-12-28) and asked for it built in. The size
  rule is the maintainer's hard requirement and AGENTS.md rule 3: a page-visible
  difference from stock ESR that isn't location, time or language is a bug.
- **Evidence:** measured, 2026-12-29, the full leak suite (09:01:52Z, 251/251 cases) on this
  branch's build: `look-size` 11/11; `window-inner-size` spoofed (first launch inner 1280x956, outer
  1280x1040, equal to stock ESR). `browser_geospoof_look.js` failed before the fix (compact 1366x693
  against 1366x696, touch 1366x675 against 1366x674, full screen 1366x691 against 1366x683) and
  passes after (33/33). Not measured: native macOS full screen, because the Mac's screen was locked
  and the window never entered full screen (sizemode stayed `normal` for `window.fullScreen`, the
  View > Enter Full Screen command, and Firefox's own non-native full screen); the hand-set CSS state
  stands in for it. The open main menu wasn't captured on screen either (`screencapture -l` refused
  with the screen locked); the window's toolbars were drawn with `drawWindow` beside stock ESR
  running the approved `chrome/` folder, light and dark, and match.

## 2026-12-29: The 28px-short first run was the Bookmarks Toolbar on about:home
- **Decision:** none needed; the look isn't the cause. Recorded so nobody chases it again.
- **Reason:** the approved look's notes record one first run 28px short of 1280x956. look-size's real
  first run (the suite's quiet-startup prefs and the remote agent's recommended prefs left out)
  shows why: GeoSpoof Browser's first page is `about:home` (our prefs turn `about:welcome` off), and
  with Firefox's default `browser.toolbars.bookmarks.visibility` "newtab" the Bookmarks Toolbar
  (`PersonalToolbar`, 28px) shows on it, so the first page is 1280x927.5 CSS px, with the look on
  and off alike. A web page loaded in that tab hides the toolbar and gets 1280x956. Stock ESR's
  first page is `about:welcome`, which shows no Bookmarks Toolbar (1280x955.5). The remote agent's
  recommended prefs set the toolbar to "never", which is why runs under automation never showed it.
- **Evidence:** measured, look-size, 2026-12-29 08:28Z and 09:01Z: real first run, look on and off,
  `about:home` 1280x927.5 with toolbars TabsToolbar 44, nav-bar 40, PersonalToolbar 28, then
  `size.html` 1280x956; stock ESR real first run `about:welcome` 1280x955.5, TabsToolbar 44 and
  nav-bar 40. Inferred: the earlier 28px run read the first page (or a new tab) on a real first run.
- **Update (2026-12-31):** the real first page is now the welcome page, `about:geospoof-welcome`
  ("A welcome page on first launch"), which shows no Bookmarks Toolbar. Measured, look-size,
  2027-01-01 07:11Z: real first run, look on and off, `about:geospoof-welcome` 1280x955.5 with
  TabsToolbar 44 and nav-bar 40, the same as stock ESR's `about:welcome` (1280x955.5), then
  `size.html` 1280x956 in all three.

## 2026-12-29: 0.1 is built, signed and notarized on the build Mac by scripts/release.sh
- **Decision:** the 0.1 beta for macOS on Apple silicon is built, signed with the Developer ID
  Application identity of team 9445Q654K8 from the login keychain, notarized through `asc` (the
  team's App Store Connect key in the system keychain) and packaged on the build Mac by
  `scripts/release.sh`, from a clean commit. No CI and no GitHub Actions workflow for 0.1. The
  script never uploads, tags or pushes; it writes `publish-steps.md`, and publishing is the maintainer's
  go-ahead. `docs/release.md` is the checklist. The self-hosted runner and the `release` environment
  (blueprint section 9) stay the later design.
- **Reason:** the maintainer's decision for 0.1 (2026-12-28), and the approval to use the signing
  and notarization setup GeoSpoof GPS's releases already use on the build Mac.
- **Evidence:** measured while planning (2026-12-29): `codesign --timestamp` with the identity ran
  without a prompt, and `asc notarization submit --wait` returned Accepted for a probe.
## 2026-12-29: The update channel is `esr`, the MAR channel `geospoof-browser-esr`
- **Decision:** release builds use `--enable-update-channel=esr` (was `release` in the unbuilt
  mozconfig) and `MAR_CHANNEL_ID` = `ACCEPTED_MAR_CHANNEL_IDS` = `geospoof-browser-esr`, both from
  `config/product.toml`. Development builds keep `--disable-updater`.
- **Reason:** Mozilla's ESR builds use the `esr` channel (`taskcluster/kinds/build/kind.yml`, read)
  and stock ESR is the oracle; `app.update.channel` and the channel-dependent prefs then match it.
  The esr channel also makes the updater trust `release_primary.der` and `release_secondary.der`
  (`toolkit/mozapps/update/updater/moz.build`), which B4 replaces. A MAR channel id of our own
  means the updater refuses a Mozilla MAR even if one were offered.
- **Evidence:** read; configure measured (`config.status`: `MOZ_UPDATE_CHANNEL` esr, `MAR_CHANNEL_ID`
  geospoof-browser-esr).
## 2026-12-29: The update URL comes from the build configuration (B10)
- **Decision:** product patch B10 adds a `MOZ_APPUPDATE_URL` configure option and writes it to
  application.ini's `[AppUpdate] URL`; `scripts/lib.sh` sets it from `config/product.toml`
  (`https://cdn.geospoof.com/browser/update/%CHANNEL%/%BUILD_TARGET%/%BUILD_ID%/update.xml`). Unset,
  the URL is Mozilla's, as before.
- **Reason:** the URL was always Mozilla's balrog server (`build/application.ini.in`, the host fixed
  to `aus5.mozilla.org` in `build/moz.build`, no configure option), which would have sent Mozilla our
  build id and locale and could never answer. The `AppUpdateURL` enterprise policy can override it,
  but a policy shows "Your browser is being managed by your organization", which a page can't see but
  every user would.
- **Evidence:** read in 153.9.0esr. Its test is `tests/release/check-app.mjs`, not Mozilla's harness:
  only builds with the updater have the section, and the release build has no tests.
## 2026-12-29: The update feed is static, keyed by build id
- **Decision:** the feed is one `update.xml` per build id at
  `browser/update/<channel>/<build target>/<build id>/update.xml`, written by
  `scripts/update-feed.sh`: every earlier shipped build id (tracked in `config/releases.json`,
  appended only when the maintainer publishes) gets a file offering the new complete MAR, and the new build
  id gets an empty `<updates/>`.
- **Reason:** no server logic on the CDN, and a feed that lags can't offer a downgrade. The updater
  offers an update unless its version is older, or equal with the same build id
  (`updateIsAtLeastAsOldAs`, `UpdateService.sys.mjs`, read), so a feed keyed only by version could
  offer an older respin of the same Firefox version. The CDN's default behaviour already serves
  every key in its bucket (the extension repository's `cdk/lib/constructs/geo-tz-cdn.ts`, read), so no CDK change.
- **Evidence:** read; the update test (below) exercised a feed written this way.
## 2026-12-29: MAR keys: two RSA-4096 pairs in NSS databases outside the repo
- **Decision:** `scripts/mar-keys.sh` made two self-signed RSA-4096 SHA-384 key pairs (primary
  signs, secondary is the spare) in passwordless NSS databases under
  `~/.config/geospoof-browser/mar/` (folder 0700, files 0600); their certificates replace Mozilla's
  in the updater (B4). The maintainer backs both up offline and then removes the secondary from the Mac
  (`docs/release.md`, "The MAR keys").
- **Reason:** `signmar` signs through NSS and asks for a database password on the terminal, which an
  unattended release can't answer; the same file protection as the Safe Browsing key. The updater
  uses only the certificate's public key: on macOS `MacVerifyCrypto.cpp` takes it with
  `SecCertificateCopyPublicKey` and checks an RSA SHA-384 signature, with no chain and no validity
  dates (read), so a self-signed certificate is enough.
- **Evidence:** read in `modules/libmar/verify/`; measured: the keys exist with those modes, and
  `signmar -v` verified the release MAR against the tree's certificate.
## 2026-12-29: Signed without the restricted entitlements
- **Decision:** `mach macos-sign -e production-without-restricted -c release`: Mozilla's
  hardened-runtime production entitlements without `com.apple.application-identifier` and
  `com.apple.developer.web-browser.public-key-credential`.
- **Reason:** both need a provisioning profile Apple grants to the team; without one a build signed
  with them doesn't launch. The cost is passkeys through macOS's platform authenticator (`docs/gaps.md`).
- **Evidence:** read in `tools/signing/macos/mach_commands.py` and
  `security/mac/hardenedruntime/production/firefox.browser.xml`; measured: the release app is signed
  with neither (`scripts/release.sh` checks).
## 2026-12-29: Releases are labelled "0.1 beta"; Firefox's version stays Mozilla's
- **Decision:** `config/product.toml` `[release]` has `version = "0.1"`, `label = "0.1 beta"` and
  `number = 1`. `branding/generate.sh` writes `geospoof.release.label`; About shows
  "0.1 beta · 153.9.0esr (aarch64)" (B6); the update's `displayVersion` is the label. Firefox's own
  version (`153.9.0esr`, app version 153.9.0) is unchanged.
- **Reason:** the user agent and add-on compatibility must match stock ESR, and the version is part
  of both. The label is not web-visible.
- **Evidence:** measured: `browser_geospoof_about_pages.js` failed without the label (2 of 15) and
  passed with it (15 of 15) on the development build.
## 2026-12-29: A release build's temporary files and key path stay under /tmp/gsb-*
- **Decision:** `scripts/build.sh --release` sets `TMPDIR` to a `/tmp/gsb-release-build-*` folder for
  the build, removed at the end, and passes configure a link there to the Safe Browsing key file.
- **Reason:** the PGO profile run starts the instrumented browser with a Python `TemporaryDirectory`
  profile (`build/pgo/profileserver.py`), which then lands in a `/tmp/gsb-*` throwaway, and
  about:buildconfig shows the key file's path from configure's arguments. That profile sets
  `geo.provider.testing`, which replaces the CoreLocation provider before it starts
  (`dom/geolocation/Geolocation.cpp`, read), so the profile run never asks macOS for location. Other
  build-machine paths (the compilers, the source and objdir) still show in about:buildconfig, which
  pages can't load (no `MAKE_LINKABLE` in `nsAboutRedirector.cpp`, read).
- **Evidence:** read; measured: check-app counted no key-file home path in about:buildconfig.
## 2026-12-29: A new leak-matrix entry: webauthn-platform-authenticator
- **Decision:** stock-parity also reads what a page learns about the macOS platform authenticator
  (`isUserVerifyingPlatformAuthenticatorAvailable()`, `isConditionalMediationAvailable()` and two
  `getClientCapabilities()` fields) in both builds and reports it as its own surface, expected
  `known-gap`, outside the whole-output comparison.
- **Reason:** the plan asked whether a page can see the missing passkey entitlement; it can, in one
  call (`docs/gaps.md`, "Passkeys"). Kept out of the probe's whole output because it depends on the
  signature, so it would turn `stock-parity` into a known gap and hide every other field's changes.
- **Evidence:** measured: stock ESR true, GeoSpoof Browser false (development build, two launches
  each, and the release build in the full suite on it).
## 2026-12-29: In the release build the v5 phishing list is named goog-phish-proto
- **Decision:** in an official build (`AppConstants.MOZILLA_OFFICIAL`) the engine module's
  `safeBrowsingDefaults()` sets `urlclassifier.phishTable` to `goog-phish-proto,moztest-phish-simple`
  and `browser.safebrowsing.provider.google5.lists` to
  `goog-phish-proto,goog-malware-proto,goog-unwanted-proto` on the default branch. Development
  builds keep `branding/geospoof-prefs.js`'s `googpub-phish-proto`. This refines "Safe Browsing is on
  exactly when the build has a key" (2026-12-28) for the release build; nothing else changes.
- **Reason:** Safe Browsing v5 has one social-engineering list, `se-4b`, and Firefox maps it to the
  local name `goog-phish-proto` in an official build and `googpub-phish-proto` otherwise
  (`nsUrlClassifierUtils.cpp`, `THREAT_NAME_CONV_TABLE_V5`, read). With the development builds' name
  the release build never fetched a phishing list, and Google's phishing test page loaded where stock
  ESR blocks it. The name is local: the list is what GeoSpoof LLC's key fetches, the same `se-4b`
  the development builds fetch. The branding prefs file isn't preprocessed (only official branding's
  is, `branding-common.mozbuild`), and one work tree serves both kinds of build, so the switch is at
  runtime.
- **Evidence:** measured: the full leak suite on release build A (2026-12-29 13:06Z) passed 251 of
  251 cases but `safe-browsing-google-lists` was known-gap: phishing loaded, malware and unwanted
  blocked, lists updated by google5 after 44 s. `test_geospoof_engine.js` failed with the new cases
  before the change and the xpcshell directory passed after (5 of 5). Release build A2, with the
  change (20261229083905, 2026-12-29 15:08:40Z full suite): `safe-browsing-google-lists` equal to
  stock ESR, all three of Google's test pages blocked, lists updated by google5 after 9 s.
## 2026-12-29: The release build: PGO, thin LTO, Mozilla's CPU flags
- **Decision:** `mozconfigs/macos-release.mozconfig` builds with `MOZ_PGO=1` (instrumented build,
  Mozilla's profile run, final build), `--enable-lto=thin` and `-mcpu=apple-m1`, Mozilla's aarch64
  flags. Not cross-language: Mozilla builds with `--enable-lto=cross` and `--enable-profile-use=cross`
  (`build/mozconfig.common`), which need rustc's LLVM to match clang's, and here rustup's rustc 1.97
  is on LLVM 22 while Mozilla's clang is 21.1.8. `scripts/build.sh --pgo-profile` reuses an earlier
  build's profile (for test builds); a shipped release runs the full PGO. Every release build gets one
  `MOZ_BUILD_DATE`.
- **Reason:** docs/gap-audit.md rank 8 (recursion depth) was inferred to come from building without
  Mozilla's release optimisation. Pinning a rustc on LLVM 21 would mean another toolchain in the
  user's rustup; Rust's PGO and cross-language inlining aren't what decides JavaScript recursion
  depth (inferred).
- **Evidence:** measured, release build A (2026-12-29): instrumented build and package 64 min,
  profile run 9 min, final build 69 min, 142 min in all at a 1-minute load of 70-100; objdir 39 GB
  (the instrumented objdir inside it), work folder 78 GB. Without `MOZ_BUILD_DATE` the binaries
  kept the final pass's build id (20261229062604) while application.ini had the packaging time's
  (20261229073501), which check-app caught. Recursion depth: docs/gap-audit.md rank 8.
## 2026-12-29: The update test points the updater at the local feed from inside the browser
- **Decision:** `tests/update/run.sh` launches the older release app untouched and sets the
  `AppUpdateURL` policy in the running browser (`tests/update/stage.mjs`, WebDriver BiDi's chrome
  scope: the policy service returns it), then starts a background check. The second launch, which
  applies the staged update, has no WebDriver session.
- **Reason:** Mozilla's recipe for a local update server puts `policies.json` in the app's
  `Contents/Resources/distribution/`. In a signed, notarized bundle that breaks the seal, and macOS's
  Gatekeeper stopped the launch at `_dyld_start` with a prompt on screen ("Prompt shown, waiting for
  response", syspolicyd, measured 2026-12-29 10:03). A test must never put a dialog in front of the
  user. Setting the URL in the running process is the one thing that differs from an installed copy;
  the check, the download, the MAR signature and channel checks, staging and applying are the
  updater's own code.
- **Evidence:** measured 2026-12-29 10:07: release build 20261229083905 (test-A2) fetched
  `update.xml` and the complete MAR of 20261229092314 (test-B) from the local feed, staged it
  (`update.status` applied), applied it on the next start (`application.ini` BuildID 20261229092314),
  and the updated app passed `codesign --verify --deep --strict` and `spctl -a -t exec`
  (Notarized Developer ID). No Gatekeeper prompt during the run (syspolicyd log).
## 2026-12-29: Tracked text loses private paths and names for publication
- **Decision:** before the repository is published, every file git would publish passes
  `scripts/check-public.sh`: no absolute home paths, no pointers into agents' run notes, no IP
  address outside loopback and the documentation ranges, no e-mail address outside the allowed
  domains, no gitleaks finding, and none of the maintainer's private words (a personal name,
  unpublished repositories and folders), which are regexes in a file outside the repo
  (`~/.config/geospoof-browser/public-words.txt`) so that the check doesn't publish them. Reviewed
  exceptions are in `config/public-allowlist.txt`, each with a reason. What the check found was
  reworded, not deleted: a personal name became "the maintainer" or "the user", "this Mac" "the
  build Mac", a private path or run note a description of the measurement and its date, the
  prototype "the prototype (not published)", and private repositories "GeoSpoof's other
  repositories" or the product's name. The "free" decision keeps its decision with a neutral reason,
  blueprint section 14 is "Open items for the maintainer", and `SECURITY_AND_MAINTENANCE.md` keeps
  its controls without the GitHub plan note. In `tests/leak-matrix.json` only `evidence` strings
  changed (four of them); no `expected` changed, so AGENTS.md rule 2 isn't touched. The repo is
  published with fresh history (one commit), so the old history's text isn't published.
- **Reason:** the repo was written as a private working repo and is to be published (the
  maintainer, 2026-12-27, "The name is GeoSpoof Browser; the icon stays open; the repo goes public
  later"). The private words are kept out of the repo for the same reason the check exists.
- **Evidence:** measured 2026-12-29: on the tree before the change, the check's first version
  listed 130 hits in 31 files, of which 4 were SVG path data read as IP addresses (now skipped) and
  7 its own patterns (now in the private-words file); 119 hits in 26 files were real. After the
  change: 0 hits, 4 allowlist entries used, gitleaks clean. `git diff --stat main` lists only text
  files.

## 2026-12-29: The popup shows no "Refresh this page to apply protection" warning (X3)
- **Decision:** extension patch X3 also returns early from the popup's `checkInjectionStatus()`
  (`src/popup/settings.ts`) under `__GEOSPOOF_BROWSER__`, so `#injectionWarning` never shows.
- **Reason:** the warning asks the background (`CHECK_TAB_INJECTION`) whether the extension's
  content script is in the active tab. The browser applies the settings in the engine and has no
  content script, so with protection on the popup told the user to refresh every normal page,
  and refreshing changed nothing. Found by the launching session from a screenshot of the
  development build.
- **Evidence:** measured 2026-12-29, `browser_geospoof_popup.js`
  `no_refresh_warning_on_a_normal_page` (active tab https://example.com/, protection on): before,
  the warning was shown (`display: block`) and the test failed; after, `display: none`, passing.
## 2026-12-29: The new tab's weather box is off by default
- **Decision:** `browser.newtabpage.activity-stream.showWeather` and
  `browser.newtabpage.activity-stream.widgets.weather.enabled` (the Nova widget) default to
  false. The Weather toggle stays in the new tab's customize panel, so a user can turn it on.
- **Reason:** the box ("Get your local weather forecast", "Use location") is a partner feature:
  AccuWeather's forecasts through Mozilla's Merino service, for a city the user picks or one
  Merino guesses from the IP address (`WeatherFeed.sys.mjs`, read). It is Mozilla's service on
  the user's behalf, like the sponsored content already off, and it shows the weather of the real
  network location beside a spoofed one. Decided by the launching session under the maintainer's
  delegation (2026-12-29). The rest of the new tab was checked for sponsored content: sponsored
  shortcuts, sponsored stories and stories are off (`showSponsored`, `showSponsoredTopSites`,
  `feeds.section.topstories`, `feeds.system.topstories`), and the default shortcuts
  (`DefaultSites.sys.mjs`, read) are plain sites, none sponsored.
- **Evidence:** measured 2026-12-29: `browser_geospoof_defaults.js` failed on both prefs
  (default true) before the change and passes after, read on the default branch once Activity
  Stream has started (it sets its own defaults only where none exists).
## 2026-12-29: Report Broken Site is hidden (B11)
- **Decision:** product patch B11 (`product/0011-report-broken-site-hidden`) hides Report Broken
  Site's menu items while `ui.new-webcompat-reporter.enabled` is false, our default, as the
  DisableFeedbackCommands policy does. True brings Mozilla's reporter back.
- **Reason:** a report goes to Mozilla's webcompat.com about a browser Mozilla didn't make. The
  pref was meant to remove it, but upstream it only swaps Mozilla's form for a webcompat.com tab
  (`ReportBrokenSite.sys.mjs` `#onReportBrokenSiteHandler`, read); the ☰ menu still showed "Report
  Broken Site" (the launching session's screenshot). No pref hides it, and a policy would show in
  about:policies, so a small patch (6 lines).
- **Evidence:** measured 2026-12-29: `browser_geospoof_defaults.js`
  `report_broken_site_hidden` on https://example.com/: before, the command, the Help menu item
  and the ☰ menu's button were shown and the test failed; after, all hidden, and shown again with
  the pref true.
## 2026-12-29: Popup panels get 22px corners and a thin border
- **Decision:** while the look applies, `panel[type="arrow"]` (the ☰ menu, extension popups and
  the other toolbar panels) gets `--panel-border-radius: 22px` and a border of
  `color-mix(in srgb, light-dark(black, white) 45%, transparent)`, in the look's stylesheet, so
  `geospoof.look.enabled` false removes both. Right-click menus are menupopups and stay native. A
  theme that sets `popup_border` keeps its colour (the rule skips a root whose inline style sets
  `--panel-border-color`, which is where LightweightThemeConsumer writes it); today any such theme
  also turns the look off.
- **Reason:** approved by the maintainer from a mock-up (2026-12-29, relayed by the launching
  session). `!important` because the look is a user sheet, which loses to the browser's own
  author rules otherwise.
- **Evidence:** measured 2026-12-29, `browser_geospoof_look.js` (headless, dark): before, the ☰
  menu had 6px corners and border `rgb(82, 82, 94)` and the test failed; after, 22px, 1px, the
  approved colour, Firefox's again with the look off, and a test theme's `popup_border`
  (`rgb(255, 0, 0)`) kept. The page-size test in the same file still passes.
## 2026-12-29: CI on GitHub-hosted runners for pull requests

- **Decision:** `.github/workflows/ci.yml` runs on every pull request and on `main`: the
  public-content gate, gitleaks, shellcheck, zizmor and syntax checks on Linux; and on macOS, when
  a build input changed, the patches applied to the verified Firefox source, their round-trip
  through `export-patches.sh`, and the add-on's build and tests. The required check is `CI`.
  Releases, engine tests and the leak suite stay on the build Mac, and no signing key is on GitHub.
- **Reason:** the repo is public, so standard runners are free. A standard macOS runner has 3
  cores, 7 GB of memory and 14 GB of disk (GitHub's runner reference, read 2026-12-29), and a plain
  build used 24 GB here, so a full build doesn't fit there. Whether it fits cross-compiled on a
  Linux runner (4 cores, 16 GB, 14 GB) is untried.

## 2026-12-30: docs/gaps.md lists only open gaps, for customers; the audit moves to docs/gap-audit.md
- **Decision:** `docs/gaps.md` is the customer-facing list of what a website can still notice in
  the current release, and what is untested: a direct answer first, a table, then one short section
  per open gap (what differs, when it matters, what to do, how we know). Fixed gaps leave it. The
  2026-12-27 audit with its rounds of fixes, its rank numbers and its references (R1, G1 and the
  rest) moves unchanged to `docs/gap-audit.md`. References that meant a rank ("docs/gaps.md rank
  N") now name `docs/gap-audit.md`; the leak matrix's evidence strings and older text that still say
  `docs/gaps.md rank N` resolve through the pointer at the end of `docs/gaps.md`. The old Passkeys
  anchor is kept, because issue #2 links to it.
- **Reason:** the maintainer asked (2026-12-30) that the page geospoof.com links as "See what still
  differs" list only outstanding gaps, stated up front and easy to scan, with links. The audit still
  has value as the record of how each gap was found and fixed.
- **Evidence:** each open item checked against `main` (the leak matrix, these decisions, the patches
  and additions) and the full leak suite on the 0.1 release app from its DMG (2026-12-30 14:33Z, 253
  of 253 cases, `docs/leak-report.md`). Removed as fixed: ranks 1, 2, 3 (except the 37 locales), 4,
  7, 9, 10 and 11 (each measured, `docs/gap-audit.md`), and the private-phishing-list difference in
  release builds (the 2026-12-29 entry above).

## 2026-12-30: Languages Firefox isn't translated into use the English (British) build with the place's language added
- **Decision:** in the engine module, a tag with a region whose language Firefox doesn't ship in any
  localization and that has no `REGIONAL_FALLBACK` entry (the 37 country locales `sm-AS rn-BI pap-BQ
  dz-BT sg-CF pap-CW ti-ER am-ET fo-FO ak-GH kl-GL ht-HT sw-KE ky-KG lo-LA st-LS mg-MG bm-ML mn-MN
  mt-MT dv-MV ha-NE tpi-PG fil-PH pau-PW rw-RW wo-SN so-SO tkl-TK tk-TM to-TO tvl-TV sw-TZ sw-UG bi-VU
  sm-WS sn-ZW`) gets the `Intl` locale `en-<REGION>` and the language list
  `[<language>] + defaultAcceptLanguagesFor("en-GB")` when `resource://gre/res/language.properties`
  has `<language>.accept = true`, else `defaultAcceptLanguagesFor("en-GB")` alone
  (`UNLOCALIZED_BASE` in `FirefoxLocales.sys.mjs`, `withFirefoxLanguages` in `GeoSpoofEngine.sys.mjs`).
  Nairobi is `en-KE|sw,en-GB,en|en-GB`, Manila `en-PH|en-GB,en|en-GB` (Firefox's Languages dialog
  doesn't offer `fil`; nor `pap tpi pau tkl tvl sn`). A bare tag with no region (a custom `sw`) and an
  unshipped regional tag in a shipped language (`zh-SG`) keep the identity's own list, as before.
- **Reason:** the old list (`sw-KE, sw`) and `Intl` locale (`sw-KE`) are ones no Firefox build has:
  every build's default list is its own locale's, and its `Intl` default is its app locale, or the
  Mac's region when that region's language is the build's (`LocaleService::GetRegionalPrefsLocales`,
  read). The new setup is one a real Firefox has: the English (British) build (the `en-*` rule
  already decided, "Regional tags use a Mozilla build in the same language") on a Mac set to English
  with the country's region, whose user added the local language in Settings ▸ Language. That
  dialog puts an added language first (`addLanguage` in
  `browser/components/preferences/dialogs/languages.js`, read) and offers only the `.accept = true`
  languages. R3 in `docs/gap-audit.md` measured the same kind of setup.
- **Evidence:** the engine module's xpcshell test gained `sw-KE`, `wo-SN`, `fil-PH` (list, worker
  locale, `languageOverride` and `Accept-Language`) and a bare `sw`; it failed before the change
  (`sw-KE`: worker locale and list `["sw-KE","sw-KE,sw"]` where `["en-KE","sw,en-GB,en"]` was
  expected) and passes with it (5 of 5 test files). `regional-language-parity` at Nairobi and
  Manila against Mozilla's en-GB ESR (previous entry): before, all 14 list fields differed (76/90
  cases, 2026-12-30 16:30:01Z); after, all equal (90/90, 16:32:42Z), with
  `language-list-regional-fallback` still spoofed in both runs. **Inferred, not measured:** which
  build people in those countries run, and that their Mac is set to English with the country's
  region. The `Intl` locale `en-KE` is what Firefox gives a page for that Mac by the code above; the
  references can't show it, because `-AppleLocale` reaches only their parent process (their pages
  report `en-US`).
- **Manila and Firefox's Tagalog build** (added 2026-12-31, from the round-five review): Firefox
  153.9.0 ships a Tagalog build (`tl` in `shipped-locales`, the code CLDR maps to Filipino, `fil`),
  and `language.properties` has `tl.accept = true`. Neither the build nor `tl` in the list is used
  for `fil-PH`. The build: its langpack translates 5,970 of the 11,114 Fluent messages the French
  and English (British) langpacks have (counted 2026-12-31), so much of its interface is English
  anyway, and English is an official language of the Philippines; an English build is the likelier
  setup (inferred). `tl` in the list: whether people in Manila add Tagalog in Firefox's dialog is as
  unmeasured as whether people in Nairobi add Swahili, and the rule keeps one test for every place,
  the identity's own language code against `language.properties`, rather than a table of aliases.
  Revisit if usage data for the Philippines turns up.
## 2026-12-30: A new leak-matrix entry: language-list-unlocalized
- **Decision:** `language-list-unlocalized`, measured by `regional-language-parity`: at Nairobi
  (`sw-KE`) and Manila (`fil-PH`) with the language "match", the same list fields as
  `language-list-regional-fallback` compared with Mozilla's en-GB ESR launched with the place's `TZ`,
  `-AppleLanguages '(en-KE)' -AppleLocale en_KE` (and `en-PH`, `en_PH`), and for Nairobi
  `intl.accept_languages` = `sw,en-gb,en`, the string Settings ▸ Language writes after adding
  Swahili (lowercased, the new language first). The `Intl` fields are reported and don't decide the
  surface.
- **Reason:** the previous entry's rule needs a test against Mozilla's own build, or a regression
  would go unseen.
- **Evidence:** measured: known-gap without the rule (2026-12-30 16:30:01Z, 76/90 cases); spoofed
  with it (16:32:42Z, 90/90 cases).
## 2026-12-30: WebTransport sends the page's or worker's Accept-Language (E15)
- **Decision:** engine patch E15 (`engine/0015-webtransport-accept-language`). `WebTransport::Init`
  computes the header the page's own requests would get (its top `BrowsingContext`'s
  `languageOverride` list with Firefox's q-values, `rust_prepare_accept_languages`, as
  `nsHttpHandler::AddStandardRequestHeaders` does) or takes a worker's
  (`WorkerPrivate::AcceptLanguageOverride()`, E7), and sends it as a new last argument of
  `PBackground`'s `CreateWebTransportParent`. `WebTransportParent::Create` hands it to the
  `WebTransportSessionProxy`, which sets it on the session's channel before `AsyncOpen`, beside the
  `Origin` header. An empty value leaves Firefox's own header. No IDL change.
- **Reason:** the session's request is made in the parent with no load group, so
  `HttpBaseChannel::Init` finds no `BrowsingContext` and adds the real list (`docs/gap-audit.md` rank
  12, read). A WebTransport server sees the header with no script, and in stock Firefox it is the same
  list the page's other requests carry. Replacing the existing header keeps its place in the
  request, so the header order doesn't change.
- **Evidence:** the patch test `browser_geospoof_webtransport_accept_language.js` (page, dedicated
  and shared worker, override `ja-JP|ja,en-US,en`) failed before E15 with the real
  `en-US,en;q=0.9` for all three (1 passed, 3 failed) and passes with it (4 of 4). The leak suite's
  `nav-accept-language` (next entry): before, 0 of 6 WebTransport requests carried the page's
  `ja,en-US;q=0.9,en;q=0.8` (2026-12-30 17:45:10Z); after, 6 of 6 (18:02:27Z), with
  `navigation-accept-language` still 60 of 60. E7's test still passes (115 of 115). E15 is 52 lines
  of code and 118 of test; the engine total is 1,454, under the 1,500 budget. Upstream: no
  Bugzilla bug on WebTransport and `Accept-Language` (searched 2026-12-30).
## 2026-12-30: A new leak-matrix entry: webtransport-accept-language
- **Decision:** `webtransport-accept-language`, measured by `nav-accept-language`: at a.test (Tokyo,
  language "match"), the page and a dedicated worker each open `new WebTransport()` to a port nothing
  listens on, and a chrome-scope observer reads the request's `Accept-Language` at
  `http-on-modify-request`; it must equal the header the page's own navigation carried.
- **Reason:** the leak server has no HTTP/3, so the request is read in the parent just before it goes
  out. The comparison is with the page's own navigation, not a reference build, because stock Firefox
  gives every request one list (read, `HttpBaseChannel::Init`).
- **Evidence:** measured: real without E15 (2026-12-30 17:45:10Z, 0 of 6); spoofed with it
  (18:02:27Z, 6 of 6).
## 2026-12-30: A service worker's update check sends the override on an imported script's redirect hops (E7)
- **Decision:** E7 grows rather than a new patch, since it is the same concern (a worker's requests
  with no `BrowsingContext`). When the emulation policy gives a service worker's principal languages,
  `CompareNetwork` (`ServiceWorkerScriptCache.cpp`, the parent's fetch of each script during an update
  check) becomes its channel's notification callbacks. It answers only `nsIChannelEventSink`, sets
  the same `Accept-Language` on each redirect hop and allows every redirect, as the channel with no
  callbacks did. The main script keeps `SetRedirectionLimit(0)`. With no languages from the policy,
  nothing changes.
- **Reason:** E7 set the header only on the first request, and a redirect hop is a new channel that
  gets the real list from `HttpBaseChannel::Init` (`docs/gap-audit.md` rank 4, read). The site's
  server sees it with no script. Stock Firefox sends the same list on every hop.
- **Evidence:** a new task in `browser_geospoof_sw_script_accept_language.js` (a worker importing a
  script through a 302, then `registration.update()`, policy languages `fr-FR,fr`) failed before:
  the first request sent `fr-FR,fr;q=0.9` and the redirect hop `en-US,en;q=0.9` (5 passed, 1 failed).
  With the sink both hops send `fr-FR,fr;q=0.9` (6 of 6). E7's worker test still passes (115 of 115).
  The leak suite's `runtime-switch` (next entry) measured partial before (2026-12-30 19:10:27Z) and
  spoofed after (19:18:15Z). E7 is now 352 lines of code (it was 314), under the 400 limit, and the
  engine total is 1,492, under the 1,500 budget.
## 2026-12-30: A new leak-matrix entry: sw-update-redirect-accept-language
- **Decision:** `sw-update-redirect-accept-language`, measured by `runtime-switch` at Paris: the page
  registers a service worker whose script imports `/sw-update-hop` (a 302 to `/sw-update-import.js`),
  waits until it is active, then calls `registration.update()`. The main script's bytes change on
  every fetch. The server logs the `Accept-Language` of the update check's request for the import
  and of its redirect hop; both must be the page's list.
- **Reason:** the gap is server-visible and was only read; this measures it in the built browser.
  The install-time requests come from the worker itself (E7's `ScriptLoader` sink) and are cleared
  before the update, so the entry covers only the parent's update-check fetch.
- **Evidence:** measured: partial without the sink (2026-12-30 19:10:27Z: the request spoofed, the
  redirect hop `en-US,en;q=0.9`); spoofed with it (19:18:15Z).
## 2026-12-30: The default speech voice follows the language override (E16)
- **Decision:** engine patch E16 (`engine/0016-default-speech-voice`). The macOS speech service
  (`OSXSpeechSynthesizerService.mm`, `MarkLanguageDefaults`) records, for each locale and language
  its `com.apple.voice.compact` voices cover and for "" (a language with none), the voice macOS
  makes default there: the compact voice of the locale; else the language's own, which is the voice
  of the region in a short measured table (`en` `en-US`, `en-SG` `en-GB`, `es` `es-ES`, `fr`
  `fr-FR`, `nl` `nl-NL`, `pt` `pt-PT`, `zh` `zh-CN`) or else the language's first by locale; else
  the compact voice whose locale sorts first. The registry keeps these apart from the stock defaults
  (`nsISynthVoiceRegistry.setLanguageDefaultVoice`) and sends them to content processes with the
  voices (`PSpeechSynthesis`). In a tab with a language override, `SpeechSynthesisVoice.default` is
  true for the voice set for the override's locale, else its language and region, its language, or
  "", and false for every other voice; with none set, or no override, Firefox's own answer. The
  voice order is unchanged.
- **Reason:** `getVoices()` marked the Mac's default voice in a tab spoofing another language, while
  Mozilla's build for that language on a Mac set to it marks that language's voice
  (`docs/gap-audit.md` rank 5). CreepJS compares the default voice's language with the `Intl` locale
  (`voiceLangMismatch`, read). The reference is a Mac set up in the place's language, as for the
  French strings and the regional language lists. macOS picks `NSSpeechSynthesizer.defaultVoice`
  from the process language, so the parent can't ask it for another one; the rule reproduces its
  answers. The plan was `AVSpeechSynthesisVoice(language:)`, which differs from macOS's default for
  66 of the 398 tags measured (`fr-BE` gives Amélie, `fr-CA`, where macOS picks Thomas, `fr-FR`), so
  it isn't used. The voice names aren't changed: macOS gives them in the build's own localization
  (`NSVoiceName`, read), and no API gives one process the names for another language. GeoSpoof
  Browser at Tokyo therefore shows Kyoko as the default with English names, which neither Mozilla's
  Japanese build on an English Mac (Samantha, English names) nor on a Japanese Mac (Kyoko, Japanese
  names) shows. Matching the reference's default removes the mismatch a public script checks; the
  names stay an open gap (next entry).
- **Evidence:** `NSSpeechSynthesizer.defaultVoice` under 398 language tags (`-AppleLanguages`, one
  process each, this Mac's 185 voices, macOS 26): the rule gives all 398. Every launch of Firefox
  listed the same 184 voices in the same order whatever its language (nine launches, two repeats).
  The patch test `browser_geospoof_default_voice.js` failed before E16 (1 passed, 3 failed:
  `setLanguageDefaultVoice` is not a function) and passes with it (9 of 9): a locale's own voice,
  its language's, the one for "", the stock default with none or no override, and a new content
  process getting the language defaults with its voices. The directory's speech mochitests pass with
  E16 (327 of 327, plus the new test's 9). `language-parity`: before, Samantha (`en-US`) at Tokyo
  and Paris (2026-12-30 20:45:03Z); after, Kyoko (`ja-JP`) and Thomas (`fr-FR`), the only voice
  marked default, as in R1b and the French ESR (21:33:24Z and 21:35:42Z). E16 is 193 lines of code
  and 116 of test; the engine total is 1,685 (next entry but one). Unmeasured: a Mac with enhanced
  or premium voices, or a system voice chosen in Settings, and the voice an utterance with no voice
  and no `lang` speaks in (it follows the app's language, read).
## 2026-12-30: New leak-matrix entries: speech-default-voice and speech-voice-names
- **Decision:** `language-parity` reads `speechSynthesis.getVoices()` once the voices have loaded,
  as name, lang and default in order, at Tokyo against R1b (Mozilla's Japanese ESR launched with
  `TZ=Asia/Tokyo`, `-AppleLanguages '(ja-JP)'` and `-AppleLocale ja_JP`, a launch of its own) and at
  Paris against the French ESR (already launched with `fr-FR`). `speech-default-voice` compares the
  default voice's name and lang and needs exactly one voice marked default; `speech-voice-names`
  compares the names in order. Each is spoofed only when both places equal their reference and each
  reference differs from stock English ESR.
- **Reason:** the default voice was measured once, by hand (2026-12-27), and had no case in the
  suite; the names are the part E16 leaves, so they are measured beside it rather than written off.
- **Evidence:** `speech-default-voice`: known-gap without E16 (2026-12-30 20:45:03Z), spoofed with
  it (21:33:24Z). `speech-voice-names`: known-gap in both runs: GeoSpoof Browser shows stock English
  ESR's 184 names at both places, R1b renames 120 and the French ESR 121.
## 2026-12-30: The engine patch budget is 1,700 lines
- **Decision:** engine patches may total 1,700 changed lines of code, tests excluded (it was 1,500).
  No single patch over 400, as before.
- **Reason:** each patch added in round five fixes one difference from stock Firefox that a page or
  a server can see and that the leak suite measures (E15, E7's update-check redirect sink, E16). E16
  took the total past 1,500.
- **Evidence:** 1,685 lines counted from the exported `patches/engine/` (blueprint 4.4): 1,492
  before E16, E16 193. The largest patch, E7, is 352.
## 2026-12-30: A new leak-matrix entry: geo-hidden-tab (found, not fixed)
- **Decision:** `geo-hidden-tab`, measured by `runtime-switch`: `getCurrentPosition` in a spoofed tab
  in the background (`document.hidden` true), read after the per-site part's navigation back to
  b.test. Spoofed means no answer, as in stock ESR; known-gap means GeoSpoof's override answered. It
  is known-gap, and it isn't fixed in this round.
- **Reason:** a page can see it. Mozilla's ESR gives a hidden document no position from the device;
  GeoSpoof's override answers it at once, because `nsGeolocationRequest::Allow` treats the
  override's position as a cached one and delivers it to the request directly, which skips
  `Geolocation::Update`'s check for a hidden document (read; E4 keeps that path). A fix needs a
  design first: a request held while the tab is hidden needs an answer when the tab is shown, and
  Firefox's comes with the device's next position, whose delay on a Mac's Core Location isn't
  measured (a made-up delay would be a timing tell of its own, as for gap rank 6); a held request's
  timeout also has to run as Firefox's does.
- **Evidence:** measured: runtime-switch 2026-12-30 22:46:49Z (78/78 cases; also 22:37:46Z) (`document.hidden` true, Tokyo's position at once).
  The one-off script of the follow-up above, two launches: GeoSpoof Browser with GeoSpoof on answered
  a background tab with the spoofed position after 12 and 17 ms, where stock ESR timed out after 8.1 s.
- **Follow-up (2026-12-31):** fixed, with Core Location's behaviour measured: "A new frame isn't a
  new position, and an answer reaches the tab as one device update".
## 2026-12-30: A spoofed position waits as long as Core Location's answer (E17)
- **Decision:** engine patch E17 (`engine/0017-geolocation-answer-delay`).
  `BrowsingContext.setGeolocationServiceOverride` takes a third, optional `answerDelaysMs` list. Each
  request the tab's override answers (`getCurrentPosition`, a watch's first callback) waits a delay
  picked uniformly at random from the list, with the page's `timeout` running (`timeout: 0` times
  out at once), unless the page's `maximumAge` accepts the override's last answer, as Firefox's
  position cache does. The waiting request is held with the page's other requests, so a change of
  the override answers it at once, as a new device position does, and clearing the override hands
  it to the real device, or ends it when it was answered without a prompt (E14). The timer is armed
  for eight ninths of the delay and then for what is left, because a timer may fire up to an eighth
  of its delay late (`TimerThread::ComputeAcceptableFiringDelay`). An empty list answers at once.
  The list is `ANSWER_DELAYS_MS` in the engine module's `GeolocationTiming.sys.mjs`, all 39 answer
  times measured from Core Location; `GeoSpoofGeoChild` passes it. Every request waits, not only the
  first after a quiet spell.
- **Reason:** stock Firefox on a Mac asks Core Location (`geo.provider.use_corelocation`), which took
  5-164 ms to answer a page (median 66), where GeoSpoof's override answered in 0-17 ms (median 3):
  a page that times its request could tell. The plan was a delay only for a cold request (none
  answered within `geo.timeout`, no watch). The measurement contradicts it: Core Location's call 1 s
  after an answer took 12-89 ms (median 64), the same spread as the cold calls (5-164, median 66),
  so a warm call answered at once would have been a new tell. One pooled list therefore serves every
  request. A delay drawn from the network provider's 229-298 ms would have been wrong for a Mac.
  Samples are used as measured, uniformly at random, never one fixed value. The measured times
  include Firefox's own steps, which the override path also takes (0-17 ms, median 3, on 0.1), so a
  spoofed answer is about 3 ms slower at the median than the samples: left as it is. A request
  in a hidden tab waits the same delay and is then answered, where Firefox doesn't answer it at
  all; that stays the `geo-hidden-tab` gap, which needs its own design (corrected 2026-12-31: this
  sentence said the delay stayed out of the hidden-tab case, which the code never did).
- **Evidence:** measured. Core Location through GeoSpoof Browser 0.1 with GeoSpoof off, Location
  Services allowed, on a MacBook Air (M4) with macOS 27.0.1, 2026-12-30: 10 launches with a fresh
  profile, `getCurrentPosition` right after load (A), 1 s later (B), after 10 s idle (C) and a
  `watchPosition` after another 10 s (D), 39 answers (one watch gave none in 30 s). GeoSpoof on, the
  same protocol: 0-17 ms. The patch test `browser_geospoof_answer_delay.js` failed before E17 (27
  passed, 24 failed) and passes with it (51 of 51), and `dom/geolocation/test/browser` passes (128 of
  128, E4's and E14's tests included). The add-on's `browser_geospoof_geo_timing.js` failed with the
  actor passing no list (37 passed, 1 failed: 12 answers in 4-14 ms) and passes with it; the
  directory passes (226 of 226). The same A-D protocol on the development build with E17 gave
  A-D 21-177 ms (40 calls, median 78) against 8-19 ms on that build without the list, which is
  slower than the release build by about 13 ms; before the timer was re-armed it gave a median of 91.
  `geo-answer-latency`: known-gap on 0.1 (2026-12-30 23:52:03Z, median 18 ms), spoofed with E17
  (2026-12-31 00:37:42Z and 00:38:38Z, medians 80 and 84 ms, every call in range). `geo-prompt`
  10/10 and `runtime-switch` 78/78 pass with it (00:39:06Z, 00:39:51Z). E17 is 95 lines of code and
  243 of test. Unmeasured: a Mac whose Location Services had no recent fix (the runs followed a
  fresh one, so a cold Mac is likely slower), other Macs, and a request while a watch runs (a
  second measurement on 2026-12-30 got no Core Location answer within 20 s in 10 launches, so it
  couldn't be run).
## 2026-12-30: Delivered accuracy is whole metres, as Core Location's is
- **Decision:** the engine module's natural positions keep the unrounded point (under 0.5 m from
  the set one) and give the accuracy in whole metres, the configured value rounded, at least 1 m.
  This amends "2026-12-28: Delivered positions are unrounded, with a fractional accuracy", and
  `geo-coordinate-precision` now requires a whole-metre accuracy instead of a fractional one.
- **Reason:** that entry targeted "unrounded and fractional" because Core Location's format was
  unmeasured; the fraction came from the network provider (9026.353602623592). Firefox on a Mac uses
  Core Location, whose accuracy was a whole number in all 39 answers, while GeoSpoof's was
  fractional in all 40. Changing the matrix entry's criterion corrects the oracle to the measured
  format; it doesn't loosen the test. Decimals already matched (Core Location 13-15 for latitude and
  13-14 for longitude, GeoSpoof 12-15), and altitude, altitudeAccuracy, heading and speed were null
  in both, so nothing else changes.
- **Evidence:** measured, 2026-12-30, the Core Location runs in the entry above (only the format
  was recorded, never a value). `test_geospoof_engine.js` failed with the old module (111 of 112:
  `accuracy in whole metres - 30.79691916840015 == 30`) and passes with the new one (the directory 5
  of 5). `geo-coordinate-precision`: known-gap under the new criterion on 0.1 (2026-12-30 23:52:03Z,
  0/40, accuracy 56.77314588881072), spoofed on the development build (2026-12-31 00:37:42Z, 40/40,
  accuracy 42, 20/20 first and later calls agree).
## 2026-12-30: A new leak-matrix entry: geo-answer-latency
- **Decision:** `geo-first-call-cross-site` reads the time from each `getCurrentPosition` to its
  answer (the first call after a cross-site navigation and one 1 s later, 40 calls). Spoofed means
  every call lies within Core Location's measured range and the median within its middle half, each
  widened by 100 ms for the harness, which took 3-69 ms with no delay at all (0.1, 2026-12-30
  23:52:03Z). Known-gap otherwise.
- **Reason:** the gap had no case in the suite, and a range check alone would pass an override that
  answers in 13 ms (Core Location's range starts at 5); the median is what a page that times its
  requests sees moving.
- **Evidence:** known-gap on 0.1 without E17 (median 18 ms), spoofed with E17 (medians 80 and 84
  ms), the runs in the E17 entry.
## 2026-12-30: The engine patch budget is 1,800 lines
- **Decision:** engine patches may total 1,800 changed lines of code, tests excluded (1,700 since
  earlier today). No single patch over 400, as before.
- **Reason:** E17 (95 lines) fixes a difference a page can measure, `geo-answer-latency`, and took
  the total past 1,700. As with the last raise, each addition fixes one measured page-visible
  difference.
- **Evidence:** 1,780 lines counted from the exported `patches/engine/` (blueprint 4.4): 1,685
  before E17. The largest patch, E7, is 352.
## 2026-12-30: Recursion depth stays a known difference
- **Decision:** gap rank 8 stays open and listed in `docs/gaps.md`. No patch is attempted for it.
- **Reason:** the difference is the build's compiled stack frame sizes: the 0.1 release reads the
  same depths with GeoSpoof on and off, so GeoSpoof's code doesn't cause it (inferred), and no source
  patch changes frame sizes. The build option that might, cross-language LTO, was decided against on
  2026-12-29 ("The release build: PGO, thin LTO, Mozilla's CPU flags"); that needs a rustc on
  Mozilla's LLVM, and nothing about it has changed.
- **Evidence:** measured: 10 native-surfaces runs on the 0.1 release app (build 20261229133626),
  2026-12-30. `Intl.DateTimeFormat().resolvedOptions()` recursion with GeoSpoof off read 27,173 to
  27,178, stock ESR 27,150 to 27,159, in every run; plain recursion and `getTimezoneOffset` overlap
  stock (numbers in docs/gap-audit.md rank 8).
- **Reopened 2026-12-31:** the cause was the crash reporter's environment, not frame sizes
  ("Recursion depth: the crash reporter's environment, not the compiler").
## 2026-12-31: Location requests waiting together are answered together, at times between the measured ones (E17)
- **Decision:** E17 amended. The override keeps one pending answer time per tab: a request that has
  to wait takes it while it is still ahead, and otherwise draws a new one, so requests made while
  one waits are answered with it. A change of the override clears it. A new time is drawn uniformly
  between two neighbouring times of the sorted list (a uniform point on the list's piecewise-linear
  quantile curve) instead of being one of the listed values. `geo-answer-latency`'s median bound is
  widened by 21 ms, the harness's measured upper-quartile overhead, instead of 100 ms; every call
  must still lie within Core Location's range plus 100 ms.
- **Reason:** the round-five review. Each request drew its own delay, so two calls made together
  were answered at unrelated times, where stock Firefox answers every pending request of a page in
  one loop when a position arrives (`Geolocation::Update`, read in `Geolocation.cpp`). That stock
  side is read, not measured: a run on 2026-12-31 against Core Location (the 0.1 release with
  GeoSpoof off, the Mac's screen locked) got no answer within 20 s to any call, as on the second
  try in the E17 entry. Drawing listed values made a page's histogram of answer times 39 spikes plus
  a few ms; drawing between neighbours keeps the range (5-164 ms) and quartiles, removes the spikes,
  and adds no time outside the measured range. A request made after the pending answer has gone
  draws afresh, as stock's waits for the device's next position, which the measured call 1 s after
  an answer covers (12-89 ms). The 100 ms median slack accepted a constant 150 ms delay; the
  harness's overhead on 0.1 was 3-69 ms, median 18, upper quartile 21 (2026-12-30 23:52:03Z).
- **Evidence:** `browser_geospoof_answer_delay.js` gained two tasks and failed before the change
  (69 passed, 5 failed: no wait fell between the times of `[1000, 100]`, and four rounds of four
  requests made together were answered 706-911 ms apart) and passes with it (74 of 74: each round
  0 ms apart, 9 of 16 waits between the two times). `geo-answer-together` (next entry): known-gap
  without the change (2026-12-31 03:16:33Z, 8 of 20 pairs within 10 ms, spread 0-64 ms), spoofed
  with it (03:48:16Z and 03:49:09Z, 20 of 20, spread 0 ms; a third request 30 ms later joined
  them 16 of 20 times). `geo-answer-latency` stayed spoofed under the tighter bound (medians 84,
  85 and 87 ms against 61-94). E17 is now 108 lines of code and 276 of test; the engine total is
  1,793 of 1,800.
- **Limit (added 2026-12-31, the second review):** requests are joined only within one tab's
  override in one content process. A page and a cross-site frame in another process draw separate
  times, where stock's one position update reaches both (read in the source, not measured). Recorded with the
  frame and background-tab change, "A new frame isn't a new position, and an answer reaches the tab
  as one device update".
## 2026-12-31: A new leak-matrix entry: geo-answer-together
- **Decision:** `geo-first-call-cross-site`'s page makes two `getCurrentPosition` calls in one task
  2 s after load, and a third 30 ms later, on each of its 20 navigations. Spoofed means both calls
  of every pair were answered within 10 ms of each other; known-gap otherwise. Whether the third
  joined them is reported, not judged: it joins only while the answer is still pending, which a
  short delay can beat, in stock Firefox as here.
- **Reason:** the gap had no case. The pair needs no reference distribution: stock answers both
  from one position update. The timing page's location read now records its wait too (`waitMs`,
  for `geo-hidden-tab`), and `stock-parity` leaves that field out as time-dependent, as it does
  `ageMs`.
- **Evidence:** the runs in the entry above, and the full run on build 20261231000351 (2026-12-31
  05:21:00Z, 281 of 281 cases): 20 of 20 pairs, spread 0 ms.
## 2026-12-31: A new frame isn't a new position, and an answer reaches the tab as one device update
- **Decision:** two changes, and four new or changed leak-matrix entries.
  - The `GeoSpoofGeo` child remembers, per top context in its process, the position it last set,
    and doesn't set the same one again when a frame's window is created or a second frame is told
    of the same change. Clearing always reaches Firefox.
  - E17 amended: an answer time is delivered once, as a device update is, through the override
    service's `Update`, so it reaches every request and watch of the tab's shown documents
    (`Geolocation::Update`). A hidden document's requests and watches get nothing and wait, with
    their timeouts running, for a later delivery: the next request's answer or a change of place.
  - `geo-hidden-tab` (`runtime-switch`) is spoofed. New entries in `geo-first-call-cross-site`:
    `geo-answer-frame` and `geo-hidden-tab-shown`, spoofed, and `geo-watch-repeat`, known-gap.
    `runtime-switch` now brings the tab to the front for its two navigation reads, which had
    read a background tab, and reads `geo-hidden-tab` with the tab sent back behind the other.
- **Reason:** the round-five review's second pass and the maintainer's request to fix
  `geo-hidden-tab` by matching stock (2026-12-31). Setting an override is a new device position to
  Firefox: it answers waiting requests at once and calls every watch. The child set it again for
  every new window in the tab, so a page could cut E17's wait short by adding a frame, and each
  frame called the page's watches again. Stock Firefox on macOS starts Core Location again for
  each request (`CoreLocationLocationProvider::Startup` stops and starts updates, and
  `ContentParent::RecvAddGeolocationListener` makes a new listener), and that one update reaches
  every pending request and watch in the content process while skipping hidden documents (read).
  Measured through GeoSpoof Browser 0.1 with GeoSpoof off: a background tab's request and watch
  got nothing while hidden (12 of 12 launches) and nothing in the 20-40 s after the tab was shown
  (11 of 11 where the page saw it shown); the next request's answer reached both with it (6 of 6). The override had answered the
  background tab after its delay and called no other watch.
- **Known limits, not fixed:** the override is per tab and per process. A page and a cross-site
  frame in another process each draw their own answer time, where stock's one update reaches both
  (read in the source, not measured), and a request in one tab doesn't reach another tab's watch as stock's
  does. After a request starts the device, Core Location called a watch 2 or 3 times (twice more
  4-12 ms later in 4 launches, once more 494-499 ms later in 2); the override calls it once
  (`geo-watch-repeat`). Six launches don't give a distribution to copy.
- **Evidence:** the engine module's `browser_geospoof_geo_timing.js` gained
  `a_new_frame_is_not_a_new_position`: 50 passed and 2 failed before the child change (the watch
  was called 4 times, once per new frame; one request was answered after 3 ms), 52 of 52 after.
  `browser_geospoof_answer_delay.js` gained two tasks: 82 passed and 4 failed before the E17
  change (a background tab's request and watch were answered while hidden; a request's answer
  didn't reach a running watch), 86 of 86 after (build 20261231022501). `dom/geolocation/test/browser`
  163 passed (3 todo), the engine module's browser tests 240 (1 todo), its xpcshell tests 5 of 5.
  `geo-first-call-cross-site` before (07:21:33Z, build 20261231000351): `geo-answer-frame` and
  `geo-hidden-tab-shown` known-gap; after (07:29:21Z, build 20261231022501): spoofed, and
  `geo-hidden-tab` spoofed in `runtime-switch`; the full suite then passed on build 20261231024743
  from a freshly prepared work tree (07:49:30Z, 283 of 283 cases). E17 is now 114 lines of code and
  337 of test; the engine total is 1,799 of 1,800.
## 2026-12-31: Release notes are GitHub Releases, written in docs/release-notes/
- **Decision:** each release gets a GitHub Release on its tag (`publish-steps.md` step 8, with the
  maintainer's go-ahead), titled with `release.version` and marked as a prerelease while the label
  says beta. The notes are written in `docs/release-notes/<label slug>.md`, from the template in
  `docs/release.md`, and open with `## Highlights`; step 8 adds the download links, whose paths
  carry the build id.
- **Reason:** geospoof.com's `/changelog/browser` is built from this repo's GitHub Releases and
  shows only a release's Highlights section, and the security runbook requires notes that link
  Mozilla's advisory. Notes in the repo get reviewed in the release PR.
- **Evidence:** read the site's `scripts/fetch-changelog.mjs` and `parse-release-notes.mjs`; step 8
  run with `gh` stubbed on the 0.1 beta build folder, and its notes parsed by the site's parser into
  two Highlights paragraphs and the Upgrade impact line (2026-12-31).
## 2026-12-31: A daily check opens an issue for each new Firefox ESR version
- **Decision:** `.github/workflows/esr-check.yml` runs `scripts/esr-check.sh` daily at 21:17 UTC.
  It lists ESR versions newer than `config/upstream.toml` from Mozilla's product-details
  (`firefox_versions.json` and `firefox.json`, so a point release superseded within a day still
  counts) and opens one issue per version, titled "Firefox <version> is out", with the advisory from
  Mozilla's index and the 3-day target. It skips a title already used by an open or closed issue.
  The job has `contents: read` and `issues: write` and no secrets. The PR that bumps, builds and
  tests on a self-hosted runner (blueprint section 10) stays for later.
- **Reason:** the 3-day target depended on someone remembering to look; the next ESR release is
  due 2027-01-08.
- **Evidence:** dry runs against the live product-details on 2026-12-31: with the real pin
  (153.9.0esr) it found none newer; with `--pinned 153.4.0esr` it listed 153.5.0esr to 153.9.0esr,
  153.5.1esr included, and matched each to its MFSA (2026-108 to 2026-138).
## 2026-12-31: The security policy, and how contributions come in
- **Decision:** `SECURITY.md`: only the latest release gets fixes; reports go through GitHub's private
  vulnerability reporting; we acknowledge within 7 days; Firefox bugs that also happen in Mozilla's
  ESR go to Mozilla. A way for a page to read the real location, time zone or language is a
  vulnerability; a way to tell that the place is spoofed without reading the real one is an
  ordinary bug, as `docs/gaps.md` already lists them publicly. `CONTRIBUTING.md`: issues and pull
  requests are welcome, under the licence of the files changed (MPL-2.0, Apache-2.0 in
  `extension/`). The issue forms ask for About's version line and the macOS version, and warn
  against posting coordinates, `about:support` or an IP address. Blank issues are off.
- **Reason:** decided by the maintainer (2026-12-31); GitHub's community profile
  reported no security policy, issue templates or contributing guide.
- **Evidence:** GitHub's guidance on security policies.
## 2026-12-31: A maximumAge hit keeps the answer's timestamp (E17)
- **Decision:** with answer delays set, a request whose `maximumAge` accepts the override's last
  answer gets that position as it was delivered, timestamp unchanged, and the override's age
  reference stays the time it was answered. Without delays the old restamp stays (E4).
- **Reason:** the round-five review's third pass (LOW): E17 stamped a hit with the current time and
  restarted the cache's age, so repeated `maximumAge` calls never aged out, and a hit's timestamp
  was now where Firefox's cache returns the cached fix with its own (`nsGeolocationRequest::Allow`).
- **Evidence:** `browser_geospoof_answer_delay.js` gained two assertions in
  `test_maximum_age_and_timeout`: 86 passed and 2 failed before (the hit was stamped 353 ms after the
  answer; a `maximumAge: 200` request 300 ms later still hit, after 5 ms), 88 of 88 after. E17 lost one line of code.
## 2026-12-31: A watch gets Core Location's next fixes after an answer (E17)
- **Decision:** E17's `setGeolocationServiceOverride` takes two more optional lists, filled by the
  engine module from `GeolocationTiming.sys.mjs`: `answerRepeatsMs`, Core Location's 144 measured
  pairs of times after an answer at which it called a running watch again (second 0 for one more
  call), and `answerStepsUm`, 76 step lengths from its measured distribution under 30 cm. Each
  answer picks a pair; each fix moves a length drawn between neighbouring values in a random
  direction, kept within the longest of them of the position set. A request made before the fixes
  come cancels them, and the position it is answered with has moved on by them. `geo-watch-repeat`
  is spoofed. Two leak cases now judge against Core Location's behaviour instead of a single
  callback: `geo-answer-frame` lets a watch be called up to 3 times while frames load (frames
  still add none), and `geo-coordinate-precision` requires the page's later call to be at a new
  position with the same accuracy instead of agreeing with the first. The engine-module test
  `a_new_frame_is_not_a_new_position` allows the same 3 calls.
- **Reason:** the maintainer's standing instruction to fix a measured, regular difference from
  stock Firefox (2026-12-31). The earlier entry left it open with six launches. Measured through
  GeoSpoof Browser 0.1 with GeoSpoof off (Core Location allowed, timings, counts and distance
  ranges only, never a position), 2026-12-31: 25 launches with a watch running in a tab in front
  and a `getCurrentPosition` every 4 s, 161 starts of the device. 143 called the watch 3 times
  (two new fixes, the first 0-77 ms after the answer, mostly 3-13, the second within 3 ms of it)
  and 18 twice (one new fix 479-569 ms after). The answer itself was the last fix again, with a new
  timestamp, in 99 of 100 (18 launches where it was read); every new fix moved latitude and longitude (72 of 72), and accuracy
  changed twice in 98. Steps (98 fixes, 8 launches): under 0.1 mm 29, 0.1 mm-3 cm 29, 3-30 cm 18,
  30 cm-1 m 9, 1-30 m 13. In 6 launches of 12 back-to-back requests each waited 5-144 ms (13 of 72
  under 16), so a request made before the fixes come is not answered by them: Firefox's provider
  restarts Core Location for each request (`CoreLocationLocationProvider::Startup`), and those
  answers were at a new position in 53 of 66.
- **Limits, not copied:** steps of 30 cm or more (22 of 98 on this Mac, up to tens of metres; they
  depend on the Wi-Fi around the Mac and would move the position more than 1 m from the one set),
  listed in `docs/gaps.md` as "Location updates move less". After the 17 answers faster than 30 ms
  (an answer before Core Location's own), both fixes came 56-84 ms later; the pairs listed are from
  the other 144, so a fast answer here is followed by fixes about 10 ms later. One Mac, one place.
- **Evidence:** `browser_geospoof_answer_delay.js` gained four tasks: 91 passed and 8 failed before
  (the watch was called once, the position never moved), 103 of 103 after, five runs in a row
  (build 20261231111920). A run before the last change found a fix landing exactly on the set
  point (a step toward it as long as the distance); the step is now redrawn, or halves the
  distance. `browser_geospoof_geo_timing.js` gained `an_answer_brings_core_locations_next_fixes`:
  65 passed and 6 failed with the new lists and the old actor, 101 of 101 with the new actor.
  `dom/geolocation/test/browser` 180 passed (3 todo), the engine module's browser tests 286 (1
  todo), xpcshell 5 of 5.
  `geo-first-call-cross-site` on build 20261231111920, 16:33:21Z: `geo-watch-repeat` spoofed (3
  calls, 14 and 15 ms after the first, both at new positions), the other seven cases spoofed; the
  full suite on the same build, 16:35:18Z, 281 of 281 cases (look-size 11, its full-screen cases
  fell back as before), `geo-watch-repeat` 3 calls, 9 and 12 ms after the first. E17 is
  now 239 lines of code and 444 of test; the engine total is 1,924.
## 2026-12-31: The engine patch budget is 1,950 lines
- **Decision:** engine patches may total 1,950 changed lines of code, tests excluded (1,800 since
  2026-12-30). No single patch over 400, as before.
- **Reason:** E17's next fixes (126 lines, the entry above) fix `geo-watch-repeat`, a difference a
  page can measure, and the delivery has to be in C++: a fix the engine module set would answer a
  waiting request, which a cancelled Core Location fix doesn't. As with the last raises, the
  addition fixes one measured page-visible difference.
- **Evidence:** 1,924 lines counted from the exported `patches/engine/` (blueprint 4.4): 1,798
  before. The largest patch, E7, is 352; E17 is 239.
## 2026-12-31: Download checksums are signed with OpenPGP

- **Decision:** each release publishes `SHA256SUMS.asc`, an ASCII-armored detached OpenPGP signature
  over `SHA256SUMS`, made with GnuPG by an Ed25519 key, "GeoSpoof Browser Releases
  <browser@geospoof.com>", valid for 3 years. The maintainer creates and holds the key
  (`scripts/checksum-key.sh`, in its own GnuPG home `~/.config/geospoof-browser/gnupg`, under a
  passphrase) and signs each release in a terminal (`scripts/sign-checksums.sh`, `publish-steps.md`
  step 0). The public key is `config/checksum-key.asc` and its fingerprint is in
  `docs/verify-download.md`, the user guide. `SHA256SUMS` and its signature go beside the files of
  each release and, for the stable download link, at `browser/SHA256SUMS` and
  `browser/SHA256SUMS.asc`. Signing is a separate step: `scripts/release.sh` runs in the background
  and can't ask for a passphrase, and the key then never has to be unlocked during a build.
- **Reason:** the maintainer decided to sign the checksums (2026-12-31). OpenPGP is what this kind
  of download uses: Mozilla signs Firefox's `SHA512SUMS` as `SHA512SUMS.asc` with a key published
  beside it as `KEY`, which `scripts/fetch-source.sh` already checks, and Mullvad's guide to
  verifying its downloads uses `gpg --verify` on a `.asc` signature, so people who check a
  Firefox-based browser are likely to have the tool and the habit (inferred). The others considered: minisign or signify (smaller keys and output,
  but neither is installed on a Mac either, and they aren't what these users' guides use); Sigstore
  (keyless signing tied to a CI identity, which contradicts the maintainer holding the key, and
  needs its own client to verify); Apple's notarization alone (it covers the app on a Mac that
  checks it, not the checksum list, and depends on Apple). Ed25519 is GnuPG's default and gives
  short signatures; the 3-year expiry and the revocation certificate gpg writes bound the damage of
  a lost key.
- **Evidence:** measured on 2026-12-31 with a throwaway key in `/tmp/gsb-*` (gpg 2.5.24): created
  through `scripts/checksum-key.sh`, signed through `scripts/sign-checksums.sh`, verified with
  `gpgv` and, as the guide says, with `gpg --verify` in a fresh keyring. A changed `SHA256SUMS` gave
  `BAD signature`, a changed DMG matched no line and made the script refuse, a signature by another
  key and a guide showing another fingerprint failed, and a wrong passphrase left no signature.
  Read: Mozilla's release folder (`KEY`, `SHA512SUMS.asc`, `config/upstream.toml`) and Mullvad's
  guide (https://mullvad.net/en/help/verifying-signatures, 2026-12-31).

## Open (the maintainer's)

- Legal review: MPL-2.0 obligations, Mozilla trademark terms (the `Firefox` user-agent token,
  "based on Firefox" wording), Widevine, Mozilla services a fork uses by default.

## 2026-12-31: Releases move to GitHub Actions; their secrets live in the protected release environment
- **Decision:** releases will be built, signed and published from GitHub Actions. Signing keys and
  other release secrets may be stored only as secrets of the `release` environment, which needs the
  maintainer's approval and deploys only from `main` and `browser-v*` tags. Until a release runs
  there, releases stay on the build Mac, including the checksum signature. This replaces "no signing
  key is on GitHub".
- **Reason:** the maintainer decided it (2026-12-31); GeoSpoof's iOS and GPS apps release this way.
- **Evidence:** read the environment's protection rules and its secret names with `gh` (2026-12-31).
## 2026-12-31: Help links go to GeoSpoof's help
- **Decision:** `app.support.baseURL` and `app.feedback.baseURL` default to
  `https://geospoof.com/support/browser/` (`branding/geospoof-prefs.js`), so every "Learn more"
  link, the Help menu, the About dialog's help link and "Share ideas and feedback" open GeoSpoof's
  help rather than support.mozilla.org and ideas.mozilla.org. The full Mozilla URLs in other prefs
  stay (`docs/mozilla-services.md`, "Help links").
- **Reason:** the maintainer approved it (2026-12-31). Mozilla's support pages describe Firefox,
  not this build. Neither pref is page-visible.
- **Evidence:** measured 2026-12-31: `browser_geospoof_defaults.js` `help_links_go_to_geospoof`
  failed before (Mozilla's two URLs) and passes after.
## 2026-12-31: The new tab doesn't offer Mozilla's "firefox" wallpapers (B12)
- **Decision:** product patch B12 (`product/0012-newtab-wallpapers-without-firefox-category`)
  leaves the "firefox" category out of the wallpapers and categories `WallpaperFeed.sys.mjs` sends
  to the new tab. The other categories stay.
- **Reason:** the category's title is `{ -brand-product-name }`, so it read "GeoSpoof Browser" over
  Mozilla's artwork. Retitling it would still show Firefox's mascot and Mozilla's sponsor in this
  browser, and the title is a string in Mozilla's `newtab.ftl`. Turning wallpapers off
  (`newtabWallpapers.enabled`) would also remove the abstracts, celestial, photographs and colour
  categories, which carry no product name. Hiding one category is a 3-line change to a module
  that isn't bundled. The new tab could get a newer WallpaperFeed only through a Nimbus train-hop,
  and Nimbus is off (inferred from `AboutNewTab.sys.mjs`).
- **Evidence:** measured 2026-12-31: the bundled `newtab-wallpapers-v2` list has 17 wallpapers in
  the category; four attachments fetched from Mozilla's CDN showed Firefox's fox, its tail, an
  orange gradient and Wrexham AFC's crest. `browser_geospoof_defaults.js`
  `newtab_wallpapers_without_firefox_category` failed before (79 wallpapers offered, the category
  listed) and passes after (62, not listed).
## 2026-12-31: Settings says the build sends no telemetry (B13)
- **Decision:** product patch B13 (`product/0013-data-collection-description`) replaces the en-US
  description of Settings > Privacy's data collection section, "We strive to provide you with
  choices and collect only the minimal data necessary to improve { -brand-product-name } for
  everyone", with "{ -brand-product-name } doesn’t send telemetry, usage pings or crash reports."
  The message id stays.
- **Reason:** the maintainer approved fixing it (2026-12-31). With the product name set, Mozilla's
  sentence reads as GeoSpoof's statement about collection it doesn't do. The new one names only
  what the build measurably doesn't send: telemetry and usage uploads are off
  (`branding/geospoof-prefs.js`, and no request to a telemetry host on the release build,
  `tests/release/check-app.mjs`) and there is no crash reporter (`--disable-crashreporter`). It
  makes no claim about the services the build still uses (`docs/mozilla-services.md`,
  "Services"). Keeping the id keeps the patch to one line; the cost, for other interface
  languages, is in `docs/mozilla-services.md`, "Open".
- **Evidence:** measured 2026-12-31: `browser_geospoof_defaults.js` `data_collection_description`
  read Mozilla's sentence in about:preferences#privacy before and the new one after.
## 2026-12-31: The app's vendor is GeoSpoof (B14)
- **Decision:** product patch B14 (`product/0014-app-vendor`) implies `MOZ_APP_VENDOR` as
  `GeoSpoof` in `browser/moz.configure`, in place of Mozilla's `Mozilla`. `application.ini` says
  `Vendor=GeoSpoof`. The brand term `-vendor-short-name` stays Mozilla ("The brand terms are
  GeoSpoof Browser and Mozilla"): it names Mozilla's services in Mozilla's strings, a different
  thing from who makes the app. `--version` and `--full-version` skip the vendor when it equals
  the name, so they print "GeoSpoof 153.9.0esr" rather than "GeoSpoof GeoSpoof 153.9.0esr" (four
  lines in `toolkit/xre/nsAppRunner.cpp`; LibreWolf's `vendor-name.patch` drops the vendor there
  altogether).
- **Reason:** the maintainer approved fixing it (2026-12-31). With Mozilla's vendor, `--version`
  printed "Mozilla GeoSpoof 153.9.0esr", and macOS put this build's downloaded updates in
  `~/Library/Caches/Mozilla/updates`, the folder Firefox uses. `GeoSpoof` matches the app's
  short name and the macOS profile folders (`~/Library/Application Support/GeoSpoof`,
  `~/Library/Caches/GeoSpoof/Profiles`), so the update folder becomes
  `~/Library/Caches/GeoSpoof/updates` beside them. No page can read the vendor (`navigator.vendor`
  is always empty in Gecko), so stock-ESR parity is unaffected; extensions see it in
  `runtime.getBrowserInfo()`, as they see the name `GeoSpoof`. `MOZ_APP_VENDOR` is a
  `project_flag`, so a mozconfig can't set it and the configure change is one line, like B1. No release
  has shipped (`config/releases.json` is empty), so no installed copy has updates in the old folder.
  Windows and Linux use the vendor in the profile path and registry keys; their first builds start
  with this value.
- **Evidence:** read in 153.9.0esr: `toolkit/moz.configure` 21-25, `build/application.ini.in` 19,
  `toolkit/xre/nsAppRunner.cpp` `DumpVersion`, `toolkit/xre/nsXREDirProvider.cpp` 978-990
  (update folder) and 1566-1574 (macOS profile ignores the vendor), `dom/base/Navigator.cpp` 501.
  Measured on the 2026-12-31 builds: `browser_geospoof_defaults.js` `vendor_is_geospoof` failed
  before (vendor "Mozilla", update folder under `~/Library/Caches/Mozilla/updates`) and passes after;
  `version_names_geospoof_once` failed with the vendor alone ("GeoSpoof GeoSpoof 153.9.0esr") and
  passes with the `DumpVersion` change.
## 2026-12-31: The new tab shows where websites see you
- **Decision:** about:newtab and about:home show a card in place of Firefox's logo and wordmark
  row: the GeoSpoof pin (44 px), the place websites see ("Paris, France") with its local time,
  and one button. Its states, from `GeoSpoofEngine.displayFor()`: `on` and `vpn` (the place,
  "Change"), `off` ("Location Protection is off", a grey pin, "Turn On"), `first` (no place yet,
  "Choose a Place"). "Change" and "Choose a Place" open the GeoSpoof panel; "Turn On" turns
  protection on through the add-on (next entry). The add-on adds `display` to its policy (the
  place's names, whether it follows the VPN, each site location's names); the engine validates
  it leniently, so a bad one only hides the card and never stops spoofing. A policy without
  `display` (an older add-on) shows Firefox's row unchanged. The card is drawn by a
  JSWindowActor (`GeoSpoofNewTab`, `GeoSpoofUI.sys.mjs`) from a finished view model the parent
  publishes in `sharedData` (`GeoSpoof:newtab`, `GeoSpoofDisplay.sys.mjs`), with the pin as
  inline SVG and the sheet from a new package, `chrome://geospoof-ui/`, registered without
  `contentaccessible`. English strings are in `browser/geospoof.ftl`.
- **Reason:** the maintainer picked it in the branding pass (2026-12-31). An actor rather than a
  patch to Activity Stream keeps `patches/` unchanged and leaves the new tab's own features
  alone. The card shows only what the policy says, never anything from Core Location or the
  network, so it can't show the user's real location. No page can reach it: the actor matches
  only the two privileged pages, and a page can't load the package's files (the stock-parity
  leak test checks fetch, image and stylesheet loads of both files against stock ESR).
- **Evidence:** measured 2026-12-31 on a build of this change: `browser_geospoof_newtab.js`
  passed 25 of 25 on about:newtab and about:home (the card directly before the hidden logo row,
  the exact text of each state, the 44 px pin grey only when off, no card and the logo row
  without display, live updates, Change opening the panel); on the build before it, the first
  task timed out waiting for the card. `test_geospoof_display.js` (validation, `displayFor`'s
  states, `formatTime`, `newTabModel`) passes. The stock-parity leak test passed 10 of 10: both
  `chrome://geospoof-ui/` files fail fetch, image and stylesheet loads exactly as in stock ESR
  153.9.0, and the 167 probe fields equal stock's.
## 2026-12-31: The browser's buttons change settings through the add-on's own messages
- **Decision:** a button in the browser's own screens asks the built-in add-on to change a
  setting through `GeoSpoofCommands.send(type, payload)` (parent process). Five types exist:
  `setProtection`, `geocode`, `setLocation`, `syncVpn`, `completeOnboarding`. The `geospoofEngine` experiment API
  gains an `onCommand` event and `reply(id, result)`; the add-on's bridge runs each command
  through the extension's own `handleMessage` (`SET_PROTECTION_STATUS`, `GEOCODE_QUERY`,
  `SET_LOCATION`, `SYNC_VPN`, `COMPLETE_ONBOARDING`), validating the payload first, and replies `{ ok, value }` or
  `{ ok: false, error }`. Only `browser@geospoof.com` may reply. With no listener, `send` wakes
  the add-on's background (`extension.wakeupBackground()`) and waits up to 10 s; each command
  times out after 30 s.
- **Reason:** the settings live in the add-on, which already sends the engine its policy after
  each change. Going through its message handler changes them exactly as the panel does, with
  the panel's network requests and no others, and no second copy of the settings logic. An
  explicit reply, rather than a listener's return value, doesn't depend on return values
  crossing processes. The add-on's background is an event page and may be asleep.
- **Evidence:** measured 2026-12-31: `browser_geospoof_commands.js` turned protection on and off
  through the real built-in add-on, and again after `terminateBackground()` left its background
  stopped; on the build before this change, importing the missing `GeoSpoofCommands.sys.mjs`
  crashed the test browser (a segfault in `CheckForBrokenChromeURL`). `test_geospoof_display.js`
  covers the unknown type, the caller check, `{ ok: false }`, the timeout and no add-on. The
  bridge tests in `bridge.test.ts` (the display, each command's message, bad payloads, the reply)
  failed 11 of 11 against the previous bridge and pass in the extension suite (6,589 tests).
## 2026-12-31: Recursion depth: the crash reporter's environment, not the compiler (E18, B16)
- **Decision:** gap rank 8 is narrowed in the source (not closed: "E18 and B16 ship as a partial
  fix", 2027-01-01), reopening "Recursion depth stays a known difference" (2026-12-30) on new
  evidence. Engine patch E18 (`engine/0018-crash-reporter-environment`):
  a macOS build without the crash reporter sets, in the parent, the environment variables Mozilla's
  crash reporter sets there (`MOZ_CRASHREPORTER_RESTART_ARG_<n>`, `_DATA_DIRECTORY`,
  `_PING_DIRECTORY`, `_EVENTS_DIRECTORY`), with the values it would give them, and gives each child
  `GEOSPOOF_CRASH_REPORTER_ARGS`, as long as the four arguments the crash reporter gives a child.
  Product patch B16 (`product/0016-display-safe-area-compatibility`): Info.plist sets
  `NSPrefersDisplaySafeAreaCompatibilityMode`, and a child gets
  `_NS_SAFE_APERTURE_COMPATIBILITY_MODES=2` when macOS gave the parent
  `APPLE_DISPLAY_SAFE_AREA_COMPATIBILITY_MODE` without it. The new leak test `recursion-depth`
  checks both (surface `recursion-depth`).
- **Reason:** a content process's script stack limit is measured from the top of its main thread's
  stack, where macOS copies the process's arguments and environment. On 0.1 a content process had
  957 bytes less there than stock ESR's: the crash reporter's variables (685 bytes with their
  pointers), its four child arguments (169), and two variables macOS gives Firefox's bundle id on a
  Mac with a camera housing (103). That is the whole gap: with 0.1's environment padded by those
  bytes, its counts equalled stock's. The 2026-12-30 entry's cause, compiled frame sizes, was an
  inference and was wrong for the release build (its workers already matched stock within 1 call).
  Setting the variables the crash reporter would set makes the fix follow Mozilla's code, for any
  user, profile and launch; turning the crash reporter on instead would run a crash helper and
  write crash reports, against B13's "no crash reports". E18 sets the variables only: it creates
  none of the folders they name and starts nothing. Nothing but the crash reporter reads those
  variables (read: no reader outside `toolkit/crashreporter`). B16 puts the app in the camera-housing
  compatibility mode ESR 153 runs in: Firefox never set the key, and macOS applies the mode to its
  bundle id (bug 1737953; Firefox 155 sets the key to NO, so a rebase onto it drops B16,
  `docs/rebase.md`). The key alone gave the app only the first variable (measured), hence the
  child's second. Rejected: lowering `javascript.options.main_thread_stack_quota_cap` by the
  difference. It matched stock on one setup (0.1 with the cap 927 bytes lower read creep 29,460 and
  TorZillaPrint 39,318, equal to stock), but the bytes to make up depend on the home folder, the
  profile path and the launch's arguments (the leak suite's six arguments add 353 bytes that a
  Finder launch doesn't have), so any constant is right for one setup only. Cross-language LTO wasn't
  needed: the 0.1 build already used rustc 1.93.1 on LLVM 21.1.8, the version of Mozilla's clang
  (its `config.status`), not 1.97 on LLVM 22 as the 2026-12-29 entry says, and Mozilla's 153.9.0
  XUL carries rustc 1.94.1's commit (`/rustc/e408947…`), also LLVM 21.1.8
  (rust-lang/llvm-project's `LLVMVersion.cmake` at 1.94.1's submodule). Tor Browser and Mullvad
  Browser build without a crash reporter too (`build/moz.configure/basebrowser.configure`:
  `imply_option("--enable-crashreporter", False)`) and keep Firefox's stack quota
  (`XPCJSContext.cpp`, `StaticPrefList.yaml` on `tor-browser-160.0a1-17.0-2`); no issue on recursion
  depth was found in either tracker. Their users are meant to look like each other, not like Firefox
  (read 2026-12-31). TorZillaPrint rounds the count it hashes to thousands (`js/globals.js`,
  arkenfox/user.js#1789); CreepJS shows its stack size without hashing it (`src/status/index.ts`).
- **Evidence:** measured 2027-01-01 on this Mac (Mac16,13, macOS 27.0.1). `recursion-depth` on a
  release build with E18 and B16 (PGO, `obj-macos-release`, its packaged copy signed ad hoc), run at
  06:22:06Z, 2/2 cases: a content process's stack top 7,141 bytes in each of 3 launches against stock
  ESR's 7,138-7,139; CreepJS 29,459 against 29,458, TorZillaPrint 39,317 against 39,316,
  resolvedOptions 27,365-27,366 against 27,365-27,367, workers 21,671/21,710 against 21,672/21,711.
  The same build without the C++ read 6,335 against 7,237 (2026-12-31 23:05:56Z). Launched through
  LaunchServices (`open -n`, no harness arguments), a content process's stack top was 7,018-7,019
  bytes against stock's 7,014-7,015, where the build without E18 read 6,177 against 6,940. E18's
  mochitest `browser_geospoof_crash_reporter_environment.js` on a development build: 2 passed and 7
  failed before the C++, 9 passed after. No `Crash Reports` or `Pending Pings` folder appeared under
  `~/Library/Application Support/GeoSpoof` and no `crashes` folder in the profile (stock ESR's profile
  has `crashes/events`; a profile folder isn't visible to pages).
## 2027-01-01: E18 and B16 not shipped: a residual of one or two calls remains
- **Reversed 2027-01-01:** "E18 and B16 ship as a partial fix", below. The measurements stand.
- **Decision:** the entry above stays on `fix/recursion-depth` and is not merged. Recursion depth
  stays a known difference ("Recursion depth stays a known difference", 2026-12-30, still stands,
  though its cause is now known: see the entry above).
- **Reason:** the full suite at 2027-01-01T06:29:08Z failed `recursion-depth` on resolvedOptions
  (ours 27,356-27,361, stock 27,359-27,360, `DEPTH_SLACK` 2). Before changing the test's bound, the
  pass criterion was written down before measuring:
  per stable count and the stack top, |median(ours) - median(stock)| <= half of stock's own spread
  over its launches, and Mann-Whitney two-sided p >= 0.05. It fails. The fixed build is not
  indistinguishable from stock: on this Mac it reads exactly one call more in CreepJS's and
  TorZillaPrint's counts and one fewer in both worker counts in every launch, where stock doesn't
  move. The worker offset is the same as before E18 (21,671/21,710 against 21,672/21,711 on 0.1), and
  ours reads deeper in the page with 2-4 more bytes of stack top, so the residual is most likely
  compiled frames (inferred, not measured), which E18 and B16 don't touch. Under LaunchServices resolvedOptions also reads two calls more. The pre-fix gap
  was 15-20 calls, so the patches remove most of it, not all.
- **Evidence:** measured 2027-01-01 on this Mac (Mac16,13, macOS 27.0.1), release build
  `obj-macos-release` with E18 and B16 (3a6427d), its packaged copy signed ad hoc. Leak harness: 4 runs
  of `recursion-depth` back to back (07:42:25Z-07:45:14Z), 12 launches each, stock and ours
  alternating, all 4 runs 2/2 with `DEPTH_SLACK` 2. Median ours / stock, stock's spread W, p:
  stack top 7,123 / 7,121 bytes (W 0, p < 0.001); CreepJS 29,459 / 29,458 (W 1, p < 0.001);
  TorZillaPrint 39,317 / 39,316 (W 1, p < 0.001); resolvedOptions 27,365 / 27,365 (ours
  27,365-27,367, stock 27,362-27,366, W 4, p 0.21); worker CreepJS 21,671 / 21,672 and worker
  TorZillaPrint 21,710 / 21,711 (W 0, p < 0.001). LaunchServices (`open -n` of clones at
  equal-length paths, fresh profiles under `/tmp/gsb-r8ls3`, a local page running the suite's
  `window.recursion()`, no spoofing configured), 10 launches each, alternating: stack top 6,904.5 /
  6,901 (W 1); CreepJS 29,463 / 29,462 (W 0); TorZillaPrint 39,322 / 39,321 (W 0); resolvedOptions
  27,370 / 27,368 (ours 27,369-27,370, stock 27,364-27,368, W 4, p < 0.001); workers 21,671 / 21,672
  and 21,710 / 21,711 (W 0); every p < 0.001. Plain recursion was indistinguishable in both (p 0.31,
  0.14). Both sets of runs needed `ApplePersistenceIgnoreState` set for `com.geospoof.browser`
  (AppKit's reopen-windows alert, progress.md session 3), deleted afterwards.
## 2027-01-01: E18 and B16 ship as a partial fix
- **Decision:** E18 and B16 are merged, reversing "E18 and B16 not shipped" above. Recursion depth
  stays a known difference: the `recursion-depth` surface is `known-gap` and `docs/gaps.md` lists it
  with the new numbers. The test never reports `spoofed`; its cases now fail when a count leaves the
  measured residual of stock's range over 3 launches (CreepJS, TorZillaPrint and both worker counts
  2 calls, resolvedOptions 5, which moves by up to 5 between launches of one build), so the gap
  before E18 fails them (CreepJS +15, TorZillaPrint +20, resolvedOptions +12 to +21).
- **Reason:** the drop held the patches to "can't be told apart from stock", and that was the wrong
  bar. The question is whether a patch brings the browser closer to stock ESR without making
  anything worse; the maintainer's standing instruction is to attempt a fix for anything fixable whose
  detectability and difference from Firefox we know. Against the same release build without the C++,
  under the same harness (2026-12-31 23:05:56Z, 3 launches each), no measure moves away from stock:
  stack top -902 bytes to +2; CreepJS +15 calls to +1; TorZillaPrint +20 to +1; resolvedOptions 12 to
  21 over stock's range to overlapping it (12 launches, p 0.21; +2 through LaunchServices); worker
  counts -1 and -1 before and after (21,671/21,710 against 21,672/21,711 in both), as on 0.1. Plain
  and `getTimezoneOffset` recursion move by thousands between launches and overlap stock with the
  fix (p 0.31, 0.14). Nothing else a page sees changed: every other leak test passed in the full
  suites with the fix (06:29:08Z, 07:53:27Z and 08:07:06Z). For the user, E18 starts no crash helper and
  creates no folder (measured, entry above), and B16 puts the app in the camera-housing
  compatibility mode Firefox ESR runs in on a Mac with a camera housing, so a full-screen window
  there should sit below the housing as Firefox's does (inferred from bug 1737953, not measured).
- **Renumbered:** the camera-housing patch is B16, `product/0016-display-safe-area-compatibility`;
  B15, `product/0015-sync-strings`, merged first ("Mozilla-account Sync is on (B15)"). The entries
  above call it B16 too.
- **Evidence:** the two entries above, and the full suite at 2027-01-01 08:07:06Z (`docs/leak-report.md`):
  every test passed, `recursion-depth` 2/2 and known-gap, stack top 7,163 bytes against 7,161.
## 2026-12-31: The engine patch budget is 2,050 lines
- **Decision:** engine patches may total 2,050 changed lines of code, tests excluded (1,950 since
  earlier the same day). No single patch over 400, as before.
- **Reason:** E18 (the entry above) fixes gap rank 8, a difference a page can measure, and it has to
  be in C++: the parent's environment and a child's launch environment are set there.
- **Evidence:** counted 2026-12-31 from the exported `patches/engine/` (blueprint 4.4): 2,014 lines
  of code, 1,924 before and E18's 90 (118 of test); the largest patch is still E7, 352.
## 2026-12-31: Mozilla-account Sync is on (B15)
Supersedes "Mozilla-account Sync and the Terms of Use prompt are off" for Sync. The Terms of Use
prompt and preonboarding stay off.
- **Decision:** `identity.fxaccounts.enabled` keeps Firefox's default, true: the account button,
  Settings > Sync, Firefox View's tabs from other devices and Send Tab work as in Firefox, and a
  user who signs in syncs with Mozilla's servers. Three changes come with it:
  - Product patch B15 (`product/0015-sync-strings`) rewrites eight en-US account strings that
    would say something false with the product name set: "Sign in to sync" and "Reconnect to your
    account…" (a Mozilla account, not a GeoSpoof one), "Sync with Firefox on your phone or tablet",
    "1. Open Firefox on your mobile device." and "Try Firefox for mobile" (there is no GeoSpoof
    Browser for phones; the pairing code is for Firefox), "Your tabs on all your devices", "Sign
    in on your phone or another computer to see tabs here", and "…instantly accessible on all your
    devices" (it said "everywhere you use GeoSpoof", which is also the iOS app). The message ids
    stay.
  - `branding/geospoof-prefs.js` sets `services.sync.prefs.sync.<name>` false for the eight prefs
    this build turns off where Firefox has them on and Firefox would sync: studies
    (`app.shield.optoutstudies.enabled`), `nimbus.rollouts.enabled`, the two CFR recommendation
    prefs, new-tab stories, sponsored shortcuts and stories, and the download checks
    (`browser.safebrowsing.downloads.enabled`).
  - Nothing changes in what Sync sends about itself: its storage requests carry
    `GeoSpoof/<version> (<OS>) FxSync/<Sync version>.<build id>.desktop`, and the device registers
    as "<user>’s GeoSpoof on <computer>".
- **Reason:** the maintainer decided it (2026-12-31), on new evidence. Mozilla's terms for
  third-party Sync clients (https://mozilla-services.readthedocs.io/en/latest/tos.html, marked
  archived, read 2026-12-31) let a client use Mozilla's hosted Sync under Mozilla's Firefox Sync
  terms if it keeps a privacy policy, stores data only encrypted, doesn't hide or mask its
  identity, is non-confusing about who people are dealing with, and doesn't imply Mozilla made or
  endorsed it. Sync encrypts on the device, its user agent starts with the app's name, and B15
  removes the strings that named a GeoSpoof account or a GeoSpoof Browser for phones. LibreWolf
  lets users turn Sync on (https://librewolf.net/docs/faq/, "Can I use Firefox Sync with
  LibreWolf?", read 2026-12-31). The old decision's "ask Mozilla first" was the
  2026-12-28 legal research's precaution; Sync stays on the legal review's list (blueprint
  section 14). Sync is on by default because it is in stock Firefox ESR, the oracle, and nothing is
  sent until the user signs in (inferred from the code: FxA and Sync make no request while signed
  out). The prefs are left out because Sync sends a pref at its default as "no value" and the
  receiving device clears its own setting (`services/sync/modules/engines/prefs.sys.mjs`
  `_getAllPrefs`, `_setAllPrefs`): a user who had turned studies or sponsored content off in
  Firefox would find them on again there after GeoSpoof Browser synced. LibreWolf's FAQ gives the
  same warning about syncing settings across installations. The GeoSpoof add-on keeps its
  settings in `storage.local`, which Sync doesn't sync, so locations stay on the computer. The
  site's privacy policy line is separate work.
- **Not measured:** a real sign-in, the first sync and what Mozilla's servers accept. They need a
  Mozilla account and are the maintainer's to do (`docs/mozilla-services.md`, "Sync: what a
  real sign-in still has to show").
- **Evidence:** read in 153.9.0esr: `services/sync/modules/util.sys.mjs` 76-96 (the user agent),
  `services/sync/modules/resource.sys.mjs` 100, `services/fxaccounts/FxAccountsDevice.sys.mjs`
  `getDefaultLocalName`, `browser/app/profile/firefox.js` 1671-1760 (the synced prefs).
  Measured on the 2026-12-31 build (before) and the 2027-01-01 build (after), headless:
  `browser_geospoof_sync.js` failed before (30 of 49 checks: the account UI disabled, the eight
  strings Mozilla's, the eight prefs uploaded and taken from another device) and passes after
  (40/40), and `browser_geospoof_defaults.js` failed before on `identity.fxaccounts.enabled` and
  passes after (75/75). Sync's storage user agent, measured against a local server:
  `GeoSpoof/153.9.0 (Intel Mac OS X 10.15) FxSync/1.155.0.<build id>.desktop`; the token and
  account servers got the browser's `… Firefox/153.0`; the default device name "<user>’s GeoSpoof
  on <computer>". The ☰ menu's account item opens `accounts.firefox.com` with `service=sync`.
  Mozilla's own Sync UI tests pass on the build (`browser/components/preferences/tests/sync`,
  `browser/base/content/test/sync`, Firefox View's two synced-tabs tests). Leak suite: every test
  passed with no status change; `stock-parity` 161 fields equal.
## 2027-01-01: The look keeps Firefox's accessibility
- **Decision:** the look takes nothing away from VoiceOver, Increase Contrast or keyboard users,
  with Firefox's own look (`geospoof.look.enabled` false) as the oracle, checked by
  `browser_geospoof_look_a11y.js`. Two changes to the look:
  - A tab's keyboard focus ring, and with Increase Contrast the selected and hovered tab's
    outline, are drawn on the tab's `.tab-content` (`geospoof-look.css`, last rule). Firefox draws
    them as the outline of `.tab-background`, which WaveFox's attached tabs set to `none` and clip
    to the curved tab shape. The ring takes Firefox's conditions and colours, so nothing new is
    drawn without keyboard focus or Increase Contrast; it is a rounded box inside the tab, not
    the curved shape.
  - A tab's audio button ("Mute tab", "Unmute tab") stays in the accessibility tree, undrawn
    (`opacity: 0`, no pointer events) and laid over the tab's icon, where WaveFox removed it with
    `display: none`. The badge on the icon is still the control you see and click.
- **Reason:** the maintainer asked for an accessibility check of the look and fixes (2026-12-31).
  A page can't see either change: both are in the window's user sheet.
- **Evidence:** measured 2027-01-01, headless, on the 2027-01-01 build. Before the fix: the
  muted tab's "Unmute tab" button was missing from the tree with the look (44 accessibles without
  it, 42 with); a keyboard-focused tab drew 0 focus-colour pixels against Firefox's 967, selected
  or moved to with accel+arrow; Increase Contrast drew 0 outline pixels on the selected and
  hovered tab against Firefox's 541 and 467. After: the trees are equal (toolbars and tabs 44, the
  muted tab 5, the ☰ menu 31), the focus rings 523 and 916 pixels, the outlines 414 and 419. The
  muted tab's pixels were identical with and without the audio button element. Already fine
  before: the toolbar buttons' focus rings (7 buttons, 216-217 pixels with the look against
  195-227 without), the ☰ menu's 18 focusable items (the same ring, inside the 22px corners),
  and the ☰ menu's border with Increase Contrast (3.35:1 against Firefox's 1.14:1).
  Increase Contrast is simulated with `ui.useAccessibilityTheme` 1, the LookAndFeel value macOS's
  setting feeds (`widget/cocoa/nsLookAndFeel.mm`, `accessibilityDisplayShouldIncreaseContrast`,
  read); the chrome then matches `(prefers-contrast: more)`. The leak suite on the same build
  passed every test with no status change (2027-01-01 18:54Z); look-size ran 11 cases, not 13,
  because the two native full-screen cases never entered full screen with the Mac's screen locked,
  as on 2026-12-29, and the hand-set full-screen state in `browser_geospoof_look.js` still gives
  the page the same size.
- **Not checked:** VoiceOver itself (the test reads the tree `accessible/mac` exposes, not what
  VoiceOver speaks), the real macOS Increase Contrast setting, Windows High Contrast, and the
  GeoSpoof popup's own content. Multiselected tabs keep WaveFox's 1px accent line in every mode;
  Firefox outlines them in the focus colour.
## 2026-12-31: The toolbar button shows the city and its local time
- **Decision:** while the GeoSpoof add-on's button (`browser_geospoof_com-browser-action`) is in a
  toolbar (the nav bar, tab strip, bookmarks toolbar or menu bar), it keeps its pin and shows the
  city websites see and its local time, "Paris 9:42 PM" (13 px, the city in medium weight capped at
  12em with an ellipsis, the time in tabular figures). It follows the selected tab through
  `GeoSpoofEngine.displayFor()`: a site location shows that site's place ("Tokyo"), protection off
  shows a grey pin and "Off", and a site out of scope shows "Off" too. Before a place is chosen, or
  with a policy without `display`, the button is unchanged. While the label shows, the badge is
  hidden (the words carry the state) and the tooltip is ours ("GeoSpoof: Paris, France", "…, synced
  with your VPN", "GeoSpoof: Tokyo, Japan on example.com", "GeoSpoof: Off on example.com"); a
  MutationObserver puts it back when the add-on writes its title and restores the add-on's latest
  title when the label goes away. In the extensions panel or the overflow menu the button is
  unchanged. `GeoSpoofToolbar.sys.mjs` draws it; `chrome://geospoof-ui/content/toolbar.css` styles
  it; the strings are in `browser/geospoof.ftl`.
- **Reason:** the maintainer picked it in the branding pass (2026-12-31), having asked for the
  current location and time zone in the toolbar. The label is a span inside the button's badge
  stack, after the icon, so Firefox's own hover, pressed and focus shapes cover pin and words as
  one button, and no patch is needed. The stack keeps its padding and the label is no taller than
  the 16 px icon, so the toolbar keeps its height and the address bar gives up the width. Like the
  new tab, it shows only what the policy says, never Core Location or the network.
- **Evidence:** measured 2026-12-31 on a build of this change: `browser_geospoof_toolbar.js` passed
  29 of 29 headless (each state's label and tooltip, following the selected tab, the grey pin, the
  badge hidden only beside the label, no label in the extensions panel, the time ticking, and the
  nav bar 40 px and the page 1366x683 with no label, "Paris" and a 40-character city); on the
  build before it, all 8 of its tasks timed out waiting for the label. The look-size leak test
  passed 12 of 12: on a first launch the page got inner 1280x956, outer 1280x1040 with and
  without the label ("Paris7:15 AM" as text), equal to stock ESR 153.9.0.

## 2026-12-31: A welcome page on first launch
- **Decision:** a new profile's first window opens one tab, `about:geospoof-welcome`, titled
  "Welcome", with an empty address bar: the GeoSpoof pin (48 px), "Choose where websites see you",
  a line on what the choice does, and a city search. "Use <city>" (the green button, shown once a
  result is highlighted, with Enter doing the same) sends `setLocation` and then
  `setProtection {enabled: true}`; "Sync with VPN" sends `syncVpn` and then `setProtection`; "Not
  Now" changes nothing. Each then sends `completeOnboarding` (the extension's `COMPLETE_ONBOARDING`,
  which sets `onboardingCompleted`) and goes to `about:home`, where the new tab card takes over; a
  failed `completeOnboarding` is logged and the page leaves anyway. A failed Use or Sync stays on
  the page and completes nothing. The page is
  an about module (`AboutGeoSpoofWelcome.sys.mjs`) shaped like `about:debugging`: it loads
  `chrome://geospoof-ui/content/welcome.html` in the parent process with the system principal, with
  the flags `ALLOW_SCRIPT | IS_SECURE_CHROME_UI | HIDE_FROM_ABOUTABOUT` and no
  `URI_SAFE_FOR_UNTRUSTED_CONTENT`, and sends commands through `GeoSpoofCommands`. The branding sets
  `startup.homepage_welcome_url` to it; Firefox opens that URL once, for a new profile only, and
  alone (`browser.startup.firstrunSkipsHomepage`). `GeoSpoofUI.sys.mjs` adds the URL to each
  window's `gInitialPages` so the address bar stays empty, as on `about:home`. The search waits for
  3 characters and 300 ms as the panel's does, ignores an answer older than the newest request, and
  sets every string from the add-on with `textContent`. Strings are in `browser/geospoof.ftl`.
- **Reason:** the maintainer picked it in the branding pass (2026-12-31). A parent-process page can
  use the command channel directly, with no actor and no content-process code; a web page can't
  navigate to it, frame it or fetch it, and stock ESR has no such page, so a page sees the same
  refusal in both. Use and Sync turn protection on because choosing where websites see you is the
  page's whole purpose, and the panel's own place pick leaves protection as it was. Nothing is
  looked up until the user types, so the page makes no request on its own. Without
  `completeOnboarding` the panel's first open showed the extension's own first-run dialog
  ("Welcome to GeoSpoof!", `src/popup/settings.ts`), a second welcome for steps already done; the
  extension skips that dialog on Safari for the same reason, because the app owns onboarding there.
  Not Now completes it too: the extension counts Escape on its dialog as finishing onboarding ("a
  dismissed tip shouldn't come back", `src/popup/onboarding.ts`), and Not Now is the same dismissal.
  Profiles that never saw this page (the 0.1 beta's) keep the dialog, their only first-run guidance.
- **Evidence:** measured 2027-01-01 (UTC) on a build of this change: `browser_geospoof_welcome.js`
  passed 36 subtests headless (the default branch's welcome URL, `getFirstWindowArgs()` for a new
  profile returning exactly `about:geospoof-welcome`, a non-remote page with the system principal,
  tab label "Welcome", an empty address bar, the 48 px pin, one lookup for "Lis" after the debounce,
  the rows and highlight, the arrow keys, Enter and Use, Not Now, Sync with VPN, the search and VPN
  failures, no lookup for two letters, and a page's own script refused: "Location.href setter:
  Access to 'about:geospoof-welcome' from script denied", its iframe not loading it); on the build
  before it, three of its first tasks failed and the page never loaded. A test that navigates from
  SpecialPowers' sandbox uses the system principal, gets past the content process's check and
  crashes the parent at the parent's check ("Illegal load attempt of about:geospoof-welcome URL
  from webIsolated"), so the test has the page's own script try. The stock-parity leak test passed
  11 of 11: `about:geospoof-welcome` and `chrome://geospoof-ui/content/welcome.html` fail fetch,
  image and stylesheet loads exactly as in stock ESR 153.9.0, and the 173 probe fields equal stock's.
  look-size passed 12 of 12; its real first run opened `about:geospoof-welcome` (the update to
  "The 28px-short first run was the Bookmarks Toolbar on about:home").
  `completeOnboarding`, measured 2027-01-01 on a build of it: `browser_geospoof_commands.js` sent it
  through the real add-on, which answered `{ success: true }` and stored `onboardingCompleted: true`
  (false before), 3 of 3; `browser_geospoof_welcome.js` passed 37 subtests, with
  `completeOnboarding` last on Use, Enter, Sync with VPN and Not Now, not sent when Sync fails, and
  the page leaving when it fails; `bridge.test.ts` maps it to `COMPLETE_ONBOARDING`. On the build
  before it the commands test failed ("completeOnboarding: not a command"), the welcome test failed
  5 of 37 and the bridge test 1 of 20.
## 2026-12-31: The installer window and file icons are GeoSpoof's
- **Decision:** the DMG window shows GeoSpoof's background A, `#f5f5f7` with a `#2e7d32` arrow from
  the app to Applications and no text (1440x880 px at 144 dpi, 720x440 pt), the app as
  "GeoSpoof Browser.app" and a link named `Applications`, not Mozilla's `" "`, since the background
  has no text and Finder's label is the only one. Window, icon size (128 pt), label size (12 pt) and
  positions (the app at 209, 190, the link at 472, 190) are Mozilla's, read from unofficial's
  `dsstore`. The `.DS_Store` is made once by `branding/make-dsstore.sh` (with `make-dsstore.py`,
  `ds-store` 1.3.4 and `mac-alias` 2.2.4 through `uv`, build tools only) and committed as
  `branding/assets/dsstore`, as Mozilla commits theirs; `branding/generate.sh` copies it and fails if
  it doesn't name `<display name>.app`. The volume icon (`disk.icns`) is the app icon, and documents
  the app opens get `document.icns`, a white page with a folded corner and the two-tone pin, with a
  simpler 16 px drawing at 16 and 32 px; both hold 16x16 to 512x512@2x. All four files are copies of
  exports from GeoSpoof's brand masters (not published). `scripts/make-dmg.sh` makes the unsigned DMG and
  `scripts/release.sh` calls it. Amends "Branding is generated from `browser/branding/unofficial`;
  macOS assets only": only the Windows assets stay unofficial's now.
- **Reason:** the maintainer picked background A and the document icon option A in the branding pass
  (2026-12-31). A was to ship only if Finder's labels read on it, because Finder draws icon labels in
  the system appearance's colour whatever the picture; the grey fallback C (`#767676`, white arrow)
  is kept with the brand masters for that case.
- **Evidence:** measured 2027-01-01 (UTC) on a build of this change: the app's
  `Contents/Resources/document.icns` equals `branding/assets/document.icns` (`cmp`); `iconutil -c
  iconset` lists all ten sizes in both icns; the DMG's background reads 144 dpi (`sips`). Before
  this change the volume's custom-icon flag was never set: `hdiutil create -srcfolder` doesn't copy
  it from the stage folder (`GetFileInfo -a` on the volume: `avbstclinmedz`), so `make-dmg.sh` sets
  it on an attached read-write image and then compresses (`avbstClinmedz`). Labels: with the Mac in
  Dark Mode the maintainer opened the DMG and read both labels on A easily (seen by eye; no capture,
  since the agent's process couldn't record the screen then). In Light Mode, later the same day, a
  capture of the Finder window (a DMG from `make-dmg.sh` on the integration build) shows both labels
  dark on A's light grey, the app and the `Applications` link at their two positions, and the arrow
  between them (seen in the capture, not measured as a contrast ratio).
## 2027-01-02: New leak-matrix entries for private windows and container tabs
- **Decision:** the `private-containers` test measures four new entries: `private-window-identity`
  and `container-tab-identity` (the identity a private window's tab and a Personal container tab
  get at load, after a runtime change and in a site location, in the page, its first script, an
  iframe and every kind of worker, including the workers' requests), `private-container-geo-permission`
  (the prompt and `permissions.query` in those tabs, prompts on and off) and
  `geo-permission-query-workers` (`permissions.query` for geolocation in the page and in a
  dedicated, a shared and a service worker of a normal, a private and a container tab). All four
  are spoofed. The test found that after a location change only the first service worker
  registration of an origin was restarted; the engine module now restarts every registration of a
  changed origin (`restartChangedServiceWorkers`), in the same change.
- **Reason:** private windows and containers had never been tested, and they are in scope
  (blueprint 4.8): a page there must see the same identity as in a normal tab.
- **Evidence:** measured: the entries' evidence in `tests/leak-matrix.json` (three runs,
  2027-01-02 06:05-06:08Z, 510/510 cases each).
## 2027-01-02: With prompts off, a shared or service worker's permissions.query says "prompt", as after a one-time Allow
- **Decision:** kept as it is. With "Preserve location prompts" off, E14 answers a tab's
  `permissions.query` for geolocation with `granted` in the page and its dedicated workers, which
  have the tab, while a shared or service worker, which has none, reads the permission store and
  gets `prompt`. That is what stock Firefox ESR reads after a one-time Allow, the prompt's default
  (the "Remember this decision" box is unticked) and its only kind in a private window (no box):
  the Allow is a permission for that tab (`PermissionDelegateHandler::GetPermission` asks
  `TestForBrowser`), and `PermissionStatusSink::ComputeStateOnMainThread` gives a worker with no
  ancestor window the store's answer. Answering `granted` there would need a decision that isn't
  per tab, which is the stored permission E14's review rejected ("The browser asks for location by
  default; turned off, Geolocation answers spoofed tabs (E14)").
- **Reason:** the review of the private-containers change (2027-01-02, HIGH, "likely") read the
  code and expected page `granted` with worker `prompt` to contradict stock ESR, which reads
  `granted` everywhere with a remembered Allow. Measured, stock reaches the same pair after a
  one-time Allow, so it is not a state stock never shows.
- **Still different (read, not measured):** with prompts off, a page can read `granted` in a tab
  where nobody was asked. In stock ESR that pair (page `granted`, shared or service worker
  `prompt`) follows an Allow in the same tab within the hour the temporary permission lasts
  (`privacy.temporary_permission_expire_time_ms`), so a site that marks every load it sees (for
  example in `sessionStorage`) could notice a grant on its first load in a tab. This comes from
  answering without a prompt at all, in every kind of tab; "Preserve location prompts" is on by
  default, and then the browser asks as stock does.
- **Evidence:** measured: `geo-permission-query-workers`, private-containers 2027-01-02 06:05Z,
  06:07Z and 06:07:47Z: stock ESR, in each kind of tab, before asking prompt in all four, after a
  one-time Allow page and dedicated worker `granted`, shared and service worker `prompt`; after a
  remembered Allow `granted` in all four. GeoSpoof Browser prompts on: the same before and after
  Allow; prompts off: page and dedicated worker `granted`, shared and service worker `prompt`.
  Read: `PermissionStatusSink.cpp`, `PermissionDelegateHandler.cpp`, `PermissionUI.sys.mjs`
  (`GeolocationPermissionPrompt.popupOptions`).
## 2027-01-02: Recursion depth's residual moves with the build; CreepJS's and TorZillaPrint's bound is 5 calls
- **Decision:** `recursion-depth`'s `DEPTH_SLACK` for CreepJS's and TorZillaPrint's counts is 5 calls
  outside stock ESR's range over 3 launches, up from 2 ("E18 and B16 ship as a partial fix",
  2027-01-01). resolvedOptions stays 5 and both worker counts 2. The same offset
  lowers resolvedOptions by about 3 calls too (medians 27,362 against 27,365), which leaves it less
  margin than before, but its 12-launch range still overlaps stock's (27,362-27,364 against
  27,363-27,366), so 5 holds; the release build's full suite is its check. The surface stays `known-gap`.
- **Reason:** the 0.1 beta release build 20270102021727 (full PGO, 2c52d05) failed the 2-call bound on
  a quiet Mac: CreepJS and TorZillaPrint read 3-4 calls fewer than stock in every launch, where the
  2027-01-01 build read 1 more. The patches didn't change between them: no engine or product patch
  changed after E18 and B16 merged (046ed44; `git diff --stat 046ed44 2c52d05 -- patches/` is empty),
  the content process's arguments and environment take the same bytes (7,123 against stock's 7,121 on
  both days), and stock ESR read the same counts on both days. Padding stock ESR's environment until
  its counts equal ours took one length for all three page counts at once, a stack top 165-215 bytes
  above ours. That fits a fixed number of missing bytes of the content process's main-thread stack,
  but on its own it would fit uniformly larger script frames too, since both lower every count in
  proportion. What rules larger frames out is our own worker counts, which didn't move between the
  two builds (21,671/21,711 against 21,671/21,710): a worker runs the same script frames on its own
  stack, with no environment on it. So the difference is bytes of the main thread's stack. Those bytes are most likely the
  native frames below the script (the event loop and the path into it), whose size the compiler
  decides, and this build's PGO profile was newly generated (`release.json`: `pgo` full). That is
  inferred, not measured: which profile the 2027-01-01 build used wasn't recorded. So a count 1-4
  calls off stock is a property of each build, not of the patches, and a bound of 2 fails a build for
  the compiler's choices. A bound of 5 still fails the gap E18 closed (CreepJS +15, TorZillaPrint +20
  on 0.1), which is what the test is for. The offset is also smaller than what a user's own setup does
  to stock: the same stock ESR read CreepJS 29,453 in the verify step's shell and 29,458 in this one,
  because the environment it was launched from differed.
- **Rejected for now:** making up the bytes per build (a shorter E18 variable or a larger
  `javascript.options.main_thread_stack_quota_cap`). It would need a measurement after every PGO build
  and then a repackage before signing, and the number would be right for that build only. Rebuilding
  until a build lands nearer stock was rejected for the same reason.
- **Evidence:** measured 2027-01-02 on this Mac (Mac16,13), the release app copied from its DMG
  (Developer ID signed, so the clone isn't re-signed), 1-minute load 2-7. 12 alternating launches of
  each (`recursion-depth`, 09:32:06Z): stack top 7,122-7,123 against 7,121; CreepJS 29,455 in all 12
  against 29,458 (29,459 once); TorZillaPrint 39,313 against 39,316 (39,317 once); resolvedOptions
  27,362-27,364 against 27,363-27,366 (medians 27,362 and 27,365); workers 21,671/21,711 against
  21,672/21,711. The two samples don't overlap in CreepJS, TorZillaPrint or worker CreepJS (exact
  Mann-Whitney p < 0.001). On 2027-01-01, same method: stock 7,121, 29,458, 39,316, 27,365,
  21,672/21,711; ours 7,123, 29,459, 39,317, 27,365, 21,671/21,710. Stock padded with one environment
  variable, 4 launches each (09:35:18Z-09:36:56Z), ours unpadded; stock's stack top above ours by 15
  bytes: CreepJS 29,457 / TorZillaPrint 39,314 / resolvedOptions 27,362.5 against ours 29,454 / 39,311
  / 27,361; 165 bytes, 29,454 / 39,311 / 27,360; 215 bytes, 29,454 / 39,310 / 27,359; 265 bytes,
  29,453 / 39,309 / 27,357.5; stock's workers 21,672/21,711 throughout. The verify step's full suite
  (09:15:32Z) read CreepJS 29,450 against 29,453 and TorZillaPrint 39,306-39,307 against 39,310. With
  the bound at 5, `recursion-depth` passed 2/2 on this build (09:40:09Z: CreepJS 29,455 against
  29,458, TorZillaPrint 39,313 against 39,316, resolvedOptions 27,362-27,363 against 27,363-27,364)
  and failed 0/2 on 0.1 (20261229133626, before E18, copied from its DMG, 09:41:10Z: stack top 6,119
  against 7,076, CreepJS 29,474 against 29,459, TorZillaPrint 39,338 against 39,317-39,318,
  resolvedOptions 27,381-27,382 against 27,364-27,365).
## 2027-01-02: Every page a website's content runs in follows GeoSpoof (X6); the popup says nothing about content scripts (X7)
- **Decision:** extension patch X6 makes the resolver the browser's engine and popup share restrict
  only the browser's own pages: `about:`, extension pages, `chrome:`, `resource:` and `view-source:`
  (`BROWSER_PAGE_PREFIXES`). The six hosts where Firefox and Chrome forbid extension scripts
  (`addons.mozilla.org`, `accounts.firefox.com`, `testpilot.firefox.com`, `chrome.google.com`,
  `chromewebstore.google.com`, `support.mozilla.org`), `file:`, `data:` and `blob:` pages are covered
  like any site; a `file:` or `data:` page names no site, so Filters' allowlist mode leaves it out, as
  it does an opaque `blob:` page. Reader view (`about:reader?url=<page>`) is judged by its page. The
  popup never shows "Extensions cannot run on this page". X7 removes the Details tab's "Overridden
  APIs" list (the engine replaces no page API, so the list of wrapped functions was false) and the
  "Reload affected pages" announcement X3 left for screen readers. Engine patches E19 (a PDF's
  scripts take the tab's zone and locale) and E20 (reader view's article download sends the tab's
  Accept-Language) close the two leaks the same test found. Chrome, Safari and Firefox builds of the
  extension don't change: every change is under `__GEOSPOOF_BROWSER__`, false for them.
- **Reason:** the notice and the list are content-script limits of the other browsers, and the
  resolver had copied them into the engine: a page on those hosts, a `file:` or `data:` page, and
  reader view got no identity at all, so a site could read the real zone, languages, position and
  Accept-Language there (measured below). Nothing in the engine stops it applying there. The
  browser's own pages stay out because no website's content runs in them; the popup says nothing
  there, since there is nothing web-visible to explain. A `view-source:` tab's request already got
  the site's identity from the navigation hook, and its page runs no script. Reader view's own
  interface is the browser's and stays in the app's language, as in stock.
- **Evidence:** measured by the new leak test `restricted-pages` (leak-matrix entries
  `restricted-*`). On the approved 0.1 beta build 20270102045731 (copied from its DMG), 2027-01-02
  14:08Z, 3/15: the six hosts, `file:` and `data:` read America/New_York, en-US and the real position;
  reader view sent en-US,en;q=0.9 for the article and its image; a PDF's script read America/New_York
  300 240 en-US; a site's `blob:` page and `view-source:` were already right. On this branch's
  development build, 15:03Z, 15/15. Mozilla's harness: `browser_geospoof_pdf_sandbox.js` 2/3 before
  E19 and 3/3 after; `browser_geospoof_readerMode_accept_language.js` 2/3 before E20 and 3/3 after;
  `browser_geospoof_popup.js` and the engine xpcshell tests pass with X6 and X7.
## 2027-01-02: The engine patch budget is 2,100 lines
- **Decision:** engine patches may total 2,100 changed lines of code, tests excluded (2,050 since
  2026-12-31). No single patch over 400, as before.
- **Reason:** E19 and E20 (the entry above) fix two leaks a site can read, in Mozilla's pdf.js and
  reader view code, which an add-on can't reach. E20 is mostly two function signatures rewrapped in
  Mozilla's style; written shorter, it would read worse for about 15 lines.
- **Evidence:** counted 2027-01-02 from the exported `patches/engine/` (blueprint 4.4): 2,080 lines
  of code, 2,014 before, E19 12 (104 of test) and E20 54 (70 of test); the largest patch is still E7, 352.
## 2027-01-02: The browser's own pages show the bare pin as their tab icon
- **Decision:** `default16.png` and `default32.png` (`chrome://branding/content/icon16.png` and
  `icon32.png`) are the bare two-tone pin, rasterized by `sips` from `branding/assets/glyph-small.svg`,
  the brand's pin drawn on a 16 px grid, instead of the app icon on its dark tile scaled down. The
  other images `branding/generate.sh` writes, the app icon (`Assets.car`, `firefox.icns`) and the
  Dock, window, DMG and document icons don't change. Amends "The icon is a two-tone green pin on
  dark" above for those two images only.
- **Reason:** the maintainer, 2027-01-02: the scaled-down tile in the new tab's tab showed thin light
  slices along its top and bottom (the icon's glass edge) in the dark tab strip. Firefox's own
  `icon16.png` and `icon32.png` are its bare logo, and the brand guide assigns the small glyph to
  16-32 px uses. On macOS the two files are used only inside the browser: the tab icon of
  `about:newtab`, `about:home`, `about:welcome` and the `about:` pages that link `icon32.png`, the
  address bar's icon on the browser's own pages, a few menu and dialog icons. A change that left
  them alone would have needed a product patch to point the tab at a new image.
- **Evidence:** measured 2027-01-02 on a copy of the 2027-01-02 development build with the two
  generated images in place: the new tab and welcome tabs show the pin with no tile in dark and
  light; `stock-parity` passed with 161 fields equal to stock ESR, the two images still 16x16 and
  32x32. Inferred: a page can load both images but not read their pixels, since they are
  cross-origin to it and taint a canvas, so only their sizes are page-visible, and those are
  official Firefox's (the pixels already differed from stock ESR's before this change).
## 2027-01-02: WebRTC Protection sends WebRTC through the proxy a page was loaded through, and is on by default (X8)
- **Decision:** in GeoSpoof Browser the WebRTC Protection switch turns on one Firefox pref,
  `media.peerconnection.ice.proxy_only_if_behind_proxy`: a page loaded through a proxy gets WebRTC
  only through that proxy (`PeerConnectionImpl::ShouldForceProxy` checks the document's channel).
  It no longer sets Firefox's `webRTCIPHandlingPolicy` `disable_non_proxied_udp`, which also sets
  `no_host` and `default_address_only`, and it never sets `proxy_only`. The engine module sets the
  pref on the default branch from the policy's new `webrtcProtection` field (a value the user sets
  in `about:config` wins, nothing is written to `prefs.js`, and the pref goes back to Firefox's
  default when the add-on is off); extension patch X8 stops the add-on calling
  `webRTCIPHandlingPolicy.set` (it clears a policy an earlier build set) and makes the switch on by
  default. The switch still doesn't follow the master switch, as in the extension. The popup's ⓘ
  (`webrtc_tooltipGeoSpoofBrowser`, GeoSpoof/geospoof) says what it now does. Chrome, Safari and
  Firefox builds of the extension don't change: X8 is under `__GEOSPOOF_BROWSER__`.
- **Reason:** the goal is a browser that, set to a place, behaves like stock Firefox ESR there
  (the maintainer, 2027-01-02: "whatever the best principles are for matching parity with firefox while
  spoofing a location somewhere else"). `no_host` hides host candidates from the SDP but not from
  `getStats()`, where they then show the raw LAN IPv4 and IPv6 addresses stock Firefox hides behind
  `.local` names (measured on stock ESR 153.9.0, 2027-01-02): a difference from stock and a
  local-network fingerprint, and it hid no public address without a proxy. No
  `webRTCIPHandlingPolicy` value sets `proxy_only_if_behind_proxy` alone, so the engine sets it.
  That pref changes nothing a page sees without a proxy, and through one it stops WebRTC showing
  the address the proxy hides, which would contradict the chosen place; Firefox users who want
  that set the same pref. On by default follows from both: the measurement below shows no effect
  without a proxy. `proxy_only` would break WebRTC on every page for everyone and differ from stock.
  A VPN app is not a proxy here: with one, WebRTC shows the VPN's address, switch or not.
  Existing profiles keep the value they stored (`webrtcProtection: false` unless the user turned it
  on); only new profiles start with it on.
- **Evidence:** measured by the new leak test `webrtc-parity` (new leak-matrix entries
  `webrtc-parity` and `webrtc-proxied`). On the development build from main (68d755ae), 2027-01-02
  16:32Z, with an earlier revision of the test, 7/11: the switch was off in a new profile, on it set
  `no_host`, `default_address_only` and `proxy_only_if_behind_proxy` as user values, and the SDP
  then had only the server-reflexive candidates. On this branch's development build (extension
  dc637cf0 with X1-X8), 16:50Z and 16:51Z, 11/11 each: without a proxy the SDP and `getStats()`
  equal stock ESR's with default prefs with the switch on and off, a new profile has it on, and only
  `proxy_only_if_behind_proxy` changes, on the default branch; stock ESR with that pref equals stock
  without it; a page sent through a local HTTP proxy by a PAC file gathers nothing with the switch
  on, as in stock ESR with the pref, while stock ESR with default prefs shows it the public IPv4
  and IPv6 addresses. The test turns media plugin downloads off in both builds: OpenH264 landed in
  a new profile within 90 s and added H.264 to the offer (measured). Mozilla's harness:
  `test_geospoof_engine.js` and `test_geospoof_addon_off.js` failed before the engine change and
  pass after (the xpcshell directory 6/6). Not measured: a system VPN app, a SOCKS proxy, and
  calls through a TURN server behind the proxy.
- **Known gap, through a proxy:** with the switch on, a proxied page's `getStats()` lists a
  `data-channel` report that stock ESR with the pref doesn't list (leak-matrix `webrtc-proxied`,
  `known-gap`). Three runs at 16:59Z, 17:00Z and 17:01Z logged the count: GeoSpoof Browser 3 of 3,
  stock ESR 0 of 3. The 16:50Z and 16:51Z runs had left that report out of the comparison on the
  belief that stock ESR varied; these reads disproved it, so the test compares it again (17:05Z,
  10/11, the one failure this). The build from main shows the same difference (16:32Z), so X8 didn't
  cause it. No IP address is exposed either way; the cause isn't found yet.
