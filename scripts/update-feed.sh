#!/bin/bash
# Writes the static update feed for one release (docs/decisions.md, "The update feed is static,
# keyed by build id"). The browser asks
#   <host>/browser/update/<channel>/<build target>/<its own build id>/update.xml
# (config/product.toml release.update_url, product patch B10), so a feed is one file per build id:
#   - for each earlier build id: an update.xml offering this release's complete MAR;
#   - for this release's own build id: an empty <updates/>, "nothing newer".
# No server logic, and a feed that lags can't offer a downgrade: a build id that has no file gets a
# 404, which the updater treats as a failed check, not as an update.
#   scripts/update-feed.sh --release <release dir> [--previous <file>]... --base-url <url> --out <dir>
# <release dir> holds release.json (scripts/release.sh writes it). Each --previous file is a
# release.json (one object) or config/releases.json (an array of them); only build_id is read.
# <url> is what the MAR's URL starts with: https://cdn.geospoof.com for the real feed,
# http://127.0.0.1:<port> for tests/update/run.sh. The MAR is at
# <url>/browser/releases/<release slug>/<MAR file>; this script writes only update.xml files.
. "$(dirname "$0")/lib.sh"
release_dir=
base_url=
out=
previous=()
while [ $# -gt 0 ]; do
  case $1 in
    --release) release_dir=${2:?}; shift ;;
    --previous) previous+=("${2:?}"); shift ;;
    --base-url) base_url=${2:?}; shift ;;
    --out) out=${2:?}; shift ;;
    *) die "update-feed: unknown option $1" ;;
  esac
  shift
done
[ -n "$release_dir" ] && [ -n "$base_url" ] && [ -n "$out" ] || die "update-feed: --release, --base-url and --out are required"
[ -f "$release_dir/release.json" ] || die "update-feed: no release.json in $release_dir"
written=$(python3 - "$release_dir/release.json" "$base_url" "$out" ${previous[@]+"${previous[@]}"} <<'PY'
import json, os, sys
from xml.sax.saxutils import quoteattr
release = json.load(open(sys.argv[1]))
base_url, out = sys.argv[2].rstrip("/"), sys.argv[3]
for key in ("label", "app_version", "build_id", "build_target", "update_channel", "slug", "mar"):
    if not release.get(key):
        sys.exit(f"release.json has no {key}")
mar = release["mar"]
for key in ("file", "size", "sha512"):
    if not mar.get(key):
        sys.exit(f"release.json's mar has no {key}")
previous = []
for path in sys.argv[4:]:
    data = json.load(open(path))
    for entry in data if isinstance(data, list) else [data]:
        bid = str(entry.get("build_id", ""))
        if not bid.isdigit() or len(bid) != 14:
            sys.exit(f"{path}: build_id {bid!r} isn't 14 digits")
        if bid >= release["build_id"]:
            sys.exit(f"{path}: build {bid} isn't older than this release's {release['build_id']}")
        previous.append(bid)
root = os.path.join(out, "browser", "update", release["update_channel"], release["build_target"])
def write(bid, body):
    d = os.path.join(root, bid)
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "update.xml"), "w", encoding="utf-8") as f:
        f.write('<?xml version="1.0" encoding="UTF-8"?>\n' + body)
    print(os.path.join(d, "update.xml"))
url = f"{base_url}/browser/releases/{release['slug']}/{mar['file']}"
update = (
    "<updates>\n"
    f"  <update type=\"minor\" displayVersion={quoteattr(release['label'])}"
    f" appVersion={quoteattr(release['app_version'])} platformVersion={quoteattr(release['app_version'])}"
    f" buildID={quoteattr(release['build_id'])} detailsURL=\"https://geospoof.com/browser\">\n"
    f"    <patch type=\"complete\" URL={quoteattr(url)} size=\"{int(mar['size'])}\""
    f" hashFunction=\"sha512\" hashValue={quoteattr(mar['sha512'])}/>\n"
    "  </update>\n"
    "</updates>\n"
)
for bid in sorted(set(previous)):
    write(bid, update)
write(release["build_id"], "<updates></updates>\n")
PY
) || die "update-feed: $written"
n=$(printf '%s\n' "$written" | grep -c . || true)
while IFS= read -r f; do
  xmllint --noout "$f" 2>>"$GSB_LOG" || die "update-feed: $f isn't well-formed XML"
done <<<"$written"
say "update-feed: $n update.xml files under $out/browser/update ($(( n - 1 )) offering the update, 1 empty for the release's own build)"
