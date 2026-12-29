// Copyright (c) 2026 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// Send the built-in add-on a message the way its popup does: from the popup page, with
// browser.runtime.sendMessage. ESR 153's WebDriver BiDi skips extension pages (bug 1755014,
// remote/shared/BrowsingContextUtils.sys.mjs), so the popup is opened in a tab from the chrome
// scope and a frame script inside that tab makes the call (plan finding 10).
import { ADDON_UUID } from "./browser.mjs";
import { sleep } from "./bidi.mjs";

const POPUP = `moz-extension://${ADDON_UUID}/popup/popup.html`;

/** Chrome-scope code: open (or reuse) the popup tab and wait for it to load. */
const OPEN_POPUP = `(async () => {
  const url = ${JSON.stringify(POPUP)};
  let tab = gBrowser.tabs.find(t => t.linkedBrowser.currentURI?.spec === url);
  if (!tab) {
    tab = gBrowser.addTrustedTab(url, { inBackground: true });
  }
  const b = tab.linkedBrowser;
  for (let i = 0; i < 200; i++) {
    if (b.currentURI?.spec === url && !b.webProgress?.isLoadingDocument) return "ready";
    await new Promise(r => setTimeout(r, 100));
  }
  return "not loaded: " + b.currentURI?.spec;
})()`;

/** Chrome-scope code: send one message through a frame script in the popup tab. */
function sendExpression(message, timeoutMs) {
  return `(async () => {
    const url = ${JSON.stringify(POPUP)};
    const tab = gBrowser.tabs.find(t => t.linkedBrowser.currentURI?.spec === url);
    if (!tab) return JSON.stringify({ harnessError: "no popup tab" });
    const mm = tab.linkedBrowser.messageManager;
    const id = String(Math.random());
    const frameScript = function (id, msg) {
      content.wrappedJSObject.browser.runtime
        .sendMessage(Cu.cloneInto(msg, content))
        .then(
          r => sendAsyncMessage("gsb-leaks:reply", { id, json: JSON.stringify(r === undefined ? null : r) }),
          e => sendAsyncMessage("gsb-leaks:reply", { id, error: String(e) })
        );
    };
    return await new Promise(resolve => {
      const done = value => { mm.removeMessageListener("gsb-leaks:reply", listener); resolve(value); };
      const listener = m => {
        if (m.data.id !== id) return;
        done(m.data.error !== undefined ? JSON.stringify({ harnessError: m.data.error }) : m.data.json);
      };
      mm.addMessageListener("gsb-leaks:reply", listener);
      setTimeout(() => done(JSON.stringify({ harnessError: "no reply in ${timeoutMs} ms" })), ${timeoutMs});
      const src = "(" + frameScript.toString() + ")(" + JSON.stringify(id) + ", " + JSON.stringify(${JSON.stringify(message)}) + ")";
      mm.loadFrameScript("data:," + encodeURIComponent(src), false);
    });
  })()`;
}

export class AddonMessenger {
  constructor(bidi, chrome, log) {
    this.bidi = bidi;
    this.chrome = chrome;
    this.log = log;
  }

  async open() {
    for (let i = 0; i < 20; i++) {
      const r = await this.bidi.evaluate(this.chrome, OPEN_POPUP);
      if (r === "ready") {
        // The popup's own scripts run after load; give them a moment.
        await sleep(500);
        this.log("addon: popup tab open; messages go through a frame script in it");
        return;
      }
      this.log(`addon: popup ${r}; retrying`);
      await sleep(1000);
    }
    throw new Error("the add-on's popup page didn't load");
  }

  /** Send a message and return the background's answer (parsed). Throws on a harness error. */
  async send(message, { timeoutMs = 30000 } = {}) {
    const json = await this.bidi.evaluate(this.chrome, sendExpression(message, timeoutMs), {
      timeoutMs: timeoutMs + 5000,
    });
    const answer = JSON.parse(json);
    if (answer && answer.harnessError) {
      throw new Error(`${message.type}: ${answer.harnessError}`);
    }
    this.log(`addon: ${message.type} → ${JSON.stringify(answer).slice(0, 200)}`);
    return answer;
  }

  /** The engine's own status, read in the parent process (diagnostics only). */
  async engineState() {
    const json = await this.bidi.evaluate(
      this.chrome,
      `JSON.stringify(ChromeUtils.importESModule("resource:///modules/geospoof/GeoSpoofEngine.sys.mjs").getState())`
    );
    return JSON.parse(json);
  }
}
