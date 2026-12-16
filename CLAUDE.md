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

CI (`.github/workflows/ci.yml`) runs `npm ci`, typecheck, lint, test and build on pushes to `main` and on pull requests. `release.yml` is run by hand from the Actions tab: it takes the version from `package.json`, fails if tag `v<version>` exists, and publishes a GitHub release with `dist/` zipped, source maps left out. Dependabot (`.github/dependabot.yml`) opens weekly update PRs for actions and npm packages, except `vosk-browser`.

The version lives only in `package.json`: `public/manifest.json` must not set one, and `build.mjs` adds it to `dist/manifest.json`. Bump it with `npm version <x.y.z> --no-git-tag-version` so `package-lock.json` follows.

After reloading the extension, also reload any Prime Video or YouTube tab, because its old content scripts are orphaned.

## Architecture

### Contexts and messaging

Each context is a separate bundle. Messages are typed in `src/shared/messages.ts` and routed by their `target` field, so every listener must ignore targets other than its own. A send succeeds if any page receives it, so the offscreen document acknowledges its messages with `true`.

- **Service worker** (`src/background/`): starts and stops sessions when the popup asks, gets the tabCapture stream ID, and owns the offscreen document. It can be suspended at any time, so session state lives in `chrome.storage.session`, not module variables (`src/shared/session.ts`).
- **Offscreen document** (`src/offscreen/offscreen.ts`): the audio graph, recognizer and all mute scheduling. It cannot use `chrome.storage`; the service worker passes settings in with `start` and relays later changes. It also keeps the `Snapshot` (status, mute count) that the popup requests with `hello`.
- **Popup** (`src/popup/`): opens from the toolbar icon, with start/stop, the subtitles/delay indicator, a count of muted words, and two collapsed list editors built by `listEditor`: blocked words and spoilers (with an on/off switch). It is the only UI page; it receives `target: 'popup'` messages and writes settings straight to storage. Chrome closes it on any focus loss, so it must rebuild its view each time it opens and save every edit at once. Closing it does not end the session.
- **Prime Video scripts** (`src/prime/`): `hook-main.ts` runs in the page's MAIN world and wraps `fetch`/XHR to find subtitles. It has no extension APIs, so it passes data by `window.postMessage` to `content.ts` (isolated world), which sends cues and the video clock to the service worker, which relays them to offscreen only if they come from the captured tab.
- **YouTube scripts** (`src/youtube/`): the same split. The hook can only read caption files the player loads itself (`/api/timedtext`), because direct requests get an empty file without the player's `pot` token, so while Hush is running, `content.ts` asks the hook to set the player's caption track to English until the file arrives, with captions hidden (the player turns saved-on captions on several seconds into a page, so the first try acts only if they are saved as off), and then restore the track and YouTube's saved caption choices. `content.ts` learns from `resend` and `stopped` whether its tab is captured. Ads share the main `<video>` and load their own caption files: files are matched to the page's video ID, and `content.ts` sends `clock-lost` while the player has `ad-showing`, which switches to live mode. Page navigation is in-place, so a new video ID sends `subs-reset`. There is no on-screen caption fallback.

Audio graph: the stream goes through DelayNode then GainNode to the output. It is also tapped undelayed by an AudioWorklet, resampled to 16 kHz and fed to the `Recognizer`.

### Two muting modes

`subtitlesActive()` in `offscreen.ts` picks the mode. Subtitles are always tried first and there is no setting to turn them off; live is the fallback:

