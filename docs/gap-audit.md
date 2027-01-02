# Gap audit: where GeoSpoof Browser differed from a real Firefox in the place it claims

The engineering record behind [`docs/gaps.md`](gaps.md), kept for developers. Until 2026-12-30 this
file was `docs/gaps.md`; it moved when that file became the customer list of open gaps
(`docs/decisions.md`, "docs/gaps.md lists only open gaps"). Code, tests, decisions and the leak
matrix cite its ranks as "docs/gaps.md rank N" or "gap rank N": they mean the ranks below. What is
still open is in [`docs/gaps.md`](gaps.md); this file is the history of how each gap was found and
fixed, and is not updated for every later change.

<a id="round-five"></a>
**Round five (2026-12-30): what was fixed after 0.1 beta.** These fixes are in the source, not in the
0.1 beta release; they reach users with the next release. Each was measured before and after on a
development build:
- **Rank 3, the 37 languages Firefox isn't translated into** (PR #7, engine module): they now get an
  English (British) Firefox's setup with the place's language added (`language-list-unlocalized`,
  regional-language-parity 76/90 before at 16:30:01Z, 90/90 after at 16:32:42Z).
- **Rank 12, WebTransport** (PR #8, E15): its request sends the page's or worker's `Accept-Language`
  (`webtransport-accept-language`, nav-accept-language real 0/6 at 17:45:10Z, spoofed 6/6 at
  18:02:27Z).
- **Rank 4, a service worker's update check** (PR #10, E7): an imported script's redirect hop sends the
  override (`sw-update-redirect-accept-language`, runtime-switch partial at 19:10:27Z, spoofed at
  19:18:15Z).
- **Rank 5, the default speech voice** (PR #11, E16): it is the one macOS makes default for the
  override's language (`speech-default-voice`, language-parity known-gap at 20:45:03Z, spoofed at
  21:33:24Z). The voice names still follow the build's language (`speech-voice-names`, known-gap).
- **`addon-disabled-live-tab`** (PR #12): a fault in the test, which read a background tab; stock ESR
  gives a hidden tab no position either. Spoofed once the tab is in front (runtime-switch 22:46:49Z).
  The same work found rank 13, a background tab answered at once (`geo-hidden-tab`, known-gap, open).
- **Ranks 6 and 11, the first position's speed and its accuracy** (PR #13, E17): each answer waits one
  of Core Location's 39 measured answer times, and accuracy is whole metres as Core Location's is
  (`geo-answer-latency`, known-gap on 0.1 at 23:52:03Z, median 18 ms; spoofed 2026-12-31 00:37:42Z,
  median 80 ms).
- **Rank 8, recursion depth** (E18, B16): measured over 10 launches of 0.1 and kept open, then
  narrowed, not closed: most of the gap was a content process's environment and arguments, which
  Mozilla's crash reporter lengthens (`recursion-depth`, known-gap on 0.1 at 2026-12-31 20:29:37Z,
  CreepJS +15 and TorZillaPrint +20 calls; with E18 and B16 still known-gap, +1 and +1 in every one of
  12 launches, 2027-01-01, the test now failing if the residual grows).
- **Review of round five** (2026-12-31, E17 amended): requests made together are answered together,
  as one device update answers them in Firefox, and each delay is drawn between two neighbouring
  measured times rather than being one of them (`geo-answer-together`, known-gap without the change
  at 03:16:33Z, 8 of 20 pairs within 10 ms; spoofed at 03:48:16Z, 20 of 20). The full leak suite
  then passed on a build from a fresh work tree with it, emptied objdir, Safe Browsing key (build
  20261231000351, 2026-12-31 05:21:00Z, 281 of 281 cases in 11 tests; look-size again 11 rather
  than 13 cases, the screen being locked), after E17's test (74 of 74), `dom/geolocation/test/browser`
  (151 passed, 3 todo), the add-on's `browser_geospoof_geo_timing.js` (38 of 38) and the engine
  module's xpcshell tests (5 of 5) passed on it.
- **Second review of round five, and rank 13** (2026-12-31, E17 amended again, engine module): a new
  frame no longer sets the tab's position again, which had answered a waiting request at once and
  called the page's watches (`geo-answer-frame`, known-gap at 07:21:33Z, spoofed at 07:29:21Z); and an
  answer time is delivered once, as a device update is, to the tab's shown documents, so a background
  tab waits for a later answer as with Core Location (`geo-hidden-tab` and `geo-hidden-tab-shown`,
  known-gap before, spoofed after). Found while measuring it: Core Location calls a watch 2 or 3 times
  after a request starts it, the override once (`geo-watch-repeat`, known-gap, open). The full leak
  suite then passed on a build from a freshly prepared work tree with the Safe Browsing key (build
  20261231024743, 2026-12-31 07:49:30Z, 283 of 283 cases in 11 tests, look-size's 13 with the screen
  unlocked), after E17's test (86 of 86) and the add-on's geo timing test (52 of 52) passed on it.
The full leak suite then measured every fix again on one build with all of them, made from a fresh
work tree (27 patches) into an emptied objdir with the Safe Browsing key (build 20261230210218,
2026-12-31 02:08:53Z, 281 of 281 cases in 11 tests, 12 minutes; `docs/leak-report.md`), after each
engine patch's own test and the engine module's tests passed on it. look-size's two native
full-screen cases fell back to the full-screen CSS state set by hand, because the Mac's screen was
locked (the test's known limit), so it counted 11 cases rather than 13. That build is a development
build without PGO or LTO, so its recursion depths aren't the release's: on / off / stock plain
19,575 / 18,963 / 21,315, `getTimezoneOffset` 27,947 / 27,797 / 27,426, `resolvedOptions`
27,198 / 27,196 / 27,158.
Still open after round five: rank 8, `geo-watch-repeat`, `speech-voice-names`, passkeys, the IP address, the
search partner code, Safe Browsing's download checks, the shared worker under a path filter and the
time zone of an open page when the place changes, each with its reason in `docs/gaps.md`.

**Checked 2026-12-30 (round four)**, for the rewrite of `docs/gaps.md`: the full leak suite on the
0.1 beta release app copied from its DMG (build 20261229133626, 2026-12-30 14:33Z, 253 of 253 cases;
`docs/leak-report.md`). Measured there: `webauthn-platform-authenticator` and
`addon-disabled-live-tab` still known-gap; Safe Browsing equal to stock ESR (all three Google test
pages blocked); native-surfaces' depths on / off / stock plain 21,924 / 22,027 / 20,945,
`getTimezoneOffset` 27,930 / 28,077 / 27,602, `resolvedOptions` 27,175 / 27,175 / 27,159, so rank 8
stays open and undecided. The private-phishing-list difference under "Safe Browsing" below no longer
applies to release builds (read: `docs/decisions.md`, "In the release build the v5 phishing list is
named goog-phish-proto"; Google's phishing test page blocked, measured). Ranks 5, 6 and 12, the 37
locales under rank 3, Safe Browsing's download checks, the missing search partner code and the
items under "Not checked" are still open: no patch or addition since round three touches them
(read).

2026-12-27. GeoSpoof Browser 153.9.0esr with engine patches E1–E7 (`feat/first-build` at `9914160`),
set to Tokyo, compared with Mozilla's own Firefox ESR 153.9.0 set up as a computer in Tokyo. The goal
this measures against is in `docs/decisions.md` ("The goal is no tell inside the browser"): a page must not be able to tell GeoSpoof
Browser set to a place from stock Firefox ESR on a computer that is really there. This list says what
still differs. It does not say the browser can't be detected, and a difference not found here may
still exist.

**Updated 2026-12-28 (round two).** Ranks 2, 3, 4, 7, 9, 10 and 11 are fixed, each with the run that
measured it and what the fix doesn't cover in its section below. Round two also turned Safe Browsing
off, which a page can see in one case ("Safe Browsing is off", below), and removed Mozilla's
search partner codes, which a search provider's result page can see ("Searches carry no partner
code", below). The full leak suite on a
build made from a fresh work tree into an emptied objdir measured every one of those fixes again
(2026-12-28 09:02Z, 146 of 146 cases; `docs/leak-report.md`). The rest of this file,
including "The short answer", is the 2026-12-27 audit's measurement against the build it names; the
audit was not rerun against the fixed build.

**Updated 2026-12-28 (round three).** Rank 1 is fixed for every string a probe here reads (B9, E8,
E12, E13: the `.properties` strings, the date and time widgets, the XSLT error and the XML
pretty-print text, measured at Tokyo against Mozilla's Japanese ESR and at Paris against its French
ESR). Rank 3 is fixed for 82 more regional tags, which now send the language list of Mozilla's build
in their language (measured in seven places against those builds); 37 country locales in languages
Firefox isn't localized in stay open and undecided. Safe Browsing is on again, with GeoSpoof LLC's own
key, and blocks Google's test pages as stock does ("Safe Browsing: on with GeoSpoof LLC's key",
below). The full leak suite on a keyed build made from a fresh work tree into an emptied objdir
measured all of it (2026-12-29 01:21Z, 229 of 229 cases in 9 tests; `docs/leak-report.md`). The audit itself was still not rerun.

"Measured", "Read" and "Inferred" mean what they mean in `blueprint.md`. Every number below comes
from a run on the build Mac (Apple M4, macOS 27.0.1) on 2026-12-27 unless it says otherwise.

## How it was measured

Browsers, each launched with `-no-remote` and a throwaway profile under `/tmp/gsb-leaks-*` by the
leak suite's own launcher (`tests/leaks/lib/browser.mjs`), with the suite's test prefs:

| Id | Browser | Set up as |
| --- | --- | --- |
| G1 | GeoSpoof Browser | Tokyo, language "match" (`ja-JP`), set through the add-on's messages |
| G2 | GeoSpoof Browser | Tokyo, language off |
| G0 | GeoSpoof Browser | GeoSpoof off |
| R1 | Mozilla's Japanese build, `mac/ja-JP-mac/Firefox 153.9.0esr.dmg` from archive.mozilla.org (GPG-checked `SHA512SUMS`) | `TZ=Asia/Tokyo` |
| R1b | the same | `TZ=Asia/Tokyo`, plus `-AppleLanguages '(ja-JP)' -AppleLocale ja_JP` (Cocoa's per-process argument domain; no system setting changes) |
| R2 | Mozilla's English ESR 153.9.0, from archive.mozilla.org (GPG-checked `SHA512SUMS`) | `TZ=Asia/Tokyo` |
| R3 | the same | `TZ=Asia/Tokyo`, `intl.accept_languages` = `ja,en-US,en` |
| P | our plain ESR build (`Nightly.app`, no patches) | `TZ=Asia/Tokyo` |

R1b is the main reference for G1: the Japanese build that a person in Japan downloads from
mozilla.org, on a Mac whose language is Japanese. R2 is the reference for G2: an English Firefox on a
computer in Tokyo.

What ran:

1. **A local probe page** (unlabelled: no `lang`, no `charset`), 173 fields: `navigator.language(s)`,
   every `Intl` constructor's default locale, `Date` strings, number and currency formatting,
   collation, `document.characterSet`, `lastModified`, `:lang()`, text widths in the default,
   `serif`, `sans-serif`, `monospace`, `system-ui` and canvas fonts (Latin and Japanese text), form
   controls' intrinsic widths (`file`, `submit`, `reset`, `details`, `date`, `time`,
   `datetime-local`, `month`, `number`, `select`, `textarea`), six `validationMessage`s, the title of
   an image document in a frame, speech voices, a dedicated worker's locale and its `fetch` and
   `XMLHttpRequest`, `permissions.query`, `getCurrentPosition`, and the `Accept-Language` the server
   received on every request.
2. **Geolocation**: three launches each of R1 and G1 with the real network provider (Mozilla's
   default URL, Google's service; no Wi-Fi scan; CoreLocation off, because it would ask macOS for
   location permission), timing the first, second and a later `getCurrentPosition` and a
   `watchPosition`. Then one launch each with `permissions.default.geo` = 0, reading whether
   Firefox's prompt is shown (`PopupNotifications`) and `permissions.query` before and during it.
3. **Public pages**: https://geospoof.com/test, CreepJS (abrahamjuliot.github.io/creepjs) and
   TorZillaPrint (arkenfox.github.io/TZP) in G1, R1b, G2 and R2, reading the whole page text after
   25–35 s. CreepJS ran 2–5 more times per browser to tell noise from a difference.
4. **Build-level checks**: Mozilla's ESR, P and G2, two launches each: voice loading time, canvas and
   WebGL render hashes, recursion depth, the property lists of `window`, `navigator`, `document` and
   `CSSStyleDeclaration`, MIME types, `canPlayType` for eight codecs, `buildID`.

The audit's scripts and raw results are not published, because the public pages and the real
location request return the build Mac's IP address and an IP-derived position. The checks they made
are the ones listed above; the leak suite (`tests/leaks/`) repeats the ones that need no public page.
Every public-page run was under WebDriver
(`navigator.webdriver` true), in both GeoSpoof Browser and the references.

## The short answer

- **With the language off (G2), GeoSpoof Browser in Tokyo matched an English Firefox in Tokyo (R2)**
  in all 173 probe fields except the position's accuracy and a few milliseconds of geolocation timing.
  (The probe's 173 fields include the `Accept-Language` the server received on each request.) The differences the public pages found are
  about the build, not the location: the branding wordmark's size and the recursion depth (gaps 7
  and 8). The position itself still differs (gaps 2, 6 and 11).
- **With the language set to Japanese (G1), it matches neither real setup.** `Intl`, `Date` and
  `navigator.languages` say Japanese, as Mozilla's Japanese build does (R1), while everything the
  browser itself writes into pages stays English, as Mozilla's English build does (R2, R3). G1 differed
  from R1b in 33 of 173 probe fields; R3, an English Firefox whose user added Japanese, differs from
  G1 in 41.
- **geospoof.com/test found nothing that separates G1 from R1b**: both failed the same 8 of 566 tests.
  Five are the network (WebRTC public IP three times, IP country, IP distance). The other three fail on
  the real Japanese Firefox too (below).

## Gaps, ranked by how easily a site would notice

Rank 1 is the easiest: one property read, already done by a public script. Lower ranks need timing,
a table of what each Firefox build reports, or text measurement. Sizes are inferred from reading the
code unless they say otherwise; "lines" means changed lines of code, tests excluded.

| Rank | Gap | Mode | Evidence | Fix, and its size |
| --- | --- | --- | --- | --- |
| 1 | Browser-written text stays English | language on | measured | **fixed 2026-12-28** for the `.properties` strings, the date and time widgets and the Fluent strings (XSLT error, XML pretty-print) (B9, E8, E12, E13; measured at Tokyo and Paris) |
| 2 | Coordinates have only the configured digits | all | measured | **fixed 2026-12-28** (engine module natural positions) |
| 3 | The language list doesn't look like Firefox's | language on | measured | **fixed 2026-12-28** for Japanese (E9, E6 `locale\|list`, the engine module); **fixed 2026-12-28** for 82 regional tags by a same-language build (`en-AU` as `en-GB`, `es-CO` as `es-MX`, measured in 7 places; `Intl` stays the place's tag); other shipped languages unmeasured; **fixed 2026-12-30** for the 37 country locales in languages Firefox isn't localized in (`sw-KE` as the `en-GB` build with Swahili added, `Intl` `en-KE`; measured at Nairobi and Manila), see below |
| 4 | Worker requests send the real `Accept-Language` | language on | measured | **fixed 2026-12-28** (E7 extended); **fixed 2026-12-30** for a service worker's update check, on an imported script's redirect hop (E7; measured in Mozilla's harness and by `runtime-switch`), see below |
| 5 | Default speech voice stays the computer's | language on | measured with R1b | **fixed 2026-12-30** for the default voice (E16; measured at Tokyo and Paris); the voice names stay in the build's language, see below |
| 6 | The first position arrives at once | all | measured against the network provider, then Core Location | **fixed 2026-12-30** (E17: each request waits a time drawn from Core Location's 39 measured answer times, and requests made together are answered together since 2026-12-31; measured by `geo-answer-latency` and `geo-answer-together`), see below |
| 7 | Branding wordmark size | all | measured | **fixed 2026-12-28** (official sizes in `branding/generate.sh`) |
| 8 | Recursion depth of our build | all | measured | open, narrowed 2027-01-01 (E18, B16): 15-20 calls off stock on 0.1, +1 to -4 with the fix depending on the build, still in every launch (below) |
| 9 | Unlabelled text's font language follows the real language | language on | measured | **fixed 2026-12-28** for CJK fallback (E10); Latin text's default font unchanged |
| 10 | XSLT `xsl:sort` collates in the real language | language on | measured | **fixed 2026-12-28** (E11) |
| 11 | Accuracy is a whole number of metres | all | measured in GeoSpoof Browser and Core Location | **fixed 2026-12-28** (with gap 2) with a fractional accuracy; **corrected 2026-12-30** to whole metres, Core Location's format, see below |
| 12 | WebTransport sends the real `Accept-Language` | language on | measured | **fixed 2026-12-30** (E15; measured in Mozilla's harness and by `nav-accept-language`) |
| 13 | A background tab gets a position at once | all | measured | **fixed 2026-12-31** (E17: one delivery per answer time, to shown documents only; Core Location measured, see below) |

### 1. Browser-written text stays English (language on)

Measured, G1 against R1b:

- `validationMessage`: all six cases English ("Please fill out this field.") where R1b gives Japanese
  ("このフィールドは入力必須です。").
- The title of an image document in a frame: "img.png (PNG Image, 1 × 1 pixels)" against
  "img.png (PNG 画像, 1 × 1 px)".
- TorZillaPrint hashes six groups of these strings, and all six differed: media messages, reporting
  messages, validation messages, XML messages, XSLT messages, and the XML pretty-print text (its length
  was 407 against 954).
- Form controls whose labels the browser writes have English widths. In pixels, G1 against R1b:
  `<input type=submit>` 97 against 39, `reset` 47 against 65, `file` 233 against 255,
  `<details>` 59 against 46, `time` 90 against 60, `datetime-local` 225 against 187. TorZillaPrint's
  "forms" test also differed (83 against 84 of 104). A page can read every one of these with
  `offsetWidth`.

A site needs one line (`input.validationMessage`) and a comparison with `navigator.language`.
TorZillaPrint already reads all of these strings. This is the largest tell in language mode, because
it contradicts every other value.

Fix: E8 (blueprint 4.4), "larger, not estimated" there. Read in 153.9.0esr: Firefox already chooses
a strings file per document for Resist Fingerprinting's English mode
(`GetMaybeSpoofedPropertiesFile` in `dom/base/nsContentUtils.cpp`, using the en-US copies under
`resource://gre/res/locale/`). E8 can widen that choice to the document's language override. That
reaches `validationMessage` and the form labels in `HtmlForm.properties`. Other places have their own
strings and need their own changes: image and media document titles (`MediaDocument.properties`),
XML pretty-print, XSLT, reporting and media messages, and the date and time fields' placeholders (the
datetimebox widget). The build must also ship those strings for every language a user can pick, from
Mozilla's localizations (MPL-2.0). Estimate: 250–450 lines of C++ across about five places, a
packaging step, and a test per place. Over the 400-line limit for one patch, so it is two or three
patches.

**Round three (2026-12-28), measured.** Product patch B9 packages Mozilla's own localizations of the
page-visible `.properties` and Fluent files, extracted from its signed macOS langpacks, at
`resource://gre/res/page-l10n/<locale>/` (102 locales, 613 files in `omni.ja`); a page can't load
them (stock-parity). The engine module writes a third `languageOverride` part naming the identity's
Firefox build (`ja-JP|ja,en-US,en|ja-JP-mac`). E8 (192 lines) reads `dom.properties`,
`HtmlForm.properties`, `MediaDocument.properties` and `xmlparser.properties` from that copy; E12 (11
lines) makes `getWebExposedLocales()` the override's locale, so the date and time widgets lay out
for it. `language-parity` (TorZillaPrint's own probes, reproduced; decision "Three leak-matrix
entries…") at Tokyo against R1 and at Paris against Mozilla's French ESR:

| Field | Before (18:44:55Z) | After (21:56:00Z) | Reference (R1 / French ESR) |
| --- | --- | --- | --- |
| 8 `validationMessage`s | English | Japanese / French, equal | equal |
| submit, reset, file, `<details>` widths | 97, 47, 233, 59 | 39, 65, 255, 46 / 61, 56, 243, 59 | equal |
| image document title, invalid-image text | English | the place's language | equal |
| `DOMParser` parse error | English | the place's language | equal |
| deprecation reports (`ReportingObserver`) | English | the place's language | equal |
| `time`, `datetime-local` widths | 90, 225 | 60, 187 in both places | equal |
| XSLT error document | English | English (E13 after, 23:23:53Z: Japanese / French, equal) | Japanese / French |
| XML pretty-print height (20 px frame) | 407 | 407 (E13 after: 954 / 375, equal) | 954 / 375 |

E13 (262 lines) takes the two Fluent strings from a private `L10nRegistry` over the same copy, so
the app's available locales don't change, and marks the pretty-print header with that locale's
`lang`, as Mozilla's builds mark it with theirs (its `monospace` is 16 px in `ja`, 13 in
`x-western`: 807 against R1's 954 before that). Still open: strings no probe here reads
(`dom.properties` messages that reach only the console, the file picker's own window). A language
whose Firefox build is en-US's (an `en-US` identity) keeps the app's strings, as that build does;
a language Firefox isn't localized in keeps English, as an English Firefox there would (inferred).
At Paris the French ESR's page reports `Intl` `fr` and GeoSpoof Browser `fr-FR` (the identity's
tag, decided; rank 3).

Smaller ways to a setup that is consistent, before E8 (a product choice, not decided here):

- **Language off** (G2) is already consistent with an English Firefox in Tokyo (measured above).
- **Languages only.** A real English Firefox whose user added Japanese (R3) differs from R2 only in
  `navigator.languages`, `Accept-Language` and the default font's language (measured: 16 fields). The
  engine could offer that setup: the language list without the `Intl` locale. It needs gap 9 fixed
  and a way for E6 to set the list without the realm locale. That is small, under 100 lines.

### 2. Coordinates have only the configured digits (all modes)

Measured: G1's position was `35.6762, 139.6503`, the four decimals the place was set with, in every
call. The real network provider's answers had 7 decimals in all three runs. geospoof.com/test flags
it ("latitude has ≥6 decimal places"; it failed in R1b only because the probe's local stand-in
provider also answered with 4 decimals). This takes one line and is already on a public page.

Fix: give the delivered position full double precision with a sub-metre offset, decided once per
precision period so repeated calls agree, in the engine module or the bridge. Small: 20–40 lines and
a test. It must not change the extension's precision rules (`buildPagePayload`).
**Fixed 2026-12-28** (`docs/decisions.md`, "Delivered positions are unrounded, with a fractional
accuracy"): the engine module's `install()` draws, once per raw position per session, an unrounded
point under 0.5 m away and a fractional accuracy. Measured by `geo-coordinate-precision` in the leak
matrix: 40/40 positions with 13-14 decimals after, 0/40 before. Core Location's own format was
measured on 2026-12-30 (rank 6): its decimals overlap ours (13-15 for latitude, 13-14 for
longitude), and its accuracy is whole metres (rank 11).

### 3. The language list doesn't look like Firefox's (language on)

Measured: Mozilla's Japanese build reports `navigator.language` "ja", `navigator.languages`
`["ja","en-US","en"]` and `Accept-Language: ja,en-US;q=0.9,en;q=0.8`, while its `Intl` locale is
`ja-JP`. G1 reports "ja-JP", `["ja-JP","ja"]` and `ja-JP,ja;q=0.9`. CreepJS and TorZillaPrint both
show the list. A site needs Firefox's default list for each language to see this, which is public data
(each localization's `intl.accept_languages`).

Fix: for the browser target, build the list from the default Firefox ships for that language, as a
table taken from Mozilla's localizations, and let E6 set an `Intl` locale that isn't the list's first
tag (here `ja-JP` with the list `ja, en-US, en`). The engine now takes the first tag as both
(`docs/decisions.md`, E6). Small to medium: a data table, about 30 lines in the bridge, and about 30
in E6.

**Fixed 2026-12-28** (`docs/decisions.md`, "The language list is Firefox's own"): E9 exposes
Firefox's own table (`Services.locale.defaultAcceptLanguagesFor`), E6 takes `locale|list`, and the
engine module maps an identity's first tag to a shipped Firefox locale. Measured by
`language-parity`: at Tokyo every field equals R1's (`navigator.language` "ja", `["ja","en-US","en"]`,
`Intl` `ja-JP`, `ja,en-US;q=0.9,en;q=0.8` for the navigation, the page's and a worker's `fetch()`).
Only Japanese had a reference build then. For a tag Mozilla ships, or whose bare language it ships, the
list is Firefox's (read from `lib.rs`), but the `Intl` locale is the identity's first tag (`fr-FR`
with `fr, fr-FR, en-US, en`), and what Mozilla's French or German builds report as their `Intl`
locale is unmeasured.

**Regional tags: 82 more of the extension's 247 country locales mapped 2026-12-28** (the maintainer's
decision, `docs/decisions.md`, "Regional tags use a Mozilla build in the same language"). Counted by
running `COUNTRY_LOCALE` from the extension's `src/shared/locale/country-locale.ts` through the engine
module's mapping: 128 were covered before (a shipped tag or a shipped bare language), 82 now get the
list of Mozilla's build in the same language, and 37 are unchanged.
- Mapped (82): English 56 to `en-GB` (among them `en-AU`, `en-NZ`, `en-IE`, `en-ZA`, `en-SG`,
  `en-NG`, `en-JM`, `en-TT`); Spanish 15 in the Americas to `es-MX` (`es-BO`, `es-CO`, `es-CR`,
  `es-CU`, `es-DO`, `es-EC`, `es-GT`, `es-HN`, `es-NI`, `es-PA`, `es-PE`, `es-PR`, `es-SV`, `es-UY`,
  `es-VE`) and `es-GQ` to `es-ES`; Portuguese 6 to `pt-PT` (`pt-AO`, `pt-CV`, `pt-GW`, `pt-MZ`,
  `pt-ST`, `pt-TL`); `zh-HK` and `zh-MO` to `zh-TW`; `sv-AX` to `sv-SE`; `nb-SJ` to `nb-NO`. The
  `Intl` locale stays the identity's own tag (`en-AU|en-GB,en`).
- Measured by `regional-language-parity` against Mozilla's ESR builds in those languages (fetched by
  `scripts/fetch-references.sh`), each launched with the place's `TZ` and `-AppleLanguages '(<tag>)'
  -AppleLocale <ll_RR>`: at Sydney, Bogotá, Malabo, Luanda, Hong Kong, Mariehamn and Longyearbyen,
  `navigator.language`, `navigator.languages` (page and worker) and the three `Accept-Language`
  headers equal the reference's (`["en-GB","en"]`, `["es-MX","es","en-US","en"]`, … ,
  `["nb-NO","nb","no-NO","no","nn-NO","nn","en-US","en"]`). Before the change all seven fields
  differed in all seven places (`["en-AU","en"]` against `["en-GB","en"]`, and so on).
- **The `Intl` locale differs from the references' in every place (measured), and the references
  can't show the right value (below).** A reference page reports its build's own locale (`es-MX`,
  `es-ES`, `pt-PT`, `zh-Hant-TW`, `sv-SE`, `nb-NO`), or `en-US` for the English build, where
  GeoSpoof Browser reports the place's (`es-CO`, `zh-Hant-HK`, `en-AU`). The same reference's
  parent process, which the per-process region does reach, reports `en-AU` (en-GB build, `en_AU`)
  and `es-CO` (es-MX build, `es_CO`), and `en-US` with no region argument: Firefox gives the Mac's
  region when its language is the build's (`LocaleService::GetRegionalPrefsLocales`, read). The
  content process reads the real Mac's region (`en_US`) instead, which explains both page values. So
  someone in Bogotá running the Mexican build on a Mac set to Colombia most likely sees `es-CO`, as
  GeoSpoof Browser reports (inferred from the parent measurement and the code, not measured in a
  page). Behaviour unchanged, as decided.
- **Unchanged, not decided (37):** languages Firefox isn't localized in at all, among them Swahili
  (`sw-KE`, `sw-TZ`, `sw-UG`), Amharic `am-ET`, Filipino `fil-PH`, Mongolian `mn-MN` and Maltese
  `mt-MT`. The identity's own list stays (`["sw-KE","sw"]`, which no Firefox build sends). A person
  there runs some other localization, most likely `en-US` (inferred). Any other unshipped regional
  tag (`zh-SG`, say; the extension gives Singapore `en-SG`) also keeps its own list.
- **Round five (2026-12-30): the 37 are fixed** (`docs/decisions.md`, "Languages Firefox isn't
  translated into use the English (British) build with the place's language added"). Each gets the
  `Intl` locale `en-<REGION>` and the `en-GB` build's list, with the place's language first when
  Firefox's Languages dialog offers it (`.accept = true` in `language.properties`; not for `pap`,
  `tpi`, `fil`, `pau`, `tkl`, `tvl`, `sn`): Nairobi `en-KE|sw,en-GB,en|en-GB`, Manila
  `en-PH|en-GB,en|en-GB` (Firefox's Tagalog build and `tl` aren't used for Manila; the decision
  says why). Measured by `regional-language-parity` (`language-list-unlocalized`)
  against Mozilla's en-GB ESR on a Mac emulated as English with the place's region, Swahili added in
  Settings ▸ Language for Nairobi: before, all 14 list fields differed (`["sw-KE","sw"]`,
  `sw-KE,sw;q=0.9` against `["sw","en-GB","en"]`, `sw,en-GB;q=0.9,en;q=0.8`; 76/90 cases,
  16:30:01Z); after, all equal (90/90, 16:32:42Z). `Intl` is the place's (`en-KE`, `en-PH`), by the
  same reasoning as the regional tags above (inferred). `zh-SG` and a bare tag such as `sw` are
  unchanged.
### 4. Worker requests send the real `Accept-Language` (language on)

Measured again here: the dedicated worker's `XMLHttpRequest` sent `en-US,en;q=0.9` while its `fetch`
sent `ja-JP,ja;q=0.9`. The site's own server sees it, with no client-side check at all. This is
`worker-other-accept-language` in the leak matrix.

**Fixed 2026-12-28** (`docs/decisions.md`, "E7 covers every worker request" and "A worker's CORS
preflight sends the worker's override"). While fixing it, the
scripts of a nested worker, a new shared worker and a new service worker turned out to send the real
list too (measured at Paris, `fr-FR`; a dedicated worker's own script was already right). E7 now covers
`XMLHttpRequest`, `importScripts`, `EventSource` and `WebSocket` from dedicated and shared workers,
their redirect hops, and those scripts. The review then found, by reading, that the CORS preflight
(`OPTIONS`) of a worker's cross-origin `fetch()` or `XMLHttpRequest` with a non-safelisted header
sent the real list too, because the preflight is a new channel the request's headers don't reach. A
document's preflight takes the override from its `BrowsingContext`. Measured before the fix: the
dedicated and shared workers' preflights sent `en-US,en;q=0.9` at Paris; E7 now gives them the
worker's override, never a header the page set (stock doesn't send that on a preflight either). The
leak suite measures all of it (`worker-other-`, `shared-worker-other-`, `worker-redirect-`,
`worker-script-` and `worker-preflight-accept-language`, all spoofed). Still not covered, inferred
from reading: the redirect hop of a script a service worker imports, when the browser fetches it
again during an update check; and WebTransport, from pages as well as workers (gap 12, fixed
2026-12-30 by E15).

**Round five (2026-12-30): the update-check redirect is measured and fixed** (`docs/decisions.md`,
"A service worker's update check sends the override on an imported script's redirect hops (E7)").
Measured before the fix: in Mozilla's harness, with policy languages `fr-FR,fr`, the update check's
request for the imported script sent `fr-FR,fr;q=0.9` and its redirect hop `en-US,en;q=0.9`; in the
leak suite at Paris the redirect hop sent `en-US,en;q=0.9` (`runtime-switch`, 19:10:27Z). E7 now
makes `CompareNetwork` a redirect sink that sets the same header on each hop and still allows every
redirect; both hops send the override in the harness and in the leak suite (19:18:15Z; leak-matrix
entry `sw-update-redirect-accept-language`). E7 grew by 38 lines of code, to 352.

### 5. Default speech voice stays the computer's (language on)

Measured: the default voice follows the Mac's language. In R1b, with Japanese as the process's
language, it was Kyoko (`ja-JP`); in R1, R2 and every GeoSpoof Browser run it was Samantha
(`en-US`). CreepJS's hash of the voice list was `b4f0082a` in R1b and `31471b75` everywhere else;
round five found that the names differ, not the order (below). CreepJS compares the default voice's
language with the `Intl` locale and records a mismatch (`voiceLangMismatch` in its
`src/speech/index.ts`, read). On its own that is weak, because a real Japanese Firefox on an English
Mac (R1) mismatches too.

Fix: an engine patch in `dom/media/webspeech/synth` so that the document's language override picks the
default voice, and orders the list the way macOS orders it for that language. Medium: 60–120 lines.
The macOS ordering rule must be measured first, with R1b for each language.

**Round five (2026-12-30): the default voice is measured and fixed** (`docs/decisions.md`, "The
default speech voice follows the language override (E16)"). Measured: every launch listed the same
184 voices in the same order, whatever the process language (stock ESR with no arguments, `ja-JP`,
`fr-FR`, `en-AU`, `en-KE` and `sw-KE`, R1, R1b and the French ESR with `fr-FR`; two repeats gave the
same list), so the order needs no fix. What changes is the default voice and, in a build with that
localization, the names: R1b renames 120 of the 184 ("Bells" as "ベル") and the French ESR with
`fr-FR` 121; stock English ESR with the same arguments renames none. The default is
`NSSpeechSynthesizer.defaultVoice`, which follows the process language. Launched under 398 language
tags (`-AppleLanguages`), it was the `com.apple.voice.compact` voice of the tag's locale when there
is one; else the language's own (`en-US` for English, except `en-GB` for `en-SG`; `es-ES`, `fr-FR`,
`nl-NL`, `pt-PT`, `zh-CN`; the only one for the other languages); else, for a language with no
compact voice (Icelandic, Swahili, Kazakh and Lithuanian, whose voices are of other kinds), Maged
(`ar-001`), the compact voice whose locale sorts first. That rule gives all 398 answers.
`AVSpeechSynthesisVoice(language:)` doesn't: from an English process it differs for 66 of them
(`fr-BE` gives Amélie, `fr-CA`, where the default is Thomas), and its identifiers name other voice
files (`super-compact`). E16 records the rule's answers in the macOS speech service and reports, in
a tab with a language override, the voice for the override's locale as the one default. The leak
suite's `language-parity` (leak-matrix entry `speech-default-voice`) measured Samantha (`en-US`) at
Tokyo and Paris before (20:45:03Z) and Kyoko (`ja-JP`) and Thomas (`fr-FR`) after, as in R1b and the
French ESR (21:33:24Z). Still open: the names (`speech-voice-names`, known-gap). `NSVoiceName` comes
in the process's own localization (read), so an English build can't give a page the Japanese names;
a fix would need macOS's names for each voice in each language, which no API gives one process
(inferred). So GeoSpoof Browser at Tokyo now shows Kyoko as the default with English names, a
combination neither R1 (Samantha, English names) nor R1b (Kyoko, Japanese names) shows. Inferred
from the rule being measured on one Mac: a Mac with enhanced or premium voices downloaded, or a
system voice chosen in Settings, may get another default; and the voice an utterance with no voice
and no `lang` speaks in follows the app's language, not the override (read: `FindBestMatch`), which
a page hears but doesn't read.

### 6. The first position arrives at once (all modes)

Measured: the first `getCurrentPosition` took 9–14 ms in GeoSpoof Browser and 229–298 ms in R1 with
the real network provider, three launches each. Later calls took 5–17 ms in both, and
`watchPosition` 4–11 ms in both. Firefox's prompt and `permissions.query` matched Firefox's own
behaviour exactly (state `prompt`, then the prompt shown, in both).

A real Mac uses CoreLocation, which this audit didn't run (it would ask macOS for location
permission), so the real first-call time on a Mac is **unchecked**. A page that times its first call
needs to know that baseline.

Fix: E4 or the engine module delays the first answer for each document or session by a time drawn from
measured CoreLocation times. The code is small, 30–50 lines. Measuring CoreLocation needs the built
app to have location permission, which is the maintainer's call.

**Measured and fixed 2026-12-30** (`docs/decisions.md`, "A spoofed position waits as long as Core
Location's answer (E17)"). Core Location through the 0.1 release app with GeoSpoof off and
Location Services allowed (the maintainer allowed it), 10 launches on one Mac: the first call right
after load, one 1 s later, one after 10 s idle and a watch's first callback took 5-164 ms (39
answers, median 66); the 1 s-later call alone took 12-89 ms (median 64), so a warm call is as slow
as a cold one. GeoSpoof's override answered the same protocol in 0-17 ms (median 3). Engine patch
E17 makes each request the override answers wait one of the 39 times, picked at random
(`GeolocationTiming.sys.mjs`), with the page's `timeout` running and `maximumAge` honoured.
Amended 2026-12-31 after the round's review: requests made while one waits are answered with it, as
`Geolocation::Update` answers every pending request from one position (read), and a new wait is
drawn uniformly between two neighbouring measured times, so answers no longer form spikes at the 39
values (`geo-answer-together`; `docs/decisions.md`, "Location requests waiting together are answered
together").
`geo-answer-latency` measures it: known-gap on 0.1 (median 18 ms in the leak harness), spoofed with
E17 (medians 80 and 84 ms; the harness itself adds 3-69 ms). Still unmeasured: a Mac whose Location
Services had no recent fix (these runs followed a fresh one), other Macs, and a request while a
watch runs.

### 7. Branding wordmark size (all modes)

Measured: TorZillaPrint reads the size of the about-dialog wordmark. It is 300 × 42 in GeoSpoof
Browser and 300 × 67 in Mozilla's ESR, in both modes. The logo is 24 × 24 in both. This marks a
non-Mozilla build (TorZillaPrint uses the same reading to recognise Tor Browser), not the location.

Fix: generate the wordmark, and any branding image a page can load, at the same size as Firefox's
official branding, with our own artwork. Tiny, in `branding/generate.sh`.
**Fixed 2026-12-28** (`docs/decisions.md`, "Branding images keep official Firefox's sizes"): every
image official's `jar.mn` lists under `chrome://branding/content/` is generated at official's size,
read from the tree at generation time. Measured by `stock-parity`, which loads all 15 with
`new Image()`: before, 3 of 152 fields differed (both wordmarks 300×42 against 300×67, `about.png`
300×300 against 300×236); after, all 152 equal. Not covered: the artwork itself differs. Whether a
page can read a branding image's pixels (a canvas it draws one into may be tainted) is unmeasured.

### 8. Recursion depth of our build (all modes)

Measured: CreepJS's stack size was 29,460–29,461 in 13 of 14 runs of GeoSpoof Browser and our plain
build (the other read 10,713), against 29,444–29,447 in 4 runs of Mozilla's builds. TorZillaPrint's recursion was 39,287 against
39,238–39,241. A plain recursion count gave 11,796–13,280 in ours against 17,073–17,732 in Mozilla's.
Our plain build shows the same, so the patches don't cause it. A site that keeps a table of depths
per Firefox version can tell this isn't Mozilla's build.

Inferred cause: Mozilla builds releases with PGO and LTO, and the development mozconfig has
neither. **The release build has both since 2026-12-29** (`macos-release.mozconfig`: `MOZ_PGO=1`, thin
LTO, `-mcpu=apple-m1`; C and C++ only, because rustc's LLVM doesn't match Mozilla's clang here,
`docs/decisions.md`). Measured on release build A, native-surfaces' depths (GeoSpoof on / off /
stock ESR, 2026-12-29 13:06Z): plain recursion 21,874 / 22,174 / 20,791, `getTimezoneOffset`
28,188 / 28,044 / 27,592, `resolvedOptions` 27,180 / 27,176 / 27,156. The development build in the
09:01Z run read 18,130 / 20,192 / 20,791, 27,787 / 27,831 / 27,992 and 27,197 / 27,197 / 27,157.
A second release build (A2, profile reused, 15:08Z) read 21,010 / 22,700 / 20,945,
27,532 / 27,931 / 27,916 and 27,176 / 27,176 / 27,157. The release builds' differences from stock
(up to 8% for plain recursion) are inside the 9% that
plain recursion moved between two launches of one build (`docs/decisions.md`, 2026-12-27), so one
run can't say whether the gap is closed. CreepJS's and TorZillaPrint's stack sizes, the numbers that
found the gap, were not measured again: the fingerprint-pages runner isn't in this repo.
**Round five (2026-12-30): measured over 10 launches, still open.** native-surfaces ran 10 times on
the 0.1 release app copied from its DMG (build 20261229133626), each run launching GeoSpoof on,
GeoSpoof off and stock ESR. Depth min / median / max: plain recursion on 19,248 / 21,293 / 23,256,
off 19,110 / 21,636.5 / 24,948, stock 12,497 / 21,139 / 25,560; `getTimezoneOffset` on
26,531 / 27,951 / 28,013, off 27,521 / 27,916 / 28,023, stock 26,549 / 27,765 / 28,154;
`resolvedOptions` on 27,118 / 27,175 / 27,176, off 27,173 / 27,175 / 27,178, stock
27,150 / 27,158 / 27,159. The first two overlap stock. `resolvedOptions` doesn't: with GeoSpoof off
the build was 14 to 28 frames deeper than stock in all 10 runs, so one read (at least 27,173 against
at most 27,159 on this Mac) tells the 0.1 build from stock ESR. GeoSpoof off reads the same as on,
so it is the build's compiled frame sizes, not GeoSpoof's code (inferred from that). No patch changes
frame sizes; the option left, cross-language LTO, needs a rustc on Mozilla's LLVM
(`docs/decisions.md`, "The release build: PGO, thin LTO, Mozilla's CPU flags"), so rank 8 stays open
(`docs/decisions.md`, "Recursion depth stays a known difference").
**Narrowed 2026-12-31** (`docs/decisions.md`, "Recursion depth: the crash reporter's environment, not
the compiler"). The inference above was wrong for most of the gap. A content process's script stack limit is measured
from the top of its stack, where macOS copies its arguments and environment, and on 0.1 those took
6,184 bytes against stock ESR's 7,141 (`tests/leaks/lib/stack-top.py`): the crash reporter's
variables and child arguments, which a build without it doesn't have, and two variables macOS
gives Firefox's bundle id on a Mac with a camera housing. Padding 0.1's environment by the
difference made CreepJS's count 29,460 and TorZillaPrint's 39,319 against stock's 29,460 and
39,318, and 0.1's workers already matched (21,671 and 21,710 against 21,672 and 21,711). E18
sets the crash reporter's variables and a child variable as long as its arguments; B16 takes the
camera-housing mode Firefox ESR runs in. Measured by the new `recursion-depth` test on a release build with both, 2027-01-01 06:22:06Z: stack
top 7,141 bytes against stock's 7,138-7,139 in 3 launches each, CreepJS 29,459 against 29,458,
TorZillaPrint 39,317 against 39,316, resolvedOptions 27,365-27,366 against 27,365-27,367, workers
21,671/21,710 against 21,672/21,711. Through LaunchServices, 7,018-7,019 bytes against 7,014-7,015.
**Still open, 2027-01-01** (`docs/decisions.md`, "E18 and B16 ship as a partial fix"): over 12
alternating launches of each build, CreepJS and TorZillaPrint read 1 call more than stock and both
worker counts 1 fewer in every launch (p < 0.001), and through LaunchServices resolvedOptions read 2
more; the worker offset is the same as 0.1's, so the rest is most likely compiled frames (inferred).
`recursion-depth` reports known-gap and fails if a count leaves that residual.
**Moves with the build, 2027-01-02** (`docs/decisions.md`, "Recursion depth's residual moves with the
build"): the respun 0.1 beta (build 20270102021727, the same patches, a new PGO profile) reads CreepJS and
TorZillaPrint 3 calls fewer than stock over 12 alternating launches, with the same stack top as the
2027-01-01 build. Padding stock's environment by 165-215 bytes gave stock our three page counts at once and
left the workers alone, so the rest is a fixed number of bytes of the main thread's stack, most likely the
native frames the compiler lays out (inferred). The bound for those two counts is 5 calls.

### 9. Unlabelled text's font language follows the real language (language on)

Measured: in a page without `lang`, Japanese text in `sans-serif`, in `system-ui` and in the canvas's
default font was 210 px wide in G1 and 208 in R1, R1b and R3. TorZillaPrint's "glyphs" and
"actualboundingbox" hashes differed in language mode only. Firefox picks the font language of unlabelled
text from `intl.accept_languages` (R3 shows this: an English build with Japanese added gets 208). The
engine's language override doesn't reach that choice. A site has to measure text and know the
expected width, which TorZillaPrint does.

Fix: a small engine patch, so the document's language override decides the default font language
group for unlabelled content. 30–60 lines.
**Fixed 2026-12-28** (`docs/decisions.md`, "Unlabelled CJK text and xsl:sort follow the language
override"): E10 gives the override's first CJK language to the CJK fallback of text not labelled
with a CJK language. Measured by `language-parity` (`unlabelled-cjk-font`): sans-serif, system-ui
and canvas widths equal R1's. Not covered: Latin text's default font (Mozilla's Japanese build
uses the `ja` group's), OffscreenCanvas in workers, and a font group that picked its fallback
before the override changed.

### 10. XSLT `xsl:sort` collates in the real language (language on)

Measured: TorZillaPrint's "XSLT sort" hash differed between G1 and R1b, and matched between G2 and
R2. Inferred: `xsl:sort` without `lang` collates in the app locale. Rare to check. Fix: take the
default sort language from the document's language override. Small: 10–20 lines.
**Fixed 2026-12-28** (same decision): E11, measured by `language-parity` (`xslt-sort-language`),
the order equals R1's. Upstream's ignored `lang` attribute is left as stock.

### 11. Accuracy is a whole number of metres (all modes)

Measured: GeoSpoof Browser's accuracy was 39–95, always whole metres, chosen by the extension's
automatic accuracy. The real network provider's was 9026.353602623592. Whether CoreLocation on a Mac
gives fractions is **unchecked**. Fix: tiny, together with gap 2. **Fixed 2026-12-28** with gap 2:
the accuracy gets a fraction in (0, 1) on top of the extension's value. **Corrected 2026-12-30**
(`docs/decisions.md`, "Delivered accuracy is whole metres, as Core Location's is"): Core Location,
which Firefox uses on a Mac, gave a whole number in all 39 answers measured under rank 6, and
GeoSpoof a fraction in all 40, so the delivered accuracy is now the configured value rounded to
whole metres. Altitude, altitudeAccuracy, heading and speed were null in both.

### 12. WebTransport sends the real `Accept-Language` (language on)
Read, not measured (it needs an HTTP/3 WebTransport server): `WebTransportSessionProxy::AsyncConnect`
makes its channel from the page's or worker's principal with no load group or document, so
`HttpBaseChannel::Init` finds no `BrowsingContext` and adds the default list, and the CONNECT request
carries the standard headers. So a page or worker set to Japanese would likely send `en-US,en;q=0.9`
on `new WebTransport(url)`, and the site's server would see it with no script. Ranked low only
because a site has to run a WebTransport server to see it. Fix: small, about 30–40 lines, in E7 or a patch of its own (the
override passed with the session's creation, like `WebSocket`'s `AsyncOpen` argument, and set in
`AsyncConnect`), measurable in Mozilla's harness, which has an HTTP/3 server for the WebTransport
tests (inferred).

**Round five (2026-12-30): measured and fixed** (`docs/decisions.md`, "WebTransport sends the page's
or worker's Accept-Language (E15)"). Measured without a WebTransport server: an observer in the parent
reads the request's header at `http-on-modify-request`. Before E15, a page, a dedicated worker and a
shared worker set to `ja-JP|ja,en-US,en` all sent `en-US,en;q=0.9` (Mozilla's harness), and the leak
suite's `nav-accept-language` at Tokyo found 0 of 6 requests with the page's
`ja,en-US;q=0.9,en;q=0.8` (17:45:10Z). With E15 (an IPC argument as planned, 52 lines of code against
the 30–40 estimated): all three send the override's list, and 6 of 6 in the leak suite (18:02:27Z; leak-matrix entry
`webtransport-accept-language`).
### 13. A background tab gets a position at once (all modes)
Found 2026-12-30 while looking for the cause of `addon-disabled-live-tab` (below). Firefox gives a
hidden document no position from the device: `Geolocation::Update` returns early when the document
is hidden or not fully active and leaves its requests waiting (read), so `getCurrentPosition` with
`maximumAge: 0` in a background tab waits until the tab is shown, or times out. GeoSpoof's override
answers at once: `nsGeolocationRequest::Allow` treats the override's position as a cached one and
gives it to the request directly, which skips that check (read; E4 keeps that path). Measured with a
one-off script (not published), two launches each: in a background tab stock ESR timed out after
8.1 s both times, GeoSpoof Browser with GeoSpoof off after 8.5 and 8.9 s, and with GeoSpoof on it
answered with the spoofed position after 12 and 17 ms. Since E17 the override waits its delay there
too and then answers (35 and 25 ms in `runtime-switch` on build 20261231000351, 2026-12-31 05:08:13Z
and 05:21:00Z), so
the gap is unchanged: stock still gives no answer. `runtime-switch` measures it as
`geo-hidden-tab` (known-gap). A page sees it only if it has location access and asks from a
background tab. Fix, not designed: hold an override's answer for a hidden document as Firefox holds
the device's, with its timeout running, and answer once the tab is shown. Firefox answers then with
the device's next position, and how long that takes with Core Location isn't measured, so the delay
to use isn't known (as for rank 6). Core Location's answer to a request in a tab in front was
measured on 2026-12-30 (rank 6); its answer when a hidden tab is shown wasn't.
**Fixed 2026-12-31.** Measured through GeoSpoof Browser 0.1 with GeoSpoof off (Core Location, 12
launches, a background tab held 3, 8 or 15 s): a `getCurrentPosition` and a watch in the background
tab got nothing while hidden (12 of 12), and nothing in the 20-40 s after the tab was shown (11 of 11
where the page saw it shown); in 6 launches a new request 20 s after showing it was answered 61-79 ms
later, and its answer reached the held request
and the watch in the same millisecond. That matches the source: each request starts Core Location
again (`CoreLocationLocationProvider::Startup` stops and starts its updates), and the one update
reaches every pending request and watch while `Geolocation::Update` skips hidden documents. E17 now
delivers each answer time once through the override service's `Update`, so the same check applies:
a background tab's requests wait, with their timeouts running, for the next request's answer or a
change of place. Measured after: `geo-hidden-tab` (`runtime-switch`) times out as in stock ESR, and
`geo-hidden-tab-shown` gets nothing while hidden or in the 1.5 s after showing, then the next
request's answer reaches the held request and watch 0 ms from it. Still different: Core Location
called the watch 2 or 3 times per start (twice more 4-12 ms later in 4 launches, once more 494-499
ms later in 2), the override once (`geo-watch-repeat`, open).
### Passkeys: no macOS platform authenticator (all modes; a signing limit, not a location tell)
Measured (leak-matrix `webauthn-platform-authenticator`): `PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()`
is `false` in GeoSpoof Browser and `true` in stock ESR on the same Mac, while
`getClientCapabilities()` says `userVerifyingPlatformAuthenticator: true` and
`passkeyPlatformAuthenticator: true` in both, so our build contradicts itself. One call, which login
pages make before offering a passkey, so a site would notice it as easily as rank 1. The cause is the
signature, not a patch: Mozilla signs Firefox with Apple's restricted entitlement
`com.apple.developer.web-browser.public-key-credential` (and `com.apple.application-identifier`),
which needs a provisioning profile Apple grants to the developer team; our release is signed with
`production-without-restricted` (`docs/decisions.md`, "Signed without the restricted entitlements"),
and the development build isn't signed at all. Fix: the maintainer asks Apple for the entitlement for team
9445Q654K8; then the release signs with `-e production` and the profile. Until then, passkeys stored
in macOS (iCloud Keychain) can't be used; security keys and phones (hybrid) are unaffected (inferred
from `getClientCapabilities()`'s `hybridTransport: true` in both).
### Safe Browsing: on with GeoSpoof LLC's key (all modes; not a location tell)
Round two turned Safe Browsing off, because the build had no Google key and must not use
Mozilla's. Round three builds with GeoSpoof LLC's own key when the key file exists
(`docs/decisions.md`, "The Safe Browsing key goes in at configure time, only when the file exists"
and "Safe Browsing is on exactly when the build has a key"). Measured 2026-12-28 by `stock-parity`
on the keyed build: Firefox's own test entries on `itisatrap.org` and Google's malware, phishing
and unwanted-software test pages (`testsafebrowsing.appspot.com`) are blocked at the top level as
in stock ESR, once the lists have updated from Google (9-61 s after start in GeoSpoof Browser in
the round's runs, 32 s in the final one);
`safe-browsing-test-entries` and `safe-browsing-google-lists` are spoofed (equal to stock).
What still differs from stock, read or inferred, not measured by a page:
- **Download checks are off.** The key can't fetch `goog-badbinurl-proto` (v5 `mwb-4b` answered
  404, measured), and download reputation (`sb-ssl.google.com/safebrowsing/clientreport/download`)
  isn't in Google's public API (read). Stock ESR blocks a download on those lists; GeoSpoof
  Browser doesn't. A page that serves a listed binary could tell from whether the download
  completed, which it learns only through its own server (inferred).
- **Google's private phishing list isn't used**: the phishing table is the public
  `googpub-phish-proto`, where Mozilla's official builds use the private `goog-phish-proto`
  (`all.js`, `#ifdef MOZILLA_OFFICIAL`, "allowed to use Google's private phishing list", bug
  1288840; read). A URL only on the private list loads where stock blocks it (inferred; no such
  test URL is known).
- **The client id is `GeoSpoofBrowser`**, which Google sees in each update request, not pages.
- **A build without the key** has Safe Browsing off, as round two did, and differs from stock
  (measured 2026-12-29 02:06Z on a build with `GSB_SAFEBROWSING_KEYFILE=`: it started and passed
  `run.sh --smoke`, `browser_geospoof_defaults.js` passed 55/0 with the four checks false, and
  `stock-parity` reported both `safe-browsing-test-entries` and `safe-browsing-google-lists`
  known-gap, the latter "built without a Safe Browsing key", so the suite fails on them).
### Searches carry no partner code (all modes; a legal requirement, not a location tell)
Round two removed Mozilla's search partner codes (`docs/decisions.md`, "No search partner codes
(B7)"), because Mozilla's search agreements don't cover this build. The search provider's result
page can see the difference in its own URL (`location.search`), and the provider's server sees it
in the request: stock ESR searches Google from the address bar as
`…/search?client=firefox-b-1-e&channel=entpr&q=…`, GeoSpoof Browser as `…/search?channel=entpr&q=…`
(both measured in the mochitest harness, en-US region defaults; `docs/mozilla-services.md`, "Search
partner codes"). The same holds for the other engines whose config has a `{partnerCode}`
parameter (Bing, DuckDuckGo, eBay, Perplexity and others). So a search provider can tell a search
didn't come from stock Firefox ESR. Other sites can't: the URL is the provider's, and the request
goes only to it. It marks a build without Mozilla's search deal, not the location. Pinned by
`browser_geospoof_defaults.js` and `test_geospoof_no_partner_codes.js`; no leak-matrix entry.
### Found while fixing gap 4: geolocation after GeoSpoof is turned off
Measured 2026-12-28, three `runtime-switch` runs: once the built-in add-on is disabled, an open tab's
zone, language list and `Accept-Language` go back to the real values within 3 ms, but
`getCurrentPosition` in that tab times out, and again 3 s later. Stock Firefox would answer. A user
can't disable the add-on from about:addons (it isn't listed), so this needs privileged code, but the
engine's add-on-off handling exists for exactly that case. A one-tab reduction got the real position
4 of 4 times, so the cause is unknown. It may be the fault behind E4's intermittent patch-test timeout
(inferred). Size: unknown until a reduced case reproduces it. `addon-disabled-live-tab` now covers
only the position and is `known-gap` in the matrix meanwhile; the zone, language list and
`Accept-Language` going real are hard cases in `runtime-switch`, so a tab that kept any of them would
fail the suite.

**Cause found 2026-12-30: the test, not the engine.** The tab `runtime-switch` read had been in the
background since the test opened its a.test tab (`document.hidden` true, measured), and Firefox gives
a hidden document no position from the device (rank 13 above): stock ESR times out there too
(measured). Selected, the same tab got the real position at once. The test now brings the tab to the
front before the disable, and `addon-disabled-live-tab` is spoofed (runtime-switch 2026-12-30 22:46:49Z (78/78 cases; also 22:37:46Z)). The
reduction of 2026-12-27 passed because its only tab was in front. `browser_geospoof_addon_disabled_geo.js`
repeats the leak test's order of events in Mozilla's harness: a tab in front gets the real position
after the disable, and a tab in the background waits as in Firefox and gets it once selected
(10 of 10 runs on the unchanged build). No engine change.

## Checked and the same (measured)

G1 against R1b, G2 against R2, unless it says otherwise:

- Time zone everywhere the probe looked: `Intl`, `Date.toString` (with "日本標準時" in G1 and R1),
  `toLocale*String`, `getTimezoneOffset`, `Date.parse`, `Temporal.Now.timeZoneId()`,
  `document.lastModified`, and a worker's zone and `Date` strings.
- Every `Intl` constructor's default locale, number and currency formatting, collation order,
  `Intl.DisplayNames`, `hourCycle`. In G1 these equal R1's; in G2, R2's.
- `document.characterSet` of an unlabelled page (`windows-1252` in all builds, Japanese included),
  `:lang()`, `<q>` quotes, default font sizes, Latin text widths, the monospace size.
- The number of voices (184) and when they load: 469–585 ms for the first page in every build, 0–2 ms
  after that.
- `window`, `navigator`, `document` and CSS property lists, MIME types, plugins, `canPlayType` for
  eight codecs, `buildID`, `vendor`, `productSub` and the user agent (Mozilla's ESR, P and G1).
- Canvas: hashes differed between the two launches of Mozilla's ESR too (Firefox's fingerprinting protection
  adds noise per session), so canvas can't separate the builds. WebGL `readPixels` was the same in all.
- The geolocation prompt, `permissions.query`, the coordinates' fields, and the later calls' timing
  (gap 6 covers the first call).
- geospoof.com/test: the same 8 failures in G1 and R1b, and the same 6 in G2 and R2.
- CreepJS showed Speech "blocked" in GeoSpoof Browser when the harness had the add-on's popup open in
  a tab (8 runs). After a relaunch with no popup tab open, it loaded all 184 voices in 2 of 2 runs, so
  that was the harness, not the browser.

## Not checked

- **CoreLocation** on a Mac without a recent fix, on other Macs, and for a request while a watch
  runs. Its answer time and format on one Mac with a recent fix were measured on 2026-12-30 (gaps 6
  and 11).
- **Any place or language other than Tokyo and Japanese**, in this audit. Since 2026-12-28 the leak
  suite also measures Paris against Mozilla's French ESR (the strings, the widgets, the language
  list) and seven regional places against the build in their language (the language list only,
  rank 3). Right-to-left languages, other number formats, other default voices and the strings in
  the other 100 packaged localizations are unmeasured.
- **Strings no probe reads**: `dom.properties` messages that reach only the console, the file
  picker's own window, and Fluent files other than `dom/xslt.ftl` and `dom/XMLPrettyPrint.ftl`
  (rank 1).
- **Safe Browsing's download and private-phishing differences** (above): read, no page measures them.
- **Service and shared workers in language mode**: only a dedicated worker was probed here. The leak
  suite covers their zone and language at Paris, and since 2026-12-28 their requests' and scripts'
  `Accept-Language`.
- **Public pages without WebDriver**: every run had `navigator.webdriver` true, in both browsers.
- **Input**: Japanese input methods (`compositionstart` and similar) and keyboard layouts. These come
  from the OS while someone types, so they are probably out of reach, but no one has checked.
- **GeoSpoof Browser's own timing**: whether the engine's navigation hooks make navigations
  measurably slower. Also prerender, navigations inside iframes, Temporal after a runtime change,
  and the PDF viewer's language (blueprint 13).
- Windows and Linux.

## What the references can't reproduce

- **A Mac whose language is Japanese.** R1b changes the language for one process only. It moved the
  default voice and the voice names (not their order, round five), and nothing else the probe reads.
  Read: Firefox doesn't show pages the OS's regional formats (`intl.regional_prefs.use_os_locales`
  is false by default). But a Mac set up in Japanese may differ in ways one process can't show, such
  as voices or fonts downloaded for Japanese.
- **A Mac whose region is another country, for a page.** `-AppleLocale` reaches the reference's
  parent process only: its content processes read the real Mac's region, so a reference page's `Intl`
  locale is what a Mac set to the United States gives (`en-US` in the English builds, the build's own
  locale in the others). Measured 2026-12-28 in the en-GB and es-MX builds
  (`regional-language-parity`, gap rank 3).
- **A real computer in Japan**: its IP address, network latency, and a CoreLocation fix there. The
  network is out of scope. The rest is unchecked (above).
- **Which Firefox people in Japan use.** R1 is Mozilla's Japanese build, the likely one. R3 (English
  build, Japanese added) is another real setup. G1 matches neither (see "The short answer").

## For the website's test page

geospoof.com/test's check "Date.prototype.toString contains the resolved long timezone name" expects
"Japan Standard Time". Mozilla's own Japanese Firefox (R1b) writes "日本標準時", so the check fails on
a real, unspoofed browser. Its "cached call < 5ms" check failed on Mozilla's ESR too (10 ms). Both are
false positives to fix on the website.
