# Contributing to Hush

Thanks for helping. Hush is a small project, so every bug report, test on a new site and pull request makes a difference.

## Ways to help

- **Report a bug.** Use the [bug report form](https://github.com/sethmfuller/hush/issues/new?template=bug_report.yml) and paste what **Copy diagnostics** (at the bottom of the popup) gives you. It holds Hush's version, your browser, the site's name and recent events, and never your words.
- **Try Hush on a site** that isn't in the table in the [README](README.md#how-hush-chooses-a-muting-method), such as Netflix, Disney+ or Max, and tell us how it went in [Discussions](https://github.com/sethmfuller/hush/discussions).
- **Suggest an idea** in [Discussions](https://github.com/sethmfuller/hush/discussions/categories/ideas), or with the [feature request form](https://github.com/sethmfuller/hush/issues/new?template=feature_request.yml) once it's concrete.
- **Fix something.** Issues labelled [good first issue](https://github.com/sethmfuller/hush/labels/good%20first%20issue) are a good start. For a larger change, open an issue first so we can agree on the approach before you put time in.

Questions go in [Discussions](https://github.com/sethmfuller/hush/discussions/categories/q-a) rather than issues. Security problems go through [private reporting](SECURITY.md), not public issues.

## Set up

You need Node.js 22 or later, npm and Chrome 116 or later.

```bash
git clone https://github.com/sethmfuller/hush.git
cd hush
npm install
npm run build
```

The first build downloads the speech model (about 40 MB) into `.cache/` and checks its hash. Load the `dist/` folder in `chrome://extensions` with **Developer mode** on and **Load unpacked**. If you also have Hush from the Chrome Web Store, turn that copy off while you work.

`npm run watch` rebuilds the TypeScript as you edit. Files in `public/` and the HTML pages are copied only by `npm run build`. After a rebuild, reload the extension in `chrome://extensions`, then reload any open Prime Video or YouTube tab, because its old content scripts stop working.

## Find your way around

[README.md](README.md#how-it-works) has a map of the folders, and [CLAUDE.md](CLAUDE.md) explains the architecture: the service worker, offscreen document, popup and content scripts, how they message each other, the two muting modes and the time bases that most timing bugs come from. It's written for AI coding assistants but works as a guide for people too.

The logic in `src/muter/` and the subtitle parsers is pure TypeScript with unit tests. The browser wiring around it has no automated tests, so for those changes, say in your pull request what you tried by hand. [store/test-plan.md](store/test-plan.md) is the manual check run before each release.

## Before you open a pull request

Run the same checks as CI:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

Then:

- **Add tests** for changes to the pure logic.
- **Update the changelog.** If users would notice the change, add a line under **Unreleased** in [CHANGELOG.md](CHANGELOG.md), written for users rather than developers.
- **Keep the docs in step.** If you change the supported sites, limits or steps, update both [README.md](README.md) and the in-extension guide (`src/guide/guide.html`). If you change permissions, network requests or what Hush stores, update [PRIVACY.md](PRIVACY.md) and `store/listing.md` too.
- **Keep real blocked words out** of tests, issues, commits and pull requests. Use harmless stand-ins such as `apple` or `heck`. The built-in list in `src/shared/blocked-words.ts` is the only place for real ones.
- **Keep the scope small.** One change per pull request is easier to review and to undo.

Pull requests are merged with **rebase and merge**, so keep each commit meaningful, with a message that says what changed and why. To catch up with `main`, rebase your branch onto it rather than merging `main` in.

## Releases

The maintainer handles releases: the version is bumped in `package.json`, the **Release** workflow builds the zip and creates a GitHub release, and it can submit the same zip to the Chrome Web Store.

## Code of conduct

Everyone taking part is expected to follow the [code of conduct](CODE_OF_CONDUCT.md).

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE).
