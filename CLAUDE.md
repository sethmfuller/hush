# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Hush is a Chrome MV3 extension (TypeScript, no framework) that captures a tab's audio, recognizes speech on-device, and mutes blocklisted words. On Prime Video and YouTube it uses the subtitle file to schedule mutes ahead of time instead.

## Commands

```bash
npm run build        # bundle to dist/ (load this folder unpacked in chrome://extensions)
npm run watch        # rebuilds TS only; public/ and *.html are copied once, so rerun build after editing them
npm run typecheck    # covers src/ and test/; esbuild does not type-check
npm run lint         # Oxlint with type-aware rules (tsgolint); config in .oxlintrc.json
npm test             # vitest run
npx vitest run test/match.test.ts          # one file
npx vitest run -t "part of a test name"    # one test
```

Build env vars: `OUT=<dir>` changes the output folder (it is deleted first); `TEST_BUILD=1` sets `__TEST__`, which exposes a start/stop toggle as `__onClick` on the service worker and adds debug logging.

CI (`.github/workflows/ci.yml`) runs `npm ci`, typecheck, lint, test and build on pushes to `main` and on pull requests. `release.yml` is run by hand from the Actions tab: it takes the version from `package.json`, fails if tag `v<version>` exists, and publishes a GitHub release with `dist/` zipped, source maps left out. With its `store` input ticked, a second job uploads that zip to the Chrome Web Store item through the store's v2 API (service-account JWT minted with `openssl`, secrets `CWS_SERVICE_ACCOUNT_KEY` and `CWS_PUBLISHER_ID`) and submits it for review; setup is in `store/listing.md`. Dependabot (`.github/dependabot.yml`) opens weekly update PRs for actions and npm packages.

`recognizer-assets.yml` (run by hand with a new `tag`) builds the speech recognizer and publishes it with the model as a GitHub pre-release; see Build gotchas.

Merge pull requests with **rebase and merge** only: never a merge commit or a squash merge. To bring a branch up to date or resolve a conflict, rebase it onto `main` rather than merging `main` into it.

The version lives only in `package.json`: `public/manifest.json` must not set one, and `build.mjs` adds it to `dist/manifest.json`. Bump it with `npm version <x.y.z> --no-git-tag-version` so `package-lock.json` follows.

`CHANGELOG.md` records what changed since the last release under `## Unreleased`. Every change a user would notice (features, fixes, word list, supported sites, permissions, what the popup or guide says) adds a line there in the same commit, in plain words for users, under `### Added`, `### Changed`, `### Fixed` or `### Removed`; internal changes (CI, lint, refactors, tests, store listing) are left out. `npm version` runs `scripts/changelog-cli.mjs`: `preversion` refuses to bump while Unreleased is empty, and `version` turns Unreleased into `## <x.y.z> – <date>`. `release.yml` publishes that section as the release notes, and `test/changelog.test.ts` fails CI if `package.json`'s version has no section. A Claude Code Stop hook (`.claude/hooks/changelog-reminder.sh`, set up in `.claude/settings.json`) reminds Claude once per stop when `src/` or `public/` differ from HEAD but `CHANGELOG.md` does not.

After reloading the extension, also reload any Prime Video or YouTube tab, because its old content scripts are orphaned. Starting Hush on such a tab does this itself: when the tab does not answer `resend`, the service worker reloads it (capture carries on), and `tabs.onUpdated` sends `resend` again whenever the captured tab finishes loading.

## Architecture

### Contexts and messaging

Each context is a separate bundle. Messages are typed in `src/shared/messages.ts` and routed by their `target` field, so every listener must ignore targets other than its own. A send succeeds if any page receives it, so the offscreen document acknowledges its messages with `true`.

