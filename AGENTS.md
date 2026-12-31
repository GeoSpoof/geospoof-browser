# Agent instructions

GeoSpoof Browser: Firefox ESR plus a small patch set, with the GeoSpoof extension built in as its
UI, so location, time zone and language change at any time with no restart. Design:
`docs/blueprint.md`. Decisions: `docs/decisions.md`. Detail for each area is in the agents' local steering
(`.kiro/steering/`, not in the repo: `product.md`, `tech.md`, `patches.md`, `leak-testing.md`,
`release.md`); read the one for your task. The repo's own statement of each rule is cited beside it.

The rules, from Tor Browser's and Camoucat's practice and Anthropic's guidance on agent-maintained
code (blueprint section 3):

1. **Tests are the verifier.** Every engine change starts as a failing test (a patch test in
   Mozilla's harness, and a leak-suite case for anything web-visible). Never loosen, skip or retry a
   test to get green.
2. **The leak matrix is JSON and agents only change `expected`**, with the run as evidence.
3. **Stock Firefox ESR is the oracle.** A difference from it that isn't location, time or language
   is a bug until a decision says otherwise.
4. **One concern per patch, one patch per PR** where possible. Patches change only through
   `scripts/export-patches.sh`, never by hand, and each carries its header.
5. **Stay inside the patch budgets** (blueprint 4.4), or write the decision down.
6. **Decisions live in `docs/decisions.md`** with date, reason and evidence. Don't reopen one without
   new evidence.
7. **Output stays small.** Scripts print a few lines, logs go to `$GSB_WORK/logs/`, each error is one
   `ERROR` line.
8. **Long work leaves a trail**: a progress file under `.agents/tasks/<name>/` (gitignored) and
   commits as you go. A new session reads that file and `git log` first.
9. **A separate reviewer** checks each change. For a patch: the patch, its test and the leak-matrix
   diff.
10. **Runbooks are checklists** (`docs/rebase.md`, `docs/security-releases.md`), copied into the PR
    and ticked.
11. **Safety on the build Mac**: never touch the maintainer's own Firefox or its profile; throwaway profiles in
    `/tmp/gsb-*`; kill only PIDs you started; long builds in the background; signing keys and
    release secrets go only in GitHub's protected `release` environment; signed commits; gitleaks pre-commit, never `--no-verify`.
12. **Undetectable inside the browser is the goal** (`docs/decisions.md`, "The goal is no tell inside the browser"), not a claim
    about a build. Say what the leak suite measured, and keep measured, read and inferred apart.

Agents merge their own green PRs (`docs/decisions.md`, "Agents merge their own green PRs"; the policy
file is local, `.kiro/merge-policy.json`, not in the repo), with a squash merge and never `--admin`.
