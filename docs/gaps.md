# What websites can still notice

This page lists every known way a website can tell GeoSpoof Browser from Mozilla's Firefox in the
place you picked, and what we haven't tested yet. It covers the current source of GeoSpoof Browser
(Firefox ESR 153.9.0) and was checked on 2027-01-01. Fixes made since **0.1 beta** reach you with the
next release; the [gap audit's round five](gap-audit.md#round-five) lists them.

## Are there still tells?

**Yes, a few.** No spoofing tool can promise that a website won't notice, this one included. In our
tests the time zone and the location follow the place you picked in pages, frames and workers, and
so does the language if you turn on Reported Language, network requests included. No GeoSpoof script
shows up in pages. What a website can still notice today:

- **Your IP address.** This is the biggest one: every website sees it.
- **Passkeys.** A login page can see that passkeys saved on your Mac aren't available.
- **How far your location moves between updates.** On a Mac it sometimes jumps by metres; in
  GeoSpoof Browser it stays within about a metre of the place you picked.
- **Switching cities on an open page.** A page that stays open sees its time zone change.
- **Small build differences** that only fingerprinting scripts look for.
- **With Reported Language on**, the names of your Mac's speech voices.

Each one is explained under [The list](#the-list). The list also has four that few can see: a
missing search partner code (only the search engine), downloads not checked against Google's list
(only the site serving the file), shared workers on sites you filter by path, and location answers
in another site's frame or another tab.

## At a glance

| What a website can notice | Who can see it | When | How we know |
| --- | --- | --- | --- |
| [Your IP address](#your-ip-address) | Every website | Always | Measured |
| [Passkeys aren't available](#passkeys-saved-on-your-mac-dont-work) | Any login page | Always | Measured |
| [Location updates move less](#location-updates-move-less) | Sites with location access | When a page watches your location for a while | Measured |
| [The time zone changes on an open page](#switching-cities-while-a-page-is-open) | Pages you leave open | When you switch | Measured |
| [How deep JavaScript can recurse](#how-deep-javascript-can-recurse) | Fingerprinting scripts | Always | Measured |
| [Speech voice names are in English](#speech-voice-names-stay-in-english) | Sites that read voices | Reported Language on | Measured |
| [No search partner code](#searches-carry-no-partner-code) | Only the search engine | Always | Measured |
| [Downloads aren't checked by Google](#downloads-arent-checked-against-googles-list) | Only the site serving the file | Always | Read |
| [Shared workers with path filters](#a-shared-worker-keeps-the-first-tabs-setting) | That site | Rare setups | Read |
| [Location answers in another site's frame or another tab](#location-answers-in-another-sites-frame-or-another-tab) | Sites with location access in both places | When both ask at once | Read |

**Measured** means a test showed it. **Read** means we found it in the source code but no test has
shown it yet. **Inferred** means we worked it out from other results.

## The list

### Your IP address

- **What differs:** GeoSpoof Browser doesn't change your IP address. Websites see it and can estimate
  where you are from it. WebRTC can show it to a page too, as in any Firefox.
- **When it matters:** always, on every website. A site that compares your IP's country with your
  time zone sees two places.
- **What you can do:** use a VPN with an exit in the same place, and turn on **Sync with VPN** so
  your location follows it.
- **How we know:** measured. On [geospoof.com/test](https://geospoof.com/test), the IP checks
  failed the same way in GeoSpoof Browser and in Mozilla's own Firefox (2026-12-27).
- **Why it stays:** your IP address comes from your network, which the browser doesn't control.

<a id="passkeys-no-macos-platform-authenticator-all-modes-a-signing-limit-not-a-location-tell"></a>

### Passkeys saved on your Mac don't work

- **What differs:** passkeys saved in iCloud Keychain or Passwords can't be used. A login page that
  asks whether the browser has a built-in passkey authenticator is told no, while another call says
  yes. Mozilla's Firefox says yes to both.
- **When it matters:** on sites that offer passkey sign-in. The check is one call, and many login
  pages make it.
- **What you can do:** use a password, a hardware security key, or a passkey on your phone.
- **Why:** macOS lets a browser use saved passkeys only if Apple grants it a restricted entitlement.
  Mozilla's Firefox has one; GeoSpoof Browser 0.1 doesn't yet. Follow
  [issue #2](https://github.com/GeoSpoof/geospoof-browser/issues/2).
- **How we know:** measured on the 0.1 release app, 2026-12-30 (leak-matrix entry
  `webauthn-platform-authenticator`, [leak report](leak-report.md)).

### Location updates move less
- **What differs:** each time Firefox on a Mac gets your location, the Mac's location service sends
  one or two more updates, each at a slightly different position. GeoSpoof Browser sends them too,
  at the same times, but it moves each one by less than 30 cm and keeps it within about a metre of
  the place you picked. On our Mac, about one move in five was 30 cm or more, up to tens of metres.
- **When it matters:** only on a site that has location access, watches your location
  (`watchPosition`) for a while and measures how far each update moves.
- **What you can do:** nothing.
- **Why it stays:** the longer moves depend on the Wi-Fi networks around the Mac, and copying them
  would take your location away from the place you picked.
- **How we know:** measured, 2026-12-31, against Firefox's own Mac location service with GeoSpoof
  off: 161 location requests and 98 moves, recorded as times and distances only (leak-matrix entry
  `geo-watch-repeat`).
### Switching cities while a page is open

- **What differs:** when you pick a new place, open pages switch to it at once. A page that reads its
  time zone twice sees it change. On a real computer that happens only when the computer's own time
  zone changes, for example after a flight.
- **When it matters:** on sites you keep open while you switch, and only if they record the time zone
  more than once.
- **What you can do:** pick the place before you open a site, or close that site's tabs before you
  switch.
- **Why it stays:** changing place without reloading is what the browser is for. Mozilla's Firefox
  changes an open page's time zone the same way when your Mac's time zone changes; only how often it
  happens differs.
- **How we know:** measured. It is how live switching works (the leak suite's `runtime-switch`
  test).

### How deep JavaScript can recurse

- **What differs:** the number of nested function calls a page can make before an error is a few
  calls different from Mozilla's build of the same Firefox, from one more to four fewer depending on
  the build. Fingerprinting scripts such as
  [CreepJS](https://abrahamjuliot.github.io/creepjs/) and
  [TorZillaPrint](https://arkenfox.github.io/TZP/) read it to tell builds apart. It says nothing about
  your location.
- **When it matters:** only to a site that keeps a table of these numbers for each Firefox build and
  compares them call for call. TorZillaPrint rounds the count it records to thousands, so a
  difference this small changes its record only near a round number (read in its source).
- **What you can do:** nothing.
- **What we changed:** on the 0.1 release the counts were 15 to 20 calls off. Most of that came from
  the settings Mozilla's crash reporter gives Firefox when it starts, which take room at the top of
  the page's stack; GeoSpoof Browser now sets the same ones, without running a crash reporter. What is
  left is about 200 bytes of the page's stack, more or less in each build, most likely from how the code
  is compiled (the bytes measured, the cause worked out).
- **How we know:** measured on our Mac, 12 launches of each browser in a row (2027-01-01). CreepJS's
  and TorZillaPrint's counts read one call more than Mozilla's build in every launch, and one fewer in
  a worker; the count inside `Intl.DateTimeFormat().resolvedOptions()` overlaps Mozilla's, and read
  two calls more when the browser was opened from the Finder. A later build of the same code read
  CreepJS's and TorZillaPrint's counts three calls fewer than Mozilla's (2027-01-02). On 0.1 they were
  15, 20 and 12 to 21 calls more.

<a id="the-default-speech-voice-stays-your-macs"></a>
### Speech voice names stay in English

- **What differs:** with **Reported Language** on, pages see your Mac's speech voices with their
  English names. Mozilla's Japanese Firefox on a Mac set to Japanese shows most of them in Japanese
  (120 of 184 on our Mac, "Bells" as "ベル"), and the French one on a Mac set to French renames 121.
  The default voice does follow the place you picked: Kyoko for Tokyo and Thomas for Paris, as in
  Mozilla's Firefox there. That pair, the place's default voice with English names, matches no
  setup of Mozilla's Firefox on any Mac: its Japanese Firefox on an English Mac shows English names
  with Samantha as the default, and on a Mac set to Japanese, Kyoko with Japanese names.
- **When it matters:** only with Reported Language on, on sites that read voice names and know how
  macOS translates them.
- **What you can do:** set Reported Language to **Off (use real)** if this matters to you.
- **Why it stays:** macOS gives a browser its voices' names only in the browser's own language, so an
  English build can't show the Japanese or French names.
- **How we know:** measured, at Tokyo and Paris against Mozilla's Japanese and French Firefox on a
  Mac set to that language (2026-12-30).

### Searches carry no partner code

- **What differs:** Mozilla's Firefox adds a partner code to searches from the address bar (for
  Google, `client=firefox-b-1-e`). GeoSpoof Browser can't use Mozilla's search deals, so it sends
  none.
- **When it matters:** only the search engine can see it, in its own result page's address. Other
  sites can't.
- **What you can do:** nothing.
- **Why it stays:** the codes credit Mozilla's search agreements, which don't cover GeoSpoof Browser
  ([decision](decisions.md#2026-12-28-no-search-partner-codes-b7)).
- **How we know:** measured ([Mozilla services](mozilla-services.md#search-partner-codes)).

### Downloads aren't checked against Google's list

- **What differs:** Firefox checks downloaded files against Google Safe Browsing. GeoSpoof Browser
  warns about phishing and malware sites as Firefox does, but doesn't check downloads: Google doesn't
  offer that list to our key.
- **When it matters:** mainly for your safety. A site serving a file on Google's list could tell from
  its own server that the download finished, where Firefox would have blocked it.
- **What you can do:** download files only from sites you trust.
- **Why it stays:** Google decides who gets the download list, and its service refuses it to our key.
- **How we know:** read; Google's service refused the list to our key (measured 2026-12-28). Safe
  Browsing itself blocks Google's malware, phishing and unwanted-software test pages as Firefox does
  (measured on 0.1, 2026-12-30).

### A shared worker keeps the first tab's setting

- **What differs:** if you use **Filters** to spoof some paths of a site and not others (say
  `example.com/shop` but not `example.com/blog`), a shared worker that tabs of that site share keeps
  the setting of the tab that started it.
- **When it matters:** only with a filter that names a path, on a site that uses shared workers.
- **What you can do:** filter whole sites rather than paths.
- **Why it stays:** a site whose paths have two settings can compare them between its own tabs anyway,
  through storage it shares, so giving each setting its own worker wouldn't hide it.
- **How we know:** read in the design.

### Location answers in another site's frame or another tab

- **What differs:** when a page and an embedded frame from another site both ask for your location,
  GeoSpoof Browser answers each at its own time. A request in one tab doesn't reach a location watch
  in another tab either. In Firefox, one position update from your Mac reaches all of them at once.
- **When it matters:** only when both places have location access and compare when they were
  answered: a page and another site's frame inside it, or one site open in two tabs.
- **What you can do:** nothing yet.
- **Why it stays:** each tab's location is set on its own, and another site's frame runs in a
  separate process, so each draws its own answer time. Sharing one would need changes to how
  Firefox delivers a set location across processes.
- **How we know:** read in Firefox's source code and ours; no test has shown it yet.

## Not tested yet

A difference could hide in any of these. We list them so you know where our tests stop.

- **Your Mac's own location service (Core Location) after a long idle spell.** We measured how fast
  it answers and the format of its answer on one Mac that had just had a location fix (2026-12-30),
  and GeoSpoof Browser now answers within the same range of times and in the same format. A Mac
  that hasn't had a fix for a while may answer more slowly, and other Macs may differ. How often a
  location watch is called was measured on the same Mac (161 requests), and GeoSpoof Browser now
  calls it the same way. Several requests made at once weren't measured: Firefox answers them
  together from one position update (read in its source), and GeoSpoof Browser now does too.
- **Fingerprinting sites on the current build:** CreepJS, TorZillaPrint and
  [geospoof.com/test](https://geospoof.com/test) were last run on 2026-12-27, before most fixes, and
  always under test automation.
- **Most languages and places:** language tests cover Tokyo, Paris, seven regional places (Sydney,
  Bogotá, Malabo, Luanda, Hong Kong, Mariehamn, Longyearbyen) and two places in languages Firefox
  isn't translated into (Nairobi, Manila). Right-to-left languages and the other
  translations aren't tested. In the regional places, the date and number format follows the place
  (`en-AU` in Sydney), as we expect on a Mac set up there; that is inferred, not measured.
- **A Mac set up in another language**, with that language's voices and fonts installed.
- **Other speech voices:** a Mac with enhanced or premium voices installed, a system voice chosen in
  System Settings, and which voice reads text when a page names neither a voice nor a language (the
  browser's own language picks it, read in the source).
- **Typing:** input methods and keyboard layouts come from macOS.
- **Japanese, Chinese or Korean text drawn in a worker**, which may still use your real language's
  fallback font.
- **Speed:** whether per-site switching makes page loads measurably slower.
- **Less common pages:** prerendered pages, navigations inside frames, `Temporal` after a switch, the
  built-in PDF viewer's language.
- **Text the browser writes into pages that no test reads yet.** The tests read form messages and
  widths, image titles, XML and XSLT errors and deprecation reports.
- **How deep JavaScript can recurse, on other Macs.** On our Mac it is a few calls off Mozilla's
  Firefox, from one more to four fewer depending on the build ([above](#how-deep-javascript-can-recurse)). It depends on how long the browser's program path, your user name and your settings folder are, as
  in Firefox, so a copy of GeoSpoof Browser renamed or moved reads a little differently, as Firefox
  would. In the Applications folder, "GeoSpoof Browser" is nine letters longer than "Firefox", which
  we work out takes about one call off the count; a user name eight letters longer moves Firefox's
  own count by about as much. A Mac without the camera notch isn't tested.
- **The window size in native full screen.** The other window states we tried match Firefox.
- **Branding images:** they have Firefox's sizes, but different artwork; whether a page can read
  their pixels isn't tested.
- **Netflix, Spotify and other protected (DRM) playback.** Tell us what plays in
  [issue #3](https://github.com/GeoSpoof/geospoof-browser/issues/3).
- **Windows and Linux:** there are no versions yet. Follow
  [issue #4](https://github.com/GeoSpoof/geospoof-browser/issues/4).

## How we check

An automated [leak suite](../tests/leaks/README.md) loads test pages in GeoSpoof Browser and in
Mozilla's own Firefox ESR builds (English, Japanese, French and seven regional ones) and compares
what the pages see. Every surface it reads, and what we expect for each, is in the
[leak matrix](../tests/leak-matrix.json); the latest results are in the [leak report](leak-report.md).
Passing shows what we checked, not that nothing else differs.

Fixed gaps aren't listed here. How each one was found and fixed is in the
[gap audit](gap-audit.md).

If you use the GeoSpoof extension in another browser instead, its limits are different: see
[Limits of extension-level spoofing](https://github.com/GeoSpoof/geospoof/blob/main/docs/BACKGROUND.md#limits-of-extension-level-spoofing).

Found something that gives you away? [Open an issue](https://github.com/GeoSpoof/geospoof-browser/issues).

## For developers

Code, tests and decisions that cite "docs/gaps.md rank N" or "gap rank N" mean the ranks in
[`docs/gap-audit.md`](gap-audit.md), where this page's earlier, ranked version now lives.
