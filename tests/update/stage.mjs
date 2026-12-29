// Copyright (c) 2026 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// Step 1 of tests/update/run.sh: launch the older app (its bundle untouched) with a throwaway
// profile, point its updater at the local test feed, start a background update check, and wait
// until the updater has downloaded the MAR, checked its signature and channel, and staged it
// (update.status "applied"). Then quit, keeping the profile.
//   node tests/update/stage.mjs <app binary> <profile dir> <feed URL template> <log file>
// Prints one JSON line: {"status", "updateDir", "buildID"}; exits 1 on anything but "applied".
//
// The feed URL is the one thing set differently from an installed copy, and only in this process:
// application.ini's URL (patch B10) points at cdn.geospoof.com, and the usual local override, an
// AppUpdateURL policy in Contents/Resources/distribution/, changes the signed bundle, which makes
// macOS's Gatekeeper stop the launch with a prompt (measured 2026-12-29). So the test returns the
// same AppUpdateURL policy from the policy service in the running browser, through WebDriver BiDi's
// chrome scope, and everything after (the check, the download, the MAR's signature and channel id,
// staging, and the next start applying it) is the updater's own code.
import fs from "node:fs";
import path from "node:path";
import { Bidi, sleep } from "../leaks/lib/bidi.mjs";
import { spawn } from "node:child_process";

const [bin, profile, feedUrl, logFile] = process.argv.slice(2);
if (!bin || !profile || !feedUrl || !logFile) {
  console.log("ERROR update-stage: usage: node tests/update/stage.mjs <app binary> <profile dir> <feed URL template> <log file>");
  process.exit(2);
}
const port = 9400 + Math.floor(Math.random() * 400);
const out = fs.openSync(logFile, "a");
const proc = spawn(bin, ["-no-remote", "-profile", profile, `--remote-debugging-port=${port}`, "--remote-allow-system-access", "about:blank"], {
  stdio: ["ignore", out, out],
  env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" },
});
const alive = () => proc.exitCode === null && proc.signalCode === null;
process.on("exit", () => { if (alive()) proc.kill("SIGKILL"); });
const result = { status: null, updateDir: null, buildID: null };
let bidi;
try {
  bidi = await Bidi.connect(port, { log: () => {} });
  const { contexts } = await bidi.cmd("browsingContext.getTree", { "moz:scope": "chrome" });
  const chrome = contexts.find(c => c.url.startsWith("chrome://browser/content/browser.x"))?.context;
  if (!chrome) throw new Error("no browser window in the chrome scope");
  const started = JSON.parse(await bidi.evaluate(chrome, `(async () => {
    const { EnterprisePoliciesManager } = ChromeUtils.importESModule("resource://gre/modules/EnterprisePoliciesParent.sys.mjs");
    const own = EnterprisePoliciesManager.prototype.getActivePolicies;
    EnterprisePoliciesManager.prototype.getActivePolicies = function () {
      return { ...(own.call(this) || {}), AppUpdateURL: new URL(${JSON.stringify(feedUrl)}) };
    };
    const checker = Cc["@mozilla.org/updates/update-checker;1"].getService(Ci.nsIUpdateChecker);
    const url = await checker.getUpdateURL(Ci.nsIUpdateChecker.BACKGROUND_CHECK);
    const aus = Cc["@mozilla.org/updates/update-service;1"].getService(Ci.nsIApplicationUpdateService);
    const canUpdate = aus.canUsuallyCheckForUpdates && aus.canUsuallyApplyUpdates && aus.canUsuallyStageUpdates;
    aus.checkForBackgroundUpdates();
    return JSON.stringify({
      url, canUpdate,
      updateDir: Services.dirsvc.get("UpdRootD", Ci.nsIFile).path,
      buildID: Services.appinfo.appBuildID,
    });
  })()`));
  result.updateDir = started.updateDir;
  result.buildID = started.buildID;
  fs.appendFileSync(logFile, `update-stage: ${JSON.stringify(started)}\n`);
  if (!started.canUpdate) throw new Error(`the updater says it can't check, apply or stage updates here (${JSON.stringify(started)})`);
  const statusFile = path.join(started.updateDir, "updates", "0", "update.status");
  for (let i = 0; i < 120 && alive(); i++) {
    if (fs.existsSync(statusFile)) {
      result.status = fs.readFileSync(statusFile, "utf8").trim();
      if (/^(applied|failed)/.test(result.status)) break;
    }
    await sleep(5000);
  }
  if (!alive()) throw new Error(`the browser exited (code ${proc.exitCode}, signal ${proc.signalCode})`);
} catch (e) {
  result.error = e.message;
}
try {
  await bidi?.cmd("browser.close", {}, 10000);
} catch {}
for (let i = 0; i < 80 && alive(); i++) await sleep(250);
if (alive()) proc.kill("SIGTERM");
for (let i = 0; i < 40 && alive(); i++) await sleep(250);
bidi?.close();
console.log(JSON.stringify(result));
process.exit(result.status === "applied" ? 0 : 1);
