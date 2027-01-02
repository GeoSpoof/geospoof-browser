// Copyright (c) 2026 GeoSpoof LLC.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
//
// GeoSpoof Browser's leak suite (blueprint section 8, AGENTS.md rules 1-3).
//   node tests/leaks/run.mjs [test ...] [--quick] [--app <binary>]
// Tests: runtime-switch, timing, nav-accept-language, popup-about-blank,
// geo-first-call-cross-site, geo-prompt, native-surfaces, stock-parity, language-parity, regional-language-parity,
// look-size, recursion-depth, private-containers, restricted-pages, webrtc-parity.
// Default app: scripts/run.sh --print-bin.
// Prints a few lines; everything else goes to $GSB_WORK/logs/leaks-<time>.log. One
// `ERROR <test> <case>: <reason>` line per failure. Results JSON in tests/leaks/results/
// (gitignored). Each measured surface is compared with tests/leak-matrix.json: a result that
// differs from `expected` fails, in either direction; `unmeasured` prints the measured value.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startServer } from "./server.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../..");
const TESTS = ["runtime-switch", "timing", "nav-accept-language", "popup-about-blank", "geo-first-call-cross-site", "geo-prompt", "native-surfaces", "stock-parity", "language-parity", "regional-language-parity", "look-size", "recursion-depth", "private-containers", "restricted-pages", "webrtc-parity"];
const available = TESTS.filter(t => fs.existsSync(path.join(here, "tests", `${t}.mjs`)));

const args = process.argv.slice(2);
const quick = args.includes("--quick");
const appIndex = args.indexOf("--app");
let bin = appIndex >= 0 ? args[appIndex + 1] : null;
const selected = args.filter((a, i) => !a.startsWith("--") && !(appIndex >= 0 && i === appIndex + 1));
const tests = selected.length ? selected : available;
for (const t of tests) {
  if (!available.includes(t)) {
    console.log(`ERROR run: unknown test ${t} (known: ${available.join(", ")})`);
    process.exit(2);
  }
}

const work = process.env.GSB_WORK || path.join(process.env.HOME, "Library/Caches/GeoSpoofBrowser");
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
fs.mkdirSync(path.join(work, "logs"), { recursive: true });
const logFile = path.join(work, "logs", `leaks-${stamp}.log`);
const browserLog = path.join(work, "logs", `leaks-${stamp}-browser.log`);
const log = msg => fs.appendFileSync(logFile, `${new Date().toISOString()} ${msg}\n`);
const errors = [];
const notes = [];
const exitHooks = [];
process.on("exit", () => exitHooks.forEach(h => h()));
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => process.exit(130));
}

if (!bin) {
  bin = execFileSync(path.join(repo, "scripts/run.sh"), ["--print-bin"], { encoding: "utf8" }).trim();
}
console.log(`leaks: ${tests.join(", ")}${quick ? " (quick)" : ""} on ${bin}`);
console.log(`leaks: log ${logFile}`);

const matrix = JSON.parse(fs.readFileSync(path.join(repo, "tests/leak-matrix.json"), "utf8"));
const server = await startServer();
const systemZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const results = { date: new Date().toISOString(), app: bin, quick, systemZone, tests: {} };
let failed = false;

for (const name of tests) {
  const mod = await import(`./tests/${name}.mjs`);
  const ctx = {
    bin, log, logFile: browserLog, server, quick, systemZone,
    onExit: h => exitHooks.push(h),
    note: n => { notes.push(`${name}: ${n}`); log(`note: ${n}`); },
    error: (test, kase, reason) => errors.push(`ERROR ${test} ${kase}: ${reason}`),
  };
  let out;
  try {
    out = await mod.run(ctx);
  } catch (e) {
    errors.push(`ERROR ${name} harness: ${e.message}`);
    log(e.stack);
    continue;
  }
  results.tests[name] = out;
  const passed = out.cases.filter(c => c.ok).length;
  for (const c of out.cases.filter(c => !c.ok)) {
    errors.push(`ERROR ${name} ${c.name}: ${c.detail}`);
  }
  console.log(`leaks: ${name}: ${passed}/${out.cases.length} cases passed`);
  for (const s of matrix.surfaces.filter(s => s.test === name)) {
    const m = out.surfaces[s.id];
    if (!m) {
      if (s.expected !== "unmeasured") errors.push(`ERROR ${name} ${s.id}: expected ${s.expected}, not measured`);
      continue;
    }
    if (s.expected === "unmeasured") {
      console.log(`leaks: ${s.id}: measured ${m.measured} (matrix: unmeasured)`);
    } else if (m.measured !== s.expected) {
      errors.push(`ERROR ${name} ${s.id}: measured ${m.measured}, matrix expects ${s.expected} (${m.value})`);
    }
    log(`surface ${s.id}: ${m.measured}: ${m.value}`);
  }
}
server.close();

