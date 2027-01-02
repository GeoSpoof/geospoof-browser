# Leak suite

The product-level check: it launches the built GeoSpoof Browser with `-no-remote` and a
throwaway profile under `/tmp/gsb-leaks-*`, changes settings through the built-in add-on's own
messages, and records what pages see. Rules: `AGENTS.md` rules 1-3. Design:
`docs/blueprint.md` section 8.

```sh
node tests/leaks/run.mjs                 # every test
node tests/leaks/run.mjs runtime-switch  # one test
node tests/leaks/run.mjs --app <binary>  # another build (default: scripts/run.sh --print-bin)
```

Node 24, no npm dependencies. The reference builds (Mozilla's own Firefox ESR in English and nine
other locales, `REFERENCES` in `lib/session.mjs`) come from `scripts/fetch-references.sh`, which
checks each against Mozilla's GPG-signed `SHA512SUMS`. Prints a few lines; the full log is
`$GSB_WORK/logs/leaks-<time>.log` (the browser's own output beside it, `-browser.log`), and the
results JSON goes to `tests/leaks/results/` (gitignored). One `ERROR <test> <case>: <reason>`
line per failure; the exit code is 1 when there is any.

## How it drives the browser

- **WebDriver BiDi** (`lib/bidi.mjs`): `browsingContext.*`, `script.evaluate` and
  `browser.close` only. Never `emulation.*`.
- **Settings** (`lib/extension.mjs`): ESR 153's BiDi skips extension pages (bug 1755014), so
  the add-on's popup is opened in a tab from the chrome scope (`--remote-allow-system-access`)
  and a frame script in that tab calls `browser.runtime.sendMessage`, as the popup does.
- **Pages** (`server.mjs`): one local server answers for `a.test`, `b.test` and `c.test`, which
  `network.dns.localDomains` maps to this machine and `dom.securecontext.allowlist` treats as
  secure. The probe page records its first script, then on request reads the page, a
  cross-origin iframe and its worker, dedicated, shared and service workers, request headers,
  `document.lastModified`, XSLT `date:date-time()`, `validationMessage` and geolocation.
- **Real values**: the "real" position is the test server's (New York, `/real-geo` stands in
  for the network location provider), never this Mac's. The real zone is the Mac's.

## Tests

