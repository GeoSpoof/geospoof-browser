#!/bin/bash
# Prints publish-steps.md for a release folder (scripts/release.sh writes it there): the
# ready-to-run commands that publish the release on cdn.geospoof.com/browser/, each with what it
# does. Nothing here runs them. Signing the checksums (step 0, scripts/sign-checksums.sh) needs the
# key only the maintainer holds. Every command with the geospoof-prod admin profile, the tag, the
# config/releases.json change and the GitHub Release need the maintainer's go-ahead (AGENTS.md;
# docs/release.md). The release notes come from docs/release-notes/<label slug>.md.
#   scripts/publish-steps.sh <release dir> > <release dir>/publish-steps.md
. "$(dirname "$0")/lib.sh"
dir=${1:?usage: scripts/publish-steps.sh <release dir>}
[ -f "$dir/release.json" ] || die "publish-steps: no release.json in $dir"
python3 - "$dir" "$GSB_REPO" <<'PY'
import json, os, sys
d, repo = sys.argv[1], sys.argv[2]
r = json.load(open(os.path.join(d, "release.json")))
slug, label, bid = r["slug"], r["label"], r["build_id"]
dmg, mar = r["dmg"]["file"], r["mar"]["file"]
tag = f"browser-v{r['firefox_version']}-{r['number']}"
notes_rel = "docs/release-notes/" + label.replace(" ", "-") + ".md"
notes = os.path.join(repo, notes_rel)
prerelease = " --prerelease" if any(w in label.lower() for w in ("alpha", "beta")) else ""
cdn = "https://cdn.geospoof.com/browser"
sign = os.path.join(repo, "scripts", "sign-checksums.sh")
src = sorted(os.listdir(os.path.join(d, "source")))
feed_root = os.path.join(d, "feed", "browser", "update")
feed = sorted(os.path.relpath(os.path.join(p, f), os.path.join(d, "feed"))
              for p, _, fs in os.walk(feed_root) for f in fs)
