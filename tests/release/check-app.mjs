// Copyright (c) 2026 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// Checks a release build's configuration from inside it (docs/release.md). Two launches, each with
// a throwaway profile under /tmp/gsb-leaks-*, CoreLocation off and the "real" position from a local
// server, as in the leak suite:
//   1. A real first run (the leak suite's quiet-startup prefs left out) driven over WebDriver BiDi:
//      reads AppConstants, the add-on signing settings, the update channel and URL (product patch
//      B10), the release label (B6), the Terms of Use and data-reporting prefs, and every open
//      window and tab, then counts home-folder paths in about:buildconfig.
//   2. An idle first run without WebDriver for 120 s with MOZ_LOG=nsHttp:1,nsHostResolver:5: the
//      hosts the build contacts on its own. The raw log holds full URLs, and Safe Browsing's carry
//      the API key, so it is read in a /tmp/gsb-* folder and deleted; only host names and the paths
//      of Mozilla update-server checks are kept.
// Fails on a setting other than the release one, on a Terms of Use or preonboarding window, on a
// connection to Mozilla's telemetry, and on an application-update check at Mozilla's update server
// (aus5.mozilla.org/update/6/). The same server's media-plugin (OpenH264, Widevine: /update/3/GMP/)
// and system add-on (/update/3/SystemAddons/) checks are stock ESR's and are only listed.
//   node tests/release/check-app.mjs <app binary> [--idle <seconds>]
// Prints a few lines; details in $GSB_WORK/logs/check-app-<time>.log and a JSON summary beside it.
import fs from "node:fs";
import path from "node:path";
import { Browser } from "../leaks/lib/browser.mjs";
import { sleep } from "../leaks/lib/bidi.mjs";
import { startServer } from "../leaks/server.mjs";

const args = process.argv.slice(2);
const bin = args.find(a => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--idle");
const idleIndex = args.indexOf("--idle");
const idleSeconds = idleIndex >= 0 ? Number(args[idleIndex + 1]) : 120;
if (!bin || !fs.existsSync(bin)) {
  console.log("ERROR check-app: usage: node tests/release/check-app.mjs <app binary> [--idle <seconds>]");
  process.exit(2);
}
const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const product = fs.readFileSync(path.join(repo, "config/product.toml"), "utf8");
const tomlString = key => product.match(new RegExp(`^${key} = "([^"]*)"`, "m"))?.[1];
const expected = {
  updateURL: tomlString("update_url"),
  channel: tomlString("update_channel"),
  label: tomlString("label"),
};
const work = process.env.GSB_WORK || path.join(process.env.HOME, "Library/Caches/GeoSpoofBrowser");
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const logFile = path.join(work, "logs", `check-app-${stamp}.log`);
const browserLog = path.join(work, "logs", `check-app-${stamp}-browser.log`);
const httpDir = fs.mkdtempSync("/tmp/gsb-check-app-http-");
const httpLog = path.join(httpDir, "http.moz_log");
process.on("exit", () => fs.rmSync(httpDir, { recursive: true, force: true }));
fs.mkdirSync(path.dirname(logFile), { recursive: true });
const log = msg => fs.appendFileSync(logFile, `${new Date().toISOString()} ${msg}\n`);
const errors = [];
const fail = (what, reason) => errors.push(`ERROR check-app ${what}: ${reason}`);
console.log(`check-app: ${bin}`);
console.log(`check-app: log ${logFile}`);

// The leak suite's quiet-startup prefs, left out so both launches are a real first run. The
// geolocation and test-host prefs stay: this Mac's CoreLocation is never asked.
const QUIET_STARTUP = [
  "browser.shell.checkDefaultBrowser",
  "browser.startup.homepage_override.mstone",
  "browser.aboutwelcome.enabled",
  "startup.homepage_welcome_url",
  "browser.startup.page",
  "app.update.auto",
  "app.update.disabledForTesting",
  "datareporting.policy.dataSubmissionEnabled",
  "toolkit.telemetry.reportingpolicy.firstRun",
  "browser.sessionstore.resume_from_crash",
];
const server = await startServer();
const serverPort = server.address().port;
const summary = { date: new Date().toISOString(), bin, expected };
const browsers = [];
process.on("exit", () => browsers.forEach(b => b.killNow()));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(130));

