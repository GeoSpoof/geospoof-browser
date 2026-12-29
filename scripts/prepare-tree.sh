#!/bin/bash
# Makes the Firefox work tree from the verified tarball:
#   $GSB_WORK/src/firefox-<version>/, a git repository with
#     - one commit holding the tarball exactly (tag upstream-<version>),
#     - one commit per patch in patches/series, applied with `git am --3way`,
#     - one commit copying additions/ (when it holds any file),
#     - one commit holding Mozilla's localizations of the strings pages can read, from the macOS
#       langpacks scripts/fetch-source.sh verified ("page-l10n:", never exported),
#     - one commit holding branding/generate.sh's output (when that script exists),
#   so the tree is clean when it's done. Patches apply with --keep-non-patch, so their
#   "[product]"/"[engine]" subject prefix survives a round trip through export-patches.sh.
# Edit there and regenerate patches/ with scripts/export-patches.sh.
#   scripts/prepare-tree.sh             make the tree; stops if it already exists
#   scripts/prepare-tree.sh --replace   delete an existing tree first (refused if it has uncommitted changes)
#   scripts/prepare-tree.sh --check-locales   only check the engine module's shipped-locale list
#                                             against the existing tree (docs/rebase.md)
. "$(dirname "$0")/lib.sh"

# The engine module's SHIPPED_LOCALES (additions/…/FirefoxLocales.sys.mjs) must be the tree's
# browser/locales/l10n-changesets.json keys plus en-US: the locales Mozilla ships Firefox in.
check_locales() {
  local listed="$GSB_REPO/additions/browser/components/geospoof/FirefoxLocales.sys.mjs"
  local mismatch
  mismatch=$(python3 - "$listed" "$GSB_TREE/browser/locales/l10n-changesets.json" <<'PY'
import json, re, sys
src = open(sys.argv[1], encoding="utf-8").read()
m = re.search(r"SHIPPED_LOCALES = Object\.freeze\(\[(.*?)\]\)", src, re.S)
listed = set(re.findall(r'"([^"]+)"', m.group(1))) if m else set()
tree = set(json.load(open(sys.argv[2], encoding="utf-8"))) | {"en-US"}
missing, extra = sorted(tree - listed), sorted(listed - tree)
if not m or missing or extra:
    print(f"missing {' '.join(missing) or 'none'}; not in the tree {' '.join(extra) or 'none'}")
PY
  ) || die "prepare-tree: couldn't read the shipped-locale lists"
  [ -z "$mismatch" ] || die "prepare-tree: SHIPPED_LOCALES in additions/browser/components/geospoof/FirefoxLocales.sys.mjs differs from the tree's browser/locales/l10n-changesets.json plus en-US ($mismatch); update it (docs/rebase.md)"
  say "prepare-tree: SHIPPED_LOCALES matches browser/locales/l10n-changesets.json plus en-US"
}

replace=0
case "${1:-}" in
  --replace) replace=1 ;;
  --check-locales) check_locales; exit 0 ;;
  "") ;;
  *) die "prepare-tree: unknown option $1" ;;
esac

tarball="$GSB_DOWNLOADS/firefox-$FF_VERSION.source.tar.xz"
[ -f "$GSB_DOWNLOADS/verified" ] || die "prepare-tree: $FF_VERSION not downloaded and verified; run scripts/fetch-source.sh"

# The work tree's commits and tags are local scaffolding: not signed, no hooks, no editor, a fixed
# identity. (A global tag.gpgSign=true otherwise turns `git tag` into an annotated tag that waits in
# an editor.)
wt() { GIT_EDITOR=: git -C "$GSB_TREE" -c commit.gpgsign=false -c tag.gpgSign=false -c core.hooksPath=/dev/null "$@"; }

