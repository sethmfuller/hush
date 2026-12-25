# <img src="public/icons/icon-48.png" width="32" alt="" /> Hush

[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/hhmopoeplfgkodmgkejjihheeokkadjh?label=Chrome%20Web%20Store)](https://chromewebstore.google.com/detail/hush/hhmopoeplfgkodmgkejjihheeokkadjh)
[![Users](https://img.shields.io/chrome-web-store/users/hhmopoeplfgkodmgkejjihheeokkadjh)](https://chromewebstore.google.com/detail/hush/hhmopoeplfgkodmgkejjihheeokkadjh)
[![CI](https://github.com/sethmfuller/hush/actions/workflows/ci.yml/badge.svg)](https://github.com/sethmfuller/hush/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

A Chrome extension that mutes words you choose in any tab's audio, such as profanity in a video. Speech is recognized on your computer, so audio never leaves it.

<img src="store/screenshot-1-subtitles.png" width="720" alt="Hush muting a word in a video's captions on a streaming site, with the popup showing it is using subtitles with no delay" />

- **Works on most sites with sound.** Audio plays about 1.5 seconds behind the video, which gives Hush time to hear a word before you do.
- **No delay on Prime Video and YouTube when subtitles are available.** Hush uses them to find blocked words ahead of time. It also replaces those words with `___` in on-screen captions.
- **No delay on many other sites too**, when the video player uses the browser's standard subtitle tracks and the video has English ones. Hush reads them even if they are switched off. It reads only a player on the page itself, not one embedded from another site, and doesn't blank words in the captions there.
- **Your own word list.** Add or remove words and phrases in the popup, with `*` as a wildcard.
- **Spoiler muting.** Behind on a show or a game? Add character names, team names or phrases like "who wins", and Hush mutes them until you switch spoilers off.

Hush is at an early stage and supports English only. Subtitle support relies on undocumented parts of the Prime Video and YouTube players, so a change by Amazon or Google could break it.

Hush is free. If it helps you, you can support its development:

[![Buy me a burger](https://img.buymeacoffee.com/button-api/?text=Buy%20me%20a%20burger&emoji=%F0%9F%8D%94&slug=seth12345&button_colour=FFDD00&font_colour=000000&font_family=Cookie&outline_colour=000000&coffee_colour=ffffff)](https://www.buymeacoffee.com/seth12345)

## Install

You need Chrome 116 or later.

**[Add Hush to Chrome from the Chrome Web Store](https://chromewebstore.google.com/detail/hush/hhmopoeplfgkodmgkejjihheeokkadjh).** Chrome keeps it up to date.

To try a build before it reaches the store, load it as an unpacked extension instead:

1. Download a `hush-<version>.zip` from [Releases](https://github.com/sethmfuller/hush/releases) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the unzipped folder.

Chrome doesn't update unpacked extensions. To update, download the new release, replace the folder's contents and click the reload icon on Hush's card in `chrome://extensions`. Your word list is kept. Remove the store version first, or you'll have two copies of Hush.

### Build from source

You also need Node.js 22 or later and npm.

```bash
git clone https://github.com/sethmfuller/hush.git
cd hush
npm install
npm run build
```

The first build downloads the speech model (about 40 MB) into `.cache/`. Then load the `dist/` folder as in steps 2 and 3 above.

## Use

1. Play something in a tab, then click the Hush icon in the toolbar.
2. Press **Start**. You can close the popup and muting continues.
3. To stop, open the popup and press **Stop**, or close the tab.

Or press **Alt+Shift+H** to start or stop Hush on the current tab without opening the popup. You can change the shortcut at `chrome://extensions/shortcuts`. While Hush is running, its icon shows **ON**.

**How Hush works**, at the bottom of the popup, opens a guide to where Hush works and how to use it. It also opens once when you first install Hush.

To change the list, open **Edit blocked words** in the popup. The words are blurred until you point at one. The built-in list is deliberately strict; **How Hush works** shows all of it by section, blurred the same way. **Reset to defaults** restores the built-in list. Hush saves only your changes to the built-in list, so when an update improves that list, you get the improvements and keep your changes. An entry can be a phrase of up to six words, such as `oh my gosh`.

### Spoilers

Open **Spoilers** in the popup and add what you don't want to hear yet: a character's name, a team, or a phrase like `who wins` or `final score`. Adding the first one turns spoiler muting on. Uncheck **Mute spoilers** once you've caught up: the list is kept for next time. **Clear list** removes everything.

Spoiler muting works best with subtitles, on Prime Video and YouTube, because subtitles spell out every name. Speech recognition only knows a fixed list of English words, so it may not hear an unusual name. Words are matched as they are written, so a score like `3-1` in subtitles won't match `three one`.

On Prime Video, turn captions on in the player so Hush can use them as a backup. On YouTube you don't need to: if captions are off, Hush switches them on out of sight for a moment to load the subtitle file, then puts your setting back.

### Silence or a bleep

Hush plays silence over a muted word. Check **Bleep instead of silence** in the popup to hear a short tone instead, so it's clear that something was cut. You can switch while Hush is running.

### Recent mutes and missed words

While Hush is running, **Recent mutes** in the popup lists the last 20 mutes, with the video's time (or the time of day when Hush can't tell), the method used and the length. The words are blurred until you point at one. If a mute shouldn't have happened, click **This was wrong**.

If a word gets through, open the popup and click **Missed one** soon after you hear it. That marks the moment, not the word.

Everything you mark goes into **Copy diagnostics**, without the words, so you can [report it](#reporting-a-problem). Copy it before you press **Stop**, which clears the list and the marks.

## How Hush chooses a muting method

Hush tries these methods in order and switches automatically. The popup shows whether it is using subtitles or the audio delay.

1. **Subtitle file.** The most accurate method, because Hush knows the words and their timing in advance. There is no audio delay.
2. **On-screen captions.** Used when no subtitle file loads or the file doesn't match the speech. Captions must be turned on in the player. There is no audio delay.
3. **Speech recognition.** Used when neither of the above is available or matches the speech. Hush listens for blocked words and plays the audio about 1.5 seconds late so it has time to mute them.

The first two methods need support for each streaming service. Speech recognition doesn't depend on the site.

| Service | Subtitle file | On-screen captions | Speech recognition |
| --- | :---: | :---: | :---: |
| Prime Video | Yes | Yes | Yes |
| YouTube | Yes | N/A* | Yes |
| Netflix, Disney+, Hulu, Max and others | No | No | Should work, not tested |

\* YouTube's on-screen captions come from the same subtitle file, so they wouldn't work as a backup. Hush still replaces blocked words in them with `___`.

Prime Video support covers primevideo.com and the Prime Video pages of the Amazon sites for the US, UK, Canada, Australia, Germany, France, Italy, Spain, India and Japan. Subtitles must be in English.

On YouTube, subtitles work on videos and Shorts, not live streams. During ads, Hush switches to speech recognition. Words that the captions already censor, such as `[ __ ]` or `f***`, are always muted, even if they aren't on your list.

## Limitations

- Some words will get through, especially over loud music or sound effects.
- Each mute also covers a little of the speech around the word.
- Words missing from the subtitles are not muted while Hush is using them.
- Chrome's own pages (`chrome://`) can't be captured.

## How it works

Hush captures the tab's audio, delays it, and passes an undelayed copy to [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx), a speech recognizer that runs in the browser as WebAssembly, listening out for the words on your list. When it hears a blocked word, it silences the delayed audio at the right moment. With subtitles, it schedules mutes from their timing and uses speech recognition to check that they line up.

| Folder | Contents |
| --- | --- |
| `src/background/` | Service worker: starts and stops capture |
| `src/offscreen/` | Audio processing and mute scheduling |
| `src/recognizer/` | Speech recognition |
| `src/muter/` | Word matching and mute timing |
| `src/prime/` | Prime Video subtitles and captions |
| `src/youtube/` | YouTube captions |
| `src/popup/` | Toolbar popup |
| `src/shared/` | Settings, messages and the built-in word list |

[CLAUDE.md](CLAUDE.md) covers the architecture in more detail.

## Reporting a problem

Click **Copy diagnostics** at the bottom of the popup and paste the result into a [bug report](https://github.com/sethmfuller/hush/issues/new?template=bug_report.yml). It holds Hush's version, your browser version, the site's name, what Hush was doing, recent events, and the times of any wrong mutes and missed words you marked. Your word lists are counted, not copied, and no muted word is named.

## Contributing

Issues and pull requests are welcome, and so are reports of how Hush works on sites not listed above. [CONTRIBUTING.md](CONTRIBUTING.md) covers setting up, finding your way around the code and what to check before a pull request. Questions and ideas go in [Discussions](https://github.com/sethmfuller/hush/discussions), and security problems through [private reporting](SECURITY.md). Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).

Please keep real blocked words out of tests and issues. The built-in list in `src/shared/blocked-words.ts` is the only place for them.

## License and credits

Hush is released under the [MIT License](LICENSE). Its [privacy policy](PRIVACY.md) explains what it handles: in short, nothing leaves your computer.

Speech recognition is by [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) and a streaming Zipformer English model, both from the k2-fsa project and licensed under Apache 2.0, running on [ONNX Runtime](https://github.com/microsoft/onnxruntime) (MIT). See [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) for these and the other libraries built into the recognizer.
