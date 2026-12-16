# Hush

Chrome MV3 extension (TypeScript) that listens to a tab's audio, recognizes speech on-device, and mutes blocklisted words. Currently at **Phase 3: subtitle timing on Prime Video**, untested on the real site (Phase 0 capture spike and Phase 1 latency spike are done; results in `spike/results/table.md`).

## Planned file layout

```text
hush/
  public/manifest.json            static files copied to dist/
  build.mjs                       esbuild bundling (3 deps total: typescript, esbuild, @types/chrome)
  src/
    shared/messages.ts            typed runtime messages            [P0]
    background/service-worker.ts  toolbar click, tabCapture, offscreen lifecycle [P0]
    offscreen/offscreen.{html,ts} getUserMedia + Web Audio graph    [P0, extended P2]
    meter/meter.{html,ts}         live level meter + DRM diagnostics [P0]
    recognizer/types.ts           Recognizer interface              [P1]
    recognizer/<engine>.ts        one file per engine under test    [P1]
    muter/match.ts                word matching (pure, unit-tested) [P2]
    muter/schedule.ts             gain automation (pure, unit-tested) [P2]
    options/                      word list, toggle, delay slider   [P2]
  spike/                          Phase 1 latency benchmark harness [P1]
  test/                           unit tests                        [P2]
```

## Phase 0: load it unpacked

```bash
npm install
npm run build
```

1. Open `chrome://extensions`, enable **Developer mode**.
2. **Load unpacked**, select the `dist/` folder.
3. Open a tab with audio (YouTube, Prime Video), start playback.
4. Click the extension's toolbar icon (pin it via the puzzle-piece menu). A small popup opens; press **Start**. A `REC` badge appears.
5. To stop, open the popup and press **Stop**, or close the tab. Closing the popup does not stop muting.
6. The arrow in the popup's top corner opens the full window, with detailed meters, diagnostics and the word list. Closing that window does not stop muting either.

You should still hear the audio: capture silences the tab, and the extension plays it back through Web Audio.

### What the meter tells you

- **RMS / Peak bars** (dBFS, -60 to 0), with a peak-hold marker.
- **Verdict box**
  - green: non-zero samples are arriving, so capture works for this tab.
  - red: exact digital zeros since capture began. Either nothing is playing or the audio is blanked (DRM).
  - amber: zeros after earlier audio (paused), or AudioContext not `running`.
- Sample rate, base and output latency, channel count, track label.

### Test matrix to report back

| Site | HW accel | Meter moves? | Audible? | Verdict color | Notes |
| --- | --- | --- | --- | --- | --- |
| YouTube | on | | | | |
| YouTube | off | | | | |
| Prime Video | on | | | | |
| Prime Video | off | | | | |

Toggle hardware acceleration at `chrome://settings/system` ("Use graphics acceleration when available"), then **Relaunch**. Also note your OS and Chrome version (`chrome://version`).

Tips: play real speech/music, not a paused or loading screen. Tabs on `chrome://` pages cannot be captured.

## Phase 2: muting

```bash
npm install && npm run build && npm test
```

Load `dist/` unpacked (or click the reload icon on the extension's card), open a tab with audio, click the toolbar icon and press **Start**. The popup has the on/off switch, an indicator of whether subtitles or the audio delay is in use, output level and a count of muted words. The full window, opened from the popup, shows:

- **Mute blocked words** on/off. Off means no delay and no recognition.
- **Delay** (0.5 to 3 s, default 1.5). Audio plays this far behind the video. Must exceed recognition latency plus word length.
- **Padding** (default 100 ms) added before and after each muted word.
- **Blocked words**: one per line, `*` wildcard, `#` comments. Click **Save words**.
- Status line, a red lamp while a mute is active, a log of recent mutes, and an **Output** meter showing what you actually hear.

The first start loads a 41 MB speech model (about 1 s).

### How a word gets muted

Vosk (small English model, bundled, runs in a worker) gives partial results as you speak. They have no timestamps, so the muter assumes the word ended 0.2 to 0.9 s ago (measured range) and mutes from the earliest plausible start to the latest plausible end, shifted by the delay. Final results carry real timestamps and are used when they arrive first. A `LATE` tag in the log means the delay was too small for that word.

### Tuning notes from testing (Chromium, synthetic speech over music)

- At the default 1.5 s delay, all six test words were fully muted on the 10 dB clip; on the 0 dB clip one of the six was missed.
- Each detected word mutes about 1.3 s of audio, so roughly 0.4 s of neighbouring speech goes with it. A smaller delay or smaller padding trims this but risks leaks.

### Layout

```text
src/muter/       match.ts (matching), plan.ts (windows), automation.ts (gain events)   unit tested
src/recognizer/  types.ts (swappable interface), vosk.ts, resample.ts                    resample tested
src/offscreen/   audio graph, tap worklet
src/popup/       toolbar popup: start/stop, main settings, mute count
src/meter/       full window: meters, diagnostics, word list, log
src/background/  session start/stop, tab capture, settings relay (offscreen pages cannot use chrome.storage)
test/            vitest, `npm test`
```

### Build notes

`vosk-browser` needs two patches at build time (see `build.mjs`) because extension pages forbid eval: its inline Blob worker is written out as `vosk-worker.js`, and Emscripten's string-built invoker functions are replaced with closures. The build fails loudly if the library changes. `manifest.json` sets an explicit CSP with `wasm-unsafe-eval` so the worker can compile WebAssembly.

## Phase 3: subtitle timing on Prime Video

On Prime Video the extension reads the English subtitle file the player lists, so it knows blocked words in advance and needs no audio delay.

- `src/prime/hook-main.ts` runs in the page, watches responses whose URL contains `PlaybackResources`, and loads the English TTML file. The endpoint is undocumented and may change.
- `src/prime/content.ts` parses it and reports the video clock four times a second.
- `src/muter/subtitles.ts` estimates where a word falls in its line. Files give a time per line, not per word, so each mute is about 1.2 s wide (**Subtitle margin** adjusts it).
- `src/muter/calibrate.ts` compares live recognition with the subtitle text to confirm the file matches and correct any offset (3 matching lines needed, also after an ad break shifts the timeline). An utterance too garbled to match a line still counts as fitting if at least two of its longer words are in the subtitles at that moment. If 8 utterances in a row do not fit, it falls back to live recognition with the delay.

If no file is found, or it does not fit, the extension times mutes from the captions shown on screen instead, so captions must be turned on in the player. It also picks up a whole subtitle file when the player parses one. The line under the mode indicator says which source is in use. On-screen captions are known only once they appear, so a word spoken right at the start of a line can slip through.

Limits: words missing from the subtitles are not muted in this mode, and until sync is confirmed a misaligned file can let words through. Reload the Prime tab after reloading the extension.

### Captions

`src/prime/content.ts` also replaces blocked words with `___` in Prime's on-screen captions before they are drawn. It looks for the player's caption element (an undocumented class name) or, failing that, text that matches the subtitle line playing now. It always runs, even if muting is off or the tab is not being captured.

### Word list

The built-in words live only in `src/shared/blocked-words.ts`. Rebuild after editing it. A list saved in the full window takes priority; **Reset to defaults** goes back to the file. Tests use harmless stand-in words.