if [ -e "$GSB_TREE" ]; then
  [ "$replace" -eq 1 ] || die "prepare-tree: $GSB_TREE exists; use --replace to rebuild it"
  case "$GSB_TREE" in "$GSB_WORK"/src/firefox-*) ;; *) die "prepare-tree: refusing to delete $GSB_TREE" ;; esac
  if [ -d "$GSB_TREE/.git" ] && [ -n "$(wt status --porcelain | head -1)" ]; then
    die "prepare-tree: $GSB_TREE has uncommitted changes; commit and export them, or move the tree aside"
  fi
  # Committed but not exported is lost too. Every commit after upstream must be a patch whose
  # export equals patches/, or an additions/branding commit this script makes again; and a tree
  # copy of an additions/ file must equal the repo's, or the one this script copied in (then the
  # repo's is simply newer).
  if [ -d "$GSB_TREE/.git" ] && wt rev-parse -q --verify "upstream-$FF_VERSION" >/dev/null; then
    first_additions=""
    for sha in $(wt rev-list --reverse "upstream-$FF_VERSION..HEAD"); do
      path=$(wt log -1 --format=%B "$sha" | sed -n 's/^GeoSpoof-Patch: *\([^ ]*\) *$/\1/p' | head -1)
      subject=$(wt log -1 --format=%s "$sha")
      if [ -n "$path" ]; then
        wt format-patch -1 --no-signature --zero-commit --abbrev=7 --stdout "$sha" |
          cmp -s - "$GSB_REPO/patches/$path.patch" ||
          die "prepare-tree: work-tree commit ${sha:0:12} ($path) differs from patches/$path.patch; run scripts/export-patches.sh first"
      else
        case "$subject" in
          additions:*) [ -n "$first_additions" ] || first_additions=$sha ;;
          branding:*|page-l10n:*) ;;
          *) die "prepare-tree: work-tree commit ${sha:0:12} (\"$subject\") has no GeoSpoof-Patch line and would be lost; fold it into a patch commit and export" ;;
        esac
      fi
    done
    while IFS= read -r f; do
      tree_blob=$(wt rev-parse -q --verify "HEAD:$f" 2>/dev/null) || continue
      [ "$tree_blob" != "$(git hash-object --no-filters "$GSB_REPO/additions/$f")" ] || continue
      [ -z "$first_additions" ] || [ "$tree_blob" != "$(wt rev-parse -q --verify "$first_additions:$f" 2>/dev/null || true)" ] || continue
      die "prepare-tree: the work tree's $f was changed after it was copied from additions/; copy it back to the repo first"
    done < <(cd "$GSB_REPO/additions" && find . -type f ! -name .gitkeep | sed 's|^\./||')
  fi
  say "prepare-tree: deleting the existing tree"
  rm -rf "$GSB_TREE"
fi

say "prepare-tree: extracting $FF_VERSION (log $GSB_LOG)"
staging="$GSB_WORK/src/.extract-$$"
rm -rf "$staging"; mkdir -p "$staging"
logged tar -xJf "$tarball" -C "$staging" || die "prepare-tree: extracting $tarball failed"
top=$(find "$staging" -mindepth 1 -maxdepth 1 -type d)
[ "$(printf '%s\n' "$top" | wc -l | tr -d ' ')" = 1 ] || die "prepare-tree: tarball has more than one top-level folder"
mv "$top" "$GSB_TREE"
rmdir "$staging"

say "prepare-tree: recording upstream as one git commit"
logged git init -q "$GSB_TREE"
wt config user.name "GeoSpoof Browser work tree"
wt config user.email "work-tree@geospoof.invalid"
wt config core.fsmonitor false
# No automatic gc/repack: on 300k files it ran for minutes after the commits below and loaded the
# Mac enough that the extension's property tests timed out (measured 2026-12-27).
wt config gc.auto 0
wt config maintenance.auto false
# The release build's thin-LTO link leaves its object cache in the source tree's root (ld64's
# -object_path_lto, relative to the working directory: .lto.o/, measured 2026-12-29). A build
# output, so neither part of a commit nor a reason to refuse --replace.
printf '/.lto.o/\n' >>"$GSB_TREE/.git/info/exclude"
# -f: the commit holds the tarball exactly, including files Mozilla's .gitignore names.
logged wt add -A -f || die "prepare-tree: git add failed"
logged wt commit -q -m "upstream: Firefox $FF_VERSION source tarball" || die "prepare-tree: upstream commit failed"
logged wt tag "upstream-$FF_VERSION"

