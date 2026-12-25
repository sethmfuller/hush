# Changelog

What changed in each version of Hush, newest first. Each release's notes on GitHub are taken from its section.

## Unreleased

### Added

- **Recent mutes** in the popup lists the last 20 mutes with their time, method and length. Words stay blurred until you point at them. If a mute shouldn't have happened, click **This was wrong**.
- A **Missed one** button in the popup marks the moment a word got through.
- **Copy diagnostics** now includes the times of the mutes and missed words you marked. It never names the words.
- Five more mild phrases on the built-in list, variants of ones already there. The full list is in the guide.
- More words on the built-in list: several sexual and sexuality terms with their variants, and more forms of a mild word, which is now muted on its own too.

## 1.2.0 – 2026-12-25

### Added

- You can now hear a short bleep over each muted word instead of silence. Check **Bleep instead of silence** in the popup.

## 1.1.1 – 2026-12-25

### Added

- More words on the built-in list: a sexual violence term, a mild substitute and a mild phrase, each with its other forms. The full list is in the guide.

## 1.1.0 – 2026-12-20

### Added

- When Hush is muting from subtitles and hears a blocked word that got through, **Copy diagnostics** now notes when it happened and whether the subtitles held the word. It never names the word.
- On other sites, **Copy diagnostics** now counts blocked words whose mute started late or came too late, and logs how late each one was, to show whether the 1.5 second delay is long enough. It never names the word.
- On other sites, Hush now reads the video's subtitles when the player uses the browser's standard subtitle tracks, so it can mute words on time without delaying the audio. This needs a new permission, "scripting", which works only on the tab you start Hush on.

### Changed

- On sites without subtitles, each mute now starts closer to where the word does, so long or slowly spoken words are less likely to slip out at the start, and less is muted before short ones.

### Fixed

- Phrases split across two subtitle lines, such as "who" at the end of one line and "wins" at the start of the next, are now muted.
- Subtitles now stay in sync more often in noisy scenes and on lines with numbers, so Hush is less likely to give up on a subtitle file that was right.
- On sites without subtitles, a blocked phrase such as "who wins" is now muted even when the speaker pauses between its words.

## 1.0.1 – 2026-12-20

### Changed

- New store name and summary, so Hush is easier to find in the Chrome Web Store.

## 1.0.0 – 2026-12-19

### Changed

- First version submitted to the Chrome Web Store, with redrawn store screenshots.

## 0.8.0 – 2026-12-19

### Added

- The popup header shows an animated sound terrain that follows the audio and marks each mute.
- The guide page lists every built-in word, by section.

### Changed

- More built-in words.
- Blocked words in the popup are blurred until you point at them.

## 0.7.0 – 2026-12-19

### Added

- A **How Hush works** guide page, opened from the popup and once after installing.
- The popup says which sites get subtitle support.

### Fixed

- Prime Video fullscreen fills the screen while Hush is running.

## 0.6.4 – 2026-12-17

### Changed

- Preparations for the Chrome Web Store listing.

## 0.6.3 – 2026-12-17

### Added

- A Buy Me a Coffee link in the popup.

## 0.6.2 – 2026-12-17

### Fixed

- Prime Video subtitles are found more reliably.

## 0.6.1 – 2026-12-17

### Fixed

- Fullscreen works while a tab is captured.
- The volume no longer stays low after a mute.

## 0.6.0 – 2026-12-17

### Changed

- A new speech recognizer (sherpa-onnx's streaming Zipformer) catches more blocked words over music.

## 0.5.1 – 2026-12-16

### Changed

- Dependency updates.

## 0.5.0 – 2026-12-16

### Added

- Spoiler muting: a second list for names and phrases you don't want to hear yet, with an on/off switch.
- Entries in both lists can be phrases of several words.

## 0.4.2 – 2026-12-16

### Changed

- Internal changes only.

## 0.4.1 – 2026-12-16

### Added

- First release: mutes blocked words on any tab with speech recognition, and from subtitles on Prime Video and YouTube.
- A toolbar popup to start and stop Hush and edit the word list.
