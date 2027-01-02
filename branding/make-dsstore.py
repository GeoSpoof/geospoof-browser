# Copyright (c) 2026 GeoSpoof LLC.
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at http://mozilla.org/MPL/2.0/.
#
# Writes the DMG window's .DS_Store. branding/make-dsstore.sh runs it with ds-store and mac-alias
# (both MIT, build tools only, never shipped) on a mounted scratch volume named like the DMG:
#   make-dsstore.py <volume> <app name> <bookmark file> <out>
# The window, icon size, text size and the two icon positions are Mozilla's, read from
# browser/branding/unofficial/dsstore in ESR 153 (the app at 209, 190 and its Applications link at
# 472, 190, 128 pt icons, 12 pt labels below them); the background art puts its arrow between them
# (in GeoSpoof's brand masters, not published). The background is referred to twice, as
# Mozilla's file does: an alias inside icvp (how dmgbuild's core.py writes it, mac_alias's
# Alias.for_file) and the pBBk bookmark, made by macOS itself (the make-dsstore.sh caller).
import os
import sys

from ds_store import DSStore
from mac_alias import Alias

volume, app, bookmark_file, out = sys.argv[1:]
background = os.path.join(volume, ".background", "background.png")


class Bookmark:
    """macOS's own bookmark bytes, for ds-store's pBBk codec (which calls to_bytes)."""

    def __init__(self, data):
        self.data = data

    def to_bytes(self):
        return self.data


with open(bookmark_file, "rb") as f:
    bookmark = Bookmark(f.read())

bwsp = {
    "ShowStatusBar": False,
    "ShowToolbar": False,
    "ShowTabView": False,
    "ContainerShowSidebar": False,
    "WindowBounds": "{{200, 895}, {680, 425}}",
    "ShowSidebar": False,
}
icvp = {
    "viewOptionsVersion": 1,
    "backgroundType": 2,
    "backgroundColorRed": 1.0,
    "backgroundColorGreen": 1.0,
    "backgroundColorBlue": 1.0,
    "backgroundImageAlias": Alias.for_file(background).to_bytes(),
    "gridOffsetX": 0.0,
    "gridOffsetY": 0.0,
    "gridSpacing": 100.0,
    "arrangeBy": "none",
    "showIconPreview": True,
    "showItemInfo": False,
    "labelOnBottom": True,
    "textSize": 12.0,
    "iconSize": 128.0,
}

if os.path.exists(out):
    os.remove(out)
with DSStore.open(out, "w+") as d:
    d["."]["vSrn"] = ("long", 1)
    d["."]["bwsp"] = bwsp
    d["."]["icvp"] = icvp
    d["."]["pBBk"] = bookmark
    d[app]["Iloc"] = (209, 190)
    d["Applications"]["Iloc"] = (472, 190)
