#!/bin/bash
# Checks that no file under the given paths contains the Safe Browsing API key (docs/decisions.md,
# 2026-12-28, "The key never leaves the key file and the objdir"). Prints only how many files hold
# it and their names, never the key. Exits 1 when any file does.
#   scripts/check-key-absent.sh <path>...
#   git diff main | scripts/check-key-absent.sh -     text that isn't a file (a diff, a PR body)
# The key file is GSB_SAFEBROWSING_KEYFILE (default ~/.config/geospoof-browser/safebrowsing.key);
# with no key file there is nothing to find, and it says so and exits 0.
. "$(dirname "$0")/lib.sh"
keyfile=${GSB_SAFEBROWSING_KEYFILE-"$HOME/.config/geospoof-browser/safebrowsing.key"}
[ "$#" -gt 0 ] || die "key-scan: no path given"
for path in "$@"; do
  [ "$path" = - ] || [ -e "$path" ] || die "key-scan: $path does not exist"
done
if [ -z "$keyfile" ] || [ ! -s "$keyfile" ]; then
  say "key-scan: no key file, nothing to check"
  exit 0
fi
# The pattern is the key with its whitespace (a trailing newline) removed, handed to grep through a
# pipe so it is never written to another file or put on a command line.
[ -n "$(tr -d '[:space:]' <"$keyfile")" ] || die "key-scan: key file $keyfile has no key"
found=$( { grep -rlF -f <(tr -d '[:space:]' <"$keyfile"; printf '\n') -- "$@" 2>>"$GSB_LOG" || true; } |
  sed 's/^(standard input)$/stdin/')
if [ -z "$found" ]; then count=0; else count=$(printf '%s\n' "$found" | wc -l | tr -d ' '); fi
say "key-scan: $count files contain the key"
if [ "$count" -gt 0 ]; then
  printf '%s\n' "$found"
  die "key-scan: the key is in $count files"
fi
