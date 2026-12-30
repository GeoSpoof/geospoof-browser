// Copyright (c) 2026 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// regional-language-parity (docs/gap-audit.md rank 3): for a place whose language Mozilla ships Firefox
// in, but not for that region, GeoSpoof Browser with the language "match" reports the language
// list of Mozilla's build in the same language (docs/decisions.md, 2026-12-28, "Regional tags use
// a Mozilla build in the same language"): Sydney en-AU as en-GB, Bogotá es-CO as es-MX, Malabo
// es-GQ as es-ES, Luanda pt-AO as pt-PT, Hong Kong zh-HK as zh-TW, Mariehamn sv-AX as sv-SE,
// Longyearbyen nb-SJ as nb-NO. Each reference is launched with TZ set to the place's zone and the
// Mac's language and region emulated for its process (-AppleLanguages, -AppleLocale), as someone
// living there would run it. The fields are language-parity's: navigator.language(s) and the Intl
// default locale in the page and a dedicated worker, and the Accept-Language of the navigation and
// of a fetch() from each. The Intl locale stays the identity's own first tag by decision; it is
// compared and reported, and doesn't decide the surface.
import { configure, engineIdentity, launch, PLACES, REFERENCES } from "../lib/session.mjs";
import { FIELDS, probe } from "./language-parity.mjs";
import fs from "node:fs";
/** place, the tag the extension gives its country, the reference build, the Mac's region. */
const CASES = [
  { place: "sydney", tag: "en-AU", ref: "en-GB", appleLocale: "en_AU" },
  { place: "bogota", tag: "es-CO", ref: "es-MX", appleLocale: "es_CO" },
  { place: "malabo", tag: "es-GQ", ref: "es-ES", appleLocale: "es_GQ" },
  { place: "luanda", tag: "pt-AO", ref: "pt-PT", appleLocale: "pt_AO" },
  { place: "hongKong", tag: "zh-HK", ref: "zh-TW", appleLocale: "zh_HK" },
  { place: "mariehamn", tag: "sv-AX", ref: "sv-SE", appleLocale: "sv_AX" },
  { place: "longyearbyen", tag: "nb-SJ", ref: "nb-NO", appleLocale: "nb_SJ" },
];
const INTL_FIELDS = new Set(["page Intl locale", "worker Intl locale"]);
export async function run(ctx) {
  const cases = [];
  const surfaces = {};
  const check = (name, ok, detail) => {
    cases.push({ name, ok: !!ok, detail });
    if (!ok) ctx.log(`case failed: ${name}: ${detail}`);
  };
  const missing = CASES.map(c => REFERENCES[c.ref]).filter(bin => !fs.existsSync(bin));
  if (missing.length) {
    ctx.error("regional-language-parity", "setup", `no reference build at ${missing.join(", ")}; run scripts/fetch-references.sh`);
    return { cases, surfaces, setupFailed: true };
  }
  const listDiffs = [];
  const intl = [];
  const results = [];
  for (const c of CASES) {
    const place = PLACES[c.place];
    const label = `${place.name.city} ${c.tag}`;
    let ref, ours;
    {
      const { browser, bidi } = await launch(ctx, {
        bin: REFERENCES[c.ref],
        kind: `${c.ref} ESR`,
        env: { TZ: place.tz },
        args: ["-AppleLanguages", `(${c.tag})`, "-AppleLocale", c.appleLocale],
      });
      try {
        ref = await probe(ctx, bidi, `ref-${c.tag}`);
      } finally {
        await browser.stop();
      }
    }
    {
      const { browser, bidi } = await launch(ctx);
      try {
        const addon = await configure(ctx, "regional-language-parity", bidi, { main: place, locale: { mode: "match" } });
        if (!addon) return { cases, surfaces, setupFailed: true };
        const port = ctx.server.address().port;
        const identity = await engineIdentity(bidi, addon.chrome, `http://b.test:${port}/`);
        const first = identity?.locale ?? identity?.languages?.[0];
        if (first !== c.tag) {
          ctx.error("regional-language-parity", "setup", `${label}: the engine's identity is ${JSON.stringify(identity?.languages)} (locale ${identity?.locale ?? "none"}), not ${c.tag}`);
          return { cases, surfaces, setupFailed: true };
        }
        ours = await probe(ctx, bidi, `geospoof-${c.tag}`);
      } finally {
        await browser.stop();
      }
    }
    ctx.log(`regional-language-parity: ${label}: ${c.ref} ESR ${JSON.stringify(ref)}`);
    ctx.log(`regional-language-parity: ${label}: GeoSpoof Browser ${JSON.stringify(ours)}`);
    results.push({ ...c, ref, ours });
    check(`${label}: the ${c.ref} build reads ${place.tz} and navigator.language ${c.ref}`, ref.page.tz === place.tz && ref.page.language === c.ref, `zone ${ref.page.tz}, navigator.language ${ref.page.language}`);
    check(`${label}: GeoSpoof Browser's page and worker read ${place.tz}`, ours.page.tz === place.tz && ours.worker.tz === place.tz, `page ${ours.page.tz}, worker ${ours.worker.tz}`);
    check(`${label}: every field was read in both builds`, Object.values(FIELDS).every(f => f(ref) != null && f(ours) != null), JSON.stringify({ ref, ours }));
    for (const [name, read] of Object.entries(FIELDS)) {
      const a = JSON.stringify(read(ref));
      const b = JSON.stringify(read(ours));
      if (INTL_FIELDS.has(name)) {
        intl.push(`${label} ${name}: ${c.ref} ${a}, ours ${b}`);
        if (a !== b) ctx.note(`${label}: ${name} differs from the ${c.ref} build's (${a}, GeoSpoof Browser ${b}); the Intl locale is the identity's own tag by decision`);
        continue;
      }
      check(`${label}: ${name} equals the ${c.ref} build's`, a === b, `${c.ref} ${a}, GeoSpoof Browser ${b}`);
      if (a !== b) listDiffs.push(`${label} ${name}: ${c.ref} ${a}, GeoSpoof Browser ${b}`);
    }
  }
  const listFields = Object.keys(FIELDS).length - INTL_FIELDS.size;
  const intlEqual = results.filter(r => [...INTL_FIELDS].every(n => JSON.stringify(FIELDS[n](r.ref)) === JSON.stringify(FIELDS[n](r.ours)))).length;
  surfaces["language-list-regional-fallback"] = {
    measured: listDiffs.length === 0 ? "spoofed" : "known-gap",
    value: `${listDiffs.length === 0
      ? `${listFields} list fields equal the reference's in all ${CASES.length} places: ${results.map(r => `${r.tag} ${JSON.stringify(r.ours.page.languages)}`).join(", ")}`
      : `${listDiffs.length} of ${listFields * CASES.length} list fields differ: ${listDiffs.join("; ")}`}. Intl (not part of the surface, decision): equal in ${intlEqual} of ${CASES.length} places; ${intl.join("; ")}`,
  };
  return { cases, surfaces, results };
}