- **Service worker** (`src/background/`): starts and stops sessions when the popup asks, gets the tabCapture stream ID, and owns the offscreen document. It can be suspended at any time, so session state lives in `chrome.storage.session`, not module variables (`src/shared/session.ts`). Chrome keeps fullscreen in a captured tab inside the tab, so it makes the window fullscreen while the captured tab is, then restores it (also on stop). It learns of the tab's fullscreen from `tabCapture.onStatusChanged` and from `page-fullscreen` messages that the Prime Video and YouTube content scripts send on `fullscreenchange`, as a backup. The Prime hook logs the player's own `requestFullscreen`/`exitFullscreen` calls, and both content scripts log each `fullscreenchange` with the page and screen sizes (`page-log` messages, kept only for the captured tab). Changes are queued one at a time. On macOS with "Always Show Toolbar in Full Screen" on, a window already in full screen keeps the toolbar above a captured tab's fullscreen page, so when a content script reports the page shorter than the screen, the service worker takes the window out of fullscreen and back in at the extension's request, which hides the toolbar (confirmed on macOS with Chrome 159; the window keeps its ID and tabs and moves to a new Space), and leaves it fullscreen afterwards. Each step (the capture event, the window state before and after, and errors) goes to the diagnostics log through an `offscreen` `log` message.
- **Offscreen document** (`src/offscreen/offscreen.ts`): the audio graph, recognizer and all mute scheduling. It cannot use `chrome.storage`; the service worker passes settings in with `start` and relays later changes. It also keeps the `Snapshot` (status, mute count, and a log of the last 40 status changes, errors and `log` messages) that the popup requests with `hello`; the popup keeps its copy current with the same reducer.
- **Popup** (`src/popup/`): opens from the toolbar icon (or the `toggle-hush` command, Alt+Shift+H, starts and stops Hush on the current tab without it; the service worker shows errors from it on the icon for a few seconds), with start/stop, the subtitles/delay indicator, a count of muted words, and two collapsed list editors built by `listEditor`: blocked words and spoilers (with an on/off switch). Its footer has a line on which sites get subtitles, a **Copy diagnostics** button (`formatDiagnostics` in `src/shared/diagnostics.ts`: version, status, settings counts and the `Snapshot` log, never the words) and a **How Hush works** button that opens `guide.html` (`src/guide/guide.html`; `build.mjs` fills in the built-in word list, blurred until pointed at, through `src/guide/word-list.ts`, and `guide.ts`, its only script, marks the sidebar link of the section being read and plays made-up speech (`demo-speech.ts`) through the popup's terrain in the banner, paused while it is off screen; clicking the banner sends a mute band across) in a new tab; the service worker also opens the guide once on a fresh install. The popup receives `target: 'popup'` messages and writes settings straight to storage. Chrome closes it on any focus loss, so it must rebuild its view each time it opens and save every edit at once. Closing it does not end the session. Its header is an animated sound terrain (`terrain.ts`, plain WebGL rather than three.js, to keep the popup quick to open) that lies flat while stopped, follows the output level while running and sends a coral band across on each `muted` message; with reduced motion it draws one still frame.
- **Prime Video scripts** (`src/prime/`): `hook-main.ts` runs in the page's MAIN world and wraps `fetch`/XHR to find subtitles. It has no extension APIs, so it passes data by `window.postMessage` to `content.ts` (isolated world), which sends cues and the video clock to the service worker, which relays them to offscreen only if they come from the captured tab. Prime often plays the next episode in the same page, so `content.ts` sends `new-title` when the playing video changes (`title.ts`; videos under 5 minutes, such as ads, are ignored), and `SubtitleSync.newTitle` then drops the old file for a newer one or the next to arrive. The hook accepts English TTML or TTML that names no language (`mayBeEnglishTtml`).
- **YouTube scripts** (`src/youtube/`): the same split. The hook can only read caption files the player loads itself (`/api/timedtext`), because direct requests get an empty file without the player's `pot` token, so while Hush is running, `content.ts` asks the hook to set the player's caption track to English until the file arrives, with captions hidden (the player turns saved-on captions on several seconds into a page, so the first try acts only if they are saved as off), and then restore the track and YouTube's saved caption choices. `content.ts` learns from `resend` and `stopped` whether its tab is captured. Ads share the main `<video>` and load their own caption files: files are matched to the page's video ID, and `content.ts` sends `clock-lost` while the player has `ad-showing`, which switches to live mode. Page navigation is in-place, so a new video ID sends `subs-reset`. There is no on-screen caption fallback.

Audio graph: the stream goes through DelayNode then GainNode to the output. It is also tapped undelayed by an AudioWorklet, resampled to 16 kHz and fed to the `Recognizer`.

### Two muting modes

`subtitlesActive()` in `offscreen.ts` picks the mode. Subtitles are always tried first and there is no setting to turn them off; live is the fallback:

- **Live**: audio is delayed (`delaySec`). Recognizer words go through `WordMatcher` then `planMuteWindow`. The recognizer (sherpa-onnx streaming Zipformer, in `src/recognizer/sherpa*.ts`) gives timed words in partial and final results; `sherpa-words.ts` corrects for its timestamps landing late, and `planMuteWindow` adds `timedSlackSec` because they are still estimates. Untimed words would fall back to an estimate from measured latency. The muted list is passed to the recognizer as hotwords (`setWords`), which raises recall over music; a higher `HOTWORDS_SCORE` than 2 gave more false alarms.
- **Subtitles**: no delay. `subtitles.ts` estimates word positions within cues (YouTube's auto-generated captions give real ones, in `Cue.starts`) and always mutes words the captions censor (`MASKED`), and `mediaclock.ts` maps them to audio time. The recognizer keeps running, but only so `SubtitleSync` (`calibrate.ts`) can compare speech with cue text, correct the offset, choose between several loaded files, and fall back to on-screen captions (`caption` messages from `content.ts`), then to live mode, when they do not match. Its blocked-word matches on final results also go to `findLeaks` (`src/muter/leaks.ts`), which logs each one no window covered, with its media time, whether nearby cues hold it and how far the nearest window for it missed, never the word.

Both modes produce `MuteWindow`s, which `automation.ts` turns into gain events. Automation is cancelled and rebuilt from the full window list on each change. Cancelling holds the gain wherever it was, possibly mid-ramp, so a rebuild always ramps back to 1 unless a window covers the present. Lengthening the delay replays audio already heard, so `refreshDelay` mutes the repeat (`planDelayChange` in `src/muter/session.ts`, which also holds mode selection, the popup's subtitle status text and the `Snapshot` reducer).

### Time bases

Most timing bugs come from mixing these:

- **Capture time**: `AudioContext.currentTime` when a sample enters the graph. Recognizer word times use this.
- **GainNode time**: capture time + current delay. `MuteWindow`s use this.
- **Media time**: `video.currentTime`. Cues and `MediaWindow`s use this, plus the `SubtitleSync` offset.
- **Epoch ms**: carries clock samples between contexts, converted by `toCtxSample`.

## Conventions

- Logic in `src/muter/`, `resample.ts`, `src/prime/{captions,title,tracks,ttml}.ts` and `src/youtube/timedtext.ts` is pure (no browser APIs) and unit-tested. Keep browser wiring in the entry points. There are no automated tests for the wiring.
- `src/shared/blocked-words.ts` is the only place that lists the built-in words, in titled groups that the guide page shows as sections. Tests use harmless stand-ins; do not write real blocked words elsewhere. Words added here reach every user except those who removed them; words taken out disappear for everyone.
- Entries in both word lists can be phrases. `compileBlocklist` returns a `Blocklist`, and `findBlocked` finds words and phrases in a run of words; the live matcher, subtitle windows and caption blanking all go through it. Phrases do not cross recognizer utterances. They do cross from one subtitle line to the next when the gap is at most `MAX_LINE_GAP_SEC` (`splitPhraseWindows` in `subtitles.ts`), but only for muting, not for caption blanking. What to mute is `mutedEntries(settings)`: `words`, plus `spoilerWords` while `spoilersOn`.
- New settings go in `Settings` and `DEFAULTS` (`src/shared/settings.ts`). Storage holds `StoredSettings`, not `Settings`: `fromStored` validates each value and fills in defaults, and the word list is saved as `addedWords` and `removedWords` against the built-in list, so edits to `blocked-words.ts` reach users who changed theirs. Raise `SCHEMA_VERSION` when the stored format changes and teach `fromStored` the old one; the service worker rewrites old formats on update (`migrateSettings`). The timing settings have no UI.
- Data from `window.postMessage` can come from any script on the page: read it through `pageData` (`src/shared/page-message.ts`), which gives every field as `unknown`.
- Both `hook-main.ts` files must never break the page: they swallow their own errors and only read responses. Prime's endpoint and caption class names are undocumented and may change.

## Build gotchas

- The recognizer is sherpa-onnx compiled to WebAssembly by `wasm/build.sh` (pinned sherpa-onnx and Emscripten versions; `wasm/hush-asr.c` sets the recognizer config). It is linked with `-sDYNAMIC_EXECUTION=0` because extension pages forbid eval, and runs in a module worker, `dist/sherpa-worker.js`, which loads `hush-asr.js` and writes the model files into the Emscripten file system. The build needs GitHub archive downloads, so it runs in the `recognizer-assets.yml` workflow, not locally.
- Amazon's content scripts match only `/gp/video/*`, `/dp/*` and `/*/dp/*` paths, to stay off shopping and account pages. `matchesPattern` (`src/shared/match-pattern.ts`) applies the manifest's patterns, paths included, when the service worker decides whether a page has subtitle scripts, and a test checks the manifest against sample addresses.
- Content scripts are bundled separately as IIFEs; everything else is ESM. A new entry point must be added to the matching list in `build.mjs`.
- The WebAssembly and the model are not in git. `build.mjs` downloads each file in `SPEECH` from the release in `SPEECH_URL` into `.cache/speech/` (gitignored), checks its SHA-256 and copies it into `dist/` (model files under `dist/speech/`). Setting `SPEECH_URL=<url>` downloads from elsewhere. To change the recognizer or model, run `recognizer-assets.yml` with a new tag, then update `SPEECH_URL` and the hashes (the release's `SHA256SUMS` lists them). Older commits still hold the old Vosk model, so the clone stays large unless history is rewritten.
- The offscreen document is created with reason `USER_MEDIA` only, because Chrome closes `AUDIO_PLAYBACK` documents after 30 s of silence.

## Other

- sherpa-onnx's streaming Zipformer (2023-06-26, int8) replaced Vosk small after a benchmark of blocked words in speech over music: with hotwords it caught 58/50/40/23 of 82 at clean/10/5/0 dB, against Vosk's 53/29/14/3, with a few more false alarms. It is slower to report a word (median 0.56 s after the word ends, against 0.3 s), which fits inside the 1.5 s delay. Larger Vosk and NeMo streaming models were also tried and were slower or less accurate. The first benchmark, of Vosk against Whisper tiny and Moonshine tiny, is in git history at `d895a14`, under `spike/`.
- Automated Chromium cannot grant activeTab, so tab capture fails there unless Chrome is launched with `--allowlisted-extension-id=<id>`; then a `TEST_BUILD` extension can be started through `__onClick`.
- `store/screenshots/` holds the scene page and script that draw the store screenshots from the real popup; redraw them when the popup changes (steps in `store/listing.md`).
- `store/test-plan.md` is the manual check to run on live sites before each store release.
- Store status: published on the Chrome Web Store (https://chromewebstore.google.com/detail/hush/hhmopoeplfgkodmgkejjihheeokkadjh), version 1.0.0 was live by 2026-12-20. Upload each new release's zip in the developer dashboard.
- `README.md` is for users and new contributors, and `src/guide/guide.html` is the in-extension guide for users: keep the supported sites, limits and steps in both in step; keep architecture detail in this file. `PRIVACY.md` is the privacy policy linked from the Chrome Web Store, and `store/` holds the store listing text, permission justifications and images: update them when permissions, network requests or what Hush stores change. The store takes the summary from the manifest's `description` (at most 132 characters). Prime Video support has been tested on the live site. On YouTube, muting from subtitles and the live fallback were both confirmed by hand on the live site (December 2026, version 0.8.0). Automated runs still need substitute caption files: YouTube sends automated browsers empty ones.
- Tuning results (Chromium, synthetic speech over music, 1.5 s delay): all six test words were fully muted at 10 dB, five of six at 0 dB. Each live mute is about 1.3 s wide; less delay or padding trims that but risks leaks.
