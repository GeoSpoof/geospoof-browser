# Mozilla's services and strings in GeoSpoof Browser

What the build still says or does on Mozilla's behalf, and how each item is resolved. Legal
background: the legal research of 2026-12-27 (checklist items 1, 2 and 4 for this file's
"Strings" section, 3 and 5-7 for "Services"). "Read", "Measured" and "Inferred" mean what they mean in `blueprint.md`.

## Strings

Since 2026-12-28 the brand terms are `-brand-product-name = GeoSpoof Browser` and
`-vendor-short-name = Mozilla` (`branding/generate.sh`; `docs/decisions.md`, "The brand terms are
GeoSpoof Browser and Mozilla"). This section is the audit of every en-US Fluent file that uses
either term in Firefox 153.9.0esr, read on 2026-12-28:

```sh
git grep -c brand-product-name -- '*/locales/en-US/*.ftl'   # 37 files
git grep -c vendor-short-name  -- '*/locales/en-US/*.ftl'   # 24 files
```

Of those, 9 in each list are `brand.ftl` files that define the terms: ours
(`browser/branding/geospoof`, generated), Mozilla's other desktop channels
(`browser/branding/{aurora,nightly,official,unofficial}`) and Android's
(`mobile/android/branding/{beta,nightly,official,unofficial}`), none of which this build uses. The
other 37 files (28 with the product term, 15 with the vendor term, 6 with both) and their 152
distinct message ids are below. A message's use was found by its id in `browser/` and
`toolkit/` (`git grep -o -w -F -f <ids>`, tests and generated bundles left out). "No reference"
means the id appears nowhere in that source: it is shown only by a message delivered from Remote
Settings or Nimbus, or under an id the code builds at run time. Which ids are which is inferred
from the id alone.

How a message is resolved:

- **True**: after the rename it describes this browser correctly. Most do: they name the browser
  the user is running ("GeoSpoof Browser blocked 5 trackers").
- **Hidden by a pref**: false after the rename, and off by default in `branding/geospoof-prefs.js`,
  or already off by Mozilla's own default. The prefs are checked at run time by
  `browser/components/geospoof/test/browser/browser_geospoof_defaults.js`.
- **Hidden by a patch**: false, and no pref hides it, so `product/0008-hide-mozilla-promos`
  removes it from the UI. Test: `browser/components/preferences/tests/home/browser_geospoof_no_support_firefox.js`.
  Since 2026-12-31 also `product/0012` (the wallpaper category) and `product/0013` (a rewritten
  sentence), both tested in `browser_geospoof_defaults.js`.
- **Unreachable**: its feature is off (the crash reporter, Nimbus), so nothing shows it.
- **Rewritten for Sync**: shown since Sync came back on (2026-12-31), false with the product
  name, and rewritten in en-US by `product/0015-sync-strings`. Test:
  `browser_geospoof_sync.js` `account_strings`.
- **Still shown**: listed under "Open" at the end.

| File | What its messages say after the rename | Resolution |
| --- | --- | --- |
| `browser/extensions/newtab/webext-glue/locales/en-US/browser/newtab/newtab.ftl` and `browser/locales/en-US/browser/newtab/newtab.ftl` (the same 14 messages) | "Recommended stories: exceptional content curated by the GeoSpoof Browser family" (`newtab-custom-stories-toggle`, `home-prefs-stories-header2`): false, Mozilla curates them | Hidden: `feeds.system.topstories` false (the toggles' `pocketRegion` / `systemTopstories` gate in `ContentSection.jsx` and `AboutPreferences.sys.mjs`), and `feeds.section.topstories` false |
| | "Download GeoSpoof Browser for mobile", its QR code text and body (`newtab-download-mobile-highlight-*`): false, there is no mobile GeoSpoof Browser | Hidden by Mozilla's default: `mobileDownloadModal.enabled` false (`ActivityStream.sys.mjs` 368) |
| | "Support GeoSpoof Browser" (`home-prefs-support-firefox-header-srd`): false, sponsored content pays Mozilla | Hidden by `product/0008` |
| | `newtab-wallpaper-category-title-firefox` = "GeoSpoof Browser": the title of Mozilla's "firefox" wallpaper category, 17 wallpapers in the bundled list. Measured 2026-12-31 (four attachments fetched from Mozilla's CDN): Firefox's fox and its tail, an orange gradient, and Wrexham AFC's crest, so the title presented Mozilla's artwork as this browser's | Hidden by `product/0012-newtab-wallpapers-without-firefox-category`: `WallpaperFeed.sys.mjs` leaves the category out; the other categories stay. The category's other 13 images were not fetched |
| | "Make GeoSpoof Browser yours" (wallpapers, `newtab-promo-card-title-addons`), "Keep your day in play with GeoSpoof Browser widgets", "Keep your day flowing with GeoSpoof Browser widgets" | True |
| | `newtab-promo-card-title` "Support GeoSpoof Browser", `newtab-custom-wallpaper-subtitle`, `newtab-activation-window-message-values-focus-message` | No reference; Nimbus is off (`nimbus.rollouts.enabled`, `messaging-system.rsexperimentloader.enabled` false). Inferred unreachable |
| `browser/locales/en-US/browser/aboutDialog.ftl` | "GeoSpoof Browser Help"; `community-2` "GeoSpoof is designed by Mozilla, a global community…", `community-exp` | Help: true (its link opens geospoof.com/support/browser/, "Help links" below). `community-2` and `community-exp` are no longer in the dialog (`product/0006-about-geospoof`); the strings stay in the file, unused |
| `browser/locales/en-US/browser/aboutLogins.ftl` | "When you save a password in GeoSpoof Browser…", "All passwords you save to GeoSpoof Browser are encrypted" | True |
| `browser/locales/en-US/browser/addonNotifications.ftl` | "Report this extension to Mozilla" | True: add-on abuse reports go to Mozilla's AMO |
| `browser/locales/en-US/browser/appmenu.ftl` | "Sign in to GeoSpoof Browser" (a Mozilla account) | Rewritten for Sync: "Sign in to sync" (`product/0015`) |
| `browser/locales/en-US/browser/backupSettings.ftl` | "Restore GeoSpoof Browser", "GeoSpoof BrowserBackup", restore descriptions | True: local backups of this browser |
| `browser/locales/en-US/browser/browser.ftl` | 18 `trustpanel-*` messages ("GeoSpoof Browser blocked these things for you"), `quickactions-help`, `urlbar-result-addons-subtitle` "GeoSpoof Browser extension" | True. The `trustpanel-*-tab-header` ids have no reference (built at run time, inferred) |
| | `data-reporting-notification-message` "GeoSpoof automatically sends some data to Mozilla" | Hidden: the infobar needs `datareporting.policy.dataSubmissionEnabled` (`TelemetryReportingPolicy.sys.mjs` 853), false |
| | `urlbar-result-market-opt-in-description` "…share search query data with Mozilla" | No reference; Firefox Suggest is off (`browser.urlbar.suggest.quicksuggest.*` false). Inferred unreachable |
| `browser/locales/en-US/browser/contentCrash.ftl` | "To let GeoSpoof Browser know about this issue… please submit a report", unsent crash reports | Unreachable: every build is `--disable-crashreporter` (`mozconfigs/common.mozconfig`), so there is no report to submit (inferred: the submit UI needs the crash reporter) |
| `browser/locales/en-US/browser/contextual-manager.ftl` | "How does GeoSpoof Browser know about breaches / weak passwords?" | True: the breach list is Mozilla's Remote Settings data, used by this browser |
| `browser/locales/en-US/browser/extensionsUI.ftl`, `originControls.ftl`, `unifiedExtensions.ftl`; `toolkit/locales/en-US/toolkit/about/aboutAddons.ftl` (`addon-detail-quarantined-domains-help`) | "sites restricted by Mozilla", "Not allowed by Mozilla on this site" | True: the quarantined-domains list comes from Mozilla's Remote Settings |
| `browser/locales/en-US/browser/featureCallout.ftl` | "The GeoSpoof Browser sidebar…" | No reference (remote feature callouts); true anyway |
| `browser/locales/en-US/browser/firefoxView.ftl` | "Your GeoSpoof Browser on all your devices", "Sign in to GeoSpoof Browser on your phone or another computer", "Try GeoSpoof Browser for mobile" (false: no GeoSpoof Browser for phones) | Rewritten for Sync: "Your tabs on all your devices", "Sign in on your phone or another computer…", "Try Firefox for mobile" (`product/0015`). The `firefoxview-tabpickup-*` errors ("{ -brand-short-name } can’t reach the syncing service") are true |
| `browser/locales/en-US/browser/genai.ftl` | "llamafile from Mozilla's Innovation group" | True |
| `browser/locales/en-US/browser/ipProtection.ftl` | "GeoSpoof Browser's built-in VPN" (Mozilla VPN), 9 messages | Hidden by Mozilla's default: `browser.ipProtection.enabled` false (`firefox.js` 3558) |
| `browser/locales/en-US/browser/menubar.ftl` | "Reconnect to GeoSpoof Browser…" (a Mozilla account) | Rewritten for Sync: "Reconnect to your account…" (`product/0015`) |
| `browser/locales/en-US/browser/migrationWizard.ftl` | "Learn how GeoSpoof Browser matches extensions" | True (the link opens geospoof.com/support/browser/, "Help links" below) |
| `browser/locales/en-US/browser/newtab/asrouter.ftl` | Sync and Windows 10 end-of-support messages ("Peace of mind, from GeoSpoof Browser") | No reference: remote messages. CFR is off (`asrouter.userprefs.cfr.addons`, `.cfr.features` false) and Nimbus is off. Inferred unreachable |
| `browser/locales/en-US/browser/newtab/onboarding.ftl` | about:welcome and the upgrade spotlight: "Scan the QR code to get GeoSpoof Browser for mobile" (false), "Thank you for loving GeoSpoof Browser" | Hidden: `browser.aboutwelcome.enabled` false; the `FX_MR_106_UPGRADE` spotlight needs `browser.startup.upgradeDialog.enabled`, false by Mozilla's default (`firefox.js` 339); the backup spotlight is Windows 10 only (inferred from its strings) |
| `browser/locales/en-US/browser/preferences/fxaPairDevice.ftl` | "Sync GeoSpoof Browser on your phone or tablet", "Open GeoSpoof Browser on your mobile device" (false: the code pairs Firefox for Android or iOS) | Rewritten for Sync: "Sync with Firefox on your phone or tablet", "1. Open Firefox on your mobile device." (`product/0015`) |
| `browser/locales/en-US/browser/preferences/moreFromMozilla.ftl` | "More from Mozilla", "GeoSpoof Browser for Mobile" (false) | Hidden: `browser.preferences.moreFromMozilla` false (the `moreFromMozilla` Nimbus feature's fallback pref, read in `preferences.js` 434) |
| `browser/locales/en-US/browser/preferences/preferences.ftl` | `home-prefs-recommended-by-description-generic` "curated by the GeoSpoof Browser family"; `home-prefs-support-firefox-header` "Support GeoSpoof Browser" (the legacy settings layout) | Hidden: `feeds.system.topstories` false; `product/0008` (both layouts) |
| | `data-collection` "We strive to provide you with choices and collect only the minimal data necessary to improve GeoSpoof Browser for everyone" (read as GeoSpoof's statement); `data-collection-health-report*` "Send technical and interaction data to Mozilla" | `data-collection`'s description is rewritten by `product/0013-data-collection-description` (en-US): "GeoSpoof Browser doesn’t send telemetry, usage pings or crash reports." The checkbox label is true; with no `MOZ_TELEMETRY_REPORTING` the `-disabled` variant shows ("Data reporting is disabled for this build configuration", `permissions-data.mjs` 348-351) |
| | `privacy-segmentation-radio-off` "Use GeoSpoof Browser recommendations" | Hidden by Mozilla's default: `browser.privacySegmentation.preferences.show` false (`firefox.js` 967) |
| | `account-placeholder2` (Settings > Sync, signed out) "…instantly accessible everywhere you use GeoSpoof": `-brand-short-name`, outside this audit's two terms, but checked with the account strings because "GeoSpoof" is also the iOS app, which doesn't sync | Rewritten for Sync: "…instantly accessible on all your devices." (`product/0015`) |
| `browser/locales/en-US/browser/preonboarding.ftl` | "Welcome to GeoSpoof Browser… you agree to the GeoSpoof Browser Terms of Use" (Mozilla's terms; false) | Hidden: the Terms of Use prompt is off with `termsofuse.bypassNotification` true (the default without `MOZILLA_OFFICIAL`; FEAT-002 sets it for release) and `browser.preonboarding.enabled` false (FEAT-002) |
| `browser/locales/en-US/browser/protections.ftl` | `mobile-app-links` "GeoSpoof Browser Browser for Android and iOS" (false); `passwords-header-content` | Mobile: hidden, `browser.contentblocking.report.show_mobile_app` false. Passwords: true. The VPN card: `browser.vpn_promo.enabled` false |
| `browser/locales/en-US/browser/reportBrokenSite.ftl` | "Your report helps us understand and fix issues in GeoSpoof Browser" (reports go to Mozilla's webcompat.com) | Hidden: `ui.new-webcompat-reporter.enabled` false, which with `product/0011` hides the menu items (without it, false only swaps the form for a webcompat.com tab; found 2026-12-29: the ☰ menu still showed the item), and the reporter also needs `datareporting.healthreport.uploadEnabled` (`ReportBrokenSite.sys.mjs` 416-422), false |
| `browser/locales/en-US/browser/sync.ftl` | "GeoSpoof Browser will stop syncing your account…", "each GeoSpoof Browser profile can only be synced to one account" | True |
| `toolkit/locales/en-US/crashreporter/crashreporter.ftl` | "Tell Mozilla about this crash" | Unreachable: the crash reporter isn't built; true anyway |
| `toolkit/locales/en-US/toolkit/about/aboutAddons.ftl` | "Extensions and themes let you customize GeoSpoof Browser", "Add to GeoSpoof Browser", colorway removal | True |
| `toolkit/locales/en-US/toolkit/about/aboutGlean.ftl` | "a data collection library used in Mozilla projects" | True |
| `toolkit/locales/en-US/toolkit/about/aboutProcesses.ftl` | "Mozilla sites (pid)" | True: the privileged process for Mozilla's own sites |
| `toolkit/locales/en-US/toolkit/about/aboutThirdParty.ftl` | "not signed by Microsoft or Mozilla" | Windows only; true |
| `toolkit/locales/en-US/toolkit/about/aboutProfiles.ftl`, `toolkit/locales/en-US/toolkit/global/profileSelection.ftl`, `profileDowngrade.ftl` | "Another copy of GeoSpoof Browser has made changes to profiles", "You've launched an older version of GeoSpoof Browser" | True |
| `toolkit/locales/en-US/toolkit/firefoxlabs/features.ftl` | Firefox Labs feature descriptions ("…all of GeoSpoof Browser's protections") | No reference (Nimbus-defined features; Nimbus is off). True anyway |

Prefs set for this section, all off, none page-visible (stock-parity measured 152 fields equal
stock ESR with them, 2026-12-28): `browser.preferences.moreFromMozilla`,
`browser.contentblocking.report.show_mobile_app`, `browser.vpn_promo.enabled`,
`browser.promo.focus.enabled`, `browser.promo.pin.enabled` (the Focus and pin promos on the private
window's new tab), `browser.newtabpage.activity-stream.asrouter.userprefs.cfr.addons` and
`.cfr.features`, `browser.aboutwelcome.enabled`,
`browser.newtabpage.activity-stream.feeds.section.topstories` and `.feeds.system.topstories`,
`ui.new-webcompat-reporter.enabled`, and the new tab's weather box,
`browser.newtabpage.activity-stream.showWeather` and `.widgets.weather.enabled` (2026-12-29).

### Help links

Since 2026-12-31 `app.support.baseURL` and `app.feedback.baseURL` default to
`https://geospoof.com/support/browser/` (`branding/geospoof-prefs.js`; `docs/decisions.md`, "Help
links go to GeoSpoof's help"). Mozilla's were
`https://support.mozilla.org/1/firefox/%VERSION%/%OS%/%LOCALE%/` and `https://ideas.mozilla.org/`
(`firefox.js` 1561 and 1564; branding prefs load after `firefox.js`, so ours win). Every "Learn
more" link, the About dialog's "GeoSpoof Browser Help", the Help menu and the migration wizard's
extension link open that URL followed by Mozilla's topic name (for example
`https://geospoof.com/support/browser/tracking-protection`), and the Help menu's "Share ideas and
feedback" opens it as it is. Neither pref is page-visible. Test: `browser_geospoof_defaults.js`
`help_links_go_to_geospoof` (failing before).

Still Mozilla's, each a full URL in its own pref rather than a topic under the base URL (read in
`firefox.js` and `all.js`, 2026-12-31): `browser.lna.warning.infoURL`, `identity.sendtabpromo.url`
and `identity.sendtab.deviceissues.url` (Sync's help, on Mozilla's support site), the protections report's
`browser.contentblocking.report.*.url` (six), `app.normandy.shieldLearnMoreUrl` (studies, off),
and `signon.firefoxRelay.learn_more_url`. Settings' "View Privacy Notice" opens
`toolkit.datacollection.infoURL`, Mozilla's Firefox privacy notice.

### The app's vendor
Since 2026-12-31 the app's vendor is `GeoSpoof` (`product/0014-app-vendor`, implying
`MOZ_APP_VENDOR` in `browser/moz.configure`; `docs/decisions.md`, "The app's vendor is GeoSpoof
(B14)"). Before, `application.ini` had `Vendor=Mozilla`, `geospoof --version` printed "Mozilla
GeoSpoof 153.9.0esr" and the update folder on macOS was `~/Library/Caches/Mozilla/updates/<the
app's path>`, beside Firefox's (measured on the 2026-12-31 build). What reads it (read in
153.9.0esr): `--version`, the update folder (`nsXREDirProvider::GetUpdateRootDir`), extensions'
`runtime.getBrowserInfo().vendor`, the `/tmp/<vendor>…` update lock (`MultiInstanceLock.cpp`),
the background-task profile prefix (`BackgroundTasks.cpp`), and on Windows and Linux the profile
folder and registry keys. No default pref's URL uses `%VENDOR%` (`firefox.js`, `all.js`), and
the crash report annotation that carries it has no reporter here (`--disable-crashreporter`).
The macOS profile folder ignores it (`docs/decisions.md`, "The macOS
profile folder comes from `--with-app-basename=GeoSpoof`"), and no page can read it: Gecko's
`navigator.vendor` is always empty (`Navigator.cpp` 501). Still "Mozilla" whatever the vendor,
because the path is hard-coded (`nsXREDirProvider.cpp` 342, 425, 1285): the system extensions
folder and native messaging hosts, `/Library/Application Support/Mozilla/` and
`~/Library/Application Support/Mozilla/`, which extensions' native apps install into for every
Gecko browser. With the vendor and the name both GeoSpoof, the patch also makes `--version` and
`--full-version` print it once (`nsAppRunner.cpp` `DumpVersion`): "GeoSpoof 153.9.0esr". Tests:
`browser_geospoof_defaults.js` `vendor_is_geospoof` and `version_names_geospoof_once` (both failing
before).
### Open

- **Mozilla's full support URLs and its privacy notice** (the list under "Help links" above).
- **The data-collection sentence in other languages**: `product/0013` changes the en-US value
  only and keeps the message id, so a Mozilla language pack for the interface would show
  Mozilla's sentence in its language (inferred; whether one installs on this build is unmeasured).
- **Other languages**: this audit is en-US only. The brand terms are generated for en-US only
  (`branding/generate.sh`), and other locales' strings are E8's (`docs/decisions.md`).
## Services
Each service Firefox ESR uses by default, its state in GeoSpoof Browser, what sets it, what a page
can see of the difference, and the evidence (2026-12-28 unless noted). "Page-visible" is measured
against stock Firefox ESR 153.9.0, the oracle; the leak-matrix id is given where a test reads it.
| Service | State | Set by | What a page can see | Evidence |
| --- | --- | --- | --- | --- |
| Telemetry, data reporting, usage pings | No upload | `branding/geospoof-prefs.js` (`datareporting.*`, `toolkit.telemetry.*`); release: `MOZ_TELEMETRY_REPORTING=` | Nothing (stock-parity equal) | Measured: release configure leaves `MOZ_TELEMETRY_REPORTING` unset with `MOZILLA_OFFICIAL=1` (below). Glean's upload code is compiled in under official (`toolkit/library/rust/gkrust-features.mozbuild` 58-59: `glean_disable_upload` only without it, read) and off only through `datareporting.healthreport.uploadEnabled`. Measured on the first release build (2026-12-29, `tests/release/check-app.mjs`, 120 s idle first run): `uploadEnabled` false, `toolkit.telemetry.enabled` false, no request to any `telemetry.mozilla.org` host |
| Application updates | GeoSpoof's own feed, release builds only (development builds have no updater) | `product/0010-update-url`, `mozconfigs/macos-release.mozconfig` (`esr` channel), `config/product.toml` | Nothing | Measured on the first release build (check-app): it checked `https://cdn.geospoof.com/browser/update/esr/Darwin_aarch64-gcc3/<build id>/update.xml` and made no application-update request to `aus5.mozilla.org` (`/update/6/`) |
| Studies, Normandy, Nimbus | Off | `app.normandy.enabled`, `app.shield.optoutstudies.enabled`, `nimbus.rollouts.enabled` and the rest in `geospoof-prefs.js` | Nothing | `MOZ_NORMANDY` is compiled in, as in every Firefox build (`browser/moz.configure` 10, read) |
| Crash reports | Not built | `--disable-crashreporter` (`common.mozconfig`) | Nothing | Read |
| Mozilla-account Sync | On, as in Firefox, since 2026-12-31 (off from 2026-12-28). Nothing is sent until the user signs in. Settings this build turns off aren't synced | Firefox's default `identity.fxaccounts.enabled`; `services.sync.prefs.sync.<name>` false for eight prefs (`geospoof-prefs.js`); `product/0015-sync-strings` | Nothing (stock ESR has it on) | Measured: `browser_geospoof_defaults.js` and `browser_geospoof_sync.js` ("Sync" below) |
| Safe Browsing (Google's phishing, malware and download lists) | On with GeoSpoof LLC's own Google Safe Browsing key when the build has one (malware, Google's public phishing list, unwanted software); off without a key, as in round two. Download checks off in every build. Client id `GeoSpoofBrowser`; report links go to Google's own forms | `--with-google-safebrowsing-api-keyfile` when `~/.config/geospoof-browser/safebrowsing.key` exists (`common.mozconfig`); `GeoSpoofEngine.sys.mjs` `safeBrowsingDefaults()` on the default branch at startup; `branding/geospoof-prefs.js` (`browser.safebrowsing.id`, `urlclassifier.phishTable`, `provider.google4/google5.lists`, `reportPhishURL`, `report*MistakeURL`) | With a key: a top-level load of a listed page shows the blocked-page error, as in stock. Without: it loads where stock blocks it. Scripts and iframes load in both (ESR classifies only top-level loads, `browser.safebrowsing.only_top_level`, read). Matrix: `safe-browsing-google-lists`, `safe-browsing-test-entries` | Measured 2026-12-28: Google answered 200 to `v4/threatLists` and `v5/hashLists` with the key: malware, public phishing and unwanted software for macOS; `goog-badbinurl-proto` (`mwb-4b`) is not offered (v5 404), so download checks stay off; the download-reputation endpoint (`sb-ssl.google.com/safebrowsing/clientreport/download`) isn't in Google's public API reference (read), so remote checks stay off. Mozilla's report URLs redirect to Google with `tpl=mozilla` or to stopbadware.org (no answer); Google's `report_phish` and `report_error` forms answer 200. Leak-suite results: `docs/decisions.md`, "Safe Browsing is on exactly when the build has a key" |
| Enhanced Tracking Protection lists | On | Firefox's defaults (`browser.safebrowsing.provider.mozilla.updateURL` = `moz-sbrs:://antitracking`, from Remote Settings) | Same blocking as stock | Measured: both network logs fetch `moz-sbrs:://antitracking` |
| Remote Settings (blocklists, CRLite, certificates, search config) | On | Firefox's defaults | Same as stock | Read (legal research §3); Mozilla warns that turning it off loses security data |
| Add-ons (AMO) and add-on updates | On | Firefox's defaults; release builds require Mozilla's signing (`MOZ_REQUIRE_SIGNING=1`) | Same as stock | Read |
| OpenH264 and Widevine downloads | On (Widevine: open legal question) | Firefox's defaults | WebRTC H.264 support as stock | Read; Cisco's notice is still to be added to the licence page (legal research §3). Measured on the release build: the media-plugin check goes to Mozilla's `aus5.mozilla.org/update/3/GMP/…` and OpenH264 downloads from `ciscobinary.openh264.org`, as in stock; both requests carry our build id |
| System add-on updates | On | Firefox's defaults | Same as stock | Measured on the release build: `aus5.mozilla.org/update/3/SystemAddons/…`, as in stock |
| Captive-portal check | On | Firefox's defaults (`detectportal.firefox.com`) | Nothing | Read |
| Mozilla's Terms of Use prompt and preonboarding | Off in every build | `termsofuse.bypassNotification` true, `browser.preonboarding.enabled` false | Nothing | Measured: `browser_geospoof_defaults.js`. Without these, a `MOZILLA_OFFICIAL` build would default `bypassNotification` to false (`firefox.js` 1864-1868, read); whether the prompt then appears is unmeasured |
| Search partner codes | None sent | `product/0007-search-without-partner-codes` | The search provider: its result page reads its own URL, and its server the request, which lack stock ESR's `client=firefox-b-1-e` (Google) and the other engines' partner codes. Other sites see nothing. Recorded in `docs/gaps.md`, "Searches carry no partner code"; no matrix entry | Measured: `test_geospoof_no_partner_codes.js` and `browser_geospoof_defaults.js` (each failing before) |
| Report Broken Site, new-tab stories, sponsored content | Off; Report Broken Site's menu items hidden | `geospoof-prefs.js` ("Strings" above); `product/0011-report-broken-site-hidden` | Nothing | Measured: `browser_geospoof_defaults.js` (FEAT-001; the menu items 2026-12-29, failing before B11) |
| New tab weather (AccuWeather through Mozilla's Merino, for a chosen city or one Merino guesses from the IP address) | Off by default; the toggle stays in the new tab's customize panel | `geospoof-prefs.js` (`showWeather`, `widgets.weather.enabled`) | Nothing (about:newtab is privileged) | Measured: `browser_geospoof_defaults.js` (failing before, 2026-12-29). Read: `WeatherFeed.sys.mjs` (`MERINO_PROVIDER = ["accuweather"]`, the city from `GeolocationUtils.geolocation()`, Merino's IP lookup) |
| Region lookup, location service | Firefox's defaults; macOS uses CoreLocation, never asked for by the leak suite | — | Spoofed position unaffected | Read (legal research §3) |
### Sync
Since 2026-12-31 Mozilla-account Sync is on, as in stock Firefox ESR (`docs/decisions.md`,
"Mozilla-account Sync is on (B15)"). Signing in uses a Mozilla account on Mozilla's own page
(`identity.fxaccounts.remote.root`, `https://accounts.firefox.com/`), and the data is stored,
encrypted on the device first, on Mozilla's servers under Mozilla's Firefox Sync terms.

What Sync says about the browser, measured in `browser_geospoof_sync.js` against a local server
with Sync's own request classes (2026-12-31):
- Requests to Sync's storage servers: `GeoSpoof/153.9.0 (Intel Mac OS X 10.15) FxSync/1.155.0.<build
  id>.desktop` (`services/sync/modules/util.sys.mjs`: the app's name and version, the OS, Sync's
  version, the build id, the device type).
- Requests to the token server and the account server: the browser's own user agent, `Mozilla/5.0
  (Macintosh; Intel Mac OS X 10.15; rv:153.0) Gecko/20100101 Firefox/153.0` (`product/0001`), as
  for any page. These request classes set no user agent of their own, so every Firefox sends its
  browser user agent there too (read).
- The device's default name: "<user>’s GeoSpoof on <computer>" (`account-client-name`, with
  `-brand-short-name` GeoSpoof). Sync's clients record names the application by
  `brandShortName`, also GeoSpoof (`engines/clients.sys.mjs` 1006, read).

What it doesn't sync: the GeoSpoof add-on keeps its settings, locations included, in
`storage.local`, which Sync doesn't upload (read in the extension's `src/background/`). Built-in
add-ons aren't synced. Of the prefs this build turns off where Firefox has them on, eight are in
Firefox's synced list; each has `services.sync.prefs.sync.<name>` false, so this browser neither
uploads it nor takes another device's value (measured: `geospoof_defaults_not_synced`). Without that,
Sync would send the pref as "no value" and the user's Firefox would clear its own setting
(`engines/prefs.sys.mjs`). A device that has set one of those control prefs to true as a user
value (only through about:config) sends it, and Sync here takes it, so that pref then syncs (read,
`_setAllPrefs`; not measured). Not covered either: the Safe Browsing malware and phishing checks still sync;
they are off only in a build without the Safe Browsing key, where a user's Firefox could turn them
on (there is nothing they can check without the key) or this build could clear a Firefox user's
choice to turn them off.

#### Sync: what a real sign-in still has to show
None of this has run against Mozilla's servers; it needs a Mozilla account, the maintainer's:
1. Sign in from the ☰ menu on a release build, with a throwaway profile, and check that Mozilla's
   page accepts the browser and the first sync completes (Settings > Sync shows the account and a
   last-synced time).
2. Sync with a Firefox on another computer or a phone: bookmarks and an open tab reach the other
   side, and Firefox View's "Tabs from other devices" lists them here.
3. Mozilla's account page (Connected services) lists the device as "<user>’s GeoSpoof on
   <computer>".
4. In the other Firefox, turn studies or sponsored shortcuts off, sync both, and check they stay
   off there and stay off here.
5. Send Tab from here to the phone and back.

### Search partner codes
B7 makes every engine built from Mozilla's search config, bundled or from Remote Settings, report an
empty `partnerCode` and leave out each parameter whose `value` or `enterpriseValue` is
`"{partnerCode}"`. An ESR build is always "enterprise" (`EnterprisePoliciesParent.sys.mjs`
`isEnterprise`), so stock ESR sends the enterprise codes, for example
`https://www.google.com/search?client=firefox-b-1-e&channel=entpr&q=test` (measured in the
mochitest harness, en-US region defaults), and GeoSpoof Browser sends
`https://www.google.com/search?channel=entpr&q=test`. Engines in the bundled config with partner
parameters (read, `services/settings/dumps/main/search-config-v2.json`): baidu `tn`, bing `pc`,
coccoc `utm_source`, ddg `t`, ebay and its 13 regional engines `campid`, ecosia `tt`, google
`client`, perplexity `pc`, qwant and qwantjr `client`, salidzinilv `utm_source`, seznam-cz
`sourceid`, startpage `segment`, yahoo-jp `fr`.
Fixed parameters that name Mozilla or Firefox stay, because they are strings in the config rather
than codes filled in per build; several select the response format. They are for the letter to
Mozilla (read from the same file):
- Google: search `channel=entpr` (enterprise), suggestions `client=firefox&channel=fen`, trending
  `client=firefox&channel=ftr`, visual search `ep=fcm`.
- Bing: search `form=MOZLBR` (also `MOZMBA`, `MOZWSB` in variants); suggestions `form=OSDJAS`.
- eBay: `toolid`, `mkevt`, `mkcid`, `mkrid` (eBay Partner Network tracking without the campaign id).
- Wikipedia (every language), allegro-pl, bok-NO: `sourceid=Mozilla-search`.
- 1und1, gmx-de, mailcom, webde suggestions `origin=br_splugin_ff_sg`; gmx-en-GB, gmx-es, gmx-fr
  `origin=moz_splugin_ff`; coccoc `s=ff`; daum-kr `nil_ch=ffsr`; longdo `src=moz`; mdn
  `utm_source=firefox-search&utm_medium=firefox-desktop`; naver-kr `frm=ff`; yahoo-jp-auctions
  `fr=mozff`.
Mozilla's own search tests: B7 changes the expectations of the four that asserted partner codes
(`test_appProvided_engine.js`, `test_defaultEngine.js`, `test_defaultPrivateEngine.js`,
`test_userInstalledConfigEngine.js`). Run with `--sequential`, the directory has the same 56
failing files with and without B7 (measured): 7 crash xpcshell (return code -11; those that call
the harness's `enableEnterprise()` crash there, `test_config_engine_params.js` among them), most of
the rest fail on "Received empty search configuration!" / "Failed to get engine data from Remote
Settings", and the WebExtension-engine tests fail to install their test add-on
(`chrome_settings_overrides`). Their cause is not investigated (found, not fixed).
### Release build: what `MOZILLA_OFFICIAL` turns on
`mozconfigs/macos-release.mozconfig` keeps `MOZILLA_OFFICIAL=1` (`docs/decisions.md`, "The
release build keeps MOZILLA_OFFICIAL") and sets `MOZ_TELEMETRY_REPORTING=` empty. First measured
by configure (2026-12-28, `config.status` of `obj-macos-release`); built on 2026-12-29, and the
running build reports `AppConstants.MOZILLA_OFFICIAL` true, `MOZ_TELEMETRY_REPORTING` false,
`MOZ_REQUIRE_SIGNING` true, `MOZ_DATA_REPORTING` true (`tests/release/check-app.mjs`):
| Flag | Release | Development build |
| --- | --- | --- |
| `MOZILLA_OFFICIAL` | 1 | unset |
| `MOZ_TELEMETRY_REPORTING` | unset | unset |
| `MOZ_DATA_REPORTING` | 1 | 1 |
| `MOZ_SERVICES_HEALTHREPORT` | 1 | 1 |
| `MOZ_NORMANDY` | 1 | 1 |
| `MOZ_REQUIRE_SIGNING` | 1 | unset |
| `MOZ_GOOGLE_SAFEBROWSING_API_KEY` | `no-google-safebrowsing-api-key` (measured before the key; since 2026-12-28 GeoSpoof LLC's key when the key file exists) | the same |
The other `MOZILLA_OFFICIAL` effects are prefs and code that apply in every build of this repo:
the Safe Browsing id and phishing list and the Terms of Use prompt are set in
`geospoof-prefs.js` for both kinds of build; the hardening it adds (devtools chrome and remote
debugging off, `dump()` off, Widevine host verification, the e10s guard in `nsAppRunner.cpp`) is
what stock ESR has.
### Safe Browsing: the options
**Option B was taken on 2026-12-28** (`docs/decisions.md`, "Safe Browsing is on exactly when the
build has a key", which supersedes "Safe Browsing is off by default"): the maintainer created the
GeoSpoof LLC Google Cloud project and its Safe Browsing API key. A lawyer's reading of Google's
non-commercial terms for a free browser is still open (the maintainer's). The options as they stood:
- **A. Off** (round two): no protection, $0. Still what a build without the key file does
  (measured 2026-12-29 on a keyless build: the four checks default to false, Google's test pages
  and the built-in test entries load where stock blocks them).
- **B. GeoSpoof's own Safe Browsing key** (taken): the same lists minus Google's private phishing
  list and the download lists, $0, if Google's terms allow a free browser. A build-time key file.
- **C. Google Web Risk through a GeoSpoof server**: the same lists, list updates free and
  $50 per 1,000 hash confirmations; a server that sees users' IP addresses and hash prefixes.
- **D. Open threat feeds** served from cdn.geospoof.com: far less coverage, a pipeline to run.
- **E. Ask Mozilla** to cover GeoSpoof Browser: unlikely (inferred).
Measured in round two: with no key the build doesn't ask Google at all, and the difference a page
can see is a top-level load only.
Measured in round three's final run (2026-12-29 01:21Z, a keyed build from a fresh work tree):
`safe-browsing-google-lists` and `safe-browsing-test-entries` equal to stock ESR, Google's three
test pages blocked, lists updated by google5 32 s after start; the key in no log
(`scripts/check-key-absent.sh`).
