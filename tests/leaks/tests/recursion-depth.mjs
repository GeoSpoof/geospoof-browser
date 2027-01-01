// Copyright (c) 2026 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// recursion-depth (gap rank 8, docs/gap-audit.md): how deep a page's script
// can recurse, compared with stock ESR 153.9.0. A content process's main-thread stack limit is
// measured from the top of its stack, where macOS copies the process's arguments and
// environment, so every byte there is a byte less for script. Mozilla's builds run a crash
// reporter, which adds environment variables and four child-process arguments; the counts that
// barely move between launches (CreepJS's and TorZillaPrint's, and recursion through
// resolvedOptions()) then read about 15-25 calls fewer than in a build without one
// (docs/decisions.md, "Recursion depth: the crash reporter's environment, not the compiler").
//
// Both apps are cloned (APFS clonefile) into one /tmp/gsb-rdepth-* folder at paths of the same
// length, because each app path appears in a content process's arguments about six times. An
// objdir app is measured through the packaged copy beside it (packagedBin), and a clone that isn't
// signed as a bundle is signed ad hoc, as a release is signed.
// Cases, each over LAUNCHES launches of each build:
//   1. Every build: a content process's arguments and environment take as many bytes at the top
//      of its stack as stock ESR's, within STACK_TOP_SLACK (lib/stack-top.py, KERN_PROCARGS2).
//   2. A release build (AppConstants.MOZILLA_OFFICIAL) only: every count that is stable between
//      launches lies within DEPTH_SLACK of stock ESR's range, in the page and in a worker. A
//      development build has no PGO or LTO and its compiled frames differ from Mozilla's (its
//      worker read 14-17 calls deeper than stock's, 2026-12-31), so there the counts are noted.
// Plain recursion and getTimezoneOffset recursion are noted only: they move by thousands between
// launches of one build (docs/decisions.md, 2026-12-27).
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { configure, launch, PLACES, STOCK_ESR } from "../lib/session.mjs";
const LAUNCHES = 3;
/** Bytes two content processes' stack tops may differ by: machname's random digit count and pid
 * digits move a stock ESR process by a few bytes each launch; under half the 46-62 bytes one call
 * of the stable counts takes. */
const STACK_TOP_SLACK = 32;
/** Calls outside stock ESR's measured range a stable count may be: what STACK_TOP_SLACK can move. */
const DEPTH_SLACK = 2;
const STABLE = ["creep", "tzp", "resolvedOptions", "workerCreep", "workerTzp"];
const stackTop = path.join(path.dirname(new URL(import.meta.url).pathname), "../lib/stack-top.py");
const appOf = bin => path.resolve(bin, "../../..");
/**
 * The packaged app for `bin`. An objdir's dist app (its Info.plist names the objdir) gives its
 * content processes other arguments than a packaged one (-sbTestingReadPath for the tree and the
 * objdir, no -greomni or -appomni), so the packaged copy `mach package` stages beside it,
 * <objdir>/dist/<app name>/<App>.app, is measured instead. Null when there is none.
 */
