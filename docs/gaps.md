# What websites can still notice

This page lists every known way a website can tell GeoSpoof Browser from Mozilla's Firefox in the
place you picked, and what we haven't tested yet. It covers **GeoSpoof Browser 0.1 beta** (Firefox
ESR 153.9.0) and was checked on 2026-12-30.

## Are there still tells?

**Yes, a few.** No spoofing tool can promise that a website won't notice, this one included. In our
tests the time zone and the location follow the place you picked in pages, frames and workers, and
so does the language if you turn on Reported Language, network requests included. No GeoSpoof script
shows up in pages. What a website can still notice today:

- **Your IP address.** This is the biggest one: every website sees it.
- **Passkeys.** A login page can see that passkeys saved on your Mac aren't available.
- **Location timing.** The first location answer arrives faster than in Firefox.
- **Switching cities on an open page.** A page that stays open sees its time zone change.
- **Small build differences** that only fingerprinting scripts look for.
- **With Reported Language on**, a few language details, listed below.

Each one is explained under [The list](#the-list). Some of them only a search engine or a site with
an unusual server can see.

## At a glance

| What a website can notice | Who can see it | When | How we know |
| --- | --- | --- | --- |
| [Your IP address](#your-ip-address) | Every website | Always | Measured |
| [Passkeys aren't available](#passkeys-saved-on-your-mac-dont-work) | Any login page | Always | Measured |
| [The first location answer is fast](#the-first-location-answer-is-fast) | Sites that time it | Always | Measured |
| [The time zone changes on an open page](#switching-cities-while-a-page-is-open) | Pages you leave open | When you switch | Measured |
| [How deep JavaScript can recurse](#how-deep-javascript-can-recurse) | Fingerprinting scripts | Always | Measured, unclear |
| [The default speech voice](#the-default-speech-voice-stays-your-macs) | Sites that read voices | Reported Language on | Measured |
| [Languages Firefox isn't translated into](#languages-firefox-isnt-translated-into) | Every website | Reported Language on, 37 places | Read |
| [Two rare request types](#two-rare-request-types-send-your-real-language) | Sites with special servers | Reported Language on | Read |
| [No search partner code](#searches-carry-no-partner-code) | Only the search engine | Always | Measured |
| [Downloads aren't checked by Google](#downloads-arent-checked-against-googles-list) | Only the site serving the file | Always | Read |
| [Shared workers with path filters](#a-shared-worker-keeps-the-first-tabs-setting) | That site | Rare setups | Read |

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

### The first location answer is fast

- **What differs:** when a site that has location access asks for your location, the first answer
  arrives in 9–14 ms.
  Mozilla's Firefox, asking its network location service, took 229–298 ms. Later answers are as fast
  in both.
- **When it matters:** only on a site that times its first location request. No public test we know
  of does this today.
- **What you can do:** nothing yet.
- **How we know:** measured on a development build, three launches each (2026-12-27). How long a Mac's
  own location service (Core Location) takes is not measured yet, so the right delay isn't known.

### Switching cities while a page is open

- **What differs:** when you pick a new place, open pages switch to it at once. A page that reads its
  time zone twice sees it change. On a real computer that happens only when the computer's own time
  zone changes, for example after a flight.
- **When it matters:** on sites you keep open while you switch, and only if they record the time zone
  more than once.
- **What you can do:** pick the place before you open a site, or close that site's tabs before you
  switch.
- **How we know:** measured. It is how live switching works (the leak suite's `runtime-switch`
  test).

### How deep JavaScript can recurse

- **What differs:** the number of nested function calls a page can make before an error is slightly
  different from Mozilla's build of the same Firefox. Fingerprinting scripts such as
  [CreepJS](https://abrahamjuliot.github.io/creepjs/) and
  [TorZillaPrint](https://arkenfox.github.io/TZP/) read it to tell builds apart. It says nothing about
  your location.
- **When it matters:** only to a site that keeps a table of these numbers for each Firefox build.
- **What you can do:** nothing.
- **How we know:** measured, but unclear. Early builds were clearly off (about 12,500 nested calls
  against Mozilla's 17,400). The 0.1 release is built with Mozilla's optimisations and read 21,924
  against Mozilla's 20,945 (2026-12-30). That 5% is inside the 9% that two launches of one build can
  differ by, so one run can't say whether the gap is closed. CreepJS and TorZillaPrint haven't been
  run on 0.1 yet.

### The default speech voice stays your Mac's

- **What differs:** with **Reported Language** on, pages see your Mac's default speech voice and voice
  order. Mozilla's Japanese Firefox on a Mac set to Japanese picks a Japanese voice; GeoSpoof Browser
  set to Tokyo picks your Mac's (for example the US English one).
- **When it matters:** only with Reported Language on, on sites that compare the voice with the
  language. It is a weak signal: a real Japanese Firefox on an English Mac shows the same mismatch.
- **What you can do:** set Reported Language to **Off (use real)** if this matters to you.
- **How we know:** measured, Tokyo against Mozilla's Japanese Firefox (2026-12-27).

### Languages Firefox isn't translated into

- **What differs:** with Reported Language set to **Match my location**, most places get the language
  list Mozilla's Firefox sends in that language. 37 of the 247 countries the extension knows speak a
  language Firefox isn't translated into, such as Swahili (Kenya, Tanzania, Uganda), Amharic
  (Ethiopia), Filipino, Mongolian and Maltese. There the browser sends the place's own language tag
  (for example `sw-KE, sw`), which no Firefox sends.
- **When it matters:** on every website, because the language list goes with each request. Only for
  those 37 places.
- **What you can do:** set Reported Language to **Off (use real)**, or choose a language Firefox is
  available in, such as English.
- **How we know:** read in the code and counted (2026-12-28). What people there really use is
  inferred (most likely an English Firefox); we haven't decided on a fix.

### Two rare request types send your real language

- **What differs:** with Reported Language on, two kinds of request most likely send your real
  language instead of the reported one:
  - a page's or worker's [WebTransport](https://developer.mozilla.org/docs/Web/API/WebTransport)
    connection;
  - a redirect while a service worker's imported script is re-checked for updates.
- **When it matters:** only to a site that runs a WebTransport server, or redirects a service-worker
  script, and reads the header. Pages can't see it; the site's server can.
- **What you can do:** nothing yet.
- **How we know:** read in Firefox's source code; not measured yet.

### Searches carry no partner code

- **What differs:** Mozilla's Firefox adds a partner code to searches from the address bar (for
  Google, `client=firefox-b-1-e`). GeoSpoof Browser can't use Mozilla's search deals, so it sends
  none.
- **When it matters:** only the search engine can see it, in its own result page's address. Other
  sites can't.
- **What you can do:** nothing. Mozilla's search agreements don't cover GeoSpoof Browser.
- **How we know:** measured ([Mozilla services](mozilla-services.md#search-partner-codes)).

### Downloads aren't checked against Google's list

- **What differs:** Firefox checks downloaded files against Google Safe Browsing. GeoSpoof Browser
  warns about phishing and malware sites as Firefox does, but doesn't check downloads: Google doesn't
  offer that list to our key.
- **When it matters:** mainly for your safety. A site serving a file on Google's list could tell from
  its own server that the download finished, where Firefox would have blocked it.
- **What you can do:** download files only from sites you trust.
- **How we know:** read; Google's service refused the list to our key (measured 2026-12-28). Safe
  Browsing itself blocks Google's malware, phishing and unwanted-software test pages as Firefox does
  (measured on 0.1, 2026-12-30).

### A shared worker keeps the first tab's setting

- **What differs:** if you use **Filters** to spoof some paths of a site and not others (say
  `example.com/shop` but not `example.com/blog`), a shared worker that tabs of that site share keeps
  the setting of the tab that started it.
- **When it matters:** only with a filter that names a path, on a site that uses shared workers.
- **What you can do:** filter whole sites rather than paths.
- **How we know:** read in the design; not fixed.

### Developer tools only

If a developer turns off GeoSpoof's built-in add-on with privileged code, an open tab's location
request times out instead of returning your real location. The add-on isn't listed in about:addons,
so you can't turn it off there. Measured (leak-matrix entry `addon-disabled-live-tab`); the cause
isn't known yet.

## Not tested yet

A difference could hide in any of these. We list them so you know where our tests stop.

- **Your Mac's own location service (Core Location):** how fast it answers, its accuracy and its
  altitude. Testing it means asking macOS for location access.
- **Fingerprinting sites on the current build:** CreepJS, TorZillaPrint and
  [geospoof.com/test](https://geospoof.com/test) were last run on 2026-12-27, before most fixes, and
  always under test automation.
- **Most languages and places:** language tests cover Tokyo, Paris and seven regional places (Sydney,
  Bogotá, Malabo, Luanda, Hong Kong, Mariehamn, Longyearbyen). Right-to-left languages and the other
  translations aren't tested. In the regional places, the date and number format follows the place
  (`en-AU` in Sydney), as we expect on a Mac set up there; that is inferred, not measured.
- **A Mac set up in another language**, with that language's voices and fonts installed.
- **Typing:** input methods and keyboard layouts come from macOS.
- **Japanese, Chinese or Korean text drawn in a worker**, which may still use your real language's
  fallback font.
- **Speed:** whether per-site switching makes page loads measurably slower.
- **Less common pages:** prerendered pages, navigations inside frames, `Temporal` after a switch, the
  built-in PDF viewer's language.
- **Text the browser writes into pages that no test reads yet.** The tests read form messages and
  widths, image titles, XML and XSLT errors and deprecation reports.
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
