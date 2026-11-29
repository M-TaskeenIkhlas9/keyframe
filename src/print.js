const params = new URLSearchParams(location.search);
const videoId = params.get('v');
const out = document.getElementById('out');

const fmt = (t) => {
  const s = Math.floor(t), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};
const esc = (s) => String(s ?? '').replace(/[&<>"]/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const stamp = (n) => (n.wall
  ? new Date(n.wall).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  : fmt(n.t));

const r = await chrome.runtime.sendMessage({ type: 'print-data', videoId });
if (!r || r.error || !r.video) {
  out.textContent = 'Could not load these notes.';
} else {
  const { video, notes } = r;
  document.title = video.title || 'Keyframe notes';
  const parts = [
    `<h1>${esc(video.title)}</h1>`,
    video.course ? `<div class="sub">${esc(video.course)}</div>` : '',
    `<div class="meta">${notes.length} note${notes.length === 1 ? '' : 's'}${
      video.notebook ? ` · ${esc(video.notebook)}` : ''} · exported ${new Date().toLocaleDateString()}</div>`,
  ];
  for (const n of notes) {
    parts.push('<div class="note">');
    // A live-session stamp is not a link; there is nothing to seek back to.
    parts.push(`<div class="stamp">${n.wall ? esc(stamp(n))
      : `<a href="${esc(n.deepLink)}">${esc(stamp(n))}</a>`}</div>`);
    if (n.ai?.title) parts.push(`<h2>${esc(n.ai.title)}</h2>`);
    if (n.image) parts.push(`<img src="${n.image}" alt="">`);
    else if (n.tier === 'protected') parts.push('<div class="none">Frame not capturable — DRM-protected.</div>');
    if (n.ai?.points?.length) parts.push(`<ul>${n.ai.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>`);
    if (n.text) parts.push(`<blockquote>${esc(n.text)}</blockquote>`);
    parts.push('</div>');
  }
  out.innerHTML = parts.join('');
}

document.getElementById('print').addEventListener('click', () => window.print());
