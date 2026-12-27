# Microsoft Edge Add-ons listing

How to publish Hush in the Microsoft Edge Add-ons store, in the order Partner Center asks for things. Registration is free. Most of the text and images are the same as for the Chrome Web Store, so this file points to [listing.md](listing.md) for them.

Upload the same `hush-<version>.zip` from the latest [release](https://github.com/sethmfuller/hush/releases/latest). It must be a version **after 1.2.1**: Microsoft's [policies](https://learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies) say an extension must not reference other browsers (1.1.2), and the guide and popup in 1.2.1 and earlier still mention Chrome.

## 1. Register

1. Sign in to [Partner Center](https://partner.microsoft.com/dashboard/microsoftedge/public/login) with a personal Microsoft account (Outlook.com, Hotmail or Live). Work and school accounts can't register. Signing in with GitHub also works, and creates a Microsoft account.
2. If the registration form doesn't open, go to **Account settings → Programs** and click **Get started** on the Microsoft Edge card.
3. Choose the **country** you live in and the **Individual** account type. Neither can be changed afterwards. Individual accounts are verified faster than company ones.
4. Enter a **publisher display name** (at most 50 characters). It is shown on the store page.
5. Enter your contact details, accept the agreement and click **Finish**. Microsoft emails you when the account is verified.

Microsoft's instructions: [Register as a Microsoft Edge extension developer](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/create-dev-account).

## 2. Test the release in Edge

Open `edge://extensions`, turn on **Developer mode**, click **Load unpacked** and choose the unzipped release. Turn off any other copy of Hush first. Then run [test-plan.md](test-plan.md), above all fullscreen, the shortcut and the copy-protected players.

## 3. Create the extension

In Partner Center's Edge workspace, click **Create new extension** and upload the zip.

**Availability:** visibility **Public**, all markets. (**Hidden** keeps it out of search, for trying it first.)

**Properties**

| Field | Value |
| --- | --- |
| Category | Entertainment, or the closest one offered |
| Website | `https://github.com/sethmfuller/hush` |
| Support contact | `https://github.com/sethmfuller/hush/issues` |
| Mature content | Leave unchecked. This is a judgement call: the guide lists the built-in blocked words, blurred until pointed at. The certification notes below say so, so the reviewer can decide. |

**Privacy:** copy the single purpose, the permission justifications, the remote code answer and the data usage answers from the Privacy tab section of [listing.md](listing.md). The privacy policy URL is `https://github.com/sethmfuller/hush/blob/main/PRIVACY.md`.

**Store listing (English)**

| Field | Value |
| --- | --- |
| Name and short description | Taken from the manifest |
| Description | The one in [listing.md](listing.md) (Microsoft wants 250 to 10,000 characters) |
| Logo | `public/icons/icon-128.png`. 128 × 128 is the minimum and 300 × 300 is recommended; the repository has no larger original. |
| Small promotional tile | `promo-small-440x280.png` |
| Large promotional tile | `promo-marquee-1400x560.png` |
| Screenshots (up to 6) | The five in [listing.md](listing.md), in the same order |

**Search terms** (at most 7 terms, 30 characters each, 21 words in all):

```
profanity filter
mute swear words
swear word filter
clean movies
family friendly video
spoiler blocker
mute words
```

## 4. Submit

Paste this into **Notes for certification**, then click **Publish**. Microsoft says certification can take up to seven business days.

```
Hush mutes words the user chooses in the audio of a browser tab. No account or payment is needed to test it.

To test:
1. Open any YouTube video in which someone speaks English and that has captions.
2. Click the Hush icon. Under "Edit blocked words", add a harmless common word that is said in the video, such as "because".
3. Press Start and play the video. The icon shows ON, and the sound goes silent each time the word is spoken. The popup counts the muted words.
4. To test without subtitles, do the same on another site that plays speech, such as a podcast. The audio then plays about 1.5 seconds late, which is by design: it gives Hush time to hear a word before it is played.
5. Press Stop, or Alt+Shift+H, to end.

The built-in list holds profanity and slurs because those are the words Hush mutes. They are blurred in the popup and in the guide page until the user points at them.

Speech recognition runs on the device, using a WebAssembly recognizer and model included in the package, which is why the package is about 60 MB. No remote code is used, and nothing the user hears or watches is sent anywhere.
```

## 5. After it is approved

- Add the store link to `README.md`, and show a rating link to it in the guide when Hush runs in Edge (`src/guide/guide.ts` removes the Chrome Web Store one there).
- Until the Release workflow can do it, upload each new release zip by hand on the extension's **Packages** page and publish it. Microsoft's [update API](https://learn.microsoft.com/en-us/microsoft-edge/extensions/update/api/using-addons-api) can automate this for an extension that already exists. It needs a product ID, a client ID and an API key from **Publish API** in Partner Center, and the key expires.
