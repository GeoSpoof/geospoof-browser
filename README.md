<div align="center">

<img src="branding/assets/icon-1024.png" alt="" width="96" height="96">

# GeoSpoof Browser

**Choose where websites think you are.**

Firefox with location control built in. Pick a city and websites get its location and time zone.

![Status: beta, not yet released](https://img.shields.io/badge/status-not%20yet%20released-orange)
![Platform: macOS on Apple silicon](https://img.shields.io/badge/platform-macOS%20(Apple%20silicon)-lightgrey)
[![License: MPL-2.0](https://img.shields.io/badge/license-MPL--2.0-blue)](LICENSE)

[Website](https://geospoof.com/) · [Features](#features) · [Limits](#what-it-cant-do) · [Build from source](#build-from-source) · [Report a bug](#report-a-bug)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.webp">
  <img src="docs/images/hero-light.webp" alt="GeoSpoof Browser set to Paris: a map places the browser in Paris, with the GeoSpoof popup open" width="100%">
</picture>

</div>

> [!NOTE]
> **No download yet.** The first beta for Apple silicon Macs is on its way. Until then, you can [build it from source](docs/building.md).

## Features

- **Switch cities without reloading.** Search for a city or enter coordinates, and your open pages follow. Your language can match the city too, if you turn that on.
- **Match your VPN.** Turn on **Sync with VPN** and your location follows your IP address.
- **Give a site its own place.** Keep one site in Tokyo, or leave another on your real location.
- **Go further than an extension can.** The browser itself reports your location, so it also holds in background workers and in frames from other sites.
- **Browse as you would in Firefox.** It's built on Firefox's long-term release, with tidier tabs and native macOS menus. Telemetry and search partner codes are off, and Firefox Sync is there if you sign in with a Mozilla account ([details](docs/mozilla-services.md)).
- **Get warned about dangerous sites.** Google Safe Browsing flags phishing and malware. Advisory provided by Google; it can't be guaranteed complete or accurate.

## What it can't do

| Limit | What to do |
| --- | --- |
| It **doesn't hide your IP address**. | Use a VPN, and pick the same place. |
| It **can't promise you're undetectable**. Passkeys, how often a location watch fires, small build differences and speech voice names can give hints. | See what [still differs](docs/gaps.md). |
| **Netflix, Spotify** and other protected video and audio might not play. Nobody has tested DRM playback yet. | Use another browser for those, and tell us what plays in [#3](https://github.com/GeoSpoof/geospoof-browser/issues/3). |
| **Passkeys** from macOS don't work yet. | Use a password or security key. Follow [#2](https://github.com/GeoSpoof/geospoof-browser/issues/2). |
| **macOS on Apple silicon only.** | Use the [GeoSpoof extension](https://github.com/GeoSpoof/geospoof) elsewhere, and follow [#4](https://github.com/GeoSpoof/geospoof-browser/issues/4). |

## How it works

GeoSpoof Browser is Mozilla's Firefox ESR plus a small set of [patches](patches). The [GeoSpoof extension](https://github.com/GeoSpoof/geospoof) is built in as its control panel.

An automated [leak suite](docs/leak-report.md) compares what web pages see here with what they see in Mozilla's own Firefox. Passing shows what was checked. Other differences could remain.

## Build from source

You need an Apple silicon Mac with Xcode and about 60 GB of disk. Follow **[docs/building.md](docs/building.md)**. To read further, see the [design](docs/blueprint.md) and the [known gaps](docs/gaps.md).

## Report a bug

[Open an issue](https://github.com/GeoSpoof/geospoof-browser/issues/new/choose). For a security problem, [report it privately](https://github.com/GeoSpoof/geospoof-browser/security/advisories/new), as [SECURITY.md](SECURITY.md) describes. To change the code, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence and trademarks

[Mozilla Public License 2.0](LICENSE), except [`extension/`](extension), which is Apache-2.0. The GeoSpoof names and artwork are not licensed for reuse, so a fork must use its own. The tabs and icons build on [WaveFox](https://github.com/QNetITQ/WaveFox) (MIT) and Lepton's icons (MPL-2.0). See [`NOTICE`](NOTICE).

GeoSpoof Browser is built from the open source code of Mozilla's Firefox ESR web browser. GeoSpoof
Browser and GeoSpoof LLC are not officially associated with Mozilla or its products. Firefox is a
trademark of the Mozilla Foundation in the U.S. and other countries.
