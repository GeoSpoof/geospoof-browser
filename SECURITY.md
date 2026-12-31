# Security policy

## Supported versions

Only the latest release of GeoSpoof Browser gets security fixes. Installed copies update
themselves; to check, open **GeoSpoof Browser ▸ About GeoSpoof Browser**.

| Version | Supported |
| --- | --- |
| The latest release | Yes |
| Any earlier release | No: update to the latest |

When Mozilla ships a Firefox ESR security release, our target is a GeoSpoof Browser release built
on it within 3 days, or within 1 day when Mozilla's advisory lists a fix exploited in the wild
([the runbook](docs/security-releases.md)). We ship the fixes Mozilla ships in ESR and don't
backport others.

## Reporting a vulnerability

Report it privately through GitHub:
**[Report a vulnerability](https://github.com/GeoSpoof/geospoof-browser/security/advisories/new)**
([how private reporting works](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)).
Please don't open a public issue for it.

Tell us the GeoSpoof Browser version (the version line in About, such as
"0.1 beta · 153.9.0esr"), the macOS version, and the steps that show the problem. Leave out your
real location, your IP address and the output of about:support; ask if we need any of them.

We acknowledge a report within 7 days, keep you updated while we work on it, and publish a
GitHub security advisory with the fixed release. Tell us if you'd like to be credited.

## What to report here, and what to report to Mozilla

Report here:

- Anything that lets a web page read your real location, time zone or language while GeoSpoof
  Browser is set to another place, or change the place you set.
- Bugs in GeoSpoof Browser's own code: the patches in `patches/`, the files in `additions/`, the
  built-in GeoSpoof add-on and its changes in `extension/`, the build, signing and update feed.

Report to Mozilla instead, through its
[client bug bounty](https://www.mozilla.org/en-US/security/client-bug-bounty/) or
[Bugzilla's security form](https://bugzilla.mozilla.org/form.client.bounty): a bug in Firefox
itself, one that also happens in Mozilla's Firefox ESR of the same version. We pick up Mozilla's
fix in the next ESR release.

Report to the [GeoSpoof extension](https://github.com/GeoSpoof/geospoof/security/policy) instead:
a bug in the extension in Chrome, Safari or Firefox.

A way for a page to tell that the place is spoofed, without reading the real one, is an ordinary
bug: [open an issue](https://github.com/GeoSpoof/geospoof-browser/issues/new/choose). The ones we
know about are in [docs/gaps.md](docs/gaps.md).