- **Live**: audio is delayed (`delaySec`). Recognizer words go through `WordMatcher` then `planMuteWindow`. Vosk partial results have no timestamps, so their windows are estimated from measured latency; final results are timed.
- **Subtitles**: no delay. `subtitles.ts` estimates word positions within cues (YouTube's auto-generated captions give real ones, in `Cue.starts`) and always mutes words the captions censor (`MASKED`), and `mediaclock.ts` maps them to audio time. The recognizer keeps running, but only so `SubtitleSync` (`calibrate.ts`) can compare speech with cue text, correct the offset, choose between several loaded files, and fall back to on-screen captions (`caption` messages from `content.ts`), then to live mode, when they do not match.

Both modes produce `MuteWindow`s, which `automation.ts` turns into gain events. Automation is cancelled and rebuilt from the full window list on each change. Lengthening the delay replays audio already heard, so `refreshDelay` mutes the repeat (`planDelayChange` in `src/muter/session.ts`, which also holds mode selection, the popup's subtitle status text and the `Snapshot` reducer).

### Time bases

Most timing bugs come from mixing these:

- **Capture time**: `AudioContext.currentTime` when a sample enters the graph. Recognizer word times use this.
- **GainNode time**: capture time + current delay. `MuteWindow`s use this.
- **Media time**: `video.currentTime`. Cues and `MediaWindow`s use this, plus the `SubtitleSync` offset.
- **Epoch ms**: carries clock samples between contexts, converted by `toCtxSample`.

## Conventions

- Logic in `src/muter/`, `resample.ts`, `src/prime/{captions,tracks,ttml}.ts` and `src/youtube/timedtext.ts` is pure (no browser APIs) and unit-tested. Keep browser wiring in the entry points. There are no automated tests for the wiring.
- `src/shared/blocked-words.ts` is the only place that lists the built-in words. Tests use harmless stand-ins; do not write real blocked words elsewhere. A list edited in the popup overrides this file, so edits to it may seem to have no effect until **Reset to defaults**.
- Entries in both word lists can be phrases. `compileBlocklist` returns a `Blocklist`, and `findBlocked` finds words and phrases in a run of words; the live matcher, subtitle windows and caption blanking all go through it. Phrases do not cross subtitle lines or recognizer utterances. What to mute is `mutedEntries(settings)`: `words`, plus `spoilerWords` while `spoilersOn`.
- New settings go in `Settings` and `DEFAULTS` (`src/shared/settings.ts`); stored values are merged over the defaults. The timing settings have no UI.
- Data from `window.postMessage` can come from any script on the page: read it through `pageData` (`src/shared/page-message.ts`), which gives every field as `unknown`.
- Both `hook-main.ts` files must never break the page: they swallow their own errors and only read responses. Prime's endpoint and caption class names are undocumented and may change.

## Build gotchas

- Extension pages forbid eval and Blob workers, so `build.mjs` patches `vosk-browser`: it extracts the worker to `dist/vosk-worker.js` and replaces Emscripten's `new Function` code. It throws if the library's source no longer matches, so expect to revisit the patches when upgrading `vosk-browser`.
- Content scripts are bundled separately as IIFEs; everything else is ESM. A new entry point must be added to the matching list in `build.mjs`.
- The Vosk model is not in git. `build.mjs` downloads it from the `vosk-model-small-en-us-0.15` pre-release on GitHub into `.cache/` (gitignored), checks its SHA-256 and copies it into `dist/`; esbuild passes its file name to `offscreen.ts` as `__MODEL_FILE__`. `MODEL_URL=<url>` downloads from elsewhere. To change models, upload the new file to a release and update `MODEL` in `build.mjs`. Older commits still hold the old model, so the clone stays large unless history is rewritten.
- The offscreen document is created with reason `USER_MEDIA` only, because Chrome closes `AUDIO_PLAYBACK` documents after 30 s of silence.

## Other

- Vosk was chosen in a benchmark against Whisper tiny and Moonshine tiny: it had the lowest median latency (about 0.3 s, against 0.8 s or more) at similar accuracy. The benchmark code is in git history at `d895a14`, under `spike/`.
- `README.md` is for users and new contributors; keep architecture detail in this file. Prime Video support has been tested on the live site. YouTube has been tested on the live player with substitute caption files only: YouTube sends automated browsers empty ones.
- Tuning results (Chromium, synthetic speech over music, 1.5 s delay): all six test words were fully muted at 10 dB, five of six at 0 dB. Each live mute is about 1.3 s wide; less delay or padding trims that but risks leaks.
