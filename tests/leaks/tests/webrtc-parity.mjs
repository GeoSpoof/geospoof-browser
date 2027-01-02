// Copyright (c) 2027 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// webrtc-parity: what a page reads from WebRTC with the "WebRTC Protection" switch on and off,
// against stock Firefox ESR (docs/decisions.md, 2027-01-02, "WebRTC Protection sends WebRTC
// through the proxy a page was loaded through, and is on by default").
//
// The page gathers as geospoof.com/test does (one RTCPeerConnection with a public STUN server,
// a data channel, an offer with audio and video), waits for gathering to complete, and returns
// its local description and every local-candidate report from getStats(). Addresses are reduced
// to classes (mDNS name, private, public, unspecified), ports and per-connection tokens to
// placeholders, so two builds on one network compare equal exactly when a page could not tell
// them apart by WebRTC. No address is written to the log or the results.
//
// Without a proxy (b.test, DIRECT): GeoSpoof Browser with the switch off and on must equal stock
// ESR with default prefs, and stock ESR with proxy_only_if_behind_proxy must equal it too (the
// pref does nothing without a proxy). Through a proxy (c.test, sent to a local HTTP proxy by a
// PAC file): the switch on must equal stock ESR with proxy_only_if_behind_proxy and show the page
// no IP address at all, while stock ESR with default prefs shows the real public address there
// (the check that the probe can see it); the switch off must equal stock ESR with default prefs.
import http from "node:http";
import fs from "node:fs";
import { configure, launch, PLACES, STOCK_ESR } from "../lib/session.mjs";
import { AddonMessenger } from "../lib/extension.mjs";
import { sleep } from "../lib/bidi.mjs";

const PREF = "media.peerconnection.ice.proxy_only_if_behind_proxy";
/** The prefs Firefox's own webRTCIPHandlingPolicy values set (ext-privacy.js). */
const ICE_PREFS = ["no_host", "default_address_only", "proxy_only", "proxy_only_if_behind_proxy"].map(n => `media.peerconnection.ice.${n}`);
const STUN = "stun:stun.l.google.com:19302";
const DIRECT_HOST = "b.test";
const PROXIED_HOST = "c.test";

/** Page code: gather once and return the local description and the local-candidate reports. */
export const GATHER = `(async () => {
  const pc = new RTCPeerConnection({ iceServers: [{ urls: ${JSON.stringify(STUN)} }] });
  pc.createDataChannel("probe");
  await pc.setLocalDescription(await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: true }));
  const start = Date.now();
  while (pc.iceGatheringState !== "complete" && Date.now() - start < 20000) {
    await new Promise(r => setTimeout(r, 100));
  }
  const state = pc.iceGatheringState;
  const sdp = pc.localDescription ? pc.localDescription.sdp : "";
  const stats = [];
  const types = {};
  let dataChannels = 0;
  (await pc.getStats()).forEach(r => {
    // The data channel's report is counted apart so the log shows it, and compared like the rest:
    // through a proxy with the switch on, GeoSpoof Browser lists it and stock ESR with the pref
    // doesn't, in 3 of 3 runs each (2027-01-02, the webrtc-proxied evidence in the leak matrix).
    if (r.type === "data-channel") dataChannels++;
    else types[r.type] = (types[r.type] || 0) + 1;
    if (r.type === "local-candidate") {
      stats.push({ candidateType: r.candidateType, protocol: r.protocol, address: r.address ?? r.ip ?? null, relayProtocol: r.relayProtocol ?? null });
    }
  });
  pc.close();
  return JSON.stringify({ state, sdp, stats, types, dataChannels });
})()`;

/** An address's class; never the address itself. */
export function addressClass(a) {
  if (a === null || a === undefined || a === "") return "none";
  if (/\.local$/i.test(a)) return "mdns";
  if (a === "0.0.0.0" || a === "::") return "unspecified";
  if (/^\d+\.\d+\.\d+\.\d+$/.test(a)) {
    const [x, y] = a.split(".").map(Number);
    if (x === 127) return "loopback4";
    if (x === 10 || (x === 172 && y >= 16 && y < 32) || (x === 192 && y === 168) || (x === 169 && y === 254) || (x === 100 && y >= 64 && y < 128)) {
      return "private4";
    }
    return "public4";
  }
  if (a.includes(":")) {
    const l = a.toLowerCase();
    if (l === "::1") return "loopback6";
    if (/^f[cd]/.test(l) || /^fe[89ab]/.test(l)) return "private6";
    return "public6";
  }
  return "other";
}
const isIp = c => /^(public|private|loopback)/.test(c);

