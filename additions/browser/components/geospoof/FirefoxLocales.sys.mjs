/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */
/**
 * The locales Mozilla ships Firefox in: the keys of browser/locales/l10n-changesets.json in
 * Firefox ESR 153.9.0 (103 localizations), plus en-US. scripts/prepare-tree.sh fails when
 * this list and the tree's file differ, so a rebase onto a new ESR brings it up to date
 * (docs/rebase.md). The engine module uses it to pick the Firefox build whose default language
 * list a spoofed language gets (docs/gap-audit.md rank 3).
 */
export const SHIPPED_LOCALES = Object.freeze([
  "ach", "af", "an", "ar", "ast", "az", "be", "bg", "bn", "br", "bs", "ca", "ca-valencia", "cak",
  "cs", "cy", "da", "de", "dsb", "el", "en-CA", "en-GB", "en-US", "eo", "es-AR", "es-CL", "es-ES",
  "es-MX", "et", "eu", "fa", "ff", "fi", "fr", "fur", "fy-NL", "ga-IE", "gd", "gl", "gn", "gu-IN",
  "he", "hi-IN", "hr", "hsb", "hu", "hy-AM", "ia", "id", "is", "it", "ja", "ja-JP-mac", "ka",
  "kab", "kk", "km", "kn", "ko", "lij", "lt", "lv", "mk", "mr", "ms", "my", "nb-NO", "ne-NP",
  "nl", "nn-NO", "oc", "pa-IN", "pl", "pt-BR", "pt-PT", "rm", "ro", "ru", "sat", "sc", "sco",
  "si", "sk", "skr", "sl", "son", "sq", "sr", "sv-SE", "szl", "ta", "te", "tg", "th", "tl", "tr",
  "trs", "uk", "ur", "uz", "vi", "xh", "zh-CN", "zh-TW"
]);
/**
 * The regions of the Americas, for Spanish (419 is Latin America and the Caribbean). Spanish
 * spoken there gets Mozilla's Mexican Spanish build, elsewhere its Spanish build.
 */
export const AMERICAS = new Set([
  "AR", "BO", "CL", "CO", "CR", "CU", "DO", "EC", "GT", "HN", "MX", "NI", "PA", "PE", "PR", "PY",
  "SV", "US", "UY", "VE", "419",
]);
/**
 * The Mozilla build a regional tag Mozilla doesn't ship gets, by tag (`zh-HK`) or by its language
 * (`en`); `es` is resolved by AMERICAS. The maintainer's decision of 2026-12-28 (docs/decisions.md,
 * "Regional tags use a Mozilla build in the same language"; docs/gap-audit.md rank 3): someone in
 * Sydney or Luanda would run the English (British) or Portuguese (Portugal) build. A regional tag
 * in a language Firefox isn't localized in (sw-KE) gets UNLOCALIZED_BASE instead; other unshipped
 * regional tags in a shipped language (zh-SG) keep the identity's own list.
 */
export const REGIONAL_FALLBACK = Object.freeze({
  en: "en-GB",
  pt: "pt-PT",
  es: { americas: "es-MX", elsewhere: "es-ES" },
  "zh-HK": "zh-TW",
  "zh-MO": "zh-TW",
  "sv-AX": "sv-SE",
  "nb-SJ": "nb-NO",
});
/**
 * The build a regional tag in a language Firefox isn't localized in gets (sw-KE, fil-PH): English
 * (British), with the place's language added first when Firefox's Languages dialog offers it, and
 * the Intl locale en-<region>. Decided 2026-12-30 (docs/decisions.md,
 * "Languages Firefox isn't translated into use the English (British) build with the place's
 * language added"): an English Firefox on a Mac set to English with that country's region.
 */
export const UNLOCALIZED_BASE = "en-GB";
