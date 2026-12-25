# Chrome Web Store listing

Everything needed to submit Hush to the Chrome Web Store, in the order the developer dashboard asks for it. Upload the `hush-<version>.zip` from the latest [release](https://github.com/sethmfuller/hush/releases/latest).

The store takes the extension's name and summary from `public/manifest.json`: the summary is its `description`, at most 132 characters. Store search weighs the name most, so it carries the words people search for ("Hush – Mute Profanity in Videos", at most 75 characters); the toolbar tooltip (`action.default_title`), the popup and the guide still just say Hush. Changing either means uploading a new version.

## Store listing tab

**Description**

```
Watch movies, shows and YouTube without the swearing. Hush is a profanity filter for your browser: it mutes the words you choose in a tab's audio, as you watch. Speech is recognized on your computer, so audio never leaves it.

Family-friendly viewing, a clean movie night, or a show you're watching with the kids: pick the words, press Start, and Hush keeps them quiet.

HOW IT WORKS
• Works on most sites with sound. Hush plays the audio about 1.5 seconds behind the video, which gives it time to hear a word before you do.
• No delay on Prime Video and YouTube when subtitles are available. Hush reads them to mute each word right on time, and blanks the word in the on-screen captions too.
• No delay on many other sites too, when the video player uses the browser's standard subtitle tracks.
• Your own word list. A deliberately strict built-in list is included: profanity, slurs, sexual terms and mild stand-ins, all shown blurred in the How Hush works guide. Add or remove words and phrases, with * as a wildcard.
• Spoiler muting. Behind on a show or a game? Add team names, character names or phrases like "who wins", and Hush mutes them until you switch spoilers off.

PRIVATE BY DESIGN
• Speech recognition runs inside the extension, on your computer.
• Hush has no servers, no accounts, no analytics and no ads.
• Audio is never recorded, stored or sent anywhere.

HOW TO USE IT
1. Open the tab with the video.
2. Click the Hush icon and press Start.
3. Watch as usual. Hush keeps running when you close the popup, and the popup shows how many words it has muted.
Tip: Alt+Shift+H starts or stops Hush on the current tab without opening the popup.

GOOD TO KNOW
• English only for now.
• Some words can still get through, especially over loud music or sound effects, and each mute covers a little of the speech around the word.
• Subtitle support relies on how the Prime Video and YouTube players work today, and could break if they change.

Hush is free and open source: https://github.com/sethmfuller/hush
Hush is not affiliated with Amazon, Prime Video, Google or YouTube.
```

**Category:** Entertainment

**Language:** English

**Graphic assets** (in this folder):

| Field | File | Size |
| --- | --- | --- |
| Store icon | `public/icons/icon-128.png` | 128 × 128 |
| Screenshots, in this order | `screenshot-1-subtitles.png`, `screenshot-2-any-site.png`, `screenshot-4-word-list.png`, `screenshot-5-private.png`, `screenshot-3-spoilers.png` | 1280 × 800 |
| Small promo tile | `promo-small-440x280.png` | 440 × 280 |
| Marquee promo tile | `promo-marquee-1400x560.png` | 1400 × 560 |

`social-preview-1280x640.png` is not for the store: it is the GitHub repository's social preview, uploaded in its **Settings → General → Social preview**.

The screenshots show the real popup running on a test page with made-up dialogue. To redraw them after the popup changes, build into a spare folder, copy `shot.html`, `shot.js`, `marquee.html` and `marquee.js` from `store/screenshots/` into it, and run `node store/screenshots/make.cjs <that folder> store` (needs Playwright's Chromium and the Inter font). It redraws the five screenshots, the marquee tile and the GitHub social preview; the small promo tile is not redrawn. The video scenes are drawn, not taken from any service, and the muted words and spoilers in them are harmless stand-ins. The word-list shot shows three harmless added words unsmeared, as on hover; the built-in words stay smeared, as the popup shows them. Don't name Netflix, Disney+ or Max in the listing until `test-plan.md` has been run on them.

**Official URL:** none. **Homepage URL:** `https://github.com/sethmfuller/hush`. **Support URL:** `https://github.com/sethmfuller/hush/issues`

## Privacy tab

**Single purpose**

```
Hush mutes words the user chooses in the audio of a browser tab, such as profanity in a video.
```

**Permission justifications**

| Permission | Justification |
| --- | --- |
| `tabCapture` | Captures the audio of the tab the user starts Hush on, so it can recognize speech on the device and play the audio back with the chosen words muted. |
| `offscreen` | Captured audio is processed with Web Audio and an on-device speech recognizer, which must keep running after the popup closes. Chrome requires an offscreen document for this. |
| `storage` | Saves the user's blocked words, spoilers and settings on the device, and the tab Hush is running on so the popup can show it. |
| `activeTab` | Hush starts only on the tab where the user opened the popup and pressed Start, and shows that tab's title. On sites other than Prime Video and YouTube, this temporary access also lets the `scripting` permission run Hush's subtitle-track script on that tab. |
| `scripting` | When the user starts Hush on a site without its own content script, Hush injects a script, from the package, into that tab only, under the `activeTab` grant. It reads the English subtitle track of the page's video through the standard HTML5 text track API, and the video's playback position, so words are muted on time without delaying the audio. Nothing is sent off the device, and the script ends when the page closes or reloads. |
| Host permissions (Prime Video, Amazon and YouTube pages) | Content scripts read the subtitle text those video players load and the video's playback position, so words are muted on time without delaying the audio, and they blank muted words in on-screen captions. They also check whether a video is playing with sound, so the icon can show that Hush is off. Prime Video plays on primevideo.com and on Amazon's regional sites; there the scripts run only on video and product pages (`/gp/video/*` and `/dp/` addresses), not on shopping, cart or account pages. Nothing is sent off the device. |

**Remote code:** No, I am not using remote code. (All code, including the WebAssembly speech recognizer and its model, is in the package.)

**Data usage:** check none of the data types. Hush processes tab audio and subtitle text only on the device and transmits nothing, so it collects no user data. Then tick all three certifications.

**Privacy policy URL:** `https://github.com/sethmfuller/hush/blob/main/PRIVACY.md`

## Distribution tab

**Payments:** free. **Visibility:** Public (or Unlisted to try it first). **Regions:** all.

## Submitting

1. Register at https://chrome.google.com/webstore/devconsole (one-time $5 fee). The Google account needs 2-Step Verification turned on.
2. Answer the trader question when the dashboard asks. Choose **non-trader** for a free hobby project: a trader account must show a public address, phone number and email on its listings. It can be changed later in the account settings.
3. On the dashboard's account **Settings** page (not the item's pages):
   - Set **Publisher display name** to the name the store should show as the developer. It defaults to the account's email address, which would then appear on the listing.
   - Click **Add email** to add a contact email, save, and click the link in the verification email Google sends. Nothing can be submitted until it is verified.
4. Choose **New item** and upload the release zip. The upload takes a few minutes, because the zip holds the speech model; it then becomes a draft named Hush.
5. Fill in the item's tabs above, and click **Save draft** on each before leaving it: unsaved fields are reported as missing when you submit.
6. Click **Submit for review**. If anything is missing, the dashboard lists it. Review can take from a day to a few weeks. Extensions that capture tab audio and run on specific sites may get a closer look.

To publish an update by hand, upload the new release zip on the item's **Package** tab and submit it for review.

## Publishing updates from GitHub

The **Release** workflow can submit each new version for you: run it from the Actions tab with **Submit to the Chrome Web Store** ticked. After the GitHub release is made, a `store` job uploads the same zip through the Chrome Web Store API and submits it for review. **After the store approves it** chooses whether the update goes live as soon as it's approved, or waits until you click **Publish** in the dashboard. Listing text and images still change only in the dashboard.

One-time setup:

1. In the [Google Cloud console](https://console.cloud.google.com/), create a project (any name, such as `hush-publishing`) and enable the **Chrome Web Store API** in it.
2. In that project, under **IAM & Admin → Service accounts**, create a service account. It needs no roles. Open it, choose **Keys → Add key → Create new key → JSON**, and keep the downloaded file safe: it can publish Hush.
3. In the Chrome Web Store dashboard's account **Settings** page, add the service account's email (the `client_email` in the JSON file) under service accounts, and copy your **Publisher ID** from the same page.
4. In the GitHub repository, under **Settings → Secrets and variables → Actions**, add two repository secrets: `CWS_SERVICE_ACCOUNT_KEY` with the whole JSON file as its value, and `CWS_PUBLISHER_ID` with the publisher ID.

Make any listing changes (description, screenshots, promo tiles) in the dashboard and click **Save draft** before running the workflow: once a submission is in review the dashboard locks the whole item ("You may not edit or publish an item that is in review"), so later listing edits must wait for the review to end or for **Cancel review**, and then need a review of their own.

The store refuses a zip whose version isn't higher than the one it has, so bump `package.json` first, as for any release. A pre-release or draft can't also be submitted. If the GitHub release succeeds but the `store` job fails, fix the cause and choose **Re-run failed jobs**: the release isn't made again. Delete the JSON file from your computer once it's saved as a secret, and if it leaks, delete the key in the Cloud console.
