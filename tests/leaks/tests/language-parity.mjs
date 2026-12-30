// Copyright (c) 2026 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// language-parity (docs/gap-audit.md rank 3): GeoSpoof Browser at Tokyo with the language "match"
// reports the language list Mozilla's Japanese Firefox ESR 153.9.0 reports (R1, launched with
// TZ=Asia/Tokyo): navigator.language, navigator.languages and the Intl default locale in the
// page (no lang attribute) and in a new dedicated worker, and the Accept-Language the server saw
// for the page's navigation, the page's fetch() and the worker's fetch().
//
// On the same page (docs/gap-audit.md ranks 9 and 10): the width of unlabelled Japanese text in
// sans-serif, system-ui and a canvas's default font, which shows the CJK fallback font, and the
// order an xsl:sort without lang gives a list whose English and Japanese collations differ. Stock
// English ESR (TZ=Asia/Tokyo) is read too: each of those comparisons needs R1 to differ from it,
// or it can't tell the languages apart on this Mac and fails.
//
// Strings the browser writes into pages (docs/gap-audit.md rank 1; server.mjs browserStrings()), at
// Tokyo against R1 and at Paris against Mozilla's French ESR 153.9.0 (TZ=Europe/Paris, the Mac's
// language and region emulated with -AppleLanguages '(fr-FR)' -AppleLocale fr_FR): the
// .properties strings (browser-strings-properties), the date and time widgets' widths
// (ua-widget-locale) and the Fluent strings (browser-strings-fluent). Each surface is spoofed only
// when both places equal their reference and each reference differs from stock English. The
// French build's language list and Intl locale are reported in the values, not compared.
//
// The default speech voice (docs/gap-audit.md rank 5, speech-default-voice): the name and lang of
// the voice speechSynthesis.getVoices() marks default, at Tokyo against R1b (R1 launched with the
// Mac's language and region Japanese, -AppleLanguages '(ja-JP)' -AppleLocale ja_JP, a launch of its
// own) and at Paris against the French ESR. The voice names (speech-voice-names) are compared the
// same way: macOS names voices in the language of the build, so they are reported as their own surface.
import { configure, JA_REFERENCE, launch, PLACES, REFERENCES, STOCK_ESR } from "../lib/session.mjs";
import fs from "node:fs";

/** The fields compared, each read from one launch's result (regional-language-parity reuses them). */
export const FIELDS = {
  "page navigator.language": r => r.page.language,
  "page navigator.languages": r => r.page.languages,
  "page Intl locale": r => r.page.intlLocale,
  "worker navigator.language": r => r.worker.language,
  "worker navigator.languages": r => r.worker.languages,
  "worker Intl locale": r => r.worker.intlLocale,
  "navigation Accept-Language": r => r.navigation,
  "page fetch() Accept-Language": r => r.page.acceptLanguage,
  "worker fetch() Accept-Language": r => r.worker.acceptLanguage,
};
/** Unlabelled Japanese text's width, surface unlabelled-cjk-font. */
const FONT_FIELDS = {
  "sans-serif Japanese width": r => r.cjkFont?.sansSerif,
  "system-ui Japanese width": r => r.cjkFont?.systemUi,
  "canvas default font Japanese width": r => r.cjkFont?.canvas,
};
/** The xsl:sort order, surface xslt-sort-language. */
const SORT_FIELDS = { "xsl:sort order": r => r.xsltSort };
/** Mozilla's .properties strings a page can read, surface browser-strings-properties. */
const PROPERTIES_FIELDS = {
  "validationMessage (8 constraints)": r => r.strings?.validation,
  "submit, reset, file and <details> widths": r => r.strings?.widths,
  "image document title": r => r.strings?.imageTitle,
  "invalid image alt text": r => r.strings?.invalidImageAlt,
  "XML parse error": r => r.strings?.xmlParseError,
  "deprecation reports": r => r.strings?.reporting,
};
/** The date and time widgets' layout, surface ua-widget-locale. */
const WIDGET_FIELDS = { "time and datetime-local widths": r => r.strings?.widgets };
/** Mozilla's Fluent strings a page can read, surface browser-strings-fluent. */
const FLUENT_FIELDS = {
  "XSLT error document": r => r.strings?.xsltError,
  "XML pretty-print height": r => r.strings?.prettyPrintHeight,
};

