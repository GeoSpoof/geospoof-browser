# Cross-site timing test (Order item 1)

Date: 2026-12-27. Question: when one tab moves from a site with one GeoSpoof identity to a site
with another, does the new site's first `<head>` script see the new site's time zone? Answered
with no compile, on stock Firefox ESR 153.9.0 and Developer Edition 163.0.

## Result

**Yes, if the zone is set at the right moment.** With the timing this note calls
`start + defer + history`, the first script read the right zone in **840 of 840** cross-site
navigations: 760 driven by WebDriver BiDi across 12 navigation kinds on two builds, and 80 where
the pages navigated themselves with no WebDriver session. The design doesn't need to change its
approach: per-tab `BrowsingContext` overrides, set from the parent process, work for per-site
identities. It does need to change **where** it hooks:

- `http-on-examine-response`, the hook the design names, **misses navigations a service worker
  answers**. It never fired for them (0 of 40 per run), so those pages' first script read the
  previous site's zone: 20 of 20 per build in each SW variant.
- With `http-on-examine-response` or OnStartRequest, the **old page's `pagehide` reads the new
  site's zone** on every navigation (40 of 40). That tells the site you're leaving which zone the
  next site gets.
- **Back/forward:** Firefox copies the leaving page's override onto a page it restores from the
  back/forward cache, so the restored page reads the wrong zone (10 of 10 back navigations per
  build). Working around this from JavaScript costs a leak to the leaving page (20 of 20). A
  two-line C++ change would remove it (inferred, below).

## Method

A privileged experiment add-on (stock chrome APIs, nothing patched) sets the tab's top
`BrowsingContext.timezoneOverride` and `languageOverride` from the parent process. The identity is
chosen by the new page's host: main identity Los Angeles, `a.test` → Tokyo. The Mac's real zone is
New York, so all three read differently. One local server answers `http://a.test:8311` and
`http://b.test:8311`, both resolved to 127.0.0.1 by `network.dns.localDomains`. Hosts on `.test`
are separate sites, so Fission puts them in separate processes.

Every probe page's first inline `<head>` script reads `Intl.DateTimeFormat().resolvedOptions().timeZone`,
`getTimezoneOffset()`, `navigator.language`, and the same from a dedicated worker it starts right
away. Its `pagehide` and `unload` handlers (when present) and `pageshow` on a cache restore read
them too. Each read goes out twice, by `dump()` to stdout, which is synchronous, and by
`sendBeacon`. One tab alternates b.test → a.test → b.test… so every navigation crosses sites and
changes zone. This is the Firefox version of the extension's Known Limitation 15 test.

Navigation kinds (one tab; N per run):

| Case                       | What                                                                                                                                         | N                      |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| nav-0ms / nav-50ms         | `browsingContext.navigate` (browser-initiated), server delay 0 / 50 ms                                                                       | 40 each                |
| link-0ms                   | `location.href = …` from the page (page-initiated)                                                                                           | 40                     |
| redirect-b-to-a            | b.test → 302 → a.test                                                                                                                        | 20                     |
| coop                       | both pages `Cross-Origin-Opener-Policy: same-origin`                                                                                         | 20                     |
| nostore-unload-0ms / -50ms | `Cache-Control: no-store` plus an `unload` listener, so the pages can't enter the back/forward cache and Firefox keeps one `BrowsingContext` | 40 each                |
| iframe-cross-site          | each page embeds the other site; the frame's first script is read too                                                                        | 20                     |
| sw-pass / sw-synth         | a.test navigations answered by a service worker, `fetch(e.request)` / synthesized `Response`                                                 | 40 each (20 to a.test) |
| history                    | b → a → b, then back and forward; all 20 traversals were restored from the back/forward cache                                                | 20                     |
| newtab                     | new tab opened straight at a.test                                                                                                            | 20                     |
| chain-nobidi               | no WebDriver: pages navigate themselves 150 ms after load                                                                                    | 40                     |

Moments the parent sets the zone (`geospoof.timing.mode` / `.fix`):

- `none`: never. A control: the probe must read the real zone.
- `late`: `window-global-created`, after the content process has made the document. A control:
  the probe must catch a late set.
- `response`: `http-on-examine-response` (+ cached / merged), the hook the design proposed.
- `start`: OnStartRequest, through an `nsITraceableChannel` listener installed at
  `http-on-modify-request`. This also covers navigations answered by a service worker.
- `start + defer + history`: as `start`, but the old page's `BrowsingContext` is left alone.
  - When Firefox attaches a replacement `BrowsingContext` for the new page
    (`browsing-context-attached`: a back/forward-cache-eligible page, or COOP), the zone is set on
    the new one.
  - Otherwise it is set on the current one from a runnable dispatched right after OnStartRequest.
  - On session-history traversal (`nsISHistoryListener.OnHistoryGotoIndex`), the tab's current
    `BrowsingContext` gets the destination entry's zone before Firefox restores the entry.

