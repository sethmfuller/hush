# Hush privacy policy

_Last updated: December 25, 2026_

Hush is a browser extension that mutes words you choose in a browser tab's audio. It is built so that what you watch and hear stays on your computer. This policy covers Hush in Microsoft Edge and in any other browser you install it in.

## What Hush does not do

- It does not send audio, speech, subtitles, your word lists or anything about what you watch to the developer or to anyone else. Hush has no servers.
- It does not record or save audio.
- It has no analytics, tracking, advertising or accounts, and it does not sell or share data.

## What Hush handles, and where it stays

**Tab audio.** When you press Start, Hush captures the audio of that tab only. It recognizes speech on your computer, with a speech recognizer that is part of the extension, and plays the audio back with the words you chose muted. Audio is processed in memory while Hush is running and is never stored or sent anywhere. Hush stops capturing when you press Stop or close the tab.

**Subtitles and captions on Prime Video and YouTube.** On these sites, Hush reads the subtitle or caption text that the video player uses, so it can mute words on time, and it blanks muted words in the captions shown on screen. On Prime Video, it may download the English subtitle file from Amazon's servers, the same file the player offers. On YouTube, it may ask the player to load the English caption track. This text is used on your computer while the page is open and is never stored or sent anywhere else.

**Subtitles on other sites.** When you start Hush on another site, it adds a small script, part of the extension, to that tab only. The script reads the English subtitle track that the page's video player offers through the browser's standard subtitle feature, if there is one, and the video's position. If the track is switched off, Hush loads it without showing it, and switches it off again when you stop. This text is used on your computer while the page is open and is never stored or sent anywhere else.

**Your settings.** Your blocked words, spoilers and settings are saved in the browser's storage on your computer. You can see, change and reset your word lists in the popup at any time, and removing Hush from the browser deletes them. Hush keeps a note of the tab it is running on in the browser's session storage, which is cleared when the browser closes.

**Diagnostics.** The "Copy diagnostics" button in the popup copies a short report to your clipboard: Hush's version, your browser version, the name of the site in the current tab, what Hush is doing, recent status messages and how many words are on your lists (not the words themselves). It is only copied when you click the button, and goes nowhere unless you paste it somewhere yourself, such as a bug report.

**Links.** The "Buy me a burger" link in the popup opens the developer's Buy Me a Coffee page only when you click it. Hush sends nothing to that site.

## Permissions

- **Tab capture:** to capture the audio of the tab you start Hush on.
- **Offscreen document:** the browser requires one to process captured audio while the popup is closed.
- **Storage:** to save your word lists and settings.
- **Active tab:** to start on the tab where you opened Hush, and to show its title.
- **Scripting:** to add the subtitle-track script to that tab, on sites other than Prime Video and YouTube. It works only on the tab you start Hush on, through the active tab permission.
- **Access to Prime Video, Amazon and YouTube pages:** to read subtitles and the video's position there, and to blank muted words in captions. On Amazon's sites this covers only Prime Video pages (addresses with `/gp/video/` or `/dp/`), not shopping, cart or account pages.

## Changes and contact

If this policy changes, the new version will be published here with a new date. Questions are welcome as an issue at https://github.com/sethmfuller/hush/issues.
