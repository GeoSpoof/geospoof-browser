/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */
"use strict";
// Product patch B9 packages Mozilla's localizations of the strings pages can read at
// resource://gre/res/page-l10n/<locale>/ (docs/decisions.md, "Mozilla's page-visible strings come
// from its signed macOS langpacks"): one directory per locale Mozilla ships Firefox in except
// en-US (the app's own strings) and ja (on macOS Mozilla's Japanese is ja-JP-mac), each with the
// .properties files engine patch E8 reads and the .ftl files E13 reads. A web page can't load them.
const { SHIPPED_LOCALES } = ChromeUtils.importESModule(
  "resource:///modules/geospoof/FirefoxLocales.sys.mjs"
);
const { NetUtil } = ChromeUtils.importESModule("resource://gre/modules/NetUtil.sys.mjs");
const BASE = "resource://gre/res/page-l10n/";
const FILES = [
  "dom/dom.properties",
  "dom/xslt.ftl",
  "dom/XMLPrettyPrint.ftl",
  "layout/HtmlForm.properties",
  "layout/MediaDocument.properties",
  "layout/xmlparser.properties",
];
/** The locale directories under resource://gre/res/page-l10n/, from a directory or omni.ja. */
function packagedLocales() {
  const handler = Services.io
    .getProtocolHandler("resource")
    .QueryInterface(Ci.nsIResProtocolHandler);
  const resolved = Services.io.newURI(handler.resolveURI(Services.io.newURI(BASE)));
  if (resolved instanceof Ci.nsIJARURI) {
    const reader = Cc["@mozilla.org/libjar/zip-reader;1"].createInstance(Ci.nsIZipReader);
    reader.open(resolved.JARFile.QueryInterface(Ci.nsIFileURL).file);
    const prefix = resolved.JAREntry.replace(/\/?$/, "/");
    const locales = new Set();
    for (const entry of reader.findEntries(`${prefix}*`)) {
      const [name, ...rest] = entry.slice(prefix.length).split("/");
      if (name && rest.length) {
        locales.add(name);
      }
    }
    reader.close();
    return [...locales].sort();
  }
  const dir = resolved.QueryInterface(Ci.nsIFileURL).file;
  return [...dir.directoryEntries]
    .filter(f => f.isDirectory())
    .map(f => f.leafName)
    .sort();
}
add_task(function test_locales_are_the_shipped_ones() {
  const want = SHIPPED_LOCALES.filter(l => l !== "en-US" && l !== "ja").sort();
  Assert.ok(want.includes("ja-JP-mac") && want.includes("fr"), "the list has ja-JP-mac and fr");
  Assert.deepEqual(packagedLocales(), want, "one directory per shipped locale but en-US and ja");
  // The index engine patch E8 reads before loading a locale's files.
  const index = Services.strings.createBundle(`${BASE}locales.properties`);
  const listed = [...index.getSimpleEnumeration()].map(p => p.key).sort();
  Assert.deepEqual(listed, want, "locales.properties lists the same locales");
});
add_task(function test_every_locale_loads() {
  const locales = SHIPPED_LOCALES.filter(l => l !== "en-US" && l !== "ja");
  for (const locale of locales) {
    const dom = Services.strings.createBundle(`${BASE}${locale}/dom/dom.properties`);
    Assert.ok(dom.GetStringFromName("FormValidationValueMissing"), `${locale}: dom.properties loads`);
    const forms = Services.strings.createBundle(`${BASE}${locale}/layout/HtmlForm.properties`);
    Assert.ok(forms.GetStringFromName("NoFileSelected"), `${locale}: HtmlForm.properties loads`);
    for (const file of FILES) {
      const channel = NetUtil.newChannel({
        uri: `${BASE}${locale}/${file}`,
        loadUsingSystemPrincipal: true,
      });
      // channel.open() throws for a missing file. Mozilla's sco and szl langpacks carry empty
      // .ftl files (nothing translated yet: Fluent falls back to en-US), so only the
      // .properties files must have content.
      const stream = channel.open();
      if (file.endsWith(".properties")) {
        Assert.greater(stream.available(), 0, `${locale}/${file} is packaged`);
      }
      stream.close();
    }
  }
  // The Japanese strings are Mozilla's macOS Japanese build's.
  const ja = Services.strings.createBundle(`${BASE}ja-JP-mac/dom/dom.properties`);
  Assert.equal(ja.GetStringFromName("FormValidationValueMissing"), "このフィールドは入力必須です。");
});
add_task(function test_pages_cannot_load_them() {
  const principal = Services.scriptSecurityManager.createContentPrincipal(
    Services.io.newURI("https://b.test/"),
    {}
  );
  Assert.throws(
    () =>
      Services.scriptSecurityManager.checkLoadURIWithPrincipal(
        principal,
        Services.io.newURI(`${BASE}ja-JP-mac/dom/dom.properties`),
        Ci.nsIScriptSecurityManager.STANDARD
      ),
    /NS_ERROR_DOM_BAD_URI/,
    "a web page's principal may not load resource://gre/res/page-l10n/"
  );
});