print(f"""# Publishing {r['product']} {label} (build {bid})

Written by `scripts/publish-steps.sh` from `release.json`. **Nothing here has been run.** Each step
needs the maintainer's go-ahead: step 0 signs the checksums with the key only the maintainer holds,
steps 2-6 write to the production CDN with the `geospoof-prod` admin profile, step 7 changes the
repository, and step 8 publishes the release notes on GitHub. Run them in order, from this folder:

```sh
cd "{os.path.abspath(d)}"
```

Commit `{r['commit']}` ({r['branch']}), Firefox {r['firefox_version']} (app version {r['app_version']}),
channel `{r['update_channel']}`, build target `{r['build_target']}`, notarization app
`{r['notarization']['app']}`, DMG `{r['notarization']['dmg']}`.

## 0. Sign the checksums (the maintainer, in a terminal)

Writes `SHA256SUMS.asc`, the OpenPGP signature over `SHA256SUMS` that `docs/verify-download.md` tells
users to check, after checking that every file `SHA256SUMS` lists is here and matches. gpg asks for
the key's passphrase. The script then verifies the signature against `config/checksum-key.asc` alone
and prints `SHA256SUMS.asc verified`, or one `ERROR` line and leaves no signature.

```sh
"{sign}" .
```

## 1. Sign in and find the CDN bucket (read only)

`cdn.geospoof.com` is the `GeoSpoofGeoTzCdn-prod` stack's CloudFront distribution in front of its S3
bucket. Its default behaviour serves every key in the bucket, so `browser/` needs no CDK change.

```sh
aws sso login --sso-session geospoof-sso
STACK=GeoSpoofGeoTzCdn-prod
BUCKET=$(aws cloudformation describe-stacks --profile geospoof-prod-readonly --stack-name "$STACK" \\
  --query "Stacks[0].Outputs[?starts_with(OutputKey, 'GeoTzCdnBucketName')].OutputValue" --output text)
DIST=$(aws cloudformation describe-stacks --profile geospoof-prod-readonly --stack-name "$STACK" \\
  --query "Stacks[0].Outputs[?starts_with(OutputKey, 'GeoTzCdnDistributionId')].OutputValue" --output text)
case "$BUCKET|$DIST" in
  '|'*|*'|'|*None*|*[[:space:]]*) echo "ERROR step 1: bucket '$BUCKET', distribution '$DIST'; expected one of each, stop here"; BUCKET= DIST= ;;
  *) echo "bucket $BUCKET, distribution $DIST"
     aws s3 ls --profile geospoof-prod-readonly "s3://$BUCKET/browser/" ;;   # expect nothing yet, or earlier releases
esac
```

The output keys carry the hash CDK adds to an output declared inside a construct
(`GeoTzCdnBucketNameF5E31CAD`, `GeoTzCdnDistributionId5D478593` in the synthesized prod template),
so the queries match on the prefix; `GeoTzCdnDistributionId` doesn't match
`GeoTzCdnDistributionDomainName…`. If step 1 prints an `ERROR` line, stop. Every later
command names the values as `${{BUCKET:?…}}` or `${{DIST:?…}}`, so with either one empty that command
fails without running, and the shell you paste into stays open.

## 2. The source archive (MPL-2.0), first

The source of the executable must be public the day the DMG is (MPL-2.0 section 3.2; About and
about:license link `https://geospoof.com/browser/source`). Immutable: a release folder never changes.

```sh
aws s3 cp --profile geospoof-prod --recursive source/ "s3://${{BUCKET:?run step 1}}/browser/source/{slug}/" \\
  --cache-control "public, max-age=31536000, immutable"
```

Files: {", ".join(f"`{f}`" for f in src)}.

## 3. The DMG, the complete update and the signed checksums

The first command checks step 0's signature again, without the private key; every upload below runs
only if it passed, so the DMG and MAR never reach their immutable paths without their checksums.

```sh
SUMS=; "{sign}" --verify . && SUMS=SHA256SUMS
: "${{SUMS:?sign the checksums, step 0}}" && aws s3 cp --profile geospoof-prod "{dmg}" "s3://${{BUCKET:?run step 1}}/browser/releases/{slug}/{dmg}" \\
  --content-type application/x-apple-diskimage --cache-control "public, max-age=31536000, immutable"
: "${{SUMS:?sign the checksums, step 0}}" && aws s3 cp --profile geospoof-prod "{mar}" "s3://${{BUCKET:?run step 1}}/browser/releases/{slug}/{mar}" \\
  --content-type application/octet-stream --cache-control "public, max-age=31536000, immutable"
aws s3 cp --profile geospoof-prod "${{SUMS:?sign the checksums, step 0}}" "s3://${{BUCKET:?run step 1}}/browser/releases/{slug}/SHA256SUMS" \\
  --content-type text/plain --cache-control "public, max-age=31536000, immutable"
aws s3 cp --profile geospoof-prod "${{SUMS:?sign the checksums, step 0}}.asc" "s3://${{BUCKET:?run step 1}}/browser/releases/{slug}/SHA256SUMS.asc" \\
  --content-type application/pgp-signature --cache-control "public, max-age=31536000, immutable"
```

## 4. The stable download link and its checksums

`https://cdn.geospoof.com/browser/{r['product'].replace(' ', '-')}-macOS-arm64.dmg` always serves the newest release
(what geospoof.com/browser links to), and `browser/SHA256SUMS` with `browser/SHA256SUMS.asc` beside it
are the newest release's, which `docs/verify-download.md` checks it against. Short cache, invalidated
in step 6. `$SUMS` is step 3's. The checksums go first and the DMG only if `$SUMS` is set, so the
stable DMG never changes without them.

```sh
aws s3 cp --profile geospoof-prod "${{SUMS:?sign the checksums, step 0}}" "s3://${{BUCKET:?run step 1}}/browser/SHA256SUMS" \\
  --content-type text/plain --cache-control "public, max-age=300"
aws s3 cp --profile geospoof-prod "${{SUMS:?sign the checksums, step 0}}.asc" "s3://${{BUCKET:?run step 1}}/browser/SHA256SUMS.asc" \\
  --content-type application/pgp-signature --cache-control "public, max-age=300"
: "${{SUMS:?sign the checksums, step 0}}" && aws s3 cp --profile geospoof-prod "{dmg}" "s3://${{BUCKET:?run step 1}}/browser/{r['product'].replace(' ', '-')}-macOS-arm64.dmg" \\
  --content-type application/x-apple-diskimage --cache-control "public, max-age=300"
```

## 5. The update feed

One `update.xml` per build id (`scripts/update-feed.sh`): {len(feed) - 1} offering this release to
earlier builds, and one empty for this build. Short cache, so a new release reaches installed copies
within minutes of the invalidation. Upload only after step 3: a feed that points at a missing MAR
fails the download.

```sh
aws s3 cp --profile geospoof-prod --recursive feed/browser/update/ "s3://${{BUCKET:?run step 1}}/browser/update/" \\
  --content-type "text/xml; charset=utf-8" --cache-control "public, max-age=300"
```

Files: {", ".join(f"`{f}`" for f in feed)}.

## 6. Invalidate the short-lived paths, then check

```sh
aws cloudfront create-invalidation --profile geospoof-prod --distribution-id "${{DIST:?run step 1}}" \\
  --paths "/browser/update/*" "/browser/{r['product'].replace(' ', '-')}-macOS-arm64.dmg" "/browser/SHA256SUMS" "/browser/SHA256SUMS.asc"
curl -sSfI "https://cdn.geospoof.com/browser/releases/{slug}/{dmg}" | head -1
curl -sSfI "https://cdn.geospoof.com/browser/releases/{slug}/{mar}" | head -1
curl -sSf "https://cdn.geospoof.com/browser/update/{r['update_channel']}/{r['build_target']}/{bid}/update.xml"
curl -sSf "https://cdn.geospoof.com/browser/releases/{slug}/SHA256SUMS"
curl -sSfI "https://cdn.geospoof.com/browser/releases/{slug}/SHA256SUMS.asc" | head -1
curl -sSf "https://cdn.geospoof.com/browser/SHA256SUMS" | cmp - SHA256SUMS && echo "stable SHA256SUMS is this release's"
```

## 7. Record the release (a PR in GeoSpoof/geospoof-browser, then the tag)

Append this build to `config/releases.json`, so the next release's feed offers it the update:

```json
{json.dumps({"label": label, "build_id": bid, "commit": r["commit"], "slug": slug})}
```

Then, once the tag rulesets are approved (`SECURITY_AND_MAINTENANCE.md`), a signed tag on the
release commit:

```sh
git -C <checkout> tag -s {tag} {r['commit']} -m "{r['product']} {label}"
git -C <checkout> push origin {tag}
```
## 8. The GitHub Release (the release notes)
geospoof.com/changelog/browser shows the `## Highlights` section of each GitHub Release and drops a
release without one (`docs/release.md`, "Release notes"). After the tag is pushed, this publishes
`{notes_rel}` with the download links below added, titled `{r['version']}`{" and marked as a prerelease" if prerelease else ""}.
{"" if os.path.isfile(notes) else f"**`{notes_rel}` isn't in this checkout yet.** Write it from the template in `docs/release.md` and merge it before this step."}
```sh
NOTES="{notes}"
if [ -s "$NOTES" ]; then
  {{ cat "$NOTES"; cat <<'EOF'

## Downloads

- [{dmg}]({cdn}/releases/{slug}/{dmg}), for macOS on Apple silicon, notarized by Apple.
  SHA-256 `{r['dmg']['sha256']}`.
- [SHA256SUMS]({cdn}/releases/{slug}/SHA256SUMS), for the DMG and the update, and its OpenPGP
  signature [SHA256SUMS.asc]({cdn}/releases/{slug}/SHA256SUMS.asc).
  [How to verify a download](https://github.com/GeoSpoof/geospoof-browser/blob/{tag}/docs/verify-download.md).
- The source code, MPL-2.0 ([what it holds](https://geospoof.com/browser/source)): {", ".join(f"[{f}]({cdn}/source/{slug}/{f})" for f in src)}.

Installed copies update themselves.
EOF
  }} > release-notes.md && gh release create "{tag}" --repo GeoSpoof/geospoof-browser --verify-tag{prerelease} \\
    --title "{r['version']}" --notes-file release-notes.md
else
  echo "ERROR step 8: no release notes at $NOTES"
fi
```

## Not covered here

The geospoof.com pages (`/browser`, `/browser/source`, the Terms and Privacy pages the About dialog
links) are in the site repository and need their own change; the legal review's open items are in
`docs/decisions.md`, "Open (the maintainer's)".""")
PY
