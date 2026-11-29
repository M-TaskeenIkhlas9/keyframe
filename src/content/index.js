import { MSG } from '../lib/messages.js';
import { pickAdapter, videoKey } from './adapters.js';
import { captureFrame, downscaleForAI, frameStats, hamming, TIER } from './capture.js';
import { transcriptAround, cachedTranscriptAt } from './transcript.js';
import { mountUI } from './ui.js';

// This file can arrive twice: once from the manifest match and once from a
// programmatic injection when the user enables Keyframe on a site.
if (window.__keyframeBooted) {
  // already running in this frame
} else {
  window.__keyframeBooted = true;
}

const adapter = pickAdapter();
// A live call has no seekable timeline, so notes are ordered by how far into
// the session they were taken and displayed as wall-clock time.
const SESSION_START = Date.now();
const isLive = () => !!adapter.isLive;
const noteTime = () => (isLive() ? (Date.now() - SESSION_START) / 1000 : video.currentTime);
let video = null;
let ui = null;
let currentKey = null;

const send = (type, payload = {}) => chrome.runtime.sendMessage({ type, ...payload });

// ---------------------------------------------------------------------------
// Detection. The single most common failure in this category of extension is
// silently losing the video after an SPA navigation and leaving a dead button.
// Three overlapping mechanisms cover that, and a heartbeat backstops them all.
// ---------------------------------------------------------------------------

function syncVideo() {
  const found = adapter.findVideo();
  if (found === video) return;
  video = found;
  if (!video) return ui?.positionOver(null);
  const key = videoKey(adapter);
  if (key !== currentKey) {
    currentKey = key;
    slide.reset();
    refreshPanel();
  }
  ui?.positionOver(video, adapter.isAd());
}

function watchForVideo() {
  new MutationObserver(syncVideo).observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
  // Media events do not bubble, but capture-phase listeners on document still
  // see them — this catches players that mount before we observe them.
  for (const ev of ['loadedmetadata', 'playing', 'durationchange']) {
    document.addEventListener(ev, syncVideo, true);
  }
  for (const ev of adapter.navEvents) window.addEventListener(ev, () => setTimeout(syncVideo, 250));
  // Backstop. Cheap, and it makes "the extension just stopped working"
  // self-healing instead of a support email.
  setInterval(syncVideo, 1000);
  syncVideo();
}

// ---------------------------------------------------------------------------
// Capture
// ---------------------------------------------------------------------------

// Two frames a second apart are the same moment. Without this, a double-tap
// of Alt+S — or an auto-capture landing on a frame the user just grabbed —
// quietly fills the notebook with near-identical entries.
const DUPLICATE_WINDOW = 2; // seconds

async function nearbyFrameNote(t) {
  const { notes = [] } = await send(MSG.LIST_NOTES, { videoId: currentKey });
  return notes.find((n) => n.hasImage && Math.abs(n.t - t) <= DUPLICATE_WINDOW);
}

async function capture({ auto = false } = {}) {
  if (!video) return ui.toast('No video found on this page.', 'warn');
  if (adapter.isAd()) {
    if (!auto) ui.toast('An ad is playing — nothing captured.', 'warn');
    return;
  }
  const t = noteTime();

  const existing = await nearbyFrameNote(t);
  if (existing) {
    ui.openPanel();
    await refreshPanel();
    ui.highlightNote(existing.id);
    if (!auto) ui.toast('Already captured this moment.');
    return;
  }

  const id = `${currentKey}#${Date.now()}`;

  const { dataUrl, tier, reason } = await captureFrame(video);

  const videoRec = {
    id: currentKey,
    site: adapter.name,
    url: location.href,
    title: adapter.title(),
    course: adapter.course(),
    addedAt: Date.now(),
  };
  const note = {
    id,
    videoId: currentKey,
    t,
    text: '',
    tier,
    reason,
    deepLink: adapter.deepLink(t),
    wall: isLive() ? Date.now() : undefined,
    createdAt: Date.now(),
    auto,
  };

  if (auto && tier !== TIER.CANVAS && tier !== TIER.TAB) {
    // Nothing was captured. Stay silent rather than filling the panel with
    // empty automatic notes; a manual Alt+S still explains what went wrong.
    return;
  }

  // Save and show the frame immediately. Resolving the transcript can take
  // seconds on a cold page, and making the user stare at nothing while it
  // happens is the wrong trade — the note appears now and fills in after.
  await send(MSG.SAVE_NOTE, { video: videoRec, note, dataUrl });
  ui.openPanel();
  await refreshPanel();

  if (tier === TIER.PROTECTED) {
    ui.toast(
      'This video is DRM-protected, so the frame cannot be captured. Saved the timestamp.',
      'warn',
      5000
    );
  } else if (tier === TIER.UNAVAILABLE) {
    ui.toast(
      {
        offscreen: 'Scroll the player into view to capture the frame. Timestamp saved.',
        'no-frame': 'The player has not decoded a frame yet — try again once it is playing. Timestamp saved.',
        'no-screenshot-permission':
          'This player blocks direct frame access. Open Keyframe settings and turn on screenshot permission to capture it.',
        'screenshot-failed': 'The browser refused a screenshot of this tab. Timestamp saved.',
        'screenshot-unreadable': 'The screenshot could not be read. Timestamp saved.',
      }[reason] || 'Could not capture a frame here. Timestamp saved.',
      'warn',
      6000
    );
  } else if (!auto) {
    ui.toast(tier === TIER.TAB ? 'Captured (viewport quality).' : 'Captured.');
  }

  // Transcript, then caption — both in the background.
  (async () => {
    const transcript = await transcriptAround(video, t, adapter).catch(() => null);
    if (transcript) {
      await send(MSG.UPDATE_NOTE, { id, patch: { transcript } });
      // The transcript panel often has not rendered when the first capture of
      // a session happens. Now that it has, repair the notes that missed it
      // rather than leaving them permanently worse than later ones.
      backfillTranscripts();
    }
    await send(MSG.DESCRIBE_FRAME, {
      noteId: id,
      dataUrl: await downscaleForAI(dataUrl),
      transcript,
      course: videoRec.course,
      lecture: videoRec.title,
      t,
    });
    refreshPanel();
  })();
}