/** "a=candidate:…" with its foundation, priority and port dropped and its addresses classed. */
function candidateShape(line) {
  const t = line.replace(/^a=candidate:/, "").trim().split(/\s+/);
  const [, component, transport, , address] = t;
  const at = k => (t.indexOf(k) >= 0 ? t[t.indexOf(k) + 1] : null);
  const raddr = at("raddr");
  const tcptype = at("tcptype");
  return `${component} ${transport.toLowerCase()} ${addressClass(address)} typ ${at("typ")}${raddr !== null ? ` raddr ${addressClass(raddr)}` : ""}${tcptype ? ` tcptype ${tcptype}` : ""}`;
}

/** What a page could compare between two builds: the description and the stats, normalised. */
export function shape(raw) {
  const candidates = [];
  const lines = [];
  for (const line of raw.sdp.split(/\r?\n/).filter(Boolean)) {
    if (line.startsWith("a=candidate:")) {
      candidates.push(candidateShape(line));
      continue;
    }
    lines.push(
      line
        .replace(/^o=(\S+) \d+ (\d+)/, "o=$1 <id> $2")
        .replace(/^(a=fingerprint:\S+) .*/, "$1 <fingerprint>")
        .replace(/^(a=ice-(?:ufrag|pwd)):.*/, "$1:<token>")
        .replace(/^a=ssrc:\d+/, "a=ssrc:<ssrc>")
        .replace(/^(a=ssrc-group:\S+)( \d+)+/, "$1 <ssrcs>")
        .replace(/^m=(\S+) \d+/, "m=$1 <port>")
        .replace(/^c=IN (IP[46]) (\S+)/, (_, f, a) => `c=IN ${f} ${addressClass(a)}`)
        .replace(/^a=rtcp:\d+ IN (IP[46]) (\S+)/, (_, f, a) => `a=rtcp:<port> IN ${f} ${addressClass(a)}`)
        .replace(/\{[0-9a-f-]{36}\}/gi, "{uuid}")
    );
  }
  return {
    state: raw.state,
    sdpLines: lines,
    sdpCandidates: candidates.sort(),
    stats: raw.stats.map(s => `${s.candidateType} ${s.protocol} ${addressClass(s.address)}${s.relayProtocol ? ` relay ${s.relayProtocol}` : ""}`).sort(),
    statsTypes: raw.types,
    dataChannels: raw.dataChannels,
  };
}

/** The address classes a page sees, in the description and the stats. */
function classesSeen(s) {
  const seen = new Set();
  for (const c of s.sdpCandidates) {
    for (const part of c.split(" ")) if (isIp(part)) seen.add(part);
  }
  for (const line of s.sdpLines) {
    const m = line.match(/^(?:c=IN|a=rtcp:\S+ IN) IP[46] (\S+)/);
    if (m && isIp(m[1])) seen.add(m[1]);
  }
  for (const c of s.stats) {
    for (const part of c.split(" ")) if (isIp(part)) seen.add(part);
  }
  return [...seen].sort();
}

/** Sorted entries as "entry ×n". */
function counted(list) {
  const n = new Map();
  for (const e of list) n.set(e, (n.get(e) || 0) + 1);
  return [...n].map(([e, k]) => (k > 1 ? `${e} ×${k}` : e)).join(", ");
}
/** A compact description of a shape for the log and the case details (classes only). */
const brief = s => `state ${s.state}; SDP [${counted(s.sdpCandidates)}]; stats [${counted(s.stats)}]; data-channel reports ${s.dataChannels}`;

/** The first difference between two shapes, or null. */
function diff(a, b) {
  for (const key of ["state", "sdpCandidates", "stats", "statsTypes", "dataChannels"]) {
    if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) {
      return `${key}: ${JSON.stringify(a[key])} vs ${JSON.stringify(b[key])}`;
    }
  }
  const n = Math.max(a.sdpLines.length, b.sdpLines.length);
  for (let i = 0; i < n; i++) {
    if (a.sdpLines[i] !== b.sdpLines[i]) return `SDP line ${i}: ${a.sdpLines[i]} vs ${b.sdpLines[i]}`;
  }
  return null;
}

/**
 * A minimal HTTP proxy: serves the PAC file at /proxy.pac (only c.test goes through it) and
 * forwards every absolute-URI request to the test server, counting what it forwards.
 */
