# Release test plan

Run this by hand in your own Chrome before submitting a release to the Chrome Web Store. Streaming sites need a signed-in account, and YouTube sends automated browsers empty caption files, so these checks can't run in CI.

Load the release zip unpacked (or the store's Unlisted build), pin Hush, and use a short list of test words that you know come up in what you play. After each check, click **Copy diagnostics** and keep the report if anything looks wrong.

## Every site

For each site below, play about five minutes of something with dialogue and check:

- [ ] **Start** works from the popup, the icon shows **ON**, and the popup names the right mode.
- [ ] Test words are muted, and nothing else is muted noticeably.
- [ ] Pausing, seeking and resuming don't leave the sound muted or quiet.
- [ ] Fullscreen fills the screen, and leaving fullscreen puts the window back.
- [ ] **Alt+Shift+H** stops Hush, and pressing it again starts it.
- [ ] Closing the tab stops Hush and clears the badge.
- [ ] Prime Video and YouTube only: before **Start**, the icon shows **OFF** a moment after the video starts to play with sound, and loses it when the video is paused or muted. It comes back after **Stop** while the video plays.

| Site | Expected mode | Result |
| --- | --- | --- |
| Prime Video (primevideo.com) | Subtitles, no delay | |
| Prime Video on amazon.com (a `/gp/video/detail/` page) | Subtitles, no delay | |
| Prime Video on amazon.com (a `/dp/` title page) | Subtitles, no delay | |
| YouTube video with captions | Subtitles, no delay | |
| YouTube video with auto-generated captions only | Subtitles, no delay | |
| YouTube with an ad before the video | Delay during the ad, then subtitles | |
| Netflix | 1.5 s delay | |
| Disney+ | 1.5 s delay | |
| Max | 1.5 s delay | |
| Hulu | 1.5 s delay | |
| A podcast or news site with an audio player | 1.5 s delay | |

Copy-protected players (Netflix, Disney+, Max, Hulu) are the ones most likely to behave differently: check that you still hear the sound once Hush starts, and that the picture stays in step with the delayed audio. If one of them fails, update the support table in `README.md` and in `src/guide/guide.html`.

## Once per release

- [ ] Prime Video plays the next episode on its own: the popup stays in subtitle mode for the new episode.
- [ ] A Prime Video or YouTube tab opened before updating or reloading Hush: **Start** refreshes the page once and finds the subtitles.
- [ ] Settings from the previous release survive the update: your own added words and removed built-in words are still there, and spoilers are still on or off as before.
- [ ] **Reset to defaults** restores the built-in list, and **Copy diagnostics** pastes a report that lists no words.
- [ ] On a slow computer (an older laptop or a Chromebook), live mode still mutes words on time. The diagnostics report shows how long the speech model took to load.
- [ ] Shopping pages on Amazon (home, search, cart) work as normal. Hush no longer runs scripts there.