async function addTextNote(text = '') {
  if (!video) return ui.toast('No video found on this page.', 'warn');
  const t = noteTime();
  const id = `${currentKey}#${Date.now()}`;
  await send(MSG.SAVE_NOTE, {
    video: {
      id: currentKey,
      site: adapter.name,
      url: location.href,
      title: adapter.title(),
      course: adapter.course(),
      addedAt: Date.now(),
    },
    note: {
      id,
      videoId: currentKey,
      t,
      text,
      tier: 'text',
      deepLink: adapter.deepLink(t),
      wall: isLive() ? Date.now() : undefined,
      createdAt: Date.now(),
    },
    dataUrl: null,
  });
  ui.openPanel();
  await refreshPanel();
  // If the note arrived empty (Alt+Z), put the caret in it. A note typed into
  // the compose box already has its text and should not steal focus back.
  if (!text) ui.focusNote(id);
}

// ---------------------------------------------------------------------------
// Automatic slide capture — the feature students expect now that the
// incumbent ships it. Perceptual hash on a downscaled frame; a real slide
// change moves far more bits than a presenter's head does.
// ---------------------------------------------------------------------------

const slide = {
  enabled: false,
  lastSample: null,   // previous tick, used to tell "settled" from "mid-change"
  lastCaptured: null, // what we actually saved last, so slow fades still count
  lastAt: 0,
  reset() {
    this.lastSample = null;
    this.lastCaptured = null;
    this.lastAt = 0;
  },
  tick() {
    if (!this.enabled || !video || video.paused || video.readyState < 2) return;
    const s = frameStats(video);
    if (!s) return;

    // Settled: this frame looks like the one before it, so we are not catching
    // a wipe, a fade or motion blur half way through a transition.
    const settled = this.lastSample !== null && hamming(this.lastSample, s.hash) <= 6;
    // Changed: compared against the last frame we SAVED, not the last one we
    // sampled. Comparing tick-to-tick means a slow dissolve never accumulates
    // enough difference in any single step and the slide is missed entirely.
    const changed = this.lastCaptured === null || hamming(this.lastCaptured, s.hash) > 12;
    // Informative: skip blank frames, fades to black and empty transitions.
    const informative = s.edge >= 3.5;

    if (settled && changed && informative && Date.now() - this.lastAt > 8000) {
      this.lastAt = Date.now();
      this.lastCaptured = s.hash;
      capture({ auto: true }).catch((e) => console.error('[Keyframe] auto-capture', e));
    }
    this.lastSample = s.hash;
  },
};

// ---------------------------------------------------------------------------
// Panel wiring
// ---------------------------------------------------------------------------

/** Give every note on this video the transcript it should have had. */
async function backfillTranscripts() {
  const { notes = [] } = await send(MSG.LIST_NOTES, { videoId: currentKey });
  let repaired = 0;
  for (const n of notes) {
    if (n.transcript) continue;
    const transcript = cachedTranscriptAt(adapter, n.t);
    if (!transcript) continue;
    await send(MSG.UPDATE_NOTE, { id: n.id, patch: { transcript } });
    repaired++;
    // A note captioned without a transcript deserves a second, better pass.
    if (n.ai || n.aiError) {
      send(MSG.DESCRIBE_FRAME, {
        noteId: n.id,
        dataUrl: null,
        transcript,
        course: adapter.course(),
        lecture: adapter.title(),
        t: n.t,
      });
    }
  }
  if (repaired) refreshPanel();
}

