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
// E18 and B16 close most of that, not all: a fixed build still reads a few calls off stock's in
// every launch, from +1 to -4 depending on the build (docs/decisions.md, 2027-01-01 and
// 2027-01-02), so the surface stays a known gap and the cases check that the residual stays that
// small, which a return of the old gap fails.
//
// Both apps are cloned (APFS clonefile) into one /tmp/gsb-rdepth-* folder at paths of the same
// length, because each app path appears in a content process's arguments about six times. An
// objdir app is measured through the packaged copy beside it (packagedBin), and a clone that isn't
// signed as a bundle is signed ad hoc, as a release is signed.
// Cases, each over LAUNCHES launches of each build:
//   1. Every build: a content process's arguments and environment take as many bytes at the top
//      of its stack as stock ESR's, within STACK_TOP_SLACK (lib/stack-top.py, KERN_PROCARGS2).
//   2. A release build (AppConstants.MOZILLA_OFFICIAL) only: every count that is stable between
//      launches lies within its DEPTH_SLACK of stock ESR's range, in the page and in a worker. A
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
/**
 * Calls outside stock ESR's range over LAUNCHES launches each stable count may read. The page's
 * counts move with the build, not the source: two release builds with the same engine patches
 * (E18 and B16) read CreepJS and TorZillaPrint 1 call more (2027-01-01) and 3-4 fewer (build 20270102021727),
 * a fixed 165-215 bytes of the content process's main-thread stack that padding stock ESR's
 * environment by the same bytes reproduced (docs/decisions.md, 2027-01-02). resolvedOptions moves
 * by up to 5 calls between launches of one build (3 below stock's range in a full suite, 2 above
 * it through LaunchServices, 2027-01-01). The workers read 1 call fewer or equal in every
 * build. The build without E18 read CreepJS 15, TorZillaPrint 20 and resolvedOptions 12-21 calls
 * over (2026-12-31 23:05:56Z), so each bound fails that gap.
 */
const DEPTH_SLACK = { creep: 5, tzp: 5, resolvedOptions: 5, workerCreep: 2, workerTzp: 2 };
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
  // a signed release gets with B16. The clone is signed ad hoc so it starts as a release does.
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
  if (measured !== ctx.bin) ctx.note(`measured the packaged app ${path.relative(path.dirname(path.dirname(appOf(ctx.bin))), appOf(measured))}`);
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
      return { m, ok: o.every(v => typeof v === "number" && v >= lo - DEPTH_SLACK[m] && v <= hi + DEPTH_SLACK[m]), text: `${m} ours ${o.join("/")}, stock ${s.join("/")}` };
    });
    const depthText = ranges.map(r => r.text).join("; ");
    if (official) {
      check(`stable recursion depths within the measured residual of stock ESR's range (release build: ${STABLE.map(m => `${m} ${DEPTH_SLACK[m]}`).join(", ")} calls)`, ranges.every(r => r.ok), depthText);
    } else {
      ctx.note(`development build: stable depths not asserted (compiled frames differ from Mozilla's): ${depthText}`);
    }
    ctx.note(`noisy depths: plain ours ${values("ours", "plain").join("/")}, stock ${values("stock", "plain").join("/")}; getTimezoneOffset ours ${values("ours", "getTimezoneOffset").join("/")}, stock ${values("stock", "getTimezoneOffset").join("/")}`);
    // Never "spoofed": 3 launches can't show the counts are stock's, and 12 showed they aren't
    // (docs/decisions.md, 2027-01-01). The cases above fail if the residual grows.
    surfaces["recursion-depth"] = {
      measured: "known-gap",
      value: `${official ? "release" : "development"} build; stack-top bytes ours/stock ${tops("ours").join(",")} / ${tops("stock").join(",")}; ${depthText}`,
    };
    return { cases, surfaces, runs };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
