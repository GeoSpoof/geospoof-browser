// Copyright (c) 2026 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// Launch the built browser with -no-remote and a throwaway profile under /tmp/gsb-leaks-*,
// record its PID, and stop only that process. Never the user's own Firefox or its profile.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Bidi, sleep } from "./bidi.mjs";

export const ADDON_ID = "browser@geospoof.com";
/** Fixed so the add-on's pages have a known moz-extension:// origin. */
export const ADDON_UUID = "6e0a5f1c-3b7d-4c2e-9a8f-1d2c3b4a5e6f";
export const TEST_HOSTS = ["a.test", "b.test", "c.test"];

/** Test prefs. Nothing here changes what GeoSpoof does; they make the run quiet and local. */
export function testPrefs({ serverPort }) {
  return {
    "extensions.webextensions.uuids": JSON.stringify({ [ADDON_ID]: ADDON_UUID }),
    // The test hosts resolve to this machine; the test server answers for all three, and for
    // itisatrap.org, Safe Browsing's test host (stock-parity's safe-browsing-test-entries).
    "network.dns.localDomains": [...TEST_HOSTS, "itisatrap.org"].join(","),
    // Treat them as secure contexts, as https would be, so service workers and geolocation exist.
    "dom.securecontext.allowlist": TEST_HOSTS.join(","),
    "dom.serviceWorkers.testing.enabled": true,
    // Allow geolocation without the prompt (the prompt itself is E4's surface, not this test's).
    "permissions.default.geo": 1,
    // The "real" position comes from the test server, never from this Mac's CoreLocation.
    "geo.provider.testing": true,
    "geo.provider.use_corelocation": false,
    "geo.provider.network.scan": false,
    "geo.provider.network.url": `http://127.0.0.1:${serverPort}/real-geo`,
    // Quiet startup (from the spike's harness/run.mjs).
    "browser.shell.checkDefaultBrowser": false,
    "browser.startup.homepage_override.mstone": "ignore",
    "browser.aboutwelcome.enabled": false,
    "startup.homepage_welcome_url": "",
    "browser.startup.page": 0,
    "app.update.auto": false,
    "app.update.disabledForTesting": true,
    "datareporting.policy.dataSubmissionEnabled": false,
    "toolkit.telemetry.reportingpolicy.firstRun": false,
    "browser.sessionstore.resume_from_crash": false,
    "devtools.console.stdout.chrome": true,
    "browser.dom.window.dump.enabled": true,
    "devtools.console.stdout.content": true,
  };
}

export class Browser {
  /**
   * `extraPrefs` are added to testPrefs; `onLine` gets each line the browser prints (dump()
   * output included); `kind` names the build in the log ("geospoof" or "stock"); `env` is added
   * to the browser's environment (TZ for a reference build); `args` are extra command-line
   * arguments, put before the start URL (-AppleLanguages and -AppleLocale for a reference build).
   * `omitPrefs` names test prefs to leave out (look-size's real first run).
   */
  constructor({ bin, log, logFile, serverPort, port = 9400 + Math.floor(Math.random() * 400), extraPrefs = {}, omitPrefs = [], onLine = null, kind = "geospoof", env = {}, args = [] }) {
    this.bin = bin;
    this.log = log;
    this.logFile = logFile;
    this.serverPort = serverPort;
    this.port = port;
    this.proc = null;
    this.onLine = onLine;
    this.kind = kind;
    this.env = env;
    this.args = args;
    this.profile = fs.mkdtempSync("/tmp/gsb-leaks-");
    const prefs = { ...testPrefs({ serverPort }), ...extraPrefs };
    for (const name of omitPrefs) delete prefs[name];
    fs.writeFileSync(
      path.join(this.profile, "user.js"),
      Object.entries(prefs)
        .map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`)
        .join("\n") + "\n"
    );
  }

  /**
   * Launch. With `bidi: false` there is no remote debugging port and no WebDriver session
   * (navigator.webdriver stays false); stop it with stop() or quit(). A `url` of null passes no
   * start URL, so the browser opens what its startup prefs say.
   */
  async start(url = "about:blank", { bidi = true } = {}) {
    const args = ["-no-remote", "-profile", this.profile];
    if (bidi) {
      args.push(`--remote-debugging-port=${this.port}`, "--remote-allow-system-access");
    }
    args.push(...this.args);
    if (url !== null) {
      args.push(url);
    }
    const env = { ...process.env, ...this.env };
    if (bidi) {
      env.MOZ_REMOTE_ALLOW_SYSTEM_ACCESS = "1";
    }
    this.proc = spawn(this.bin, args, { stdio: ["ignore", "pipe", "pipe"], env });
    const out = fs.createWriteStream(this.logFile, { flags: "a" });
    this.proc.stdout.pipe(out);
    this.proc.stderr.pipe(out);
    if (this.onLine) {
      let buf = "";
      const onData = d => {
        buf += d.toString();
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 1);
          this.onLine(line);
        }
      };
      this.proc.stdout.on("data", onData);
      this.proc.stderr.on("data", onData);
    }
    this.log(`browser: started ${this.kind} PID ${this.proc.pid}${bidi ? "" : " (no WebDriver)"}, profile ${this.profile}`);
    this.bidi = bidi ? await Bidi.connect(this.port, { log: this.log }) : null;
    return this.bidi;
  }

  /** Stop the browser and keep the profile, for a relaunch with start(). */
  quit() {
    return this.stop({ keepProfile: true });
  }

  async stop({ keepProfile = false } = {}) {
    const p = this.proc;
    if (p && p.exitCode === null && p.signalCode === null) {
      try {
        await this.bidi?.cmd("browser.close", {}, 10000);
      } catch {}
      for (let i = 0; i < 40 && p.exitCode === null && p.signalCode === null; i++) {
        await sleep(250);
      }
      if (p.exitCode === null && p.signalCode === null) {
        p.kill("SIGTERM");
        for (let i = 0; i < 40 && p.exitCode === null && p.signalCode === null; i++) {
          await sleep(250);
        }
      }
      if (p.exitCode === null && p.signalCode === null) {
        p.kill("SIGKILL");
      }
      this.log(`browser: stopped PID ${p.pid}`);
    }
    this.bidi?.close();
    this.bidi = null;
    if (!keepProfile) {
      fs.rmSync(this.profile, { recursive: true, force: true });
    }
  }

  /** Synchronous last resort for process exit handlers: kill only our PID. */
  killNow() {
    try {
      if (this.proc && this.proc.exitCode === null) {
        this.proc.kill("SIGKILL");
      }
    } catch {}
    try {
      fs.rmSync(this.profile, { recursive: true, force: true });
    } catch {}
  }
}