// 1. Settings, windows, about:buildconfig.
{
  const browser = new Browser({ bin, log, logFile: browserLog, serverPort, omitPrefs: QUIET_STARTUP, extraPrefs: { "remote.prefs.recommended": false } });
  browsers.push(browser);
  const bidi = await browser.start(null);
  await sleep(15000);
  const chrome = await bidi.chromeContext();
  const s = JSON.parse(await bidi.evaluate(chrome, `(async () => {
    const { AppConstants } = ChromeUtils.importESModule("resource://gre/modules/AppConstants.sys.mjs");
    const { AddonSettings } = ChromeUtils.importESModule("resource://gre/modules/addons/AddonSettings.sys.mjs");
    const { UpdateUtils } = ChromeUtils.importESModule("resource://gre/modules/UpdateUtils.sys.mjs");
    const p = Services.prefs;
    const bool = name => p.getPrefType(name) === p.PREF_BOOL ? p.getBoolPref(name) : null;
    const windows = [];
    for (const w of Services.wm.getEnumerator(null)) {
      windows.push(w.document.documentURI);
      for (const b of w.gBrowser?.browsers || []) windows.push("tab " + b.currentURI.spec);
      // Tab- and window-modal dialogs (the Terms of Use prompt is one) are browsers inside the
      // window's document.
      for (const f of w.document.querySelectorAll("browser, iframe")) {
        const u = f.currentURI?.spec || f.getAttribute("src") || "";
        if (u && !u.startsWith("about:blank") && !(w.gBrowser?.browsers || []).includes(f)) windows.push("frame " + u);
      }
    }
    return JSON.stringify({
      MOZILLA_OFFICIAL: AppConstants.MOZILLA_OFFICIAL,
      MOZ_TELEMETRY_REPORTING: AppConstants.MOZ_TELEMETRY_REPORTING,
      MOZ_REQUIRE_SIGNING: AppConstants.MOZ_REQUIRE_SIGNING,
      MOZ_UPDATER: AppConstants.MOZ_UPDATER,
      MOZ_UPDATE_CHANNEL: AppConstants.MOZ_UPDATE_CHANNEL,
      MOZ_DATA_REPORTING: AppConstants.MOZ_DATA_REPORTING,
      updateChannel: UpdateUtils.UpdateChannel,
      updateURL: Services.appinfo.updateURL,
      formattedUpdateURL: await UpdateUtils.formatUpdateURL(Services.appinfo.updateURL),
      buildID: Services.appinfo.appBuildID,
      version: Services.appinfo.version,
      label: p.getDefaultBranch("").getStringPref("geospoof.release.label", ""),
      isInAutomation: Cu.isInAutomation,
      addonRequireSigning: AddonSettings.REQUIRE_SIGNING,
      addonExperimentsEnabled: AddonSettings.EXPERIMENTS_ENABLED,
      "xpinstall.signatures.required": bool("xpinstall.signatures.required"),
      "extensions.experiments.enabled": bool("extensions.experiments.enabled"),
      "termsofuse.bypassNotification": bool("termsofuse.bypassNotification"),
      "browser.preonboarding.enabled": bool("browser.preonboarding.enabled"),
      "datareporting.healthreport.uploadEnabled": bool("datareporting.healthreport.uploadEnabled"),
      "toolkit.telemetry.enabled": bool("toolkit.telemetry.enabled"),
      "app.update.auto": bool("app.update.auto"),
      windows,
    });
  })()`));
  summary.settings = s;
  log(`settings ${JSON.stringify(s)}`);
  const want = (name, value) => {
    if (s[name] !== value) fail("settings", `${name} is ${JSON.stringify(s[name])}, expected ${JSON.stringify(value)}`);
  };
  want("MOZILLA_OFFICIAL", true);
  want("MOZ_TELEMETRY_REPORTING", false);
  want("MOZ_REQUIRE_SIGNING", true);
  want("MOZ_UPDATER", true);
  want("MOZ_UPDATE_CHANNEL", expected.channel);
  want("updateChannel", expected.channel);
  want("updateURL", expected.updateURL);
  want("label", expected.label);
  want("addonRequireSigning", true);
  want("addonExperimentsEnabled", false);
  want("termsofuse.bypassNotification", true);
  want("browser.preonboarding.enabled", false);
  want("datareporting.healthreport.uploadEnabled", false);
  const target = s.formattedUpdateURL?.match(/\/update\/([^/]+)\/([^/]+)\/(\d{14})\/update\.xml$/);
  if (!target || target[1] !== expected.channel || target[3] !== s.buildID) {
    fail("settings", `the formatted update URL ${s.formattedUpdateURL} isn't <channel>/<build target>/<build id>/update.xml for this build`);
  }
    summary.buildTarget = target?.[2];
  // The build id the running app reports (compiled in) must be application.ini's, which
  // scripts/release.sh keys the update feed by.
  const ini = fs.readFileSync(path.resolve(path.dirname(bin), "../Resources/application.ini"), "utf8");
  summary.iniBuildID = ini.match(/^BuildID=(\d+)$/m)?.[1];
  if (summary.iniBuildID !== s.buildID) fail("settings", `the app reports build ${s.buildID} but its application.ini says ${summary.iniBuildID}`);
  const tells = s.windows.filter(u => /termsofuse|preonboarding|privacy-notice/i.test(u));
  if (tells.length) fail("first run", `a Terms of Use or preonboarding window is open: ${tells.join(", ")}`);
    // The first run's own tab: on a real first run a new tab's creation can wait on about:newtab.
  const { contexts } = await bidi.cmd("browsingContext.getTree", {});
  const tab = contexts[0].context;
  await bidi.navigate(tab, "about:buildconfig");
  const buildconfig = await bidi.evaluate(tab, "document.body.innerText");
  summary.buildconfigHomePaths = (buildconfig.match(/\/Users\//g) || []).length;
  summary.buildconfigKeyPath = /safebrowsing-api-keyfile=\/Users\//.test(buildconfig);
  if (summary.buildconfigKeyPath) fail("about:buildconfig", "shows the Safe Browsing key file's home-folder path");
  await browser.stop();
  console.log(`check-app: ${s.version} build ${s.buildID}, channel ${s.updateChannel}, label "${s.label}", official ${s.MOZILLA_OFFICIAL}, telemetry reporting ${s.MOZ_TELEMETRY_REPORTING}, signing required ${s.addonRequireSigning}, experiments ${s.addonExperimentsEnabled}`);
  console.log(`check-app: update URL ${s.formattedUpdateURL}`);
  console.log(`check-app: first-run windows: ${s.windows.join(", ")}`);
  console.log(`check-app: about:buildconfig has ${summary.buildconfigHomePaths} home-folder paths (build-tool paths; the key file's path: ${summary.buildconfigKeyPath ? "yes" : "no"})`);
}

// 2. What the build contacts on its own, idle.
{
  const browser = new Browser({
    bin, log, logFile: browserLog, serverPort, omitPrefs: QUIET_STARTUP,
    env: { MOZ_LOG: "timestamp,nsHttp:1,nsHostResolver:5", MOZ_LOG_FILE: httpLog },
  });
  browsers.push(browser);
  await browser.start(null, { bidi: false });
  await sleep(idleSeconds * 1000);
  await browser.stop();
    const hosts = new Map();
  const mozillaUpdate = new Set();
  const dir = path.dirname(httpLog);
  for (const f of fs.readdirSync(dir).filter(f => f.startsWith(path.basename(httpLog)))) {
    for (const line of fs.readFileSync(path.join(dir, f), "utf8").split("\n")) {
            const aus = line.match(/uri=(https:\/\/aus\d*\.mozilla\.org\/update\/\d+\/[^/]+)\//);
      if (aus) mozillaUpdate.add(aus[1]);
      const m = line.match(/uri=(?:https?|wss?):\/\/([^/:\s]+)/) || line.match(/Resolving host \[([^\]]+)\]/);
      if (m && !["127.0.0.1", "localhost", "a.test", "b.test", "c.test", "itisatrap.org"].includes(m[1])) {
        hosts.set(m[1], (hosts.get(m[1]) || 0) + 1);
      }
    }
  }
  summary.idleSeconds = idleSeconds;
  summary.hosts = Object.fromEntries([...hosts].sort());
    summary.mozillaUpdateChecks = [...mozillaUpdate].sort();
  const telemetry = [...hosts.keys()].filter(h => /(^|\.)telemetry\.mozilla\.org$|^incoming\.telemetry/i.test(h));
  if (telemetry.length) fail("network", `contacted Mozilla's telemetry: ${telemetry.join(", ")}`);
  const appUpdate = summary.mozillaUpdateChecks.filter(u => /\/update\/6\//.test(u));
  if (appUpdate.length) fail("network", `checked Mozilla's update server for an application update: ${appUpdate.join(", ")}`);
    console.log(`check-app: idle ${idleSeconds} s, hosts contacted: ${[...hosts.keys()].sort().join(", ") || "none"}`);
  console.log(`check-app: Mozilla update-server checks: ${summary.mozillaUpdateChecks.join(", ") || "none"}`);
}
server.close();
const summaryFile = logFile.replace(/\.log$/, ".json");
summary.errors = errors;
fs.writeFileSync(summaryFile, JSON.stringify(summary, null, 2) + "\n");
console.log(`check-app: summary ${summaryFile}`);
for (const e of errors) console.log(e);
console.log(errors.length ? `check-app: ${errors.length} failed` : "check-app: passed");
process.exit(errors.length ? 1 : 0);