## Rerun

The measurements below were made in the prototype that preceded this repository, which is not
published: a test server and driver, a test add-on with one mode per configuration, five
configurations × two builds with WebDriver BiDi (about 17 minutes for 40 rounds) and three without
WebDriver (about 2 minutes), with every row, the parent event log and every page read saved. Builds:
Mozilla's Firefox ESR 153.9.0esr (extracted from Mozilla's dmg, not installed) and Firefox Developer
Edition 163.0. Each run used a throwaway profile under `/tmp/gs-timing/` (deleted afterwards) and
killed only its own Firefox.

In this repository the same test is the leak suite's `timing` test, run against GeoSpoof Browser:

```sh
node tests/leaks/run.mjs timing
```

## Measured

One run per configuration and build, 2026-12-27, on the build Mac (Apple silicon, macOS), loopback server.

**First `<head>` script read the wrong zone** (wrong / navigations). ESR 153.9.0 and
Dev Edition 163.0 gave identical counts in the `response`, `start` and `start+defer,history`
columns. They differed only in `late`, shown as ESR / Dev.

| Case                        | none  | late (ESR / Dev) | response  | start     | start+defer,history |
| --------------------------- | ----- | ---------------- | --------- | --------- | ------------------- |
| nav-0ms                     | 40/40 | 3 / 0 of 40      | 0/40      | 0/40      | **0/40**            |
| nav-50ms                    | 40/40 | 2 / 3 of 40      | 0/40      | 0/40      | **0/40**            |
| link-0ms                    | 40/40 | 7 / 3 of 40      | 0/40      | 0/40      | **0/40**            |
| redirect-b-to-a             | 20/20 | 1 / 1 of 20      | 0/20      | 0/20      | **0/20**            |
| coop                        | 20/20 | 3 / 3 of 20      | 0/20      | 0/20      | **0/20**            |
| nostore-unload-0ms          | 40/40 | 6 / 12 of 40     | 0/40      | 0/40      | **0/40**            |
| nostore-unload-50ms         | 40/40 | 3 / 2 of 40      | 0/40      | 0/40      | **0/40**            |
| iframe-cross-site (top)     | 20/20 | 6 / 2 of 20      | 0/20      | 0/20      | **0/20**            |
| sw-pass                     | 40/40 | 10 / 0 of 40     | **20/40** | 0/40      | **0/40**            |
| sw-synth                    | 40/40 | 9 / 0 of 40      | **20/40** | 0/40      | **0/40**            |
| history (back/forward)      | 20/20 | 10 / 10 of 20    | **10/20** | **10/20** | **0/20**            |
| newtab                      | 20/20 | 2 / 0 of 20      | 0/20      | 0/20      | **0/20**            |
| chain-nobidi (no WebDriver) | 40/40 | not run          | 0/40      | not run   | **0/40**            |

- In `none`, every wrong read was the real New York zone (380 of 380 per build). In the other
  columns, every wrong read was the previous page's zone, with one exception: in `late` on ESR, the
  2 wrong new-tab reads were the real zone, because a new tab has no previous page. The `late`
  column shows the probe catches a set that arrives after the document exists.
- The cross-site iframe's first script was right whenever the top's was (0/20 wrong in every
  column except `none`).
- The dedicated worker started by the first script was wrong in exactly the rows where the page
  was.
- `navigator.language` in the first script was wrong 0 of 402 page loads in `start+defer,history`
  on each build, and 40 of 402 in `response` on ESR (the SW-answered a.test loads).
- In `response` mode, `http-on-examine-response` fired for 0 of the 40 SW-answered navigations
  per run; `http-on-modify-request` and OnStartRequest fired for all 40.

**The old page's handlers read the new site's zone** (count / reads received; same on both
builds unless marked):

| Case                                            | response            | start      | start+defer,history |
| ----------------------------------------------- | ------------------- | ---------- | ------------------- |
| pagehide, nav-0ms                               | 40/40               | 40/40      | 1/40                |
| pagehide, nav-50ms, link-0ms, iframe            | 40/40, 40/40, 20/20 | same       | 0                   |
| pagehide, redirect, coop                        | 20/20 each          | same       | 0                   |
| pagehide, sw-pass / sw-synth                    | 20/40 each          | 40/40 each | 0/40                |
| pagehide, chain-nobidi                          | 40/40               | not run    | ESR 0/40, Dev 1/40  |
| unload, nostore-unload-0ms                      | 40/40               | 40/40      | ESR 0/40, Dev 1/40  |
| unload, nostore-unload-50ms                     | 40/40               | 40/40      | 0/40                |
| pagehide of the page being left on back/forward | 10/20               | 10/20      | **20/20**           |

