# Security policy

## Reporting a vulnerability

Please don't report security problems in public issues or discussions. Report them privately through GitHub's form instead:

**[Report a vulnerability](https://github.com/sethmfuller/hush/security/advisories/new)**

Say what the problem is, how to reproduce it, and what someone could do with it. You should hear back within a week. Once it's fixed and released, you'll be credited in the advisory and the changelog, unless you'd rather not be.

## Supported versions

Only the latest version, from the [Chrome Web Store](https://chromewebstore.google.com/detail/hush/hhmopoeplfgkodmgkejjihheeokkadjh) or the [latest release](https://github.com/sethmfuller/hush/releases/latest), gets security fixes.

## What's in scope

Hush runs content scripts on Prime Video, Amazon video pages and YouTube, and on any tab you start it on, and it keeps your word lists in Chrome's storage. Examples of what counts:

- A web page reading or changing Hush's settings or word lists, or getting Hush to run its code.
- Hush breaking or weakening a site's own security, such as through its page scripts.
- Audio, subtitles, your word lists or anything about what you watch leaving your computer. Hush has no servers and sends none of these anywhere (see the [privacy policy](PRIVACY.md)).
- Problems in the build or release workflows that could put tampered code in a release.

Words that slip through unmuted are a bug, not a security problem: please use the [bug report form](https://github.com/sethmfuller/hush/issues/new?template=bug_report.yml) for those.