applied=0
while IFS= read -r line; do
  patch=${line%%#*}
  patch=$(printf '%s' "$patch" | tr -d '[:space:]')
  [ -n "$patch" ] || continue
  [ -f "$GSB_REPO/patches/$patch" ] || die "prepare-tree: patches/series lists $patch, which doesn't exist"
  logged wt am --3way --keep-non-patch "$GSB_REPO/patches/$patch" || die "prepare-tree: patch $patch failed to apply (git -C $GSB_TREE am --abort to reset)"
  applied=$((applied + 1))
done <"$GSB_REPO/patches/series"
say "prepare-tree: $applied patches applied"

additions=$(cd "$GSB_REPO/additions" && find . -type f ! -name .gitkeep | wc -l | tr -d ' ')
if [ "$additions" -gt 0 ]; then
  logged rsync -a --exclude .gitkeep "$GSB_REPO/additions/" "$GSB_TREE/" || die "prepare-tree: copying additions/ failed"
  logged wt add -A
  logged wt commit -q -m "additions: files from the GeoSpoof Browser repo" || die "prepare-tree: additions commit failed"
fi
say "prepare-tree: $additions files copied from additions/"
check_locales
# Mozilla's localizations of the strings a page can read (docs/decisions.md, "Mozilla's
# page-visible strings come from its signed macOS langpacks"): from each langpack in
# $GSB_DOWNLOADS/xpi, the four .properties files engine patch E8 reads and the two .ftl files
# E13 reads, into dom/locales/page-l10n/<locale>/ with Mozilla's relative paths (dom/…,
# layout/…), plus locales.properties (one key per packaged locale: engine patch E8 loads only
# those, because a missing resource: file crashes the browser in automation) and
# page-l10n.mozbuild, which product patch B9 includes so the build packages them at
# resource://gre/res/page-l10n/. Every locale in SHIPPED_LOCALES except en-US (the
# app's own strings) and ja (on macOS Mozilla's Japanese is ja-JP-mac, also listed); anything
# else, or a missing file, is an error. MPL-2.0, Mozilla's headers kept.
page_l10n() {
  local problem
  problem=$(python3 - "$GSB_DOWNLOADS/xpi" "$GSB_TREE/dom/locales/page-l10n" \
    "$GSB_REPO/additions/browser/components/geospoof/FirefoxLocales.sys.mjs" <<'EOF'
import os, re, sys, zipfile
xpis, out, listed = sys.argv[1:]
src = open(listed, encoding="utf-8").read()
m = re.search(r"SHIPPED_LOCALES = Object\.freeze\(\[(.*?)\]\)", src, re.S)
want = set(re.findall(r'"([^"]+)"', m.group(1))) - {"en-US", "ja"} if m else set()
have = {f[:-4] for f in os.listdir(xpis) if f.endswith(".xpi")} - {"en-US"} if os.path.isdir(xpis) else set()
if not want or want != have:
    print(f"the langpacks in {xpis} aren't SHIPPED_LOCALES minus en-US and ja (missing {' '.join(sorted(want - have)) or 'none'}; extra {' '.join(sorted(have - want)) or 'none'}); run scripts/fetch-source.sh")
    sys.exit()
FILES = {  # path in the langpack ({l}: the locale) -> path under page-l10n/<locale>/
    "chrome/{l}/locale/{l}/global/dom/dom.properties": "dom/dom.properties",
    "chrome/{l}/locale/{l}/global/layout/HtmlForm.properties": "layout/HtmlForm.properties",
    "chrome/{l}/locale/{l}/global/layout/MediaDocument.properties": "layout/MediaDocument.properties",
    "chrome/{l}/locale/{l}/global/layout/xmlparser.properties": "layout/xmlparser.properties",
    "localization/{l}/dom/xslt.ftl": "dom/xslt.ftl",
    "localization/{l}/dom/XMLPrettyPrint.ftl": "dom/XMLPrettyPrint.ftl",
}
lines = [
    "# Generated by scripts/prepare-tree.sh from Mozilla's macOS langpacks for this version",
    "# (mac/xpi/<locale>.xpi, checked against the GPG-verified SHA512SUMS); don't edit. Included by",
    "# dom/locales/moz.build (product patch B9); packaged at resource://gre/res/page-l10n/<locale>/.",
]
for loc in sorted(have):
    with zipfile.ZipFile(os.path.join(xpis, f"{loc}.xpi")) as z:
        names = set(z.namelist())
        dirs = {}
        for inner, rel in FILES.items():
            inner = inner.format(l=loc)
            if inner not in names:
                print(f"{loc}.xpi has no {inner}")
                sys.exit()
            dest = os.path.join(out, loc, rel)
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            with open(dest, "wb") as f:
                f.write(z.read(inner))
            dirs.setdefault(rel.split("/")[0], []).append(f"{loc}/{rel}")
    for d in sorted(dirs):
        lines.append(f'RESOURCE_FILES["page-l10n"]["{loc}"]["{d}"] += [')
        lines += [f'    "{p}",' for p in sorted(dirs[d], key=str.lower)]
        lines.append("]")
lines.append('RESOURCE_FILES["page-l10n"] += ["locales.properties"]')
with open(os.path.join(out, "page-l10n.mozbuild"), "w", encoding="utf-8") as f:
    f.write("\n".join(lines) + "\n")
with open(os.path.join(out, "locales.properties"), "w", encoding="utf-8") as f:
    f.write("# Generated by scripts/prepare-tree.sh: the locales packaged here, one per line.\n")
    f.write("".join(f"{loc}=1\n" for loc in sorted(have)))
EOF
  ) || die "prepare-tree: couldn't extract the page-visible strings from the langpacks"
  [ -z "$problem" ] || die "prepare-tree: page-l10n: $problem"
  logged wt add -A dom/locales/page-l10n
  logged wt commit -q -m "page-l10n: Mozilla's localizations of page-visible strings" || die "prepare-tree: page-l10n commit failed"
  say "prepare-tree: page-visible strings of $(find "$GSB_TREE/dom/locales/page-l10n" -mindepth 1 -maxdepth 1 -type d | wc -l | tr -d ' ') locales from Mozilla's langpacks"
}
page_l10n

if [ -x "$GSB_REPO/branding/generate.sh" ]; then
  logged "$GSB_REPO/branding/generate.sh" "$GSB_TREE" || die "prepare-tree: branding/generate.sh failed"
  logged wt add -A
  logged wt commit -q -m "branding: generated from config/product.toml" || die "prepare-tree: branding commit failed"
  say "prepare-tree: branding generated"
else
  say "prepare-tree: no branding/generate.sh yet; the build uses Mozilla's unofficial branding"
fi
say "prepare-tree: ready at $GSB_TREE"