function startProxy(serverPort) {
  return new Promise(resolve => {
    const proxy = http.createServer((req, res) => {
      if (req.url === "/proxy.pac") {
        const port = proxy.address().port;
        res.writeHead(200, { "content-type": "application/x-ns-proxy-autoconfig" });
        res.end(`function FindProxyForURL(url, host) { return host === ${JSON.stringify(PROXIED_HOST)} ? "PROXY 127.0.0.1:${port}" : "DIRECT"; }`);
        return;
      }
      let u;
      try {
        u = new URL(req.url);
      } catch {
        res.writeHead(400);
        res.end();
        return;
      }
      proxy.forwarded.push(u.hostname);
      const up = http.request({ host: "127.0.0.1", port: serverPort, path: u.pathname + u.search, method: req.method, headers: req.headers }, r => {
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
      });
      up.on("error", () => {
        res.writeHead(502);
        res.end();
      });
      req.pipe(up);
    });
    proxy.forwarded = [];
    proxy.listen(0, "127.0.0.1", () => resolve(proxy));
  });
}

async function gather(ctx, bidi, host) {
  const tab = await bidi.newTab();
  await bidi.navigate(tab, `http://${host}:${ctx.server.address().port}/size.html`);
  const raw = JSON.parse(await bidi.evaluate(tab, GATHER, { timeoutMs: 40000 }));
  await bidi.cmd("browsingContext.close", { context: tab });
  const s = shape(raw);
  ctx.log(`webrtc-parity: ${host}: ${brief(s)}`);
  return s;
}

/** The four ICE prefs as the parent has them: value, and whether a user value is set. */
async function icePrefs(bidi, chrome) {
  return JSON.parse(
    await bidi.evaluate(
      chrome,
      `JSON.stringify(Object.fromEntries(${JSON.stringify(ICE_PREFS)}.map(n => [n, { value: Services.prefs.getBoolPref(n, false), user: Services.prefs.prefHasUserValue(n) }])))`
    )
  );
}

/** Wait until the engine has applied the switch (the pref's value follows the policy). */
async function waitForPref(bidi, chrome, want) {
  for (let i = 0; i < 50; i++) {
    const p = await icePrefs(bidi, chrome);
    if (p[PREF].value === want) return p;
    await sleep(100);
  }
  return icePrefs(bidi, chrome);
}

