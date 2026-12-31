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

/**
 * Core Location's next fixes after it answers (engine patch E17's answerRepeatsMs): pairs of times
 * after the answer at which a running watch is called again, in whole milliseconds, the second 0
 * when only one more fix came. The engine picks one pair at random for each answer, and a request
 * made before they come starts the device again, so they move the position it is answered with
 * instead of calling the watch (as Firefox's provider restarts Core Location for each request).
 *
 * Measured 2026-12-31 on the Mac above, through GeoSpoof Browser 0.1 with GeoSpoof off: 25
 * launches, fresh profile each, a watch running in a tab in front and a getCurrentPosition every
 * 4 s; 161 starts of the device. 143 called the watch 3 times, 18 twice. Listed: the 144 starts
 * whose answer took 30 ms or more (127 with two more fixes, 17 with one). After the other 17, faster answers that came before Core
 * Location's own, both fixes came 56-84 ms later (one 479 ms), a case this list doesn't separate.
 * A time under 1 ms is listed as 1.
 */
export const ANSWER_REPEATS_MS = Object.freeze([
  1, 1, 1, 1, 3, 3, 3, 4, 3, 4, 3, 4, 3, 4, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4,
  4, 4, 5, 4, 5, 4, 5, 4, 5, 4, 5, 4, 5, 4, 5, 4, 5, 4, 5, 4, 5, 4, 5, 4, 5, 4, 6, 5, 5, 5, 5, 5, 5,
  5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 6, 5, 6, 5, 6, 5, 6, 5, 6, 5,
  6, 5, 6, 5, 6, 5, 6, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 7, 6, 7, 6, 7, 6, 7, 6, 7, 6, 7,
  6, 7, 6, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 8, 7, 8, 7,
  8, 7, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 9, 9, 9, 9, 9, 9, 9, 9, 9,
  9, 9, 9, 10, 9, 10, 9, 10, 9, 10, 9, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10,
  10, 10, 10, 11, 10, 11, 10, 11, 11, 11, 11, 11, 11, 11, 12, 12, 12, 13, 13, 13, 15, 15, 17, 18,
  34, 34, 70, 73, 77, 77, 479, 0, 480, 0, 489, 0, 489, 0, 494, 0, 494, 0, 495, 0, 498, 0, 506, 0,
  512, 0, 521, 0, 531, 0, 539, 0, 544, 0, 551, 0, 567, 0, 569, 0,
]);

/**
 * How far each of those fixes moved from the last, in micrometres (E17's answerStepsUm): the
 * engine draws a length between two neighbouring values, in a random direction, and keeps every
 * fix within the longest of them of the position the tab was set to.
 *
 * Measured with the runs above (8 launches, 98 fixes), as counts of the distance in ranges, never
 * a position: under 0.1 mm 29, 0.1-0.3 mm 6, 0.3-1 mm 5, 1-3 mm 5, 3-10 mm 7, 1-3 cm 6, 3-10 cm
 * 10, 10-30 cm 8, 30 cm-1 m 9, 1-3 m 5, 3-10 m 7, 10-30 m 1. Listed: the 76 under 30 cm, spread
 * evenly (by ratio above 0.1 mm) within each range. Longer steps aren't copied: they would take
 * the position more than 1 m from the one set, and they depend on the Mac's surroundings (another
 * run of 6 launches had 4 steps of 10-50 m and none of 3-10 m).
 */
export const FIX_STEPS_UM = Object.freeze([
  2, 5, 9, 12, 16, 19, 22, 26, 29, 33, 36, 40, 43, 47, 50, 53, 57, 60, 64, 67, 71, 74, 78, 81, 84,
  88, 91, 95, 98, 110, 132, 158, 190, 228, 274, 338, 431, 548, 697, 887, 1116, 1390, 1732, 2158,
  2688, 3269, 3883, 4612, 5477, 6505, 7726, 9176, 10959, 13161, 15805, 18981, 22795, 27375, 31861,
  35938, 40536, 45722, 51572, 58171, 65613, 74008, 83477, 94158, 107108, 122874, 140961, 161711,
  185516, 212824, 244152, 280092,
]);
