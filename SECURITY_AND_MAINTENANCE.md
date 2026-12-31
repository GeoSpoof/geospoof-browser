# Security & Maintenance

How this repo is protected, how the browser stays current with Mozilla's security fixes, and what
needs a human. The release and update design is in `docs/blueprint.md` sections 9 and 10; the
runbooks are `docs/security-releases.md` and `docs/rebase.md`.

Secrets are kept out by gitleaks before each commit and again in CI, and by GitHub's secret
scanning with push protection.

## What protects this repo (2026-12-29)

| Control | Where | Notes |
| --- | --- | --- |
| `main` | Ruleset "Protect main" | No force-push or deletion, signed commits, and the `CI` check must pass, so changes arrive by pull request. No bypass. |
| Branches and tags | Rulesets "Signed commits on every branch", "Protect release tags", "Restrict release tag creation" | Only an admin can create a `browser-v*` tag, and nobody can move or delete one. |
| CI | `.github/workflows/ci.yml` | Public-content gate, gitleaks, shellcheck, zizmor, syntax; the patches apply to the verified Firefox source and round-trip; the built-in add-on builds and passes its tests. No full build, engine tests or leak suite yet. |
| Firefox ESR check | `.github/workflows/esr-check.yml` | Daily: one issue per Firefox ESR release newer than `config/upstream.toml`, with Mozilla's advisory (`scripts/esr-check.sh`). Read-only code access plus `issues: write`; no secrets. |
| Actions | Repo settings | Only GitHub's own actions and `zizmorcore/zizmor-action`, pinned by commit; read-only default token; outside contributors' workflows wait for approval; no secrets. |
| Dependencies | `.github/dependabot.yml`, Dependabot alerts | Action updates weekly, after a 7-day cooldown. |
| Local secret check | `.githooks/pre-commit` (gitleaks) | `brew install gitleaks && git config core.hooksPath .githooks`. Refuses to commit without gitleaks. Allowlist in `.gitleaks.toml`, matched to exact lines. |
| Private words | `scripts/check-public.sh` on the maintainer's Mac | CI runs the same script without the private list, which isn't in the repo. |
| Merging | Squash only; merged branches are deleted | Agents squash-merge their own green PRs, never `--admin` (`docs/decisions.md`, 2026-12-28). |

Not here yet: a `release` environment for signing secrets. Releases are built and signed on the
maintainer's Mac.

## Who can change a user's location (the trust boundary)
The engine module in the parent process applies whatever policy it accepts, so the question is
who can reach `GeoSpoofEngine.setPolicy` or the file it loads at startup. Read in 153.9.0esr,
2026-12-27 (review notes in `docs/decisions.md`):
| Who | Can set the policy? | Why |
| --- | --- | --- |
| A web page | no | The built-in add-on has no content scripts, no web-accessible resources and no `scripting` permission, and listens for no external messages |
| A content process | no | `nsIEmulationPolicy` is parent-process only, and the `GeoSpoofGeo` parent actor takes no messages |
| Another add-on, default prefs | no | Experiment APIs need a privileged add-on, or `extensions.experiments.enabled` |
| Another add-on, with `extensions.experiments.enabled` true | **yes** | Any add-on may then declare an experiment API, so it runs chrome code and can import the module. The `callerId` check in `setPolicy` doesn't stop it: it only filters GeoSpoof's own parent script |
| An unsigned add-on, with only `xpinstall.signatures.required` false | no | It installs, but an unsigned add-on isn't privileged, so it can't declare an experiment API while experiments are off (`getIsPrivileged`, `canUseAPIExperiment` in `Extension.sys.mjs`) |
| Privileged code: Mozilla-signed privileged add-ons, the Browser Console with `devtools.chrome.enabled`, the remote agent with `--remote-allow-system-access` | **yes** | Chrome privileges |
| Anyone who can write the profile | **yes**, at the next start | `<profile>/geospoof/engine-policy.json` is validated and applied before any add-on starts. The same person can also edit `prefs.js` |
So for another add-on the gate is `extensions.experiments.enabled` (default false).
`xpinstall.signatures.required` (default true) decides only whether unsigned add-ons install at
all. An ESR build without `MOZ_REQUIRE_SIGNING` leaves both as ordinary prefs that about:config,
`user.js` or an enterprise policy can change, as stock Firefox ESR does. **Release builds set
`MOZ_REQUIRE_SIGNING=1`** (`mozconfigs/macos-release.mozconfig`), which makes both constants as in
Firefox Release; the built-in add-on is privileged by its location and unaffected (decision
2026-12-27). Local development builds keep ESR's default.
Turning the built-in add-on off clears the policy and deletes the saved file, so a disabled
GeoSpoof never leaves tabs spoofed. A user can't do it from about:addons, which doesn't list
built-in add-ons (measured 2026-12-27: its extension view is empty and AddonManager reports the
add-on `hidden`), and AddonManager refuses a plain `disable()` of it ("Cannot disable system
add-on", measured). It happens when privileged code disables it with `allowSystemAddons` (the
Browser Console with chrome access, say), when it fails to start, or in a build without it; an
enterprise policy blocking its id may too (not tried).
## Secrets

None in the repo, ever. For 0.1 the signing material is on the build Mac only (`docs/release.md`):

| Secret | Where | Protection |
| --- | --- | --- |
| Developer ID Application certificate and key (team 9445Q654K8) | the login keychain | macOS keychain; `scripts/release.sh` names it, never exports it |
| App Store Connect API key for notarization (`asc`) | the system keychain | `asc auth status` shows that it is set, never the key |
| MAR signing keys, primary and secondary (RSA-4096) | `~/.config/geospoof-browser/mar/` (NSS databases, no password) | folder 0700, files 0600, outside the repo; backed up offline by the maintainer (`docs/release.md`, "The MAR keys") |
| Google Safe Browsing API key | `~/.config/geospoof-browser/safebrowsing.key` | file 0600; `scripts/check-key-absent.sh` checks logs and outputs |

Losing both MAR keys means installed copies can never be updated; exposing one means rotating to
the other at once (`docs/release.md`). The public MAR certificates are not secret: they are in
`patches/product/0004-updater-keys.patch` and in every copy of the browser. `.gitignore` refuses the
usual key and certificate extensions. When the release moves to CI, these move to a `release`
environment or the self-hosted runner, never to a file here.

## Staying current

- **Firefox:** the daily ESR check opens an issue when Mozilla ships a new ESR version. Every ESR
  point release is rebuilt and tested with `docs/security-releases.md`; each new ESR major with
  `docs/rebase.md`. The security policy for reporters is `SECURITY.md`. The source tarball is
  verified with Mozilla's GPG release key and SHA-512 before use.
- **The extension:** pinned by commit in `config/upstream.toml` and bumped on purpose.
- **Dependencies we add** follow GeoSpoof's dependency policy: exact pins, permissive licenses
  only. The leak suite uses no npm dependencies.
