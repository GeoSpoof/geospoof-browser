// Copyright (c) 2026 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// The look's files (additions/browser/components/geospoof/look/) are only what is used: every
// @import and relative url() in its stylesheets names a file that is there, and every file there
// is named by a stylesheet (or is a licence).
//   node tests/look/check-assets.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const look = path.resolve(here, "../../additions/browser/components/geospoof/look");
const TOP = "geospoof-look.css";
/**
 * References that point at nothing, on purpose, with the reason. Each is in a kept file that
 * stays unchanged; the rule using it can't match in this browser.
 */
const KNOWN_MISSING = {
  "modules/general_styles/Firefox-UI-Fix/icons/convert-range.svg":
    "Firefox-UI-Fix_icons.css styles #tm-detachTabContext, a Tab Mix Plus menu item, with it; WaveFox cdb4d9c doesn't ship the file and this browser has no such item",
};
const errors = [];
const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else files.push(path.relative(look, p));
  }
})(look);
const used = new Set([TOP]);
const seen = new Set();
const missing = new Set();
function visit(rel) {
  if (seen.has(rel)) return;
  seen.add(rel);
  const css = fs.readFileSync(path.join(look, rel), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const dir = path.posix.dirname(rel);
  for (const m of css.matchAll(/@import\s+(?:url\()?\s*"([^"]+)"/g)) {
    const target = path.posix.normalize(path.posix.join(dir, m[1]));
    used.add(target);
    if (!fs.existsSync(path.join(look, target))) errors.push(`ERROR look-assets: ${rel} imports ${m[1]}, which isn't there`);
    else visit(target);
  }
  for (const m of css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
    const url = m[1];
    if (/^[a-z-]+:/.test(url)) continue;
    const target = path.posix.normalize(path.posix.join(dir, url));
    used.add(target);
    if (!fs.existsSync(path.join(look, target))) {
      if (target in KNOWN_MISSING) missing.add(target);
      else errors.push(`ERROR look-assets: ${rel} names ${url}, which isn't there`);
    }
  }
}
visit(TOP);
for (const known of Object.keys(KNOWN_MISSING)) {
  if (!missing.has(known)) errors.push(`ERROR look-assets: ${known} is listed as known-missing but no longer is; remove it from KNOWN_MISSING`);
}
const unused = files.filter(f => !used.has(f) && !/(^|\/)LICENSE[^/]*$/.test(f));
for (const f of unused) errors.push(`ERROR look-assets: ${f} isn't named by any kept stylesheet; remove it`);
const css = files.filter(f => f.endsWith(".css")).length;
const svg = files.filter(f => f.endsWith(".svg")).length;
for (const e of errors) console.log(e);
console.log(`look-assets: ${css} stylesheets, ${svg} icons, ${files.length - css - svg} licence files; ${missing.size} known-missing reference${missing.size === 1 ? "" : "s"}; ${errors.length ? "FAILED" : "ok"}`);
process.exit(errors.length ? 1 : 0);
