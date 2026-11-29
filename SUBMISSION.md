# Chrome Web Store submission notes

Package: `keyframe-v0.1.0.zip` (built from `dist/`).
Dashboard: https://chrome.google.com/webstore/devconsole — one-time **$5** fee.

## Visibility — pick one

| | Who can install | Shows in search | Review |
|---|---|---|---|
| **Private** | Only accounts you list | No | Fast, light |
| **Unlisted** | Anyone with the link | No | Normal |
| **Public** | Everyone | Yes | Strictest |

If it is only for you, **you do not need to upload at all** — "Load unpacked"
works forever. The cost of staying unpacked is that Chrome nags about developer
mode on every start and can disable the extension after updates. Publishing as
**Private** removes that without exposing anything.

## Permission justifications (paste into the review form)

Every field below is required, and vague answers are the usual rejection cause.

**storage** — Saves the user's own settings (chosen AI provider, model, feature
toggles) locally. No user content is stored here.

**unlimitedStorage** — Screenshots are stored in IndexedDB on the user's own
machine. A single course can hold hundreds of frames, which exceeds the default
quota. Nothing is uploaded.

**scripting** — Used only to inject the extension's content script into a site
the user has explicitly enabled by clicking the toolbar icon, after granting
that site's permission.

**activeTab** — Used with `tabs.captureVisibleTab` to photograph the visible
player when a video's frames cannot be read directly from the video element.

**Host permissions (youtube.com, udemy.com, coursera.org, vimeo.com,
meet.google.com, zoom.us)** — These are the video platforms the extension
supports. The content script must run on the page to find the video element,
place the capture button, and read the frame.

**Host permissions (api.groq.com, api.anthropic.com, api.x.ai)** — The extension
sends a captured frame and surrounding transcript text to whichever AI provider
the user configured, using the user's own API key, to generate a caption. No
request is made unless the user has entered a key.

**Optional host permissions (`<all_urls>`)** — Requested only if the user turns
on "Allow screenshots of protected players" in options. Chrome's
`captureVisibleTab` accepts nothing narrower than `<all_urls>` or `activeTab`.
The extension works without it; this is opt-in and revocable.

**Remote code** — None. Every script is bundled in the package. The extension
loads no external JavaScript.

## Privacy tab

**Does this collect user data?** Yes — declare these, all "transferred to the
user's chosen third party, not to us":

- *Website content* — screenshots of video frames and caption/transcript text,
  sent to the AI provider the user configured, using the user's own API key,
  solely to generate a caption or answer their question.
- *Authentication information* — the user's own API key, stored locally in
  `chrome.storage.local` and sent only to that provider's API.

Tick: **not sold to third parties**, **not used for unrelated purposes**,
**not used for creditworthiness or lending**.

You still need a **privacy policy URL** — a public page stating: notes and
screenshots stay on the user's device; the only outbound traffic is to the AI
provider they configure, with their own key; the developer receives nothing. A
GitHub Pages or Gist page is acceptable.

## Listing assets to prepare

- Icon 128×128 (already in the package)
- 1–5 screenshots at **1280×800** or 640×400 — the panel over a video, the
  notebook page, and the PDF output make an obvious three
- Short description (132 char limit) and a longer description
- Category: **Productivity** (or Education)

## Before you submit

- Bump `version` in `src/manifest.json` for every upload; the store rejects a
  repeat version.
- Test the exact ZIP by unpacking it and loading it unpacked.
- First review typically takes a few days; broad permissions can push it longer.
