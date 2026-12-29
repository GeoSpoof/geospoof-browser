// Copyright (c) 2026 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// A small WebDriver BiDi client (Node 24's built-in WebSocket). Only browsingContext.*,
// script.evaluate and browser.close are used: never emulation.*, which would set the same
// fields behind GeoSpoof's back (blueprint section 8).

const sleep = ms => new Promise(r => setTimeout(r, ms));

export class Bidi {
  #ws = null;
  #nextId = 1;
  #pending = new Map();

  static async connect(port, { attempts = 120, log = () => {} } = {}) {
    const bidi = new Bidi();
    for (let i = 0; i < attempts; i++) {
      try {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/session`);
        await new Promise((res, rej) => {
          ws.onopen = res;
          ws.onerror = rej;
        });
        bidi.#ws = ws;
        break;
      } catch {
        await sleep(500);
      }
    }
    if (!bidi.#ws) {
      throw new Error(`no WebDriver BiDi on port ${port}`);
    }
    bidi.#ws.onmessage = m => {
      const msg = JSON.parse(m.data);
      if (msg.id && bidi.#pending.has(msg.id)) {
        const { res, rej } = bidi.#pending.get(msg.id);
        bidi.#pending.delete(msg.id);
        if (msg.type === "error") {
          rej(new Error(`${msg.error}: ${msg.message}`));
        } else {
          res(msg.result);
        }
      }
    };
    await bidi.cmd("session.new", { capabilities: {} });
    log("bidi: session started");
    return bidi;
  }

  cmd(method, params, timeoutMs = 60000) {
    const id = this.#nextId++;
    this.#ws.send(JSON.stringify({ id, method, params }));
    return new Promise((res, rej) => {
      this.#pending.set(id, { res, rej });
      setTimeout(() => {
        if (this.#pending.has(id)) {
          this.#pending.delete(id);
          rej(new Error(`timeout: ${method}`));
        }
      }, timeoutMs);
    });
  }

  /** Evaluate in a context (a page, or with chrome scope a browser window) and return the value. */
  async evaluate(context, expression, { timeoutMs = 60000, userActivation = false } = {}) {
    const r = await this.cmd(
      "script.evaluate",
      { expression, target: { context }, awaitPromise: true, resultOwnership: "none", userActivation },
      timeoutMs
    );
    if (r.type === "exception") {
      throw new Error(r.exceptionDetails?.text ?? "exception");
    }
    return r.result?.value;
  }

  /** The first browser window's chrome context (needs --remote-allow-system-access). */
  async chromeContext() {
    const { contexts } = await this.cmd("browsingContext.getTree", { "moz:scope": "chrome" });
    const win = contexts.find(c => c.url.startsWith("chrome://browser/content/browser.x"));
    if (!win) {
      throw new Error("no browser window in the chrome scope");
    }
    return win.context;
  }

  async newTab() {
    return (await this.cmd("browsingContext.create", { type: "tab" })).context;
  }

  navigate(context, url, wait = "complete") {
    return this.cmd("browsingContext.navigate", { context, url, wait });
  }

  close() {
    try {
      this.#ws?.close();
    } catch {}
  }
}

export { sleep };