fs.mkdirSync(path.join(here, "results"), { recursive: true });
const resultFile = path.join(here, "results", `leaks-${stamp}.json`);
results.errors = errors;
results.notes = notes;
fs.writeFileSync(resultFile, JSON.stringify(results, null, 2));
for (const e of errors) console.log(e);
failed = errors.length > 0;
if (!quick && TESTS.every(t => tests.includes(t))) {
  fs.writeFileSync(path.join(repo, "docs/leak-report.md"), report());
  console.log("leaks: wrote docs/leak-report.md");
}

/** docs/leak-report.md from this run: what was measured, against the matrix, and what wasn't. */
function report() {
  const cell = v => String(v ?? "").replace(/\|/g, "\\|");
  const lines = [
    "# Leak report",
    "",
    "Regenerated by the leak suite (`node tests/leaks/run.mjs`, the full run, not `--quick`); don't",
    "edit by hand. Everything below is this run's measurement unless it says otherwise. It lists",
    "what this suite checked; it is not a claim that GeoSpoof Browser can't be detected.",
    "",
    `Run: ${results.date}, app \`${path.basename(path.dirname(path.dirname(path.dirname(bin))))}\`, this Mac's zone ${systemZone}.`,
    `Result: ${failed ? `**failed**, ${errors.length} error(s)` : "passed"}.`,
    "",
    "## Cases",
    "",
    "| Test | Passed | Failed |",
    "| --- | --- | --- |",
  ];
  for (const [name, out] of Object.entries(results.tests)) {
    const ok = out.cases.filter(c => c.ok).length;
    lines.push(`| \`${name}\` | ${ok} | ${out.cases.length - ok} |`);
  }
  const measured = s => results.tests[s.test]?.surfaces?.[s.id];
  const spoofed = matrix.surfaces.filter(s => measured(s)?.measured === "spoofed");
  const leaking = matrix.surfaces.filter(s => measured(s) && measured(s).measured !== "spoofed");
  const notRun = matrix.surfaces.filter(s => !measured(s));
  lines.push("", "## Spoofed or matching stock ESR (measured)", "");
  for (const s of spoofed) lines.push(`- \`${s.id}\`: ${s.surface}. ${measured(s).value}`);
  if (!spoofed.length) lines.push("- none");
  lines.push("", "## Still real, partial or a known gap (measured)", "");
  for (const s of leaking) lines.push(`- \`${s.id}\` (**${measured(s).measured}**): ${s.surface}. ${measured(s).value}`);
  if (!leaking.length) lines.push("- none of the surfaces this suite measures");
  lines.push("", "## Not measured in this run", "");
  for (const s of notRun) lines.push(`- \`${s.id}\` (test \`${s.test}\`${results.tests[s.test] ? ", which didn't report it" : ", not run"}): ${s.surface}`);
  if (!notRun.length) lines.push("- none");
  const timing = results.tests.timing?.kinds;
  if (timing) {
    lines.push(
      "",
      "## Cross-site timing (the `timing` test)",
      "",
      "One tab alternating b.test (main location, Los Angeles) and a.test (site location, Tokyo).",
      "Wrong / reads; `pagehide`/`unload` count the old page reading the new site's zone.",
      "",
      "| Kind | First script wrong | Worker wrong | Frame wrong | Old pagehide read new | Old unload read new | Median ms |",
      "| --- | --- | --- | --- | --- | --- | --- |"
    );
    for (const [name, k] of Object.entries(timing)) {
      lines.push(`| ${name} | ${k.firstWrong + k.firstMissing}/${k.navigations} | ${k.workerWrong} | ${k.frameCount ? `${k.frameWrong}/${k.frameCount}` : "–"} | ${k.oldPagehideSawNew}/${k.oldPagehideCount} | ${k.oldUnloadCount ? `${k.oldUnloadSawNew}/${k.oldUnloadCount}` : "–"} | ${k.navMsMedian ?? "–"} |`);
    }
  }
  lines.push("", "## All surfaces", "", "| Surface | Matrix expects | Measured | Value |", "| --- | --- | --- | --- |");
  for (const s of matrix.surfaces) {
    const m = measured(s);
    lines.push(`| \`${s.id}\` | ${s.expected} | ${m ? m.measured : "not measured"} | ${m ? cell(m.value) : ""} |`);
  }
  lines.push("", "## Notes from the run", "");
  for (const n of notes) lines.push(`- ${n}`);
  for (const e of errors) lines.push(`- ${e}`);
  lines.push(
    "",
    "Known limits this suite doesn't measure (blueprint section 13, the extension's",
    "`docs/BACKGROUND.md`): engine-internal checks, timing side channels, the IP address, and",
    "anything a site learns outside the browser.",
    ""
  );
  return lines.join("\n");
}
console.log(`leaks: ${failed ? "FAILED" : "passed"}; results ${path.relative(repo, resultFile)}`);
process.exit(failed ? 1 : 0);