/** The speech voices a new tab gets, as [name, lang, default] (server.mjs window.voices()). */
export async function readVoices(ctx, bidi, tag) {
  const port = ctx.server.address().port;
  const tab = await bidi.newTab();
  await bidi.navigate(tab, `http://b.test:${port}/probe.html?lp=voices-${tag}`);
  return JSON.parse(await bidi.evaluate(tab, "window.voices()"));
}
/** Open the probe page in a new tab and read window.languages(), plus the navigation's Accept-Language. */
export async function probe(ctx, bidi, tag) {
  const port = ctx.server.address().port;
  const tab = await bidi.newTab();
  await bidi.navigate(tab, `http://b.test:${port}/probe.html?lp=${tag}`);
  const r = JSON.parse(await bidi.evaluate(tab, "window.languages()"));
  r.navigation = ctx.server.pageLoads.find(p => p.lp === tag)?.acceptLanguage ?? null;
  r.strings = JSON.parse(await bidi.evaluate(tab, "window.browserStrings()"));
  return r;
}

export async function run(ctx) {
  const cases = [];
  const surfaces = {};
  const check = (name, ok, detail) => {
    cases.push({ name, ok: !!ok, detail });
    if (!ok) ctx.log(`case failed: ${name}: ${detail}`);
  };
  if (!fs.existsSync(JA_REFERENCE) || !fs.existsSync(REFERENCES.fr)) {
    ctx.error("language-parity", "setup", `no Japanese (R1) or French Firefox ESR reference at ${JA_REFERENCE}, ${REFERENCES.fr}; run scripts/fetch-references.sh`);
    return { cases, surfaces, setupFailed: true };
  }
  let ref, ours, stock, refFr, oursFr, refJaMac;
  const voices = {};
  {
    const { browser, bidi } = await launch(ctx, { bin: STOCK_ESR, kind: "stock ESR", env: { TZ: PLACES.tokyo.tz } });
    try {
      stock = await probe(ctx, bidi, "stock");
      voices.stock = await readVoices(ctx, bidi, "stock");
    } finally {
      await browser.stop();
    }
  }
  {
    const { browser, bidi } = await launch(ctx, { bin: JA_REFERENCE, kind: "Japanese ESR (R1)", env: { TZ: PLACES.tokyo.tz } });
    try {
      ref = await probe(ctx, bidi, "r1");
    } finally {
      await browser.stop();
    }
  }
  {
    const { browser, bidi } = await launch(ctx, { bin: JA_REFERENCE, kind: "Japanese ESR on a Japanese Mac (R1b)", env: { TZ: PLACES.tokyo.tz }, args: ["-AppleLanguages", "(ja-JP)", "-AppleLocale", "ja_JP"] });
    try {
      refJaMac = await probe(ctx, bidi, "r1b");
      voices.r1b = await readVoices(ctx, bidi, "r1b");
    } finally {
      await browser.stop();
    }
  }
  {
    const { browser, bidi } = await launch(ctx);
    try {
      const addon = await configure(ctx, "language-parity", bidi, { main: PLACES.tokyo, locale: { mode: "match" } });
      if (!addon) return { cases, surfaces, setupFailed: true };
      ours = await probe(ctx, bidi, "geospoof");
      voices.ours = await readVoices(ctx, bidi, "geospoof");
    } finally {
      await browser.stop();
    }
  }
  {
    const { browser, bidi } = await launch(ctx, { bin: REFERENCES.fr, kind: "French ESR", env: { TZ: PLACES.paris.tz }, args: ["-AppleLanguages", "(fr-FR)", "-AppleLocale", "fr_FR"] });
    try {
      refFr = await probe(ctx, bidi, "fr");
      voices.fr = await readVoices(ctx, bidi, "fr");
    } finally {
      await browser.stop();
    }
  }
  {
    const { browser, bidi } = await launch(ctx);
    try {
      const addon = await configure(ctx, "language-parity", bidi, { main: PLACES.paris, locale: { mode: "match" } });
      if (!addon) return { cases, surfaces, setupFailed: true };
      oursFr = await probe(ctx, bidi, "geospoof-paris");
      voices.oursFr = await readVoices(ctx, bidi, "geospoof-paris");
    } finally {
      await browser.stop();
    }
  }
  ctx.log(`language-parity: R1 ${JSON.stringify(ref)}`);
  ctx.log(`language-parity: GeoSpoof Browser ${JSON.stringify(ours)}`);
  ctx.log(`language-parity: stock English ESR ${JSON.stringify(stock)}`);
  ctx.log(`language-parity: French ESR at Paris ${JSON.stringify(refFr)}`);
  ctx.log(`language-parity: GeoSpoof Browser at Paris ${JSON.stringify(oursFr)}`);
  check("The French ESR reads Europe/Paris and navigator.language fr", refFr.page.tz === PLACES.paris.tz && refFr.page.language === "fr", `zone ${refFr.page.tz}, navigator.language ${refFr.page.language}`);
  check("GeoSpoof Browser at Paris reads Europe/Paris", oursFr.page.tz === PLACES.paris.tz, `page ${oursFr.page.tz}`);
  check("R1 is the Japanese build in Tokyo (its page reads Asia/Tokyo and navigator.language ja)", ref.page.tz === PLACES.tokyo.tz && ref.page.language === "ja", `zone ${ref.page.tz}, navigator.language ${ref.page.language}`);
  check("GeoSpoof Browser's page and worker read Asia/Tokyo", ours.page.tz === PLACES.tokyo.tz && ours.worker.tz === PLACES.tokyo.tz, `page ${ours.page.tz}, worker ${ours.worker.tz}`);
  check("Every field was read in both builds", Object.values(FIELDS).every(f => f(ref) != null && f(ours) != null), JSON.stringify({ ref, ours }));
  const diffs = [];
  for (const [name, read] of Object.entries(FIELDS)) {
    const a = JSON.stringify(read(ref));
    const b = JSON.stringify(read(ours));
    check(`${name} equals R1's`, a === b, `R1 ${a}, GeoSpoof Browser ${b}`);
    if (a !== b) diffs.push(`${name}: R1 ${a}, GeoSpoof Browser ${b}`);
  }
  // Ranks 9 and 10: each group is meaningful only where R1 and stock English differ.
  const group = (fieldsOf, surface, what) => {
    const differs = Object.values(fieldsOf).some(f => JSON.stringify(f(ref)) !== JSON.stringify(f(stock)));
    check(`R1's ${what} differs from stock English ESR's (else this Mac can't tell the languages apart)`, differs,
      Object.entries(fieldsOf).map(([n, f]) => `${n}: R1 ${JSON.stringify(f(ref))}, stock ${JSON.stringify(f(stock))}`).join("; "));
    const off = [];
    for (const [name, read] of Object.entries(fieldsOf)) {
      const a = JSON.stringify(read(ref));
      const b = JSON.stringify(read(ours));
      check(`${name} equals R1's`, a != null && a === b, `R1 ${a}, GeoSpoof Browser ${b}`);
      if (a !== b) off.push(`${name}: R1 ${a}, GeoSpoof Browser ${b}`);
    }
    const n = Object.keys(fieldsOf).length;
    surfaces[surface] = {
      measured: off.length === 0 && differs ? "spoofed" : "known-gap",
      value: off.length === 0
        ? `${n} field(s) equal R1: ${Object.entries(fieldsOf).map(([k, f]) => `${k} ${JSON.stringify(f(ours))}`).join(", ")}; stock English ${Object.values(fieldsOf).map(f => JSON.stringify(f(stock))).join(", ")}`
        : `${off.length} of ${n} field(s) differ from R1: ${off.join("; ")}`,
    };
  };
  group(FONT_FIELDS, "unlabelled-cjk-font", "unlabelled Japanese text width");
  group(SORT_FIELDS, "xslt-sort-language", "xsl:sort order");
  // Gap rank 1: the same, at Tokyo against R1 and at Paris against the French ESR.
  const places = [["Tokyo", "R1", ref, ours], ["Paris", "the French ESR", refFr, oursFr]];
  const stringsGroup = (fieldsOf, surface, what) => {
    const off = [];
    let meaningful = true;
    for (const [place, refName, r, o] of places) {
      const differs = Object.values(fieldsOf).some(f => JSON.stringify(f(r)) !== JSON.stringify(f(stock)));
      meaningful &&= differs;
      check(`${place}: ${refName}'s ${what} differ from stock English ESR's (else this Mac can't tell the languages apart)`, differs,
        Object.entries(fieldsOf).map(([n, f]) => `${n}: ${refName} ${JSON.stringify(f(r))}, stock ${JSON.stringify(f(stock))}`).join("; "));
      // Whether each field equals the reference's decides the surface, and the matrix holds the
      // surface to its expected status in both directions; a field is not a case of its own, so a
      // gap the matrix records (browser-strings-fluent before E13) doesn't fail the run twice.
      for (const [name, read] of Object.entries(fieldsOf)) {
        const a = JSON.stringify(read(r));
        const b = JSON.stringify(read(o));
        if (a == null || a !== b) {
          off.push(`${place} ${name}: ${refName} ${a}, GeoSpoof Browser ${b}`);
          ctx.log(`language-parity: ${surface}: ${place} ${name} differs: ${refName} ${a}, GeoSpoof Browser ${b}`);
        }
      }
    }
    const n = Object.keys(fieldsOf).length * places.length;
    const french = `French ESR at Paris: navigator.languages ${JSON.stringify(refFr.page.languages)}, Intl ${refFr.page.intlLocale}; GeoSpoof Browser ${JSON.stringify(oursFr.page.languages)}, Intl ${oursFr.page.intlLocale}`;
    surfaces[surface] = {
      measured: off.length === 0 && meaningful ? "spoofed" : "known-gap",
      value: `${off.length === 0
        ? `${n} field(s) equal the references at Tokyo (R1) and Paris (French ESR): ${places.map(([p, , , o]) => `${p} ${Object.entries(fieldsOf).map(([k, f]) => `${k} ${JSON.stringify(f(o))}`).join(", ")}`).join("; ")}`
        : `${off.length} of ${n} field(s) differ: ${off.join("; ")}`}; stock English ${Object.entries(fieldsOf).map(([k, f]) => `${k} ${JSON.stringify(f(stock))}`).join(", ")}. ${french}`,
    };
  };
  stringsGroup(PROPERTIES_FIELDS, "browser-strings-properties", "page-visible .properties strings");
  stringsGroup(WIDGET_FIELDS, "ua-widget-locale", "date and time widget widths");
  stringsGroup(FLUENT_FIELDS, "browser-strings-fluent", "page-visible Fluent strings");
  // Gap rank 5: the default voice, and the voice names, at Tokyo against R1b and at Paris against the
  // French ESR; each reference must differ from stock English, or this Mac can't tell them apart.
  ctx.log(`language-parity: R1b page ${JSON.stringify(refJaMac?.page)}`);
  const defaults = list => Array.isArray(list) ? list.filter(v => v[2]).map(v => [v[0], v[1]]) : list;
  const names = list => Array.isArray(list) ? list.map(v => v[0]) : list;
  const voicePlaces = [["Tokyo", "R1b", voices.r1b, voices.ours], ["Paris", "the French ESR", voices.fr, voices.oursFr]];
  check("Every build listed speech voices", Object.values(voices).every(v => Array.isArray(v) && v.length > 0),
    Object.entries(voices).map(([k, v]) => `${k} ${Array.isArray(v) ? v.length : JSON.stringify(v)}`).join(", "));
  for (const [place, , , o] of voicePlaces) {
    check(`${place}: GeoSpoof Browser marks exactly one voice default`, Array.isArray(o) && defaults(o).length === 1, JSON.stringify(defaults(o)));
  }
  const voiceSurface = (surface, read, what, show) => {
    const off = [];
    let meaningful = true;
    for (const [place, refName, r, o] of voicePlaces) {
      const a = JSON.stringify(read(r));
      const s = JSON.stringify(read(voices.stock));
      const b = JSON.stringify(read(o));
      meaningful &&= a !== s;
      check(`${place}: ${refName} differs from stock English ESR in its ${what} (else this Mac can't tell the languages apart)`, a !== s, `${refName} ${show(r)}, stock ${show(voices.stock)}`);
      if (a !== b) {
        off.push(`${place}: ${refName} ${show(r)}, GeoSpoof Browser ${show(o)}`);
        ctx.log(`language-parity: ${surface}: ${place} differs: ${refName} ${a}, GeoSpoof Browser ${b}`);
      }
    }
    surfaces[surface] = {
      measured: off.length === 0 && meaningful ? "spoofed" : "known-gap",
      value: `${off.length === 0
        ? `equal the references at Tokyo (R1b) and Paris (French ESR): ${voicePlaces.map(([p, , , o]) => `${p} ${show(o)}`).join("; ")}`
        : `${off.length} of ${voicePlaces.length} place(s) differ: ${off.join("; ")}`}; stock English ${show(voices.stock)}`,
    };
  };
  voiceSurface("speech-default-voice", defaults, "default voice", l => JSON.stringify(defaults(l)));
  voiceSurface("speech-voice-names", names, "voice names", l => {
    if (!Array.isArray(l)) return JSON.stringify(l);
    const other = names(l).filter((n, i) => n !== names(voices.stock)?.[i]);
    return `${l.length} voices, ${other.length} named differently from stock English${other.length ? ` (first ${JSON.stringify(other[0])})` : ""}`;
  });
  const fields = Object.keys(FIELDS).length;
  surfaces["language-list-firefox-default"] = {
    measured: diffs.length === 0 ? "spoofed" : "known-gap",
    value: diffs.length === 0
      ? `${fields} fields equal R1: navigator.languages ${JSON.stringify(ours.page.languages)}, Intl ${ours.page.intlLocale}, Accept-Language ${ours.navigation}`
      : `${diffs.length} of ${fields} fields differ from R1: ${diffs.join("; ")}`,
  };
  return { cases, surfaces, ref, ours, stock, refFr, oursFr, refJaMac, voices };
}
