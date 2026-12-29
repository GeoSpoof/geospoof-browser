# Update test

`tests/update/run.sh --from <older release dir> --to <newer release dir>` takes two folders that
`scripts/release.sh` wrote and checks that the older build updates itself to the newer one through
Firefox's own updater, the way an installed copy will from `cdn.geospoof.com/browser/update/`.

- The older app is copied out of its DMG into `/tmp/gsb-update-*/` with a throwaway profile. No
  installed app, profile or update folder of anyone else's is touched; the update folder the browser
  makes (`~/Library/Caches/<vendor>/updates/private/tmp/gsb-update-*/…`) is the test's alone and is
  deleted at the end.
- The feed is the one `scripts/update-feed.sh` writes for the real CDN, with the MAR's URL on
  `127.0.0.1`. The app reaches it through the `AppUpdateURL` enterprise policy, Mozilla's recipe for
  a local update server (`toolkit/mozapps/update/docs/SettingUpAnUpdateServer.rst`), but not from a
  `policies.json` in the bundle: adding a file to the signed, notarized app breaks its signature,
  and macOS's Gatekeeper then stops the launch with a prompt on screen (measured 2026-12-29).
  `stage.mjs` returns the policy from the running browser's policy service instead, through
  WebDriver BiDi's chrome scope, and starts a background check. Everything after that is the
  updater's own code, and the second launch, which applies the update, has no WebDriver session.
- What passes: the updater downloads the MAR, checks its signature against the certificates built
  into the older app (patch B4) and its channel id, stages it (`update.status` "applied"), applies it
  on the next start, and the app comes back as the newer build, with a signature that
  `codesign --verify --deep --strict` accepts and Gatekeeper accepts as notarized.

`tests/release/check-app.mjs <app binary>` checks a release build's settings from inside it
(official build, no telemetry reporting, add-on signing required, the update channel, URL and label,
no Terms of Use prompt) and lists the hosts it contacts in 120 idle seconds.
