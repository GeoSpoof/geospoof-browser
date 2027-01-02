// GeoSpoof Browser default prefs, appended to the branding's firefox-branding.js by
// branding/generate.sh. Rule (blueprint 4.4): nothing here may change what a web page can see
// compared with stock Firefox ESR. These only stop the browser talking to Mozilla's services on
// the user's behalf. Users can still change any of them in about:config.

// Telemetry and data reporting: no upload (the build has no MOZ_TELEMETRY_REPORTING either).
pref("datareporting.healthreport.uploadEnabled", false);
pref("datareporting.policy.dataSubmissionEnabled", false);
pref("datareporting.usage.uploadEnabled", false);
pref("toolkit.telemetry.enabled", false);
pref("toolkit.telemetry.unified", false);
pref("toolkit.telemetry.archive.enabled", false);
pref("browser.ping-centre.telemetry", false);
pref("browser.newtabpage.activity-stream.feeds.telemetry", false);
pref("browser.newtabpage.activity-stream.telemetry", false);

// Studies and remote experiments: Normandy and Nimbus off.
pref("app.normandy.enabled", false);
pref("app.normandy.api_url", "");
pref("app.shield.optoutstudies.enabled", false);
pref("messaging-system.rsexperimentloader.enabled", false);
pref("nimbus.rollouts.enabled", false);

