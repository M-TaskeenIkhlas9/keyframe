const $ = (id) => document.getElementById(id);
const out = $('out');
const send = (type, p = {}) => chrome.runtime.sendMessage({ type, ...p });

const fmt = (t) => {
  const s = Math.floor(t), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};
const esc = (s) => String(s ?? '').replace(/[&<>"]/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Thumbnails are fetched lazily; a course's worth of frames is far too much
// to inline into one payload.
const imgCache = new Map();
async function thumb(el, noteId) {
  if (!imgCache.has(noteId)) imgCache.set(noteId, send('get-image', { noteId }).then((r) => r?.dataUrl));
  const d = await imgCache.get(noteId);
  if (d) el.src = d;
}

const open = (link) => chrome.tabs.create({ url: link });
let filter = null; // notebook name currently being shown, null = everything

function download(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 6000);
}

const b64ToBlob = (b64, type) => {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
};

const safe = (s) => String(s || 'keyframe').replace(/[/\\?%*:|"<>]/g, '-').slice(0, 60);

$('backup').addEventListener('click', async () => {
  $('toolMsg').textContent = 'Building archive…';
  const r = await send('export-all');
  if (r?.error) return ($('toolMsg').textContent = r.error);
  download(`keyframe-backup-${new Date().toISOString().slice(0, 10)}.zip`,
           b64ToBlob(r.zipBase64, 'application/zip'));
  $('toolMsg').textContent = `Backed up ${r.videos} videos, ${r.notes} notes, ${r.images} images.`;
});

$('restore').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', async (e) => {
  const f = e.target.files?.[0];
  if (!f) return;
  if (!confirm('Restore this backup?\n\nNotes with the same id will be overwritten. Anything not in the backup is left alone.')) return;
  $('toolMsg').textContent = 'Restoring…';
  const buf = new Uint8Array(await f.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  const r = await send('import-all', { zipBase64: btoa(bin) });
  $('toolMsg').textContent = r?.error || `Restored ${r.videos} videos and ${r.notes} notes.`;
  e.target.value = '';
  if (!r?.error) renderLibrary();
});

async function renderFilters(videos) {
  const names = [...new Set(videos.map((v) => v.notebook).filter(Boolean))].sort();
  const bar = $('filters');
  bar.innerHTML = '';
  if (!names.length) return;
  const mk = (label, value) => {
    const b = document.createElement('button');
    b.textContent = label;
    if (filter === value) b.dataset.on = '1';
    b.onclick = () => { filter = value; renderLibrary(); };
    bar.appendChild(b);
  };
  mk('All', null);
  names.forEach((n) => mk(n, n));
  if (videos.some((v) => !v.notebook)) mk('Unfiled', '__none__');
}

async function renderLibrary() {
  const { videos: all = [] } = await send('list-videos');
  await renderFilters(all);
  const videos = all.filter((v) =>
    filter === null ? true : filter === '__none__' ? !v.notebook : v.notebook === filter);
  $('meta').textContent = `${videos.length} video${videos.length === 1 ? '' : 's'} · ${
    videos.reduce((n, v) => n + v.noteCount, 0)} notes${filter ? ` · ${filter === '__none__' ? 'Unfiled' : filter}` : ''}`;
  if (!videos.length) {
    out.innerHTML = '<div class="empty">No notes yet. Press Alt+S while watching a video.</div>';
    return;
  }
  out.innerHTML = '';
  for (const v of videos) {
    const wrap = document.createElement('div');
    wrap.className = 'video';
    wrap.innerHTML = `<h2><span class="ttl">${esc(v.title)}</span>
      ${v.course ? `<span class="course">${esc(v.course)}</span>` : ''}
      ${v.notebook ? `<span class="nb">${esc(v.notebook)}</span>` : ''}
      <span class="grow"></span>
      <span class="count">${v.noteCount} note${v.noteCount === 1 ? '' : 's'}</span>
      <button data-file>Notebook</button>
      <button data-share>Share</button>
      <button data-pdf>PDF</button></h2>
      <div class="grid"></div>`;
    wrap.querySelector('.ttl').onclick = () => open(v.url);
    wrap.querySelector('[data-pdf]').onclick = (e) => {
      e.stopPropagation();
      chrome.tabs.create({ url: chrome.runtime.getURL(`print.html?v=${encodeURIComponent(v.id)}`) });
    };
    wrap.querySelector('[data-share]').onclick = async (e) => {
      e.stopPropagation();
      const r = await send('share-html', { videoId: v.id });
      if (r?.error) return alert(r.error);
      download(`${safe(r.title)}.html`, new Blob([r.html], { type: 'text/html' }));
    };
    wrap.querySelector('[data-file]').onclick = async (e) => {
      e.stopPropagation();
      const name = prompt('File this video under which notebook?\n(leave blank to unfile)', v.notebook || '');
      if (name === null) return;
      await send('set-notebook', { videoId: v.id, notebook: name });
      renderLibrary();
    };
    out.appendChild(wrap);

    const { notes = [] } = await send('list-notes', { videoId: v.id });
    const grid = wrap.querySelector('.grid');
    for (const n of notes) {
      const card = document.createElement('div');
      card.className = 'card';
      card.innerHTML = `${n.hasImage ? '<img loading="lazy" alt="">' : '<div class="noimg">no frame</div>'}
        <div class="b"><div class="t">${fmt(n.t)}</div>
        <div class="ti">${esc(n.ai?.title || n.text || '')}</div></div>`;
      const img = card.querySelector('img');
      if (img) thumb(img, n.id);
      card.onclick = () => open(n.deepLink);
      grid.appendChild(card);
    }
  }
}

function highlight(text, q) {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i === -1) return esc(text);
  return `${esc(text.slice(0, i))}<mark>${esc(text.slice(i, i + q.length))}</mark>${esc(text.slice(i + q.length))}`;
}

async function renderSearch(q) {
  const { results = [] } = await send('search', { q });
  $('meta').textContent = `${results.length} match${results.length === 1 ? '' : 'es'} for “${q}”`;
  if (!results.length) {
    out.innerHTML = `<div class="empty">Nothing matches “${esc(q)}”.</div>`;
    return;
  }
  out.innerHTML = '';
  for (const r of results) {
    const hit = document.createElement('div');
    hit.className = 'hit';
    hit.innerHTML = `${r.hasImage ? '<img loading="lazy" alt="">' : ''}
      <div><div class="src">${esc(r.videoTitle)} · ${fmt(r.t)}${r.course ? ` · ${esc(r.course)}` : ''}</div>
      ${r.title ? `<div><strong>${esc(r.title)}</strong></div>` : ''}
      <div class="ex">…${highlight(r.excerpt, q)}…</div></div>`;
    const img = hit.querySelector('img');
    if (img) thumb(img, r.id);
    hit.onclick = () => open(r.deepLink);
    out.appendChild(hit);
  }
}

let timer;
$('q').addEventListener('input', (e) => {
  const q = e.target.value.trim();
  clearTimeout(timer);
  timer = setTimeout(() => (q ? renderSearch(q) : renderLibrary()), 180);
});

renderLibrary();