export async function run(ctx) {
  const cases = [];
  const surfaces = {};
  const check = (name, ok, detail) => {
    cases.push({ name, ok: !!ok, detail });
    if (!ok) ctx.log(`case failed: ${name}: ${detail}`);
  };
  if (!fs.existsSync(STOCK_ESR)) {
    ctx.error("webrtc-parity", "setup", `no stock Firefox ESR at ${STOCK_ESR}`);
    return { cases, surfaces, setupFailed: true };
  }
  const proxy = await startProxy(ctx.server.address().port);
  ctx.onExit(() => proxy.close());
  // The PAC file, and no media plugin downloads in either build: OpenH264 lands in a new profile
  // within 90 s and then adds H.264 to the offer's video codecs, so a read after it differs from
  // one before it (measured on GeoSpoof Browser 2027-01-02; stock ESR downloads it the same way,
  // docs/mozilla-services.md). With updates off, neither build has it at 3 s or at 90 s.
  const pacPrefs = {
    "network.proxy.type": 2,
    "network.proxy.autoconfig_url": `http://127.0.0.1:${proxy.address().port}/proxy.pac`,
    "media.gmp-manager.updateEnabled": false,
  };
  const quiet = { "media.gmp-manager.updateEnabled": false };
  const stockRead = async (extraPrefs, hosts) => {
    const { browser, bidi } = await launch(ctx, { bin: STOCK_ESR, kind: "stock ESR", extraPrefs });
    try {
      const out = {};
      for (const h of hosts) out[h] = await gather(ctx, bidi, h);
      return out;
    } finally {
      await browser.stop();
    }
  };
  try {
    // Stock ESR: default prefs without a proxy; the pref without a proxy and through one; default
    // prefs through one.
    const stockDefault = (await stockRead(quiet, [DIRECT_HOST]))[DIRECT_HOST];
    const stockPref = await stockRead({ [PREF]: true, ...pacPrefs }, [DIRECT_HOST, PROXIED_HOST]);
    const stockDefaultProxied = (await stockRead(pacPrefs, [PROXIED_HOST]))[PROXIED_HOST];
    const forwardedByStock = proxy.forwarded.filter(h => h === PROXIED_HOST).length;
    if (!stockDefault.stats.some(c => /^srflx .* public[46]/.test(c))) {
      ctx.error("webrtc-parity", "setup", `stock ESR gathered no server-reflexive public address (is ${STUN} reachable?): ${brief(stockDefault)}`);
      return { cases, surfaces, setupFailed: true };
    }
    check(`${PROXIED_HOST} pages came through the proxy`, forwardedByStock >= 2, `${forwardedByStock} request(s) forwarded for ${PROXIED_HOST}`);
    check("stock ESR: proxy_only_if_behind_proxy changes nothing without a proxy", diff(stockPref[DIRECT_HOST], stockDefault) === null, diff(stockPref[DIRECT_HOST], stockDefault) ?? brief(stockDefault));
    const realThroughProxy = classesSeen(stockDefaultProxied);
    check("stock ESR with default prefs shows the real public address to a page loaded through a proxy", realThroughProxy.some(c => c.startsWith("public")), realThroughProxy.join(", ") || "no address");

    // GeoSpoof Browser, spoofing Tokyo, with the PAC file: b.test is DIRECT, c.test proxied.
    const { browser, bidi } = await launch(ctx, { extraPrefs: pacPrefs });
    let onDirect, offDirect, onProxied, offProxied, onPrefs, offPrefs, defaultOn;
    try {
      const chrome = await bidi.chromeContext();
      const early = new AddonMessenger(bidi, chrome, ctx.log);
      await early.open();
      defaultOn = (await early.send({ type: "GET_SETTINGS" })).webrtcProtection;
      const addon = await configure(ctx, "webrtc-parity", bidi, { main: PLACES.tokyo });
      if (!addon) return { cases, surfaces, setupFailed: true };
      await addon.send({ type: "SET_WEBRTC_PROTECTION", payload: { enabled: true } });
      onPrefs = await waitForPref(bidi, chrome, true);
      onDirect = await gather(ctx, bidi, DIRECT_HOST);
      onProxied = await gather(ctx, bidi, PROXIED_HOST);
      await addon.send({ type: "SET_WEBRTC_PROTECTION", payload: { enabled: false } });
      offPrefs = await waitForPref(bidi, chrome, false);
      offDirect = await gather(ctx, bidi, DIRECT_HOST);
      offProxied = await gather(ctx, bidi, PROXIED_HOST);
    } finally {
      await browser.stop();
    }
    check("a new profile has WebRTC Protection on", defaultOn === true, `webrtcProtection ${defaultOn}`);
    const onlyPref = want => p => ICE_PREFS.every(n => !p[n].user && p[n].value === (n === PREF ? want : false));
    check("switch on: only proxy_only_if_behind_proxy is on, as a default (no user value)", onlyPref(true)(onPrefs), JSON.stringify(onPrefs));
    check("switch off: every ICE pref is Firefox's default", onlyPref(false)(offPrefs), JSON.stringify(offPrefs));
    const dOnDirect = diff(onDirect, stockDefault);
    const dOffDirect = diff(offDirect, stockDefault);
    check("no proxy, switch on: WebRTC equals stock ESR", dOnDirect === null, dOnDirect ?? brief(onDirect));
    check("no proxy, switch off: WebRTC equals stock ESR", dOffDirect === null, dOffDirect ?? brief(offDirect));
    const dOnProxied = diff(onProxied, stockPref[PROXIED_HOST]);
    const dOffProxied = diff(offProxied, stockDefaultProxied);
    const seenOnProxied = classesSeen(onProxied);
    check("through a proxy, switch on: WebRTC equals stock ESR with proxy_only_if_behind_proxy", dOnProxied === null, dOnProxied ?? brief(onProxied));
    check("through a proxy, switch on: no IP address in the SDP or getStats()", seenOnProxied.length === 0, seenOnProxied.join(", ") || brief(onProxied));
    check("through a proxy, switch off: WebRTC equals stock ESR", dOffProxied === null, dOffProxied ?? brief(offProxied));
    const parityOk = cases.filter(c => /no proxy|new profile|switch (on|off): (only|every)|changes nothing/.test(c.name)).every(c => c.ok);
    const proxiedOk = cases.filter(c => /through a proxy|came through|real public address/.test(c.name)).every(c => c.ok);
    surfaces["webrtc-parity"] = {
      measured: parityOk ? "spoofed" : "known-gap",
      value: `no proxy: switch on ${dOnDirect ? `differs (${dOnDirect})` : "equals stock"}, off ${dOffDirect ? `differs (${dOffDirect})` : "equals stock"}; stock ${brief(stockDefault)}; new profile webrtcProtection ${defaultOn}`,
    };
    surfaces["webrtc-proxied"] = {
      measured: proxiedOk ? "spoofed" : "known-gap",
      value: `through a proxy: switch on ${dOnProxied ? `differs from stock with the pref (${dOnProxied})` : "equals stock with the pref"}, addresses seen ${seenOnProxied.join(", ") || "none"}; switch off ${dOffProxied ? `differs (${dOffProxied})` : "equals stock"}; stock default shows ${realThroughProxy.join(", ") || "none"}`,
    };
    return { cases, surfaces };
  } finally {
    proxy.close();
  }
}