**Which path set the zone** in `start+defer,history`, identical on both builds:

- A replacement `BrowsingContext` was attached and the zone set on it in every bfcache-eligible
  case: nav-50ms, link, redirect, coop, iframe, sw-pass and sw-synth, all of their navigations.
  nav-0ms went this way 39 of 40 times.
- The dispatched runnable set it in every nostore-unload navigation (80 of 80), every newtab
  (20 of 20), and the one remaining nav-0ms navigation. That one is the single pagehide leak in
  nav-0ms.

**Other measurements:**

- Median navigation time didn't move between modes (for example nav-0ms 9–10 ms and nav-50ms
  59–65 ms in every column).
- All 20 history traversals per run were restored from the back/forward cache, as `pageshow`
  with `persisted` showed.
- In Firefox's source, `CanonicalBrowsingContext::ReplacedBy` copies `LanguageOverride` and
  `TimezoneOverride` from the current context onto the replacement, including one restored from
  the back/forward cache. It is at lines 322–328 of the ESR 153.9.0 file
  (`FIREFOX_153_9_0esr_RELEASE`, `docshell/base/CanonicalBrowsingContext.cpp`). The history rows
  match it: without the history fix, the restored a.test page read the zone of the b.test page
  being left.
- A first attempt to undo the old page's zone after the replacement attached (`revert`, smoke
  runs only, n=4) didn't help. The old page's `pagehide` still read the new zone 4 of 4 times, and
  the restored pages were still wrong, because restoring copies the override again.

## Inferred (not measured)

- **The dispatched-runnable path is a race we won, not an ordering guarantee.** It is used when
  Firefox keeps one `BrowsingContext` (no-store or `unload` pages, new tabs). It went 0 wrong in
  101 navigations per build, and the old page's `unload` read the new zone 0–1 times in 80. We
  haven't found a JavaScript hook between "Firefox decided not to replace the context" and "the
  new document exists". In the browser build, a C++ hook in `DocumentLoadListener` after the
  process-switch decision would make the order certain. So would having the policy service
  supply the zone when the window's realm is created (`nsGlobalWindowOuter.cpp`, which reads
  `Top()->GetTimezoneOverride()`). Both are small, and neither has been tried.
- **Back/forward needs a C++ change to be clean.** Not copying the language and time-zone
  overrides in `ReplacedBy` when `aNewContext->EverAttached()` (a restore) would let a restored
  page keep its own zone, with nothing leaked to the page being left. That's about two lines.
  Until then the choice is between a wrong zone on the restored page and the destination zone
  shown to the leaving page's `pagehide`. This test used the second.
- **The remaining leaks are small but GeoSpoof-specific.** With `start+defer+history`, an old
  page sees the next site's zone only on back/forward (`pagehide`) and in rare non-replacement
  navigations. A tracker that logs its own zone at `pagehide` would see it change. That doesn't
  happen in a normal browser.
- **Real networks give more time, not less.** The race is between the parent's set and document
  creation after OnStartRequest, which network latency doesn't shorten. Loopback with 0 ms delay
  is the tight case. Not measured on a real network.
- **WebDriver didn't change the outcome.** The no-WebDriver chain agrees with the BiDi-driven
  loop, so the Remote Agent's presence is unlikely to explain the results.
- **Location follows the same rule** if it is set per site. The geolocation override is set per
  content process from `DOMWindowCreated`, which runs before page scripts. A per-site location
  would have to be chosen there from the document's URL rather than from one shared value. Not
  tested here.
- **Not covered:** prerendering and speculative loads, `window.open` popups, navigations inside
  iframes (the frames followed the top in this test), shared and service workers (which serve
  several tabs, per the design's open question 2), Temporal, and Linux or Windows.

## What this means for the design

1. **Keep per-tab `BrowsingContext` overrides from the parent process.** The timing risk didn't
   materialise: the first script saw the new site's zone in every measured navigation kind on ESR 153.
2. **Hook OnStartRequest, not `http-on-examine-response`**, so navigations a service worker
   answers are covered. In the browser this belongs in C++ in `DocumentLoadListener`. The add-on's
   `nsITraceableChannel` listener is the stand-in.
3. **Don't change the old page's context.** Set the zone on the replacement context when Firefox
   creates one, and on the shared context only when it doesn't. Otherwise every site you leave
   learns the next site's zone at `pagehide`.
4. **Add two small C++ patches to the patch list:**
   - don't carry overrides onto a context restored from the back/forward cache (`ReplacedBy`);
   - set the zone at a guaranteed point when the context isn't replaced.
5. **Keep in the leak tests:** back/forward with `pagehide` reads, SW-answered navigations, and
   no-store/unload pages. Each one broke a simpler hook here.
