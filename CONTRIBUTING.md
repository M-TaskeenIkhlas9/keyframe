# Contributing to Keyframe

Thanks for helping. Bug reports, site adapters and fixes are all welcome.

## Set up

```bash
npm install
npm run watch   # rebuilds dist/ on every change
```

Load `dist/` with **Load unpacked** in `chrome://extensions`. After a change, click **reload** on the extension card **and** reload the video tab.

## Where things live

- Site-specific code goes only in `src/content/adapters.js`.
- Prompts and the caption format live in `src/ai/prompts.js`, shared by every provider.
- Notes and images are stored in IndexedDB in the extension's origin (`src/lib/db.js`), never in the page's.

## Pull requests

1. Branch from `main`.
2. Keep each PR to one change and describe how you tested it (site, video, browser version).
3. Don't add permissions to `manifest.json` without explaining why in the PR. The permission list is what users see when they install.
4. Keyframe never works around DRM (EME/Widevine). PRs that do will be closed.

## Reporting a bug

Use the **Bug report** template and include the site, the video URL if it's public, and any errors from the extension's service worker console.
