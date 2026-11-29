// All UI lives inside one Shadow DOM host. This is not optional: YouTube and
// Udemy ship aggressive global CSS that would otherwise wreck the controls,
// and our styles would leak back into their player.

const STYLES = `
:host { all: initial; }
* { box-sizing: border-box; font-family: -apple-system, "Segoe UI", Roboto, sans-serif; }

/* ---- floating toolbar over the player (IDM-style) ---------------------- */
.bar {
  position: fixed; z-index: 2147483646; display: flex; gap: 6px;
  opacity: 0; transform: translateY(-4px); pointer-events: none;
  transition: opacity .14s ease, transform .14s ease;
}
.bar[data-visible="1"] { opacity: .9; transform: none; pointer-events: auto; }
.bar:hover { opacity: 1; }

.ico {
  display: flex; align-items: center; gap: 0;
  height: 34px; padding: 0 9px; border: 0; border-radius: 9px;
  background: rgba(17,17,19,.82); color: #fff; cursor: pointer;
  backdrop-filter: blur(8px); box-shadow: 0 2px 12px rgba(0,0,0,.35);
  transition: background .14s ease, gap .16s ease, padding .16s ease;
  overflow: hidden;
}
.ico:hover { background: rgba(38,38,44,.95); gap: 7px; padding: 0 12px; }
.ico svg { width: 16px; height: 16px; display: block; flex: 0 0 auto; }
/* The label is collapsed to zero width until hover, so the control reads as
   an icon at rest and explains itself on approach. */
.ico .lbl {
  max-width: 0; opacity: 0; white-space: nowrap; font-size: 12px; font-weight: 600;
  transition: max-width .16s ease, opacity .12s ease;
}
.ico:hover .lbl { max-width: 140px; opacity: 1; }
.ico .lbl b { font-weight: 600; }
.ico .lbl i { font-style: normal; opacity: .55; margin-left: 5px; }
.ico[data-on="1"] { background: rgba(245,165,36,.92); color: #1a1200; }

/* ---- toast ------------------------------------------------------------- */
.toast {
  position: fixed; z-index: 2147483647; left: 50%; bottom: 76px;
  transform: translate(-50%, 8px);
  padding: 9px 14px; border-radius: 8px; max-width: 440px;
  background: #131315; color: #f2f2f4; font-size: 13px; line-height: 1.45;
  opacity: 0; transition: opacity .16s ease, transform .16s ease; pointer-events: none;
  box-shadow: 0 4px 20px rgba(0,0,0,.4);
}
.toast[data-visible="1"] { opacity: 1; transform: translate(-50%, 0); }
.toast[data-kind="warn"]  { background: #3a2a12; color: #ffd9a0; }
.toast[data-kind="error"] { background: #3a1618; color: #ffc4c4; }

/* ---- floating notes card (not a full-height sidebar) ------------------- */
.panel {
  position: fixed; z-index: 2147483645; display: none;
  flex-direction: column; overflow: hidden;
  background: #0f0f11; color: #e8e8ea;
  border: 1px solid #2b2b32; border-radius: 12px;
  box-shadow: 0 18px 48px rgba(0,0,0,.55);
  min-width: 300px; min-height: 220px;
  max-width: 96vw; max-height: 92vh;
  resize: both;                 /* native corner grip does the resizing */
}
.panel[data-open="1"] { display: flex; }

.panel header {
  flex: 0 0 auto; display: flex; align-items: center; gap: 6px;
  padding: 9px 10px 9px 12px; border-bottom: 1px solid #26262b;
  cursor: move; user-select: none; background: #141417;
  border-radius: 12px 12px 0 0;
}
.panel header .grip { width: 12px; height: 12px; opacity: .35; flex: 0 0 auto; }
.panel header h2 {
  margin: 0; font-size: 12.5px; font-weight: 600; flex: 1;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.panel header button, .actions button {
  background: #1c1c20; border: 1px solid #2e2e34; color: #cfcfd4;
  border-radius: 6px; padding: 4px 8px; font-size: 11px; cursor: pointer;
}
.panel header button:hover, .actions button:hover { background: #26262c; color: #fff; }

.list { flex: 1 1 auto; overflow-y: auto; padding: 9px; }
.empty { padding: 26px 18px; text-align: center; color: #77777f; font-size: 12.5px; line-height: 1.65; }
.empty kbd { background: #1c1c20; border: 1px solid #2e2e34; border-radius: 4px; padding: 1px 5px; font-size: 11px; }

.note { border: 1px solid #232329; border-radius: 9px; margin-bottom: 9px; overflow: hidden; background: #141417; }
.note[data-flash="1"] { animation: kf-flash 1.1s ease; }
@keyframes kf-flash {
  0%, 100% { border-color: #232329; }
  25%      { border-color: #f5a524; box-shadow: 0 0 0 3px rgba(245,165,36,.14); }
}
.note img { display: block; width: 100%; cursor: pointer; }
.note .protected { font-size: 11px; color: #c99a4e; background: #241c10; padding: 7px 11px; border-bottom: 1px solid #33291a; }
.note .body { padding: 8px 10px 10px; }
.note .t { font-size: 11px; color: #8b8b93; cursor: pointer; font-variant-numeric: tabular-nums; }
.note .t:hover { color: #b9b9c2; text-decoration: underline; }
/* A live-session stamp is a label, not a jump target. */
.note .t[data-live="1"] { cursor: default; }
.note .t[data-live="1"]:hover { color: #8b8b93; text-decoration: none; }
.note h3 { margin: 3px 0 6px; font-size: 12.5px; font-weight: 600; line-height: 1.35; }
.note ul { margin: 0 0 8px; padding-left: 16px; }
.note li { font-size: 12px; line-height: 1.5; color: #b6b6be; margin-bottom: 3px; }
.note textarea {
  width: 100%; min-height: 32px; resize: vertical; background: #0d0d0f;
  border: 1px solid #26262c; border-radius: 6px; color: #ddd; padding: 6px 8px;
  font-size: 12px; line-height: 1.45; font-family: inherit;
}
.note textarea:focus { outline: none; border-color: #4a4a56; }
.note .txt { font-size: 12px; line-height: 1.5; color: #d6d6de; margin-top: 6px;
  white-space: pre-wrap; cursor: text; border-left: 2px solid #33333c; padding-left: 8px; }
.note .txt:empty { display: none; }
.note .txt.ph { color: #5c5c66; font-style: italic; }
/* Delete stays out of sight until the row is hovered, the way Video Notebook
   does it — a permanent Delete link on every note is visual noise. */
.note .del {
  position: absolute; top: 6px; right: 6px; width: 22px; height: 22px;
  display: none; align-items: center; justify-content: center;
  background: rgba(12,12,14,.82); border: 1px solid #2e2e34; border-radius: 6px;
  color: #9a9aa4; cursor: pointer; padding: 0;
}
.note { position: relative; }
.note:hover .del { display: flex; }
.note .del:hover { color: #ff9d9d; border-color: #5a2b2b; }
.note .del svg { width: 12px; height: 12px; }
.note .spinner { font-size: 11px; color: #6e6e78; }

.actions { flex: 0 0 auto; padding: 8px; border-top: 1px solid #26262b; display: flex; gap: 6px; align-items: center; }
.actions .cam {
  flex: 0 0 auto; width: 32px; height: 32px; display: flex; align-items: center; justify-content: center;
  padding: 0; border-radius: 8px;
}
.actions .cam svg { width: 15px; height: 15px; }
.compose {
  flex: 1 1 auto; height: 32px; padding: 0 10px; border-radius: 8px;
  background: #0d0d0f; border: 1px solid #2b2b32; color: #e2e2e8;
  font-size: 12px; font-family: inherit;
}
.compose:focus { outline: none; border-color: #4a4a56; }
.compose::placeholder { color: #61616b; }

.chat { display: none; flex-direction: column; flex: 1 1 auto; min-height: 0; }
.panel[data-mode="chat"] .chat { display: flex; }
.panel[data-mode="chat"] .list { display: none; }
.chat .log { flex: 1 1 auto; overflow-y: auto; padding: 10px; }
.chat .msg { margin-bottom: 10px; font-size: 12.5px; line-height: 1.55; }
.chat .msg.you { color: #e8e8ea; }
.chat .msg.you b { color: #8b8b93; font-weight: 600; font-size: 11px; display: block; margin-bottom: 2px; }
.chat .msg.ai { color: #b6b6be; white-space: pre-wrap; }
.chat .msg.ai b { color: var(--kf-accent, #f5a524); font-weight: 600; font-size: 11px; display: block; margin-bottom: 2px; }
.chat .empty2 { color: #6e6e78; font-size: 12px; padding: 20px 14px; text-align: center; line-height: 1.6; }
.md { position: fixed; inset: 0; z-index: 2147483647; background: rgba(0,0,0,.72);
      display: none; align-items: center; justify-content: center; padding: 40px; }
.md[data-open="1"] { display: flex; }
.md pre { background: #0f0f11; color: #ddd; border: 1px solid #2a2a30; border-radius: 10px;
          padding: 20px; max-width: 780px; max-height: 80vh; overflow: auto; font-size: 12.5px;
          line-height: 1.6; white-space: pre-wrap; margin: 0; }
`;