async function refreshPanel() {
  if (!currentKey) return;
  const { notes = [] } = await send(MSG.LIST_NOTES, { videoId: currentKey });
  ui.renderNotes(notes, {
    onSeek: (t, note) => {
      // Nothing to seek to in a live call.
      if (note?.wall || isLive()) return ui.toast('This was a live session — there is nothing to seek back to.', 'warn');
      if (video) {
        video.currentTime = t;
        video.play?.().catch(() => {});
      }
    },
    onEdit: (id, text) => send(MSG.UPDATE_NOTE, { id, patch: { text } }),
    onDelete: async (id) => {
      await send(MSG.DELETE_NOTE, { id });
      refreshPanel();
    },
    onImage: (id) => send(MSG.GET_IMAGE, { noteId: id }).then((r) => r?.dataUrl),
  });
}

// The zip is built in the service worker, where URL.createObjectURL does not
// exist, so it crosses as base64 and becomes a Blob here in the page context.
function downloadZip(name, base64) {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// Every user action goes through this. A rejected promise inside a click
// handler is invisible by default — the button appears to do nothing, which is
// the single most common complaint about extensions in this category. Anything
// that throws now says so, on screen.
function guard(fn) {
  return async (...args) => {
    try {
      await fn(...args);
    } catch (e) {
      const msg = String(e?.message || e);
      ui.toast(
        /context invalidated|receiving end does not exist/i.test(msg)
          ? 'Keyframe was updated — reload this page to continue.'
          : `Keyframe hit an error: ${msg.slice(0, 120)}`,
        'error',
        6000
      );
      console.error('[Keyframe]', e);
    }
  };
}

function boot() {
  ui = mountUI({
    onCapture: guard(() => capture()),
    onNote: guard((text) => addTextNote(typeof text === 'string' ? text : '')),
    onNotebook: guard(() => send(MSG.OPEN_NOTEBOOK)),
    onAsk: (question, history) => send(MSG.CHAT, { videoId: currentKey, question, history }),
    // Only this module knows which element is the player.
    onEscape: () => video?.focus?.({ preventScroll: true }),
    onSummarize: guard(async () => {
      ui.toast('Summarizing…');
      const r = await send(MSG.SUMMARIZE, {
        videoId: currentKey,
        course: adapter.course(),
        lecture: adapter.title(),
      });
      if (r.error) {
        ui.toast(r.error === 'NO_API_KEY' ? 'Add your Claude API key in the extension options first.' : r.error, 'error', 5000);
      } else {
        ui.showMarkdown(r.markdown);
      }
    }),
    onExport: guard(async () => {
      const r = await send(MSG.EXPORT_MD, {
        videoId: currentKey,
        video: { title: adapter.title(), course: adapter.course() },
      });
      if (!r?.zipBase64) return ui.toast('Nothing to export yet.', 'warn');
      const safe = (adapter.title() || 'notes').replace(/[/\\?%*:|"<>]/g, '-').slice(0, 60);
      downloadZip(`${safe}.zip`, r.zipBase64);
      ui.toast(`Exported ${r.noteCount} notes and ${r.imageCount} screenshots.`);
    }),
  });

  watchForVideo();

  const reposition = () => ui.positionOver(video, adapter.isAd());
  addEventListener('scroll', reposition, { passive: true, capture: true });
  addEventListener('resize', reposition, { passive: true });
  setInterval(reposition, 400);
  setInterval(() => slide.tick(), 1500);

  chrome.storage.local.get(['autoSlides']).then((s) => (slide.enabled = s.autoSlides !== false));
  chrome.storage.onChanged.addListener((c) => {
    if (c.autoSlides) slide.enabled = !!c.autoSlides.newValue;
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type !== MSG.COMMAND) return;
    // Every frame receives this; only the one holding a visible video acts, so
    // a background iframe cannot double-capture alongside the real player.
    if (!video) return;
    const r = video.getBoundingClientRect();
    if (r.width < 200 || r.bottom <= 0 || r.top >= innerHeight) return;
    if (msg.command === 'capture-frame') guard(capture)();
    if (msg.command === 'add-note') guard(addTextNote)();
    if (msg.command === 'toggle-panel') ui.togglePanel();
  });
}

// `all_frames: true` is required to reach players inside cross-origin iframes,
// but it also runs this script in every ad and tracking frame on the page. The
// top frame always boots (it may be an SPA whose player has not mounted yet);
// a subframe boots only once it actually holds a player-sized video, so ad
// frames never mount a second button and panel.
const isTop = window.top === window;

function framePlaysVideo() {
  const v = adapter.findVideo();
  if (!v) return false;
  const r = v.getBoundingClientRect();
  return r.width >= 320 && r.height >= 180;
}

if (!window.__keyframeMounted && isTop) {
  window.__keyframeMounted = true;
  boot();
} else if (!window.__keyframeMounted) {
  const wait = new MutationObserver(() => {
    if (framePlaysVideo() && !window.__keyframeMounted) {
      window.__keyframeMounted = true;
      wait.disconnect();
      boot();
    }
  });
  wait.observe(document.documentElement, { childList: true, subtree: true });
  if (framePlaysVideo() && !window.__keyframeMounted) {
    window.__keyframeMounted = true;
    wait.disconnect();
    boot();
  }
}
