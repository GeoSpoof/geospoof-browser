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
//
// Surface language-list-unlocalized: for a place whose language Firefox isn't translated into,
// the reference is Mozilla's English (British) build on a Mac set to English with the place's
// region (docs/decisions.md, 2026-12-30, "Languages Firefox isn't translated into use the English
// (British) build with the place's language added"): Nairobi sw-KE with Swahili added in Settings ▸
// Language (intl.accept_languages as that dialog writes it, browser/components/preferences/dialogs/
// languages.js addLanguage: lowercased, the new language first), and Manila fil-PH with no change,
// because the dialog doesn't offer Filipino (no fil.accept in language.properties).
import { configure, engineIdentity, launch, PLACES, REFERENCES } from "../lib/session.mjs";
import { FIELDS, probe } from "./language-parity.mjs";
import fs from "node:fs";
const REGIONAL = "language-list-regional-fallback";
const UNLOCALIZED = "language-list-unlocalized";
/**
 * place, the tag the extension gives its country, the reference build, the Mac's region, and the
 * surface. Unlocalized places also give the Mac's language, the reference's prefs, its
 * navigator.language, and the Intl locale the engine gives the identity once the rule applies.
 */
const CASES = [
  { place: "sydney", tag: "en-AU", ref: "en-GB", appleLocale: "en_AU", surface: REGIONAL },
  { place: "bogota", tag: "es-CO", ref: "es-MX", appleLocale: "es_CO", surface: REGIONAL },
  { place: "malabo", tag: "es-GQ", ref: "es-ES", appleLocale: "es_GQ", surface: REGIONAL },
  { place: "luanda", tag: "pt-AO", ref: "pt-PT", appleLocale: "pt_AO", surface: REGIONAL },
  { place: "hongKong", tag: "zh-HK", ref: "zh-TW", appleLocale: "zh_HK", surface: REGIONAL },
  { place: "mariehamn", tag: "sv-AX", ref: "sv-SE", appleLocale: "sv_AX", surface: REGIONAL },
  { place: "longyearbyen", tag: "nb-SJ", ref: "nb-NO", appleLocale: "nb_SJ", surface: REGIONAL },
  {
    place: "nairobi", tag: "sw-KE", ref: "en-GB", appleLanguage: "en-KE", appleLocale: "en_KE", surface: UNLOCALIZED,
    prefs: { "intl.accept_languages": "sw,en-gb,en" }, refLanguage: "sw", locale: "en-KE",
  },
  { place: "manila", tag: "fil-PH", ref: "en-GB", appleLanguage: "en-PH", appleLocale: "en_PH", surface: UNLOCALIZED, locale: "en-PH" },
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
  const listDiffs = { [REGIONAL]: [], [UNLOCALIZED]: [] };
  const intl = { [REGIONAL]: [], [UNLOCALIZED]: [] };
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
        args: ["-AppleLanguages", `(${c.appleLanguage ?? c.tag})`, "-AppleLocale", c.appleLocale],
        extraPrefs: c.prefs ?? {},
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
        // The extension's tag, or (unlocalized places) the locale the engine's rule gives it.
        const first = identity?.locale ?? identity?.languages?.[0];
        if (first !== c.tag && !(c.locale && first === c.locale)) {
          ctx.error("regional-language-parity", "setup", `${label}: the engine's identity is ${JSON.stringify(identity?.languages)} (locale ${identity?.locale ?? "none"}), not ${c.tag}${c.locale ? ` or ${c.locale}` : ""}`);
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
    const refLanguage = c.refLanguage ?? c.ref;
    check(`${label}: the ${c.ref} build reads ${place.tz} and navigator.language ${refLanguage}`, ref.page.tz === place.tz && ref.page.language === refLanguage, `zone ${ref.page.tz}, navigator.language ${ref.page.language}`);
    check(`${label}: GeoSpoof Browser's page and worker read ${place.tz}`, ours.page.tz === place.tz && ours.worker.tz === place.tz, `page ${ours.page.tz}, worker ${ours.worker.tz}`);
    check(`${label}: every field was read in both builds`, Object.values(FIELDS).every(f => f(ref) != null && f(ours) != null), JSON.stringify({ ref, ours }));
    for (const [name, read] of Object.entries(FIELDS)) {
      const a = JSON.stringify(read(ref));
      const b = JSON.stringify(read(ours));
      if (INTL_FIELDS.has(name)) {
        intl[c.surface].push(`${label} ${name}: ${c.ref} ${a}, ours ${b}`);
        if (a !== b) ctx.note(`${label}: ${name} differs from the ${c.ref} build's (${a}, GeoSpoof Browser ${b}); the Intl locale is the identity's own tag by decision`);
        continue;
      }
      check(`${label}: ${name} equals the ${c.ref} build's`, a === b, `${c.ref} ${a}, GeoSpoof Browser ${b}`);
      if (a !== b) listDiffs[c.surface].push(`${label} ${name}: ${c.ref} ${a}, GeoSpoof Browser ${b}`);
    }
  }
  const listFields = Object.keys(FIELDS).length - INTL_FIELDS.size;
  for (const surface of [REGIONAL, UNLOCALIZED]) {
    const these = results.filter(r => r.surface === surface);
    const diffs = listDiffs[surface];
    const intlEqual = these.filter(r => [...INTL_FIELDS].every(n => JSON.stringify(FIELDS[n](r.ref)) === JSON.stringify(FIELDS[n](r.ours)))).length;
    surfaces[surface] = {
      measured: diffs.length === 0 ? "spoofed" : "known-gap",
      value: `${diffs.length === 0
        ? `${listFields} list fields equal the reference's in all ${these.length} places: ${these.map(r => `${r.tag} ${JSON.stringify(r.ours.page.languages)}`).join(", ")}`
        : `${diffs.length} of ${listFields * these.length} list fields differ: ${diffs.join("; ")}`}. Intl (not part of the surface, decision): equal in ${intlEqual} of ${these.length} places; ${intl[surface].join("; ")}`,
    };
  }
  return { cases, surfaces, results };
}
