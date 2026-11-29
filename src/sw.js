import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { MSG } from './lib/messages.js';
import * as db from './lib/db.js';
import { describeFrame, summarizeLecture, answerQuestion, listModels } from './ai/index.js';

const dataUrlToBlob = (dataUrl) => fetch(dataUrl).then((r) => r.blob());

function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function blobToDataUrl(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  }
  return `data:${blob.type};base64,${btoa(bin)}`;
}

// Caption requests are serialised and paced. Automatic slide capture can fire
// several within a few seconds, and free API tiers are metered per MINUTE on
// output tokens — firing them in parallel means most get rejected. One at a
// time, with a small gap, turns a burst into a queue that simply drains.
const CAPTION_GAP_MS = 2500;
let captionChain = Promise.resolve();
let lastCaptionAt = 0;

function queueCaption(task) {
  const run = captionChain.then(async () => {
    const wait = Math.max(0, CAPTION_GAP_MS - (Date.now() - lastCaptionAt));
    if (wait) await new Promise((r) => setTimeout(r, wait));
    try {
      return await task();
    } finally {
      lastCaptionAt = Date.now();
    }
  });
  // Keep the chain alive even if one caption fails.
  captionChain = run.catch(() => {});
  return run;
}

const HANDLERS = {
  async [MSG.CAPTURE_TAB](_msg, sender) {
    try {
      const dataUrl = await chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: 'png' });
      return { dataUrl };
    } catch (e) {
      const msg = String(e?.message || e);
      // captureVisibleTab needs <all_urls> or an activeTab grant; a per-site
      // host permission is NOT enough. Report that distinctly so the caller
      // never mistakes a missing permission for protected content.
      const code = /all_urls|activeTab|permission/i.test(msg) ? 'NO_PERMISSION' : 'CAPTURE_FAILED';
      return { dataUrl: null, error: code, detail: msg.slice(0, 160) };
    }
  },

  async [MSG.SAVE_NOTE]({ video, note, dataUrl }) {
    await db.putVideo(video);
    const blob = dataUrl ? await dataUrlToBlob(dataUrl) : null;
    await db.putNote({ ...note, hasImage: !!blob }, blob);
    return { ok: true };
  },

  async [MSG.LIST_NOTES]({ videoId }) {
    return { notes: await db.listNotes(videoId) };
  },

  async [MSG.UPDATE_NOTE]({ id, patch }) {
    return { note: await db.updateNote(id, patch) };
  },

  async [MSG.DELETE_NOTE]({ id }) {
    await db.deleteNote(id);
    return { ok: true };
  },

  async [MSG.GET_IMAGE]({ noteId }) {
    const blob = await db.getImage(noteId);
    return { dataUrl: blob ? await blobToDataUrl(blob) : null };
  },

  async [MSG.DESCRIBE_FRAME]({ noteId, dataUrl, transcript, course, lecture, t }) {
    try {
      const ai = await queueCaption(() => describeFrame({ dataUrl, transcript, course, lecture, t }));
      await db.updateNote(noteId, { ai, aiError: null });
      return { ai };
    } catch (e) {
      const code = e.message === 'NO_API_KEY' ? 'NO_API_KEY' : String(e.message || e);
      await db.updateNote(noteId, { aiError: code });
      return { error: code };
    }
  },

  async [MSG.SUMMARIZE]({ videoId, course, lecture }) {
    try {
      const notes = await db.listNotes(videoId);
      if (!notes.length) return { error: 'No notes on this video yet.' };
      return { markdown: await summarizeLecture({ course, lecture, notes }) };
    } catch (e) {
      return { error: e.message === 'NO_API_KEY' ? 'NO_API_KEY' : String(e.message || e) };
    }
  },

  async [MSG.OPEN_NOTEBOOK]() {
    await chrome.tabs.create({ url: chrome.runtime.getURL('notebook.html') });
    return { ok: true };
  },

  // ---- Backup ------------------------------------------------------------
  // Everything lives in one browser profile, so a full archive the user keeps
  // themselves is the whole backup story. No server, no account, no cost that
  // grows with the number of people using this.
  async [MSG.EXPORT_ALL]() {
    const [videos, notes, images] = await Promise.all([db.listVideos(), db.allNotes(), db.allImages()]);
    const files = {};
    for (const rec of images) {
      if (rec?.blob) files[`images/${encodeURIComponent(rec.noteId)}.webp`] = new Uint8Array(await rec.blob.arrayBuffer());
    }
    files['keyframe-backup.json'] = strToU8(
      JSON.stringify({ format: 'keyframe-backup', version: 1, exportedAt: Date.now(), videos, notes }, null, 2)
    );
    const zipped = zipSync(files, { level: 0 });
    return { zipBase64: bytesToBase64(zipped), videos: videos.length, notes: notes.length, images: images.length };
  },

  async [MSG.IMPORT_ALL]({ zipBase64, replace = false }) {
    try {
      const unzipped = unzipSync(base64ToBytes(zipBase64));
      const manifestBytes = unzipped['keyframe-backup.json'];
      if (!manifestBytes) return { error: 'That file is not a Keyframe backup.' };
      const manifest = JSON.parse(strFromU8(manifestBytes));
      if (manifest.format !== 'keyframe-backup') return { error: 'Unrecognised backup format.' };

      if (replace) await db.clearAll();

      for (const v of manifest.videos || []) await db.putVideo(v);
      let restored = 0;
      for (const n of manifest.notes || []) {
        const bytes = unzipped[`images/${encodeURIComponent(n.id)}.webp`];
        const blob = bytes ? new Blob([bytes], { type: 'image/webp' }) : null;
        await db.putNote({ ...n, hasImage: !!blob }, blob);
        restored++;
      }
      return { ok: true, videos: (manifest.videos || []).length, notes: restored };
    } catch (e) {
      return { error: `Could not read that backup: ${String(e.message || e).slice(0, 120)}` };
    }
  },

  // ---- Sharing -----------------------------------------------------------
  // One HTML file with the images inlined. It opens in any browser, can be
  // emailed or dropped in a shared folder, and needs nothing hosted.
  async [MSG.SHARE_HTML]({ videoId }) {
    const [videos, notes] = await Promise.all([db.listVideos(), db.listNotes(videoId)]);
    const video = videos.find((v) => v.id === videoId);
    if (!video) return { error: 'Video not found.' };
    const esc = (x) => String(x ?? '').replace(/[&<>"]/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const fmt = (t) => {
      const s = Math.floor(t);
      const m = Math.floor(s / 60);
      return `${m}:${String(s % 60).padStart(2, '0')}`;
    };
    const blocks = [];
    for (const n of notes) {
      let img = '';
      if (n.hasImage) {
        const blob = await db.getImage(n.id);
        if (blob) img = `<img src="${await blobToDataUrl(blob)}" alt="">`;
      }
      const stampText = n.wall
        ? new Date(n.wall).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
        : fmt(n.t);
      blocks.push(`<section>
        <div class="s">${n.wall ? esc(stampText) : `<a href="${esc(n.deepLink)}" target="_blank" rel="noopener">${esc(stampText)}</a>`}</div>
        ${n.ai?.title ? `<h2>${esc(n.ai.title)}</h2>` : ''}
        ${img}
        ${n.ai?.points?.length ? `<ul>${n.ai.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
        ${n.text ? `<blockquote>${esc(n.text)}</blockquote>` : ''}
      </section>`);
    }
    const html = `<!doctype html><meta charset="utf-8"><title>${esc(video.title)}</title>
<style>
:root{color-scheme:light dark}
body{margin:0;padding:32px 20px;font:15px/1.65 -apple-system,"Segoe UI",Roboto,sans-serif;
     max-width:820px;margin-inline:auto;background:#fff;color:#17171a}
h1{font-size:23px;margin:0 0 4px}.sub{color:#6b6b73;font-size:13px}
.meta{color:#8a8a92;font-size:12px;border-bottom:1px solid #e6e6ea;padding-bottom:16px;margin-bottom:26px}
section{margin:0 0 30px}.s{font-size:12px;color:#8a8a92}.s a{color:#1f6feb;text-decoration:none}
h2{font-size:16px;margin:3px 0 9px}
img{width:100%;border:1px solid #e6e6ea;border-radius:7px;background:#000;margin-bottom:9px}
ul{margin:0 0 8px;padding-left:19px}li{margin-bottom:3px;color:#33333a}
blockquote{margin:9px 0 0;padding:6px 0 6px 12px;border-left:3px solid #d8d8de;color:#44444c;font-style:italic}
footer{color:#9a9aa2;font-size:11.5px;border-top:1px solid #e6e6ea;padding-top:14px;margin-top:30px}
@media(prefers-color-scheme:dark){body{background:#0f0f11;color:#e8e8ea}
 .meta,footer{border-color:#26262b}h2{color:#f0f0f4}li{color:#b6b6be}
 img{border-color:#26262b}blockquote{border-color:#33333c;color:#b6b6be}}
</style>
<h1>${esc(video.title)}</h1>
${video.course ? `<div class="sub">${esc(video.course)}</div>` : ''}
<div class="meta">${notes.length} note${notes.length === 1 ? '' : 's'}${video.notebook ? ` · ${esc(video.notebook)}` : ''} · shared ${new Date().toLocaleDateString()}</div>
${blocks.join('\n')}
<footer>Captured with Keyframe. Images are embedded in this file — it works offline and needs nothing hosted.</footer>`;
    return { html, notes: notes.length, title: video.title };
  },

  async [MSG.SET_NOTEBOOK]({ videoId, notebook }) {
    const name = String(notebook || '').trim();
    return { video: await db.updateVideo(videoId, { notebook: name || null }) };
  },

  async [MSG.LIST_NOTEBOOKS]() {
    const videos = await db.listVideos();
    const names = [...new Set(videos.map((v) => v.notebook).filter(Boolean))].sort();
    return { notebooks: names };
  },

  // Everything the printable page needs, in one round trip: notes plus their
  // images already inlined, because a print view cannot lazily fetch.
  async [MSG.PRINT_DATA]({ videoId }) {
    const [videos, notes] = await Promise.all([db.listVideos(), db.listNotes(videoId)]);
    const video = videos.find((v) => v.id === videoId) || null;
    const out = [];
    for (const n of notes) {
      let image = null;
      if (n.hasImage) {
        const blob = await db.getImage(n.id);
        if (blob) image = await blobToDataUrl(blob);
      }
      out.push({ ...n, image });
    }
    return { video, notes: out };
  },

  async [MSG.CHAT]({ videoId, question, history = [] }) {
    try {
      const [videos, notes] = await Promise.all([db.listVideos(), db.listNotes(videoId)]);
      const video = videos.find((v) => v.id === videoId);
      if (!notes.length) return { error: 'Capture a few moments first — there is nothing to ask about yet.' };
      return { answer: await answerQuestion({ video, notes, question, history }) };
    } catch (e) {
      return { error: e.message === 'NO_API_KEY' ? 'NO_API_KEY' : String(e.message || e) };
    }
  },

  async [MSG.LIST_VIDEOS]() {
    const [videos, notes] = await Promise.all([db.listVideos(), db.allNotes()]);
    const counts = {};
    for (const n of notes) counts[n.videoId] = (counts[n.videoId] || 0) + 1;
    return {
      videos: videos.map((v) => ({ ...v, noteCount: counts[v.id] || 0, notebook: v.notebook || null })),
    };
  },

  // Search runs over the note text, the AI caption and the transcript, so a
  // half-remembered phrase from the lecture audio finds the frame.
  async [MSG.SEARCH]({ q }) {
    const query = String(q || '').trim().toLowerCase();
    if (!query) return { results: [] };
    const [notes, videos] = await Promise.all([db.allNotes(), db.listVideos()]);
    const byId = Object.fromEntries(videos.map((v) => [v.id, v]));
    const results = [];
    for (const n of notes) {
      const hay = [n.text, n.ai?.title, (n.ai?.points || []).join(' '), n.transcript]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      const at = hay.indexOf(query);
      if (at === -1) continue;
      results.push({
        id: n.id,
        videoId: n.videoId,
        videoTitle: byId[n.videoId]?.title || n.videoId,
        course: byId[n.videoId]?.course || null,
        t: n.t,
        deepLink: n.deepLink,
        hasImage: !!n.hasImage,
        title: n.ai?.title || null,
        excerpt: hay.slice(Math.max(0, at - 60), at + query.length + 90).trim(),
      });
      if (results.length >= 200) break;
    }
    results.sort((a, b) => a.videoTitle.localeCompare(b.videoTitle) || a.t - b.t);
    return { results };
  },

  async [MSG.EXPORT_MD]({ videoId, video }) {
    const notes = await db.listNotes(videoId);
    const fmt = (t) => {
      const s = Math.floor(t);
      const m = Math.floor(s / 60);
      return `${m}:${String(s % 60).padStart(2, '0')}`;
    };

    // Markdown cannot carry binary, so the export is a zip: notes.md next to
    // an images/ folder it references with relative paths. That opens directly
    // in Obsidian, Notion, VS Code and GitHub, which a base64-inlined
    // single file does not.
    const files = {};
    const lines = [`# ${video.title}`, '', video.course ? `_${video.course}_` : '', ''];

    for (const [i, n] of notes.entries()) {
      lines.push(`## [${fmt(n.t)}](${n.deepLink}) ${n.ai?.title || ''}`.trimEnd());
      lines.push('');

      if (n.hasImage) {
        const blob = await db.getImage(n.id);
        if (blob) {
          const name = `images/${String(i + 1).padStart(3, '0')}-${Math.floor(n.t)}s.webp`;
          files[name] = new Uint8Array(await blob.arrayBuffer());
          lines.push(`![Frame at ${fmt(n.t)}](${name})`, '');
        }
      } else if (n.tier === 'protected') {
        lines.push('_(frame not capturable — DRM-protected)_', '');
      } else if (n.tier === 'unavailable') {
        lines.push('_(no frame captured at this moment)_', '');
      }

      if (n.ai?.points?.length) lines.push(...n.ai.points.map((p) => `- ${p}`), '');
      if (n.text) lines.push(`> ${n.text}`, '');
    }

    files['notes.md'] = strToU8(lines.join('\n'));

    // level 0: webp frames are already compressed, so deflate only burns CPU.
    const zipped = zipSync(files, { level: 0 });
    return {
      zipBase64: bytesToBase64(zipped),
      imageCount: Object.keys(files).length - 1,
      noteCount: notes.length,
    };
  },
};

// The options page asks the worker to talk to the provider, so the key is
// validated in exactly one place and never travels through a page context.
HANDLERS['list-models'] = async ({ provider, apiKey }) => {
  try {
    return { models: await listModels(provider, apiKey) };
  } catch (e) {
    return { error: String(e.message || e) };
  }
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const handler = HANDLERS[msg?.type];
  if (!handler) return false;
  // Returning true keeps the channel open for the async reply; the worker will
  // not be torn down while a response is pending.
  handler(msg, sender).then(sendResponse, (e) => sendResponse({ error: String(e) }));
  return true;
});

// ---------------------------------------------------------------------------
// Working on arbitrary course sites.
//
// The manifest ships a narrow set of matches on purpose — a broad
// "https://*/*" content script is what makes an extension's permission warning
// frightening. Instead the user turns Keyframe on per site: clicking the
// toolbar icon on an unsupported page requests that one origin, injects into
// the open tab, and registers a dynamic content script so it is there on the
// next visit too.
// ---------------------------------------------------------------------------

const DYNAMIC_ID = 'keyframe-dynamic';

async function syncDynamicScripts() {
  const { enabledOrigins = [] } = await chrome.storage.local.get('enabledOrigins');
  // A user can revoke a host permission in chrome://extensions at any time;
  // registering a script for an origin we no longer hold throws.
  const allowed = [];
  for (const o of enabledOrigins) {
    if (await chrome.permissions.contains({ origins: [o] })) allowed.push(o);
  }
  const existing = await chrome.scripting
    .getRegisteredContentScripts({ ids: [DYNAMIC_ID] })
    .catch(() => []);
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [DYNAMIC_ID] });
  if (!allowed.length) return;
  await chrome.scripting.registerContentScripts([
    { id: DYNAMIC_ID, matches: allowed, js: ['content.js'], allFrames: true, runAt: 'document_idle' },
  ]);
}

async function enableOnTab(tab) {
  let origin;
  try {
    const u = new URL(tab.url);
    if (!/^https?:$/.test(u.protocol)) return { ok: false, reason: 'unsupported page' };
    origin = `${u.origin}/*`;
  } catch {
    return { ok: false, reason: 'unsupported page' };
  }

  // Must run inside the click handler's user gesture.
  const granted = await chrome.permissions.request({ origins: [origin] });
  if (!granted) return { ok: false, reason: 'denied' };

  await chrome.scripting.executeScript({
    target: { tabId: tab.id, allFrames: true },
    files: ['content.js'],
  });

  const { enabledOrigins = [] } = await chrome.storage.local.get('enabledOrigins');
  if (!enabledOrigins.includes(origin)) {
    await chrome.storage.local.set({ enabledOrigins: [...enabledOrigins, origin] });
  }
  await syncDynamicScripts();
  return { ok: true, origin };
}

chrome.runtime.onStartup.addListener(syncDynamicScripts);
chrome.runtime.onInstalled.addListener(syncDynamicScripts);

chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'open-notebook') {
    return chrome.tabs.create({ url: chrome.runtime.getURL('notebook.html') });
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  // Broadcast to every frame; whichever one owns the active video responds.
  chrome.tabs.sendMessage(tab.id, { type: MSG.COMMAND, command }).catch(() => {});
});

// Clicking the toolbar icon toggles the notes panel on the current tab.
chrome.action.onClicked.addListener(async (tab) => {
  if (!tab?.id) return;
  try {
    // If a content script is already listening, this resolves and we are done.
    await chrome.tabs.sendMessage(tab.id, { type: MSG.COMMAND, command: 'toggle-panel' });
  } catch {
    // Nobody home: this site has not been enabled yet.
    const r = await enableOnTab(tab);
    if (!r.ok && r.reason === 'unsupported page') chrome.runtime.openOptionsPage();
  }
});