// Sponsored content on the new tab page and in the address bar.
pref("browser.newtabpage.activity-stream.showSponsored", false);
pref("browser.newtabpage.activity-stream.showSponsoredTopSites", false);
pref("browser.newtabpage.activity-stream.showSponsoredCheckboxes", false);
pref("browser.topsites.contile.enabled", false);
pref("browser.urlbar.suggest.quicksuggest.sponsored", false);
pref("browser.urlbar.suggest.quicksuggest.nonsponsored", false);
// Promotions for Mozilla's own products, and pages that would now name this browser in a
// sentence about one of them (docs/mozilla-services.md, "Strings"). None is page-visible.
pref("browser.preferences.moreFromMozilla", false);
pref("browser.contentblocking.report.show_mobile_app", false);
pref("browser.vpn_promo.enabled", false);
pref("browser.promo.focus.enabled", false);
pref("browser.promo.pin.enabled", false);
pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.addons", false);
pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.features", false);
pref("browser.aboutwelcome.enabled", false);
// Stories on the new tab page, "curated by the { -brand-product-name } family", are Mozilla's.
// system.topstories also hides their toggles in Settings and the new tab's customize panel.
// Activity Stream sets these defaults at startup only when a pref has none, so these hold.
pref("browser.newtabpage.activity-stream.feeds.section.topstories", false);
pref("browser.newtabpage.activity-stream.feeds.system.topstories", false);
// The new tab page's weather box ("Get your local weather forecast", "Use location") is a
// partner feature: its forecasts come from AccuWeather through Mozilla's Merino service, for a
// city the user picks or one Merino guesses from the IP address (docs/decisions.md, "The new
// tab's weather box is off by default"). Off for both the classic widget (showWeather) and the
// Nova one (widgets.weather.enabled); the toggle stays in the new tab's customize panel.
pref("browser.newtabpage.activity-stream.showWeather", false);
pref("browser.newtabpage.activity-stream.widgets.weather.enabled", false);
// "Report Broken Site" sends a report to Mozilla's webcompat.com about this browser. Off, the
// menu items are hidden (product/0011-report-broken-site-hidden; without that patch, false only
// swaps Mozilla's form for a webcompat.com tab).
pref("ui.new-webcompat-reporter.enabled", false);
// Mozilla-account Sync is on, as in Firefox (docs/decisions.md, 2026-12-31, "Mozilla-account Sync
// is on"). Sync doesn't sync the prefs above that this build turns off where Firefox has them on:
// it sends a pref at its default as "no value", and the receiving device clears its own setting,
// so GeoSpoof Browser would turn studies, sponsored content and the rest back on in the user's
// Firefox (services/sync/modules/engines/prefs.sys.mjs). The download checks are off in every
// build (GeoSpoofEngine.sys.mjs safeBrowsingDefaults()) and are left out for the same reason.
pref("services.sync.prefs.sync.app.shield.optoutstudies.enabled", false);
pref("services.sync.prefs.sync.nimbus.rollouts.enabled", false);
pref("services.sync.prefs.sync.browser.newtabpage.activity-stream.asrouter.userprefs.cfr.addons", false);
pref("services.sync.prefs.sync.browser.newtabpage.activity-stream.asrouter.userprefs.cfr.features", false);
pref("services.sync.prefs.sync.browser.newtabpage.activity-stream.feeds.section.topstories", false);
pref("services.sync.prefs.sync.browser.newtabpage.activity-stream.showSponsored", false);
pref("services.sync.prefs.sync.browser.newtabpage.activity-stream.showSponsoredTopSites", false);
pref("services.sync.prefs.sync.browser.safebrowsing.downloads.enabled", false);
// Safe Browsing with GeoSpoof LLC's own Google Safe Browsing key, when the build has one
// (docs/decisions.md, 2026-12-28, "Safe Browsing is on exactly when the build has a key"). This
// file isn't preprocessed, so it can't test for the key: the engine module's startup()
// (GeoSpoofEngine.sys.mjs safeBrowsingDefaults()) turns the checks off on the default branch when
// the build has no key, and the download checks off in every build (the key can't fetch
// goog-badbinurl-proto, and the download-reputation service isn't part of Google's public API).
// The client id isn't Mozilla's, the phishing list is Google's public one rather than the one
// licensed to Mozilla (in an official build, the release build, Safe Browsing v5 knows its one
// phishing list only as goog-phish-proto, so the engine module renames it there:
// safeBrowsingDefaults()), the providers name only the lists the key can fetch (measured: malware,
// public phishing and unwanted software on macOS), and the report links go to Google's own
// forms rather than Mozilla's redirects, which tell Google the report came from Firefox.
// Enhanced Tracking Protection, which uses Mozilla's lists from Remote Settings, is unchanged.
pref("browser.safebrowsing.id", "GeoSpoofBrowser");
pref("urlclassifier.phishTable", "googpub-phish-proto,moztest-phish-simple");
pref("browser.safebrowsing.provider.google4.lists", "googpub-phish-proto,goog-malware-proto,goog-unwanted-proto");
pref("browser.safebrowsing.provider.google5.lists", "googpub-phish-proto,goog-malware-proto,goog-unwanted-proto");
pref("browser.safebrowsing.reportPhishURL", "https://safebrowsing.google.com/safebrowsing/report_phish/?url=");
pref("browser.safebrowsing.provider.google.reportPhishMistakeURL", "https://safebrowsing.google.com/safebrowsing/report_error/?url=");
pref("browser.safebrowsing.provider.google.reportMalwareMistakeURL", "https://safebrowsing.google.com/safebrowsing/report_error/?url=");
pref("browser.safebrowsing.provider.google4.reportPhishMistakeURL", "https://safebrowsing.google.com/safebrowsing/report_error/?url=");
pref("browser.safebrowsing.provider.google4.reportMalwareMistakeURL", "https://safebrowsing.google.com/safebrowsing/report_error/?url=");
pref("browser.safebrowsing.provider.google5.reportPhishMistakeURL", "https://safebrowsing.google.com/safebrowsing/report_error/?url=");
pref("browser.safebrowsing.provider.google5.reportMalwareMistakeURL", "https://safebrowsing.google.com/safebrowsing/report_error/?url=");
// Mozilla's Terms of Use prompt and the preonboarding modal that shows it: they ask the user to
// accept Mozilla's terms for this build. Off in every build, official or not.
pref("termsofuse.bypassNotification", true);
pref("browser.preonboarding.enabled", false);
// The look (docs/decisions.md, "The look is WaveFox's attached tabs with Lepton's icons, built
// in"): GeoSpoofLook.sys.mjs adds look/geospoof-look.css to browser windows while
// geospoof.look.enabled is true; false gives Firefox's own look. The rest are the approved
// WaveFox and Lepton settings, read only by -moz-pref() in that stylesheet, which web content
// can't use. No pref here may be one Gecko reads for web content: in particular
// svg.context-properties.content.enabled stays at its default (false), because it changes how
// pages' SVG images render, and the look's chrome:// icons get context paint without it
// (SVGContextPaint::IsAllowedForImageFromURI). Nothing sets WaveFox's transparency or
// userChrome.theme.non_native_menu: right-click menus stay native macOS menus.
pref("geospoof.look.enabled", true);
pref("WaveFox.HorizontalTabs.AttachedTabs", true);
pref("WaveFox.HorizontalTabs.AttachedTabs.Shape", 1);
pref("WaveFox.Toolbar.Roundings", 3);
pref("WaveFox.HorizontalTabs.Tabs.Separators", 1);
// Drag space 3 (normal, maximized and full screen) rather than the approved 2 (none in full
// screen): with 2, a full-screen window with its toolbars shown (macOS's default) gave pages 8px
// more height than without the look (look-size, 2026-12-29). Normal and maximized windows look
// the same with either.
pref("WaveFox.HorizontalTabs.AttachedTabs.DragSpace", 3);
pref("WaveFox.HorizontalTabs.AttachedTabs.Shadows.Mode", 1);
pref("WaveFox.Icons", 2);
pref("userChrome.icon.panel_full", true);
pref("userChrome.icon.library", true);
pref("userChrome.icon.panel", true);
pref("userChrome.icon.menu", true);
pref("userChrome.icon.context_menu", true);
pref("userChrome.icon.global_menu", true);
// Where the updater's "Download the latest version" and "More information" links go when an
// update can't be installed (the About dialog and the update prompts). Unofficial branding points
// them at nightly.mozilla.org, which generate.sh drops. Only builds with the updater use them.
pref("app.update.url.manual", "https://geospoof.com/browser");
pref("app.update.url.details", "https://geospoof.com/browser");
// Help links: every "Learn more" link, the Help menu and the About dialog's help link open
// app.support.baseURL followed by a topic name, and "Share ideas and feedback" opens
// app.feedback.baseURL. Mozilla's support.mozilla.org and ideas.mozilla.org are about Firefox, so
// both go to GeoSpoof's help (docs/mozilla-services.md, "Help links"). Neither is page-visible.
pref("app.support.baseURL", "https://geospoof.com/support/browser/");
pref("app.feedback.baseURL", "https://geospoof.com/support/browser/");
// The first page of a new profile: about:geospoof-welcome, GeoSpoof Browser's own page for picking
// where websites see you (docs/decisions.md, "A welcome page on first launch"). Firefox opens
// startup.homepage_welcome_url once, for a new profile only, and alone, because
// browser.startup.firstrunSkipsHomepage is true (BrowserContentHandler.sys.mjs). Unofficial
// branding leaves it empty; official Firefox uses about:welcome, which is off here
// (browser.aboutwelcome.enabled above). Not page-visible: a page can't load the welcome page.
pref("startup.homepage_welcome_url", "about:geospoof-welcome");
