/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The browser's own buttons (the new tab's, the toolbar's, the welcome page's) change settings
 * through the built-in add-on (docs/decisions.md, "The browser's buttons change settings through
 * the add-on's own messages"). Parent process only.
 *
 * send() hands a command to the add-on's listener, registered through the geospoofEngine
 * experiment API's onCommand event (extension/additions/src/engine/api/parent.js), and resolves
 * with the value the add-on gives reply(). The add-on runs it through its own message handler, so
 * the browser changes a setting exactly as the panel does, with the panel's requests and no
 * others. The background may be asleep (an event page): then send() wakes it and waits for its
 * listener. Only the five commands below exist, and only the built-in add-on may answer.
 */

import { ADDON_ID } from "resource:///modules/geospoof/GeoSpoofEngine.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

export const COMMAND_TYPES = Object.freeze([
  "setProtection",
  "geocode",
  "setLocation",
  "syncVpn",
  "completeOnboarding",
]);
const DEFAULT_TIMEOUT_MS = 30000;
const DEFAULT_WAKE_TIMEOUT_MS = 10000;

/** The add-on's listeners, newest last; a command goes to the newest only. */
const listeners = [];
/** Command id → { resolve, reject, timer }. */
const pending = new Map();
/** Called when a listener registers (send() waiting for the background to wake). */
const waiters = new Set();
let nextId = 1;

function logWarning(message) {
  console.warn(`GeoSpoof commands: ${message}`);
}

/** Register the add-on's listener; returns the function that removes it. */
function addListener(listener) {
  listeners.push(listener);
  for (const wake of [...waiters]) {
    wake();
  }
  return () => {
    const i = listeners.indexOf(listener);
    if (i !== -1) {
      listeners.splice(i, 1);
    }
  };
}

function waitForListener(timeoutMs) {
  if (listeners.length) {
    return Promise.resolve(true);
  }
  let extension = null;
  try {
    extension = WebExtensionPolicy.getByID(ADDON_ID)?.extension ?? null;
  } catch {}
  if (!extension) {
    return Promise.resolve(false);
  }
  return new Promise(resolve => {
    const done = value => {
      waiters.delete(wake);
      lazy.clearTimeout(timer);
      resolve(value);
    };
    const wake = () => done(true);
    const timer = lazy.setTimeout(() => done(false), timeoutMs);
    waiters.add(wake);
    try {
      extension.wakeupBackground?.();
    } catch (e) {
      logWarning(`couldn't wake ${ADDON_ID}'s background: ${e}`);
    }
  });
}

/**
 * Ask the add-on to run `type` with `payload`. Resolves with its value; rejects with one Error
 * naming the command when the type is unknown, the add-on isn't running or doesn't register in
 * `wakeTimeoutMs`, it answers { ok: false, error }, or no answer comes in `timeoutMs`.
 */
async function send(
  type,
  payload = {},
  { timeoutMs = DEFAULT_TIMEOUT_MS, wakeTimeoutMs = DEFAULT_WAKE_TIMEOUT_MS } = {}
) {
  if (!COMMAND_TYPES.includes(type)) {
    throw new Error(`GeoSpoof command ${type}: not a command`);
  }
  if (!(await waitForListener(wakeTimeoutMs))) {
    throw new Error(`GeoSpoof command ${type}: ${ADDON_ID} is not running`);
  }
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = lazy.setTimeout(() => {
      pending.delete(id);
      reject(new Error(`GeoSpoof command ${type}: timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    pending.set(id, { type, resolve, reject, timer });
    const listener = listeners.at(-1);
    try {
      if (!listener) {
        throw new Error(`${ADDON_ID} stopped listening`);
      }
      listener({ id, type, payload });
    } catch (e) {
      lazy.clearTimeout(timer);
      pending.delete(id);
      reject(new Error(`GeoSpoof command ${type}: ${e.message ?? e}`));
    }
  });
}

/**
 * The add-on's answer to command `id`. Only the built-in add-on may answer; anything else, or an
 * id with nothing waiting, is ignored. Returns whether the answer was taken.
 */
function reply(id, callerId, result) {
  if (callerId !== ADDON_ID) {
    logWarning(`a reply from ${callerId} was ignored: only ${ADDON_ID} answers commands`);
    return false;
  }
  const entry = pending.get(id);
  if (!entry) {
    return false;
  }
  pending.delete(id);
  lazy.clearTimeout(entry.timer);
  if (result?.ok === true) {
    entry.resolve(result.value);
  } else {
    const why = typeof result?.error === "string" ? result.error : "failed";
    entry.reject(new Error(`GeoSpoof command ${entry.type}: ${why}`));
  }
  return true;
}

/** Callers use this object, so a test can replace send() on it. */
export const GeoSpoofCommands = { send, reply, addListener };
