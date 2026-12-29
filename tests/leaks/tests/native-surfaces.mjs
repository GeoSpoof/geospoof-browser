// Copyright (c) 2026 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// native-surfaces (blueprint section 8): the APIs GeoSpoof changes look and behave like
// Firefox's own. Function.prototype.toString of each is compared with stock ESR 153.9.0's; the
// recursion depth at which calling one throws (a JavaScript wrapper adds frames) and the cost of
// a call are compared with GeoSpoof Browser's own figures with GeoSpoof off, because a local
// build and Mozilla's optimised release differ in speed for reasons that have nothing to do with
// GeoSpoof. Recursion depth is recorded for comparison but not asserted (too noisy here).
// No moz-extension:, resource: or chrome: URL may show up in a page's resources,
// scripts or error stacks.
import { configure, launch, PLACES, STOCK_ESR } from "../lib/session.mjs";
import fs from "node:fs";

/** A call with GeoSpoof on may cost at most this many times the call with it off. */
const MAX_COST_RATIO = 2;

async function read(ctx, bidi, host = "b.test") {
  const tab = await bidi.newTab();
  await bidi.navigate(tab, `http://${host}:${ctx.server.address().port}/probe.html`);
  const out = JSON.parse(await bidi.evaluate(tab, "window.native()"));
  out.zone = JSON.parse(await bidi.evaluate(tab, "window.quick()")).tz;
  await bidi.cmd("browsingContext.close", { context: tab });
  return out;
}

export async function run(ctx) {
  const cases = [];
  const surfaces = {};
  const check = (name, ok, detail) => {
    cases.push({ name, ok: !!ok, detail });
    if (!ok) ctx.log(`case failed: ${name}: ${detail}`);
  };
  if (!fs.existsSync(STOCK_ESR)) {
    ctx.error("native-surfaces", "setup", `no stock Firefox ESR at ${STOCK_ESR}`);
    return { cases, surfaces, setupFailed: true };
  }
  let stock, on, off;
  {
    const { browser, bidi } = await launch(ctx, { bin: STOCK_ESR, kind: "stock ESR" });
    try {
      stock = await read(ctx, bidi);
    } finally {
      await browser.stop();
    }
  }
  {
    const { browser, bidi } = await launch(ctx);
    try {
      const addon = await configure(ctx, "native-surfaces", bidi, { main: PLACES.tokyo });
      if (!addon) return { cases, surfaces, setupFailed: true };
      on = await read(ctx, bidi);
      check("GeoSpoof on: the page is in the spoofed zone", on.zone === PLACES.tokyo.tz, on.zone);
      await addon.send({ type: "SET_PROTECTION_STATUS", payload: { enabled: false } });
      off = await read(ctx, bidi);
      check("GeoSpoof off: the page is in the real zone", off.zone === ctx.systemZone, off.zone);
    } finally {
      await browser.stop();
    }
  }
  const toStringDiffs = Object.keys(stock.toString).filter(k => stock.toString[k] !== on.toString[k]);
  check("Function.prototype.toString equals stock ESR", toStringDiffs.length === 0, toStringDiffs.length ? toStringDiffs.map(k => `${k}: ${on.toString[k]}`).join("; ") : `${Object.keys(stock.toString).length} functions`);
  // Recursion depth is reported, not asserted (docs/decisions.md, 2026-12-27): between two
  // launches of the same build it moved 9% for plain recursion and 2.6% for getTimezoneOffset,
  // more than a wrapper's extra frame could change it, so a threshold would test the noise.
  ctx.note(`recursion depth: on ${JSON.stringify(on.stackDepth)}, off ${JSON.stringify(off.stackDepth)}, stock ${JSON.stringify(stock.stackDepth)}`);
  const cost = Object.keys(off.callNs).map(k => [k, on.callNs[k] / Math.max(1, off.callNs[k])]);
  const costBad = cost.filter(([, r]) => r > MAX_COST_RATIO);
  check(`call cost with GeoSpoof on within ${MAX_COST_RATIO}x of off`, costBad.length === 0, `on ${JSON.stringify(on.callNs)} ns, off ${JSON.stringify(off.callNs)} ns, stock ${JSON.stringify(stock.callNs)} ns`);
  check("no extension, resource: or chrome: URL in the page", on.extensionUrls.length === 0, on.extensionUrls.join(", ") || "none");
  const ok = cases.every(c => c.ok);
  surfaces["native-surfaces"] = {
    measured: ok ? "spoofed" : "known-gap",
    value: `toString ${toStringDiffs.length ? `differs for ${toStringDiffs.join(", ")}` : "equals stock"}; depth on/off ${JSON.stringify(on.stackDepth)} / ${JSON.stringify(off.stackDepth)}; call ns on/off ${JSON.stringify(on.callNs)} / ${JSON.stringify(off.callNs)}; extension URLs ${on.extensionUrls.length}`,
  };
  return { cases, surfaces, stock, on, off };
}
