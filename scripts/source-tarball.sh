#!/bin/bash
# Makes the source archive published with each release (blueprint sections 9 and 11; MPL-2.0
# section 3.2 asks that the source of the executable form be available):
#   <out>/geospoof-browser-<label slug>-<commit>.source.tar.gz   this repo at <commit>, tracked
#                                                                files only (git archive)
#   <out>/firefox-<version>.source.tar.xz                        Mozilla's tarball, as verified
#                                                                by scripts/fetch-source.sh
#   <out>/firefox-<version>.source.tar.xz.sha512                 its SHA512SUMS line
#   <out>/SOURCE.md                                              how to rebuild
#   scripts/source-tarball.sh <commit> <out>
. "$(dirname "$0")/lib.sh"
commit=${1:?usage: scripts/source-tarball.sh <commit> <out>}
out=${2:?usage: scripts/source-tarball.sh <commit> <out>}
sha=$(git -C "$GSB_REPO" rev-parse --verify "$commit^{commit}" 2>>"$GSB_LOG") || die "source-tarball: $commit isn't a commit"
short=${sha:0:12}
label=$(git -C "$GSB_REPO" show "$sha:config/product.toml" | python3 -c 'import sys, tomllib; print(tomllib.loads(sys.stdin.read())["release"]["label"])')
slug=$(printf '%s' "$label" | tr ' ' '-')
ff_version=$(git -C "$GSB_REPO" show "$sha:config/upstream.toml" | python3 -c 'import sys, tomllib; print(tomllib.loads(sys.stdin.read())["firefox"]["version"])')
ff_sha512=$(git -C "$GSB_REPO" show "$sha:config/upstream.toml" | python3 -c 'import sys, tomllib; print(tomllib.loads(sys.stdin.read())["firefox"]["sha512"])')
ext_commit=$(git -C "$GSB_REPO" show "$sha:config/upstream.toml" | python3 -c 'import sys, tomllib; print(tomllib.loads(sys.stdin.read())["extension"]["commit"])')
ext_repo=$(git -C "$GSB_REPO" show "$sha:config/upstream.toml" | python3 -c 'import sys, tomllib; print(tomllib.loads(sys.stdin.read())["extension"]["repository"])')
tarball="$GSB_WORK/downloads/$ff_version/firefox-$ff_version.source.tar.xz"
[ -f "$GSB_WORK/downloads/$ff_version/verified" ] && [ -f "$tarball" ] || die "source-tarball: Firefox $ff_version isn't downloaded and verified; run scripts/fetch-source.sh"
mkdir -p "$out"
archive="$out/geospoof-browser-$slug-$short.source.tar.gz"
logged git -C "$GSB_REPO" archive --format=tar.gz --prefix="geospoof-browser-$slug-$short/" -o "$archive" "$sha" ||
  die "source-tarball: git archive failed"
# Every patch patches/series names is in the archive.
listed=$(tar -tzf "$archive")
while IFS= read -r line; do
  p=$(printf '%s' "${line%%#*}" | tr -d '[:space:]')
  [ -n "$p" ] || continue
  printf '%s\n' "$listed" | grep -qxF "geospoof-browser-$slug-$short/patches/$p" || die "source-tarball: the archive has no patches/$p"
done < <(git -C "$GSB_REPO" show "$sha:patches/series")
# An APFS clone of the verified tarball: no extra disk until one copy changes.
rm -f "$out/firefox-$ff_version.source.tar.xz"
cp -c "$tarball" "$out/firefox-$ff_version.source.tar.xz" 2>>"$GSB_LOG" || cp "$tarball" "$out/firefox-$ff_version.source.tar.xz"
printf '%s  firefox-%s.source.tar.xz\n' "$ff_sha512" "$ff_version" >"$out/firefox-$ff_version.source.tar.xz.sha512"
(cd "$out" && shasum -a 512 -c "firefox-$ff_version.source.tar.xz.sha512" >>"$GSB_LOG" 2>&1) || die "source-tarball: the copied Firefox tarball doesn't match its SHA-512"
cat >"$out/SOURCE.md" <<EOF
# GeoSpoof Browser $label: source

GeoSpoof Browser $label is Mozilla's Firefox $ff_version with GeoSpoof Browser's patches and
files. This folder holds everything needed to rebuild it:

- \`geospoof-browser-$slug-$short.source.tar.gz\`: GeoSpoof Browser's repository at commit
  \`$sha\`: the patches (\`patches/series\` is their order), the new files copied into Firefox's
  tree (\`additions/\`), the branding generator, the build configuration (\`mozconfigs/\`,
  \`config/\`), the build scripts and the tests. Changes to Mozilla's files and the new files in
  Firefox's tree are under the Mozilla Public License 2.0 (\`LICENSE\`); the names and the icon are
  reserved (\`NOTICE\`).
- \`firefox-$ff_version.source.tar.xz\`: Mozilla's source tarball for Firefox $ff_version, unchanged,
  from https://archive.mozilla.org/pub/firefox/releases/$ff_version/source/, with its SHA-512 in
  \`firefox-$ff_version.source.tar.xz.sha512\` (the line from Mozilla's GPG-signed SHA512SUMS).
- The built-in add-on is the GeoSpoof extension (Apache-2.0) at commit \`$ext_commit\` of
  $ext_repo, with the patches in \`extension/series\` of the repository archive.

To rebuild on a Mac with Xcode (docs/building.md): unpack the repository archive, then run
\`scripts/doctor.sh\`, \`scripts/fetch-source.sh\` (it downloads and checks the same Firefox tarball),
\`scripts/prepare-tree.sh\`, \`scripts/build-extension.sh\` and \`scripts/build.sh --release\`. The
release build is signed and notarized by \`scripts/release.sh\` with GeoSpoof LLC's Developer ID,
and its updates are signed with GeoSpoof LLC's MAR key; neither key is part of the source.
EOF
say "source-tarball: $out ($(du -sh "$archive" | cut -f1) repository archive at $short, Firefox $ff_version tarball, SOURCE.md)"
