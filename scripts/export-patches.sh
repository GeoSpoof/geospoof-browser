#!/bin/bash
# Regenerates patches/ from the work tree's git history: every commit after upstream-<version>
# whose message has a `GeoSpoof-Patch: <path>` line is written, with `git format-patch`, to
# patches/<path>.patch. Commits without that line (additions/, branding) are skipped. Never
# hand-edit a hunk: change the commit in the work tree, then run this (AGENTS.md rule 4).
#   scripts/export-patches.sh
# --abbrev=7 keeps the index lines stable as the work tree's object count grows (git widens its
# default abbreviation). Fails if a commit names a path that patches/series doesn't list, if two commits name the same
# path, or if a series entry has no commit.
. "$(dirname "$0")/lib.sh"

[ -d "$GSB_TREE/.git" ] || die "export-patches: no work tree at $GSB_TREE; run scripts/prepare-tree.sh"
base="upstream-$FF_VERSION"
git -C "$GSB_TREE" rev-parse -q --verify "$base" >/dev/null || die "export-patches: no tag $base in the work tree"

series=$(sed 's/#.*//' "$GSB_REPO/patches/series" | tr -d '[:blank:]' | grep -v '^$' || true)
exported=""
n=0
for sha in $(git -C "$GSB_TREE" rev-list --reverse "$base..HEAD"); do
  path=$(git -C "$GSB_TREE" log -1 --format=%B "$sha" | sed -n 's/^GeoSpoof-Patch: *\([^ ]*\) *$/\1/p' | head -1)
  [ -n "$path" ] || continue
  file="$path.patch"
  printf '%s\n' "$series" | grep -qxF "$file" || die "export-patches: commit $sha names $file, which patches/series doesn't list"
  case " $exported " in *" $file "*) die "export-patches: two commits name $file" ;; esac
  mkdir -p "$GSB_REPO/patches/$(dirname "$file")"
  git -C "$GSB_TREE" format-patch -1 --no-signature --zero-commit --abbrev=7 --stdout "$sha" >"$GSB_REPO/patches/$file" ||
    die "export-patches: format-patch failed for $sha"
  exported="$exported $file"
  n=$((n + 1))
done
for file in $series; do
  case " $exported " in *" $file "*) ;; *) die "export-patches: patches/series lists $file, but no work-tree commit names it" ;; esac
done
say "export-patches: $n patches written to patches/"
