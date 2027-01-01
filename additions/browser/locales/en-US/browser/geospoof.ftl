# Copyright (c) 2026 GeoSpoof LLC.
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at http://mozilla.org/MPL/2.0/.

## GeoSpoof Browser's own screens (GeoSpoofDisplay.sys.mjs). The terms match the GeoSpoof
## panel's: "Location Protection", "Sync with VPN".

## New tab: the card above the search box. The heading of an "on" card is the place itself
## ("Paris, France"), which comes from the add-on.

# $time (String) - the place's local time, formatted for the app's language ("9:42 PM").
geospoof-newtab-local-time = { $time } local time
# $time (String) - the place's local time, formatted for the app's language ("9:42 PM").
geospoof-newtab-local-time-vpn = { $time } local time, synced with your VPN
# Shown instead of the line above when the place has no time zone.
geospoof-newtab-vpn = Synced with your VPN
geospoof-newtab-change = Change
geospoof-newtab-off-heading = Location Protection is off
geospoof-newtab-off-line = Websites see your real time zone and language.
geospoof-newtab-turn-on = Turn On
geospoof-newtab-first-heading = Choose where websites see you
geospoof-newtab-first-line = Pick a city to set your location, time zone and language.
geospoof-newtab-choose = Choose a Place

## Toolbar: the GeoSpoof button's label and tooltip. The label is the city ("Paris"), which comes
## from the add-on, then its local time.

# Shown instead of the city while Location Protection is off.
geospoof-toolbar-off = Off
# $place (String) - the place websites see, from the add-on ("Paris, France").
geospoof-toolbar-tooltip = GeoSpoof: { $place }
# $place (String) - the place websites see, from the add-on ("Paris, France").
geospoof-toolbar-tooltip-vpn = GeoSpoof: { $place }, synced with your VPN
# $place (String) - the place this site sees, from the add-on ("Tokyo, Japan").
# $site (String) - the site's host name ("example.com").
geospoof-toolbar-tooltip-site = GeoSpoof: { $place } on { $site }
geospoof-toolbar-tooltip-off = GeoSpoof: Off
# $site (String) - the site's host name ("example.com").
geospoof-toolbar-tooltip-off-site = GeoSpoof: Off on { $site }
