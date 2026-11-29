<div align="center">

<img src="src/icons/icon128.png" width="96" alt="Keyframe logo" />

# Keyframe

**Frame-accurate screenshots, timestamped notes and AI captions on any course video.**

Watch a lecture, press one key, and keep the slide, the moment and the meaning, all in one notebook.

![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white)
![Version](https://img.shields.io/badge/version-0.1.0-6f42c1)
![No account](https://img.shields.io/badge/account-not%20required-2ea44f)
![Local first](https://img.shields.io/badge/data-stays%20on%20your%20device-2ea44f)
![AI](https://img.shields.io/badge/AI-Claude%20%7C%20Groq%20%7C%20Grok-orange)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

[Features](#-features) · [Comparison](#-keyframe-vs-video-notebook) · [Install](#-install) · [Shortcuts](#%EF%B8%8F-shortcuts) · [How it works](#-how-it-works) · [Roadmap](#%EF%B8%8F-roadmap)

</div>

---

## ✨ Features

| | |
|---|---|
| 📸 **Frame-perfect capture** | Saves the frame straight from the `<video>` element at full source resolution. No black screenshots like PrtSc and Snipping Tool give you on course sites. |
| 📝 **Timestamped notes** | Every note is tied to its second in the video. Click the timestamp or thumbnail to jump back there. |
| 🎞️ **Automatic slide capture** | Watches the lecture as it plays and saves each new slide on its own. In one test it caught 7 slides in 100 seconds with no clicks. |
| 🤖 **AI captions** | Each capture gets a short caption written from the frame and the nearby transcript. You choose Claude, Groq or Grok and use your own key. |
| 💬 **Ask your video** | Chat about a lecture. Answers come from your own notes and the transcript, with `[m:ss]` citations. |
| 📚 **Notebook** | Every video and every note in one place, with full-text search and named notebooks. |
| 📄 **Export & share** | Print-ready PDF, a full backup archive, or one self-contained `.html` file per video that opens offline. |
| 🎥 **Live calls** | Works on Google Meet and Zoom's browser client. Notes are stamped with the clock time. |
| 🔒 **Private by design** | No account and no backend. Notes and screenshots stay in your browser. |

**Works out of the box on** YouTube · Udemy · Coursera · Vimeo · Google Meet · Zoom (web).
On any other site, click the toolbar icon once to enable it for that one site.

---

## 🥊 Keyframe vs Video Notebook

[Video Notebook](https://videonotebook.com) is the best-known extension in this category, and it inspired several of Keyframe's choices. This is how the two differ:

| | **Keyframe** | Video Notebook |
|---|:---:|:---:|
| Frame screenshots with timestamps | ✅ | ✅ |
| Click a note to jump back in the video | ✅ | ✅ |
| Works on YouTube, Udemy, Coursera | ✅ | ✅ |
| **Automatic slide capture** (no clicks) | ✅ | — |
| **AI captions from the frame and transcript** | ✅ | — |
| **Chat with your notes and transcript, with citations** | ✅ | — |
| Works with **no account or sign-in** | ✅ | — |
| Notes stored **only on your device** | ✅ | — |
| Pick your own AI provider (Claude / Groq / Grok) | ✅ | — |
| Self-contained offline HTML share file | ✅ | — |
| Zoom **desktop app** | — | ✅ (marketplace app) |
| Open source | ✅ | — |

> Comparison as of November 2026, based on Video Notebook's public listing. If something has changed, please open an issue.

---

## 🚀 Install

```bash
git clone https://github.com/M-TaskeenIkhlas9/keyframe.git
cd keyframe
npm install
npm run build
```

1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and choose the **`dist`** folder, not the repo root.
3. Click the puzzle-piece icon and **pin** Keyframe so you can see it.
4. Right-click the Keyframe icon and open **Options**:
   - Choose a provider, paste your key, click **Verify key & load models**, pick a model and click **Save**.
     On Groq, `qwen/qwen3.6-27b` is the vision-capable model. A text-only model still works, but captions then come from the transcript alone.
   - Optional: tick **Capture slides automatically**.
   - Tick **Allow screenshots of protected players** only if a site's frames come back empty. It is a broad permission and most sites don't need it.

> **After editing code:** rebuild, click **reload** on the extension's card in `chrome://extensions`, **and** reload the video tab. If you skip either step, the old script keeps running and the buttons stop responding.

---

## ⌨️ Shortcuts

| Shortcut | Action |
|:---:|---|
| <kbd>Alt</kbd> + <kbd>S</kbd> | Capture the current frame |
| <kbd>Alt</kbd> + <kbd>Z</kbd> | Add a timestamped text note |
| <kbd>Alt</kbd> + <kbd>X</kbd> | Show / hide the notes panel |
| <kbd>Alt</kbd> + <kbd>N</kbd> | Open the notebook (all videos, full-text search) |
| <kbd>Esc</kbd> | Leave the note field and give the keyboard back to the player |

Two small icon buttons float at the top-left of the video, one to capture and one for notes. They grow to show their label on hover.

The notes panel is a **floating card**, not a sidebar. Drag its header to move it and its corner to resize it. Keyframe remembers its position and size.

---

## 🧠 How it works

<details>
<summary><b>Three-tier capture ladder</b></summary>

Screenshots go through [`src/content/capture.js`](src/content/capture.js):

1. **Canvas** reads the frame straight out of the `<video>` element at full resolution. This isn't an OS screenshot, so the HDCP black-frame problem doesn't apply.
2. **Tab** uses `chrome.tabs.captureVisibleTab`, cropped to the player. This catches cross-origin iframe players.
3. **Protected** means both tiers returned a flat frame because of hardware-secure decode (Widevine). Keyframe **does not try to get around EME**, since that would be DMCA §1201 circumvention. It saves the timestamp and surrounding transcript instead, and tells you so.

Blank frames are detected with a luma-variance check on a 32×18 downscale.
</details>

<details>
<summary><b>Automatic slide detection</b></summary>

Every 1.5 s Keyframe takes a 32×18 downscale and computes a 64-bit difference hash and the edge energy. A frame is saved only when it is:

- **Settled:** it matches the previous sample, so it isn't the middle of a wipe or fade.
- **Changed:** it differs from the last frame that was *saved*, so slow dissolves aren't missed.
- **Informative:** its edge energy is above a floor, which drops blank and transition frames.
- **Spaced:** at least 8 s have passed since the last automatic capture.
</details>

<details>
<summary><b>Typing in notes doesn't fight the player</b></summary>

YouTube, Udemy and Coursera bind single keys (space, `k`, `j`, `l`, `f`) to `document`. They only skip a key when they think you are typing, and they check that with `document.activeElement`. Keyframe's fields live in a shadow root, so that check sees the host element instead of the text field. The player then takes the keystroke.

Keyframe listens on `window` in the capture phase and stops propagation for keys aimed at its own inputs. This runs before the players' handlers, and the character is still typed.
</details>

<details>
<summary><b>Transcripts: an ordered fallback chain</b></summary>

1. Native `TextTrack` cues (Udemy, Coursera, Vimeo)
2. Fetching the `<track>` VTT file
3. Udemy's caption API (same origin, uses your existing session)
4. YouTube's transcript panel, scraped from the page

**Known issue on YouTube:** `/api/timedtext` now needs a proof-of-origin token from the player (see yt-dlp#13075). Scraping the transcript panel works sometimes but not always. When it fails, capture, notes, search and export still work, and notes are filled in later when a transcript does load.
</details>

<details>
<summary><b>AI layer: three providers, one contract</b></summary>

`ai/prompts.js` holds the prompts and the caption JSON schema, so switching providers can't change what a note looks like.

- **Groq** (`gsk_…`): OpenAI-compatible endpoint, fast, and friendly to the free tier. Requests set `reasoning_effort: "none"` to stay within the 1000 output-tokens/min cap.
- **Claude** (`sk-ant-…`): the official Anthropic SDK, with structured outputs.
- **Grok / xAI** (`xai-…`): OpenAI-compatible endpoint.

Frames are downscaled to 640 px before sending, while the full-resolution image is what gets stored. The model list is fetched live from the provider. Your key stays in `chrome.storage.local` and never reaches a web page.
</details>

<details>
<summary><b>Live calls (Meet / Zoom web)</b></summary>

A WebRTC `MediaStream` doesn't taint a canvas, so Keyframe can read frames at full resolution. During a screen share, the shared screen is the largest video on the page, which is the one Keyframe captures. Calls have no timeline, so notes are stamped with the clock time (for example "6:37 PM").

Zoom's desktop app is a native program that no Chrome extension can reach, so only the browser client is supported.
</details>

<details>
<summary><b>Any course site, one origin at a time</b></summary>

Click the toolbar icon on any site. Keyframe asks for permission to that **one origin** only, injects itself into the tab, and registers itself so it's there on your next visit. It doesn't ask for access to every site up front, so the install warning stays short. You can remove a site any time from `chrome://extensions`.
</details>

<details>
<summary><b>Backup and sharing without a server</b></summary>

- **Back up everything:** one archive of every video, note and image. Keep it in a synced folder (Drive, Dropbox, iCloud) to sync your notes for free.
- **Restore:** merges the archive in. It doesn't wipe your existing notes, so it's safe on a second machine.
- **Share:** exports one video's notes as a single `.html` file with the images embedded. In one test, 34 notes made a 3.3 MB file with no external references.
</details>

### Architecture

```
src/
  manifest.json         MV3, narrow host permissions + optional_host_permissions
  sw.js                 service worker: message router, tab capture, storage, commands
  options.html/.js      provider + key, live model list, auto-slide toggle
  notebook.html/.js     every video, every note, search across all of them
  print.html/.js        print-ready PDF export
  ai/
    index.js            provider dispatch
    anthropic.js        Claude via the official SDK
    groq.js             Groq via the OpenAI-compatible endpoint
    xai.js              Grok via the OpenAI-compatible endpoint
    prompts.js          shared prompts + the caption contract
  lib/
    db.js               IndexedDB in the extension's origin, not the page's
    messages.js         message contract
  content/
    index.js            orchestrator + video detection that survives page changes
    adapters.js         per-site knowledge (the only site-specific code)
    capture.js          capture ladder, blank detection, perceptual hash
    transcript.js       caption extraction around a timestamp
    ui.js               Shadow DOM buttons, toasts and the notes panel
```

- **Detection is deliberately redundant.** A `MutationObserver`, media event listeners, per-site navigation events and a 1 s heartbeat all feed one `syncVideo()`. If detection ever drops, it recovers on its own.
- **All UI lives in one Shadow DOM host**, so site CSS can't break it. In fullscreen it moves into the fullscreen element.
- **Frames cross to the worker as base64** because `chrome.runtime` messaging doesn't keep `Blob`s.

---

## 🗺️ Roadmap

- [ ] Flashcard and quiz generation
- [ ] Anki `.apkg` export
- [ ] Screenshot annotation (crop, arrow, highlight)
- [ ] Automatic sync to the user's own Google Drive
- [ ] Reading Meet's live captions into note transcripts
- [ ] More tuned site adapters

---

## 🔐 Privacy

Keyframe has no server. Notes and screenshots stay in your browser's IndexedDB. The only data that leaves your device is a frame plus nearby transcript text, sent to the AI provider **you** configured, with **your** key, and only once you have entered one.

<div align="center">

Made for people who learn from video. ⭐ Star the repo if it saves you a screenshot.

</div>

---

## 📜 License

[MIT](LICENSE) © 2026 M.Taskeen Ikhlas