const ICON_CAM = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3.5"/></svg>`;
const ICON_NOTES = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3h11l4 4v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M8 12h8M8 16h5"/></svg>`;
const ICON_TRASH = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>`;
const ICON_GRIP = `<svg viewBox="0 0 12 12" fill="currentColor"><circle cx="3" cy="3" r="1"/><circle cx="9" cy="3" r="1"/><circle cx="3" cy="6" r="1"/><circle cx="9" cy="6" r="1"/><circle cx="3" cy="9" r="1"/><circle cx="9" cy="9" r="1"/></svg>`;

const DEFAULT_SIZE = { w: 360, h: 440 };

/** A live-session note carries the wall-clock time it was taken; a recording
 *  note carries a position in the media. They read very differently. */
const stamp = (n) =>
  n.wall
    ? new Date(n.wall).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : fmt(n.t);

const fmt = (t) => {
  const s = Math.max(0, Math.floor(t));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

export function mountUI(handlers) {
  const host = document.createElement('keyframe-root');
  host.style.cssText = 'all:initial;position:static;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <style>${STYLES}</style>
    <div class="bar">
      <button class="ico" data-act="capture" title="Capture frame (Alt+S)">
        ${ICON_CAM}<span class="lbl"><b>Capture</b><i>Alt+S</i></span></button>
      <button class="ico" data-act="toggle" title="Notes (Alt+X)">
        ${ICON_NOTES}<span class="lbl"><b>Notes</b><i>Alt+X</i></span></button>
    </div>
    <div class="toast"></div>
    <aside class="panel">
      <header>
        <span class="grip">${ICON_GRIP}</span>
        <h2>Notes</h2>
        <button data-act="ask">Ask</button>
        <button data-act="notebook">All</button>
        <button data-act="summarize">Summarize</button>
        <button data-act="export">Export</button>
        <button data-act="close">&#10005;</button>
      </header>
      <div class="list"></div>
      <div class="chat"><div class="log"></div></div>
      <div class="actions">
        <button class="cam" data-act="capture" title="Capture frame (Alt+S)">${ICON_CAM}</button>
        <input class="compose" type="text" placeholder="Add a note at this moment…">
      </div>
    </aside>
    <div class="md"><pre></pre></div>
  `;
  document.documentElement.appendChild(host);

  const $ = (s) => root.querySelector(s);
  const bar = $('.bar');
  const toastEl = $('.toast');
  const panel = $('.panel');
  const list = $('.list');
  const modal = $('.md');
  const chatLog = $('.chat .log');
  let chatHistory = [];
  const toggleBtn = root.querySelector('.ico[data-act="toggle"]');

  // ---- geometry: remembered position and size ---------------------------
  let rect = { ...DEFAULT_SIZE, left: null, top: null };

  function applyRect() {
    panel.style.width = `${rect.w}px`;
    panel.style.height = `${rect.h}px`;
    const maxL = Math.max(8, innerWidth - rect.w - 8);
    const maxT = Math.max(8, innerHeight - rect.h - 8);
    const left = rect.left == null ? maxL : Math.min(Math.max(8, rect.left), maxL);
    const top = rect.top == null ? 76 : Math.min(Math.max(8, rect.top), maxT);
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
  }

  let saveTimer;
  function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        chrome.storage?.local?.set({ panelRect: rect });
      } catch { /* storage can be unavailable in an orphaned context */ }
    }, 300);
  }

  try {
    chrome.storage?.local?.get(['panelRect']).then((s) => {
      if (s?.panelRect) rect = { ...rect, ...s.panelRect };
      applyRect();
    });
  } catch { /* ignore */ }
  applyRect();

  // ---- drag the header to move ------------------------------------------
  let drag = null;
  panel.querySelector('header').addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return; // header buttons still click
    const r = panel.getBoundingClientRect();
    drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    panel.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  });
  panel.addEventListener('pointermove', (e) => {
    if (!drag) return;
    rect.left = e.clientX - drag.dx;
    rect.top = e.clientY - drag.dy;
    applyRect();
  });
  panel.addEventListener('pointerup', (e) => {
    if (!drag) return;
    drag = null;
    panel.releasePointerCapture?.(e.pointerId);
    persist();
  });

  // ---- native corner grip resizes; remember whatever size results -------
  // Syncing unconditionally is safe: applyRect() writes the same numbers back,
  // so an echo is a no-op. Skipping callbacks to try to filter the echo just
  // loses real resizes.
  function syncSize() {
    if (panel.dataset.open !== '1') return;
    const r = panel.getBoundingClientRect();
    if (!r.width || !r.height) return;
    if (Math.round(r.width) === rect.w && Math.round(r.height) === rect.h) return;
    rect.w = Math.round(r.width);
    rect.h = Math.round(r.height);
    persist();
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(syncSize).observe(panel);
  // A grip drag ends in a mouseup, which is the reliable signal for the
  // browser's own resize handle.
  panel.addEventListener('mouseup', syncSize);

  addEventListener('resize', applyRect, { passive: true });

  // ---- events ------------------------------------------------------------
  let toastTimer;
  function toast(msg, kind = 'info', ms = 2600) {
    toastEl.textContent = msg;
    toastEl.dataset.kind = kind;
    toastEl.dataset.visible = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toastEl.dataset.visible = '0'), ms);
  }

  function setOpen(open) {
    panel.dataset.open = open ? '1' : '0';
    toggleBtn.dataset.on = open ? '1' : '0';
    if (open) applyRect();
  }

  root.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    if (act === 'close') setOpen(false);
    if (act === 'toggle') setOpen(panel.dataset.open !== '1');
    if (act === 'capture') handlers.onCapture();
    if (act === 'note') handlers.onNote();
    if (act === 'ask') {
      const on = panel.dataset.mode === 'chat';
      panel.dataset.mode = on ? '' : 'chat';
      compose.placeholder = on ? 'Add a note at this moment…' : 'Ask about this video…';
      if (!on && !chatLog.childElementCount) {
        chatLog.innerHTML = '<div class="empty2">Ask anything about this video.<br>' +
          'Answers come from your notes and the transcript, with timestamps.</div>';
      }
    }
    if (act === 'notebook') handlers.onNotebook();
    if (act === 'summarize') handlers.onSummarize();
    if (act === 'export') handlers.onExport();
  });
  modal.addEventListener('click', () => (modal.dataset.open = '0'));

  // Typing a note should not require creating an empty one first. The Enter
  // handling lives in the window-capture listener below, not on this element:
  // that listener stops propagation before the event could ever reach here.
  const compose = $('.compose');

  function addMsg(cls, who, text) {
    if (chatLog.querySelector('.empty2')) chatLog.innerHTML = '';
    const el = document.createElement('div');
    el.className = `msg ${cls}`;
    el.innerHTML = `<b>${who}</b>`;
    el.appendChild(document.createTextNode(text));
    chatLog.appendChild(el);
    chatLog.scrollTop = chatLog.scrollHeight;
    return el;
  }

  async function askQuestion(question) {
    addMsg('you', 'You', question);
    const pending = addMsg('ai', 'Keyframe', 'Thinking…');
    const r = await handlers.onAsk(question, chatHistory);
    pending.remove();
    const answer = r?.answer || (r?.error === 'NO_API_KEY'
      ? 'Add an API key in options to use chat.'
      : r?.error || 'No answer came back.');
    addMsg('ai', 'Keyframe', answer);
    if (r?.answer) {
      chatHistory = [...chatHistory, { role: 'user', content: question },
                     { role: 'assistant', content: r.answer }].slice(-8);
    }
  }

  /** Park the toolbar at the video's top-left, the way a download helper does. */
  function positionOver(video, hidden = false) {
    if (!video || hidden) return (bar.dataset.visible = '0');
    const r = video.getBoundingClientRect();
    const onScreen = r.width > 200 && r.bottom > 0 && r.top < innerHeight;
    bar.dataset.visible = onScreen ? '1' : '0';
    if (!onScreen) return;
    bar.style.left = `${Math.round(r.left + 12)}px`;
    bar.style.top = `${Math.round(r.top + 12)}px`;
  }

  // ---- keep the host page's keyboard shortcuts out of our text fields ----
  //
  // YouTube (and Udemy, and Coursera) bind single-key shortcuts to `document`:
  // space and k toggle play, j/l and the arrows seek, f goes fullscreen. Each
  // of them guards with "is the user typing?", and every one of those guards
  // inspects `document.activeElement`. Our inputs live in a shadow root, so
  // that returns the HOST element rather than a textarea — the guard decides
  // you are not typing, the player eats the keystroke, and focus is lost.
  //
  // Listening on `window` in the capture phase puts us ahead of their
  // document-level handlers. Stopping propagation does NOT cancel the default
  // action, so the character is still typed into the field.
  const EDITABLE = /^(input|textarea|select)$/i;
  function typingInOurUI(e) {
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    for (const el of path) {
      if (el === host) return false; // reached our boundary without a field
      if (el?.nodeType === 1 && (EDITABLE.test(el.tagName) || el.isContentEditable)) return true;
    }
    return false;
  }

  for (const type of ['keydown', 'keyup', 'keypress']) {
    window.addEventListener(
      type,
      (e) => {
        if (!typingInOurUI(e)) return;

        // Our own keyboard handling must happen HERE. Stopping propagation in
        // the capture phase means the event never reaches the element's own
        // listeners, so anything key-driven inside this UI has to be handled
        // at the same point where we intercept it.
        if (type === 'keydown') {
          const target = e.composedPath?.()[0];
          if (target === compose && e.key === 'Enter') {
            const text = compose.value.trim();
            if (text) {
              compose.value = '';
              // The same field doubles as the chat box while the panel is in
              // chat mode, so there is one place to type rather than two.
              if (panel.dataset.mode === 'chat') askQuestion(text);
              else handlers.onNote(text);
            }
          }
        }

        e.stopPropagation();
        e.stopImmediatePropagation();
        // Escape gives the field back without reaching for the mouse. Blurring
        // the textarea leaves focus on the shadow host, where the page's own
        // shortcuts still will not fire — so hand focus back to the document.
        if (type === 'keydown' && e.key === 'Escape') {
          e.composedPath?.()[0]?.blur?.();
          if (document.activeElement === host) host.blur?.();
          // Hand focus back to the player, so the site's own shortcuts work
          // again immediately instead of only after the user clicks the video.
          handlers.onEscape?.();
        }
      },
      true
    );
  }

  // Fullscreen puts a new element in the top layer; anything outside it stops
  // rendering. Re-parenting the whole host is the only reliable fix.
  function followFullscreen() {
    (document.fullscreenElement || document.documentElement).appendChild(host);
  }
  document.addEventListener('fullscreenchange', followFullscreen, true);
  document.addEventListener('webkitfullscreenchange', followFullscreen, true);

  const esc = (s) => String(s ?? '').replace(/[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // A missing image has several very different causes. Saying "DRM" for all of
  // them sends the user chasing a problem they do not have.
  function banner(n) {
    if (n.tier === 'protected') {
      return '<div class="protected">Frame not capturable — this video is DRM-protected. Timestamp saved.</div>';
    }
    if (n.tier === 'unavailable') {
      const why = {
        offscreen: 'Player was scrolled out of view, so no frame was captured.',
        'no-frame': 'Player had not decoded a frame yet, so none was captured.',
        'no-screenshot-permission':
          'This player blocks direct frame access; screenshot permission is not enabled.',
        'screenshot-failed': 'The browser refused a screenshot of this tab.',
        'screenshot-unreadable': 'The screenshot could not be read.',
      }[n.reason] || 'No frame could be captured here.';
      return `<div class="protected">${why} Timestamp saved.</div>`;
    }
    return '';
  }

  function renderNotes(notes, { onSeek, onEdit, onDelete, onImage }) {
    if (!notes.length) {
      list.innerHTML = `<div class="empty">No notes on this video yet.<br><br>
        Press <kbd>Alt+S</kbd> to capture the frame, <kbd>Alt+Z</kbd> for a text note.</div>`;
      return;
    }
    list.innerHTML = '';
    for (const n of notes) {
      const el = document.createElement('div');
      el.className = 'note';
      el.dataset.noteId = n.id;
      const ai = n.ai;
      el.innerHTML = `
        <button class="del" data-del title="Delete note">${ICON_TRASH}</button>
        ${banner(n)}
        ${n.hasImage ? '<img loading="lazy" alt="">' : ''}
        <div class="body">
          <div class="t"${n.wall ? ' data-live="1"' : ''}>${stamp(n)}</div>
          <h3>${ai?.title ? esc(ai.title) : n.aiError ? '' : '<span class="spinner">Captioning…</span>'}</h3>
          ${ai?.points?.length ? `<ul>${ai.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
          <div class="txt${n.text ? '' : ' ph'}" tabindex="0">${n.text ? esc(n.text) : 'Add a note…'}</div>
        </div>`;
      const img = el.querySelector('img');
      if (img) onImage(n.id).then((d) => d && (img.src = d));
      el.querySelector('.t').onclick = () => onSeek(n.t, n);
      if (img) img.onclick = () => onSeek(n.t, n);
      // Click the line to edit it; it becomes a textarea only while in use,
      // so a note without text costs one line instead of a whole input box.
      const txt = el.querySelector('.txt');
      txt.onclick = () => {
        if (txt.dataset.editing) return;
        txt.dataset.editing = '1';
        const ta = document.createElement('textarea');
        ta.value = n.text || '';
        ta.placeholder = 'Your note…';
        txt.replaceWith(ta);
        ta.focus();
        ta.onblur = () => {
          onEdit(n.id, ta.value);
          const back = document.createElement('div');
          back.className = `txt${ta.value ? '' : ' ph'}`;
          back.tabIndex = 0;
          back.textContent = ta.value || 'Add a note…';
          ta.replaceWith(back);
          back.onclick = txt.onclick;
          delete txt.dataset.editing;
        };
      };
      el.querySelector('[data-del]').onclick = (ev) => { ev.stopPropagation(); onDelete(n.id); };
      if (n.aiError && !ai) {
        el.querySelector('h3').innerHTML = `<span class="spinner">${
          n.aiError === 'NO_API_KEY' ? 'Add an API key in options to get AI captions' : 'AI caption failed'
        }</span>`;
      }
      list.appendChild(el);
    }
  }

  return {
    positionOver,
    toast,
    renderNotes,
    togglePanel: () => setOpen(panel.dataset.open !== '1'),
    openPanel: () => setOpen(true),
    isPanelOpen: () => panel.dataset.open === '1',
    /** Point at a note that already exists rather than silently doing nothing. */
    highlightNote: (id) => {
      const el = list.querySelector(`.note[data-note-id="${CSS.escape(id)}"]`);
      if (!el) return;
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.dataset.flash = '1';
      setTimeout(() => delete el.dataset.flash, 1200);
    },
    /** Put the caret in a note's field so the user can just start typing.
     *  The click that created the note also moves focus to the button, and the
     *  panel re-renders around the same moment, so a single focus() call loses
     *  a race it does not always win. Retry across a few frames and stop as
     *  soon as it actually sticks. */
    focusNote: (id) => {
      const attempt = (n) => {
        const ta = list.querySelector(`.note[data-note-id="${CSS.escape(id)}"] textarea`);
        if (ta) {
          ta.focus({ preventScroll: true });
          ta.scrollIntoView({ block: 'center' });
          if (root.activeElement === ta) return; // it stuck
        }
        if (n < 8) requestAnimationFrame(() => attempt(n + 1));
      };
      attempt(0);
    },
    showMarkdown: (md) => {
      modal.querySelector('pre').textContent = md;
      modal.dataset.open = '1';
    },
    destroy: () => host.remove(),
  };
}
