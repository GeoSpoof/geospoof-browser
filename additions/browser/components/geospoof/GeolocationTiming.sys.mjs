/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * How long Firefox's macOS location provider (Core Location) takes to answer a page, so a tab's
 * override answers in the same time (engine patch E17; docs/decisions.md, "A spoofed position
 * waits as long as Core Location's answer"). The engine sorts them and draws each wait uniformly
 * between two neighbouring times, so the waits keep these times' range and quartiles without
 * landing on the listed values; requests made while one waits are answered with it.
 *
 * Measured 2026-12-30 on a MacBook Air (M4, Mac16,13), macOS 27.0.1, through GeoSpoof Browser 0.1 with GeoSpoof
 * off, Location Services allowed and Firefox's default provider: 10 launches, fresh profile each;
 * per launch getCurrentPosition right after load, again 1 s later, after 10 s idle, then a
 * watchPosition's first callback after another 10 s. The time from the call to the callback, in
 * whole milliseconds, all 39 answers pooled (one watch gave no callback in 30 s). Location Services
 * had a recent fix; a Mac without one for a while was not measured.
 */
export const ANSWER_DELAYS_MS = Object.freeze([
  5, 7, 12, 13, 18, 22, 53, 57, 61, 61, 61, 62, 63, 63, 63, 63, 64, 64, 65, 66, 66, 69, 69, 69, 71,
  71, 71, 72, 73, 73, 75, 75, 75, 79, 81, 86, 89, 99, 164,
]);