function packagedBin(bin) {
  let obj = "";
  try {
    obj = execFileSync("plutil", ["-extract", "MozillaDeveloperObjPath", "raw", path.join(appOf(bin), "Contents/Info.plist")], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {}
  if (!obj) return bin;
  const dist = path.join(obj, "dist");
  for (const d of fs.readdirSync(dist)) {
    const app = path.join(dist, d, path.basename(appOf(bin)));
    if (d !== path.basename(appOf(bin)) && fs.existsSync(path.join(app, path.relative(appOf(bin), bin)))) {
      return path.join(app, path.relative(appOf(bin), bin));
    }
  }
  return null;
}
/** Clones both apps into `dir` at app paths of equal length; returns the two binaries. */
function clonePair(dir, ours, stock) {
  const [a, b] = [appOf(ours), appOf(stock)].map(p => path.basename(p));
  const pad = Math.max(1, 1 + b.length - a.length);
  const oursApp = path.join(dir, "o".repeat(pad), a);
  const stockApp = path.join(dir, "s".repeat(pad + a.length - b.length), b);
  for (const [from, to] of [[appOf(ours), oursApp], [appOf(stock), stockApp]]) {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    execFileSync("cp", ["-cR", from, to]);
  }
  // A bundle mach package staged is unsigned as a bundle (only its binaries are linker-signed),
  // and macOS then leaves out _NS_SAFE_APERTURE_COMPATIBILITY_MODES (measured 2026-12-31), which
  // a signed release gets with B15. The clone is signed ad hoc so it starts as a release does.
  const id = execFileSync("plutil", ["-extract", "CFBundleIdentifier", "raw", path.join(oursApp, "Contents/Info.plist")], { encoding: "utf8" }).trim();
  const signature = spawnSync("codesign", ["-dv", oursApp], { encoding: "utf8" }).stderr;
  const resigned = !signature.split("\n").includes(`Identifier=${id}`);
  if (resigned) {
    execFileSync("codesign", ["-f", "-s", "-", oursApp], { stdio: "ignore" });
  }
  return { ours: path.join(oursApp, path.relative(appOf(ours), ours)), stock: path.join(stockApp, path.relative(appOf(stock), stock)), resigned };
}
/** Stack-top bytes of each web content process the browser started (`-isForBrowser … tab`). */
function contentStackTops(browser) {
  const ps = execFileSync("ps", ["-axww", "-o", "pid=,ppid=,command="], { encoding: "utf8" });
  const pids = ps.split("\n").map(l => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter(m => m && Number(m[2]) === browser.proc.pid && / -isForBrowser .* tab$/.test(m[3])).map(m => m[1]);
  if (!pids.length) return [];
  const out = JSON.parse(execFileSync("python3", [stackTop, ...pids], { encoding: "utf8" }));
  return pids.map(p => out[p]?.bytes).filter(n => typeof n === "number");
}
async function measure(ctx, bin, kind) {
  const { browser, bidi } = await launch(ctx, { bin, kind });
  try {
    let official = null;
    if (kind === "geospoof") {
      const addon = await configure(ctx, "recursion-depth", bidi, { main: PLACES.tokyo });
      if (!addon) return null;
      official = await bidi.evaluate(addon.chrome, `ChromeUtils.importESModule("resource://gre/modules/AppConstants.sys.mjs").AppConstants.MOZILLA_OFFICIAL`);
    }
    const tab = await bidi.newTab();
    await bidi.navigate(tab, `http://b.test:${ctx.server.address().port}/probe.html`);
    const depth = JSON.parse(await bidi.evaluate(tab, "window.recursion()"));
    const tops = contentStackTops(browser).sort((x, y) => x - y);
    await bidi.cmd("browsingContext.close", { context: tab });
    return { depth, stackTop: tops.length ? tops[Math.floor(tops.length / 2)] : null, official };
  } finally {
    await browser.stop();
  }
}
export async function run(ctx) {
  const cases = [];
  const surfaces = {};
  const check = (name, ok, detail) => {
    cases.push({ name, ok: !!ok, detail });
    if (!ok) ctx.log(`case failed: ${name}: ${detail}`);
  };
  if (!fs.existsSync(STOCK_ESR)) {
    ctx.error("recursion-depth", "setup", `no stock Firefox ESR at ${STOCK_ESR}`);
    return { cases, surfaces, setupFailed: true };
  }
  const measured = packagedBin(ctx.bin);
  if (!measured) {
    ctx.error("recursion-depth", "setup", `${appOf(ctx.bin)} is an objdir app with no packaged copy beside it (run mach package)`);
    return { cases, surfaces, setupFailed: true };
  }
  if (measured !== ctx.bin) ctx.note(`measured the packaged app ${appOf(measured)}`);
  const dir = fs.mkdtempSync("/tmp/gsb-rdepth-");
  ctx.onExit(() => fs.rmSync(dir, { recursive: true, force: true }));
  try {
    const { ours, stock, resigned } = clonePair(dir, measured, STOCK_ESR);
    if (resigned) ctx.note("the clone of the app, unsigned as a bundle, was signed ad hoc");
    const runs = { ours: [], stock: [] };
    const launches = ctx.quick ? 2 : LAUNCHES;
    for (let i = 0; i < launches; i++) {
      runs.stock.push(await measure(ctx, stock, "stock ESR"));
      const r = await measure(ctx, ours, "geospoof");
      if (!r) return { cases, surfaces, setupFailed: true };
      runs.ours.push(r);
    }
    const official = runs.ours.every(r => r.official === true);
    const tops = k => runs[k].map(r => r.stackTop);
    const diffs = runs.ours.map((r, i) => (r.stackTop ?? NaN) - (runs.stock[i].stackTop ?? NaN));
    check(
      `a content process's arguments and environment are as long as stock ESR's (within ${STACK_TOP_SLACK} bytes)`,
      diffs.every(d => Math.abs(d) <= STACK_TOP_SLACK),
      `stack-top bytes ours ${tops("ours").join(", ")}, stock ${tops("stock").join(", ")}`
    );
    const values = (k, m) => runs[k].map(r => r.depth[m]);
    const ranges = STABLE.map(m => {
      const s = values("stock", m);
      const o = values("ours", m);
      const [lo, hi] = [Math.min(...s), Math.max(...s)];
      return { m, ok: o.every(v => typeof v === "number" && v >= lo - DEPTH_SLACK && v <= hi + DEPTH_SLACK), text: `${m} ours ${o.join("/")}, stock ${s.join("/")}` };
    });
    const depthText = ranges.map(r => r.text).join("; ");
    if (official) {
      check(`stable recursion depths within ${DEPTH_SLACK} of stock ESR's range (release build)`, ranges.every(r => r.ok), depthText);
    } else {
      ctx.note(`development build: stable depths not asserted (compiled frames differ from Mozilla's): ${depthText}`);
    }
    ctx.note(`noisy depths: plain ours ${values("ours", "plain").join("/")}, stock ${values("stock", "plain").join("/")}; getTimezoneOffset ours ${values("ours", "getTimezoneOffset").join("/")}, stock ${values("stock", "getTimezoneOffset").join("/")}`);
    const ok = cases.every(c => c.ok);
    surfaces["recursion-depth"] = {
      measured: ok ? "spoofed" : "known-gap",
      value: `${official ? "release" : "development"} build; stack-top bytes ours/stock ${tops("ours").join(",")} / ${tops("stock").join(",")}; ${depthText}`,
    };
    return { cases, surfaces, runs };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