| Test | Shows |
| --- | --- |
| `runtime-switch` | Main location Los Angeles → Tokyo → Paris on one open tab with no reload; then a site location for `a.test` that keeps its own identity while the main location moves, follows an edit, and is right from the first script after navigating in and out. Also the `Accept-Language` of dedicated and shared workers' `XMLHttpRequest`, `importScripts`, `EventSource` and `WebSocket` requests (the server has a minimal WebSocket endpoint), their redirect hops, the CORS preflight of a cross-origin `fetch()` and `XMLHttpRequest`, and worker scripts, and a service worker's imported script with its redirect hop when `registration.update()` fetches it again; the position in a tab in the background; then the add-on disabled with the tab open and in front. |
| `timing` | The 12 navigation kinds of `docs/timing.md` on one tab alternating `b.test` (Los Angeles) and `a.test` (Tokyo): first script, its worker, a cross-site iframe, the old page's `pagehide`/`unload`, back/forward restores; then `chain-nobidi`, the same profile relaunched with no WebDriver so the first page's identity comes from the saved policy file. |
| `nav-accept-language` | The server sees each navigation request's and redirect hop's `Accept-Language` for its destination; a WebTransport session opened by the page or a dedicated worker sends the page's `Accept-Language` (read in the parent, the server has no HTTP/3). |
| `popup-about-blank` | An opener reading its popup's initial `about:blank` sees the opener's zone; the popup's page gets its own site's. Then a popup that keeps its opener navigates cross-site, and the leaving page's `pagehide`/`unload` are read. |
| `geo-first-call-cross-site` | The first `getCurrentPosition` after a cross-site navigation, and one 1 s later, give the new site's point with a timestamp under 50 ms old, unrounded digits and a whole-metre accuracy, after as long as Core Location takes to answer (`geo-answer-latency`); two calls made in one task are answered together (`geo-answer-together`); a new frame doesn't answer a waiting request or add a call to a watch (`geo-answer-frame`); a request and a watch in a background tab get nothing until a request after the tab is shown, whose answer reaches them with it (`geo-hidden-tab-shown`), and that the answer calls the watch 2 or 3 times, each later call at a new position, as Core Location's next fixes do (`geo-watch-repeat`). |
| `geo-prompt` | With the real default (`permissions.default.geo` 0; the other tests allow every request), prompts read and Allow clicked in the chrome scope: "Preserve location prompts" off, a covered page is answered with the spoofed point, no prompt and `permissions.query` `granted`, and a page on the same origin that a path Filters entry excludes is asked and gets nothing (`geo-prompt`); on, the page is asked and reads `prompt` as stock ESR does on the same page, then gets the spoofed point after Allow. A same-origin link that replaces the tab's `BrowsingContext` keeps the spoofed point, off and on (`geo-same-identity-navigation`). A watch answered without a prompt gets nothing real after GeoSpoof is turned off or the site excluded, and the next request is asked (`geo-watch-after-spoofing-off`). Each phase has its own tab. |
| `native-surfaces` | `Function.prototype.toString` of the overridden APIs equals stock ESR's; recursion depth and call cost with GeoSpoof on match it off; no extension URL in the page. |
| `stock-parity` | With GeoSpoof off, the probe page's whole output equals stock Firefox ESR 153.9.0's (at `$GSB_WORK/reference/Firefox ESR.app`), including the intrinsic size of every image under `chrome://branding/content/` and that a page can't load the packaged strings under `resource://gre/res/page-l10n/` the look's stylesheet under `chrome://geospoof-look/`, the new tab's pin and stylesheet and the welcome page's file under `chrome://geospoof-ui/`, or the welcome page `about:geospoof-welcome`. Two more launches of each build with Safe Browsing on (the remote agent's recommended Safe Browsing prefs cleared): Firefox's own test entries on `itisatrap.org` and Google's malware, phishing and unwanted-software test pages on `testsafebrowsing.appspot.com` are blocked at the top level as in stock, once the build's lists have updated from Google (`safe-browsing-test-entries`, `safe-browsing-google-lists`); the browser logs are scanned for the key. A build without the key reports `safe-browsing-google-lists` known-gap, so the suite fails on it. |
| `language-parity` | At Tokyo with the language "match", `navigator.language`, `navigator.languages` and the `Intl` locale in the page and a dedicated worker, and the `Accept-Language` of the navigation and of a `fetch()` from each, equal Mozilla's Japanese Firefox ESR 153.9.0's (R1 in `docs/gap-audit.md`, at `$GSB_WORK/reference/Firefox ESR ja.app`, launched with `TZ=Asia/Tokyo`). On the same page, the width of unlabelled Japanese text in sans-serif, system-ui and a canvas's default font, and the order of an `xsl:sort` without `lang`, equal R1's; stock English ESR is read too, and each of those comparisons fails unless R1 differs from it. Then the strings the browser writes into pages (`server.mjs` `browserStrings()`, TorZillaPrint's probes reproduced), at Tokyo against R1 and at Paris against Mozilla's French ESR (`TZ=Europe/Paris`, `-AppleLanguages '(fr-FR)' -AppleLocale fr_FR`): `validationMessage`s, form control widths, image document titles, parse errors and deprecation reports (`browser-strings-properties`), the date and time widgets' widths (`ua-widget-locale`), and the XSLT error text and XML pretty-print height (`browser-strings-fluent`). Then `speechSynthesis.getVoices()`, at Tokyo against R1b (R1 launched with `-AppleLanguages '(ja-JP)' -AppleLocale ja_JP` too) and at Paris against the French ESR: the default voice's name and lang, with exactly one voice default (`speech-default-voice`), and the voice names in order (`speech-voice-names`). Each is spoofed only when both places equal their reference and each reference differs from stock English. |
| `regional-language-parity` | At Sydney (`en-AU`), Bogotá (`es-CO`), Malabo (`es-GQ`), Luanda (`pt-AO`), Hong Kong (`zh-HK`), Mariehamn (`sv-AX`) and Longyearbyen (`nb-SJ`) with the language "match", language-parity's `navigator.language`, `navigator.languages` and `Accept-Language` fields equal those of Mozilla's ESR 153.9.0 in the same language (`en-GB`, `es-MX`, `es-ES`, `pt-PT`, `zh-TW`, `sv-SE`, `nb-NO`), each launched with the place's `TZ` and `-AppleLanguages`/`-AppleLocale` (the `Browser` `args` option). At Nairobi (`sw-KE`) and Manila (`fil-PH`), languages Firefox isn't translated into, the same fields equal Mozilla's `en-GB` ESR on a Mac emulated as English with the place's region, with Swahili added in Settings ▸ Language for Nairobi (`intl.accept_languages`), surface `language-list-unlocalized`. The `Intl` locale is compared and reported, not required to match (`docs/gap-audit.md` rank 3). |
| `recursion-depth` | How deep a page's script can recurse, against stock ESR, with both apps cloned (APFS `cp -c`) into one `/tmp/gsb-rdepth-*` folder at paths of the same length: CreepJS's and TorZillaPrint's counts, recursion through `Intl.DateTimeFormat().resolvedOptions()`, and the first two in a dedicated worker, each in its own timer task, over 3 launches of each build (2 with `--quick`). On every build, a content process's arguments and environment must take as many bytes at the top of its stack as stock's, within 32 (`lib/stack-top.py`, KERN_PROCARGS2): its script stack limit is measured from there. On a release build (`AppConstants.MOZILLA_OFFICIAL`) each count must also lie within its measured residual of stock's range (CreepJS, TorZillaPrint and workers 2 calls, resolvedOptions 5), which the gap before E18 (15-20 calls) fails; a development build's compiled frames differ from Mozilla's, so there they are noted. Plain and `getTimezoneOffset` recursion are noted only. The surface is always `known-gap`: E18 and B16 leave 1-2 calls of difference in every launch (`docs/decisions.md`, 2027-01-01). |
| `look-size` | The look (WaveFox and Lepton, `GeoSpoofLook.sys.mjs`) never changes the size a page gets: one window with the look switched off and on live, normal, with the bookmarks toolbar shown, in compact and touch density, with the native title bar, maximized, in macOS full screen with the toolbars shown and hidden, in the full-screen CSS state set by hand, and a popup opened at 600x400 (inner and outer size). A window that can't enter full screen (a locked screen) is a note in the report, and the hand-set state is still compared; then first and second launches of fresh profiles with the look on and off, and a real first run (the suite's quiet-startup prefs and the remote agent's recommended prefs left out). Each first launch records the toolbars' and notification bars' heights, the outer size and sizemode, so a difference names its cause. The look-on first launch then sets a place (Paris), so the GeoSpoof button shows its label ("Paris 9:42 PM", `GeoSpoofToolbar.sys.mjs`), and measures the page again: equal. `window-inner-size` compares the first launch, without and with the label, with stock ESR's. Full screen moves the test's own window to its own macOS Space for a few seconds. |

`fingerprint-pages` (opt-in, network) is not written yet.

`--quick` runs fewer navigations per kind (10 instead of 40 in `timing`).

## The leak matrix

`tests/leak-matrix.json` lists every surface with the status the current build is expected to
show. `run.mjs` compares each surface a test measures with it and fails on a difference in
either direction; `unmeasured` prints the measured value instead. Change only `expected`, and
only with a run as evidence.
