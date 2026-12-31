# Contributing to GeoSpoof Browser

Issues and pull requests are welcome.

- **A bug or an idea:** [open an issue](https://github.com/GeoSpoof/geospoof-browser/issues/new/choose).
  The bug form asks for the version line from About and your macOS version. Issues are public, so
  leave out your real location, your IP address and the output of about:support.
- **A security problem:** report it privately, as [SECURITY.md](SECURITY.md) describes.
- **The extension in Chrome, Safari or Firefox:** that's the
  [GeoSpoof extension](https://github.com/GeoSpoof/geospoof)'s repository. This one only patches the
  copy built into the browser (`extension/`).

## Licence of contributions

By opening a pull request, you agree that your contribution is licensed under the licence of the
files it changes: the [Mozilla Public License 2.0](LICENSE) for everything except `extension/`,
which is Apache-2.0 like the extension it patches. A new source file of ours starts with the
MPL-2.0 header. The GeoSpoof names and artwork aren't licensed for reuse
([`NOTICE`](NOTICE)).

## How changes are made

[`AGENTS.md`](AGENTS.md) lists the rules this repo is maintained by, for people and agents alike.
The ones a pull request meets most often:

- **Tests first.** An engine change comes with a test in Mozilla's harness that fails without it,
  and anything a web page can see gets a case in the leak suite (`tests/leaks/`).
- **Stock Firefox ESR is the reference.** A difference from Mozilla's Firefox ESR of the same version
  that isn't location, time zone or language is a bug, unless `docs/decisions.md` says otherwise.
- **One concern per patch, one patch per pull request** where possible. Edit the Firefox source in
  the work tree and regenerate `patches/` with `scripts/export-patches.sh`; never edit a patch file
  by hand.
- **The leak matrix** (`tests/leak-matrix.json`) changes only in `expected`, with the run that
  shows it.
- **Decisions** go in `docs/decisions.md`, with the date, the reason and the evidence.

Building needs an Apple silicon Mac with Xcode and about 60 GB free: see
[docs/building.md](docs/building.md). The design is in [docs/blueprint.md](docs/blueprint.md).

## Before you open a pull request

```sh
brew install gitleaks shellcheck
git config core.hooksPath .githooks       # the secret check before each commit
GSB_PUBLIC_WORDS= scripts/check-public.sh  # what CI checks for public content
```

Use a [Conventional Commits](https://www.conventionalcommits.org/) title (`fix: …`, `feat: …`,
`docs: …`), and say in the description what changed, why, and how you checked it. CI
(`.github/workflows/ci.yml`) runs the public-content and secret checks, shellcheck and the workflow
checks, applies the patches to Mozilla's verified source and builds the built-in add-on with its
tests. A first-time contributor's CI run waits for a maintainer's approval. The full build, the
engine tests and the leak suite don't fit on GitHub's runners, so for a change to the browser they
run on the maintainer's Mac before it's merged. Pull requests are squash-merged.
