// Transcript extraction, as an ordered chain of strategies.
//
// This is the highest-leverage input to the AI layer: a frame plus the ~90s of
// narration around it produces far better captions than the frame alone, at a
// fraction of the cost of sending more images.
//
// Every platform hides its captions somewhere different, and YouTube actively
// fights extraction, so no single method works everywhere. Each strategy is
// tried in cost order and any of them may legitimately return null.

const WINDOW = 45; // seconds either side
const cache = new Map(); // videoKey -> [{start, text}]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const clean = (s) => String(s).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

const hmsToSeconds = (ts) => {
  const p = ts.trim().replace(',', '.').split(':').map(Number);
  if (p.some(Number.isNaN)) return NaN;
  return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p.length === 2 ? p[0] * 60 + p[1] : NaN;
};

/** Minimal WebVTT / SRT cue parser — enough for caption files, not a full impl. */
function parseVTT(text) {
  const cues = [];
  for (const block of text.split(/\r?\n\r?\n/)) {
    const line = block.split(/\r?\n/).find((l) => l.includes('-->'));
    if (!line) continue;
    const [rawStart] = line.split('-->');
    const start = hmsToSeconds(rawStart);
    if (!Number.isFinite(start)) continue;
    const body = block
      .split(/\r?\n/)
      .filter((l) => !l.includes('-->') && !/^\d+$/.test(l.trim()) && !/^WEBVTT/i.test(l))
      .join(' ');
    const t = clean(body);
    if (t) cues.push({ start, text: t });
  }
  return cues;
}

const pickTrack = (tracks) =>
  tracks.find((x) => x.mode === 'showing' && x.cues?.length) ||
  tracks.find((x) => /^en/i.test(x.language || '') && (x.kind === 'captions' || x.kind === 'subtitles')) ||
  tracks.find((x) => x.kind === 'captions' || x.kind === 'subtitles') ||
  null;

// --- Strategy 1: native TextTrack cues --------------------------------------
// Works wherever captions are real TextTracks (Udemy, Coursera, Vimeo).
async function fromTextTracks(video) {
  const track = pickTrack([...(video.textTracks || [])]);
  if (!track) return null;
  // Cues only populate once the track is active. 'hidden' loads them without
  // drawing subtitles over the video — and they arrive ASYNCHRONOUSLY, so
  // checking immediately (as this used to) almost always found nothing.
  if (track.mode === 'disabled') track.mode = 'hidden';
  for (let i = 0; i < 20 && !track.cues?.length; i++) await sleep(150);
  if (!track.cues?.length) return null;
  return [...track.cues]
    .map((c) => ({ start: c.startTime, text: clean(c.text) }))
    .filter((c) => c.text);
}

// --- Strategy 2: fetch the <track> file directly ----------------------------
// Same-origin on the course platforms, and gives the whole transcript at once
// rather than whatever the player has buffered.
async function fromTrackElements(video) {
  const els = [...video.querySelectorAll('track')].filter((e) => e.src);
  if (!els.length) return null;
  const el = els.find((e) => /^en/i.test(e.srclang || '')) || els[0];
  try {
    const text = await fetch(el.src, { credentials: 'include' }).then((r) => (r.ok ? r.text() : ''));
    const cues = parseVTT(text);
    return cues.length ? cues : null;
  } catch {
    return null;
  }
}

// --- Strategy 3: YouTube's transcript panel ---------------------------------
// /api/timedtext now answers 200 with an empty body unless the request carries
// a proof-of-origin token minted by the player (YouTube's PoToken rollout), and
// the InnerTube get_transcript endpoint rejects a page-scraped continuation
// with "Precondition check failed". The rendered panel is what is left.
function readSegments() {
  return [...document.querySelectorAll('ytd-transcript-segment-renderer')]
    .map((s) => ({
      start: hmsToSeconds(s.querySelector('.segment-timestamp')?.textContent || ''),
      text: clean(s.querySelector('.segment-text')?.textContent || ''),
    }))
    .filter((c) => Number.isFinite(c.start) && c.text);
}

function findTranscriptButton() {
  const inDescription = document.querySelector(
    'ytd-video-description-transcript-section-renderer button'
  );
  if (inDescription) return inDescription;
  return [...document.querySelectorAll('button, tp-yt-paper-button')].find((b) => {
    const label = `${b.getAttribute('aria-label') || ''} ${b.textContent || ''}`;
    return /transcript|transcripción|transcription/i.test(label) && !/close|cerrar|fermer/i.test(label);
  });
}

/** The button sits inside the description block; while that is collapsed the
 *  button exists but is inert, so clicking it does nothing at all. */
async function expandDescription() {
  if (document.querySelector('#description-inline-expander[is-expanded]')) return false;
  const more =
    document.querySelector('#description-inline-expander #expand') ||
    document.querySelector('tp-yt-paper-button#expand') ||
    document.querySelector('#description #expand');
  if (!more) return false;
  more.click();
  for (let i = 0; i < 12; i++) {
    await sleep(200);
    if (document.querySelector('#description-inline-expander[is-expanded]')) return true;
  }
  return false;
}

async function fromYouTubePanel() {
  let segments = readSegments();
  if (segments.length) return segments;

  const weExpanded = await expandDescription();
  const btn = findTranscriptButton();
  let weOpened = false;
  if (btn) {
    btn.click();
    weOpened = true;
    for (let i = 0; i < 40 && !segments.length; i++) {
      await sleep(250);
      segments = readSegments();
    }
  }

  // Always put the page back as we found it, including on the failure path —
  // YouTube sometimes opens the panel and never populates it, and leaving a
  // stray panel open on the user's screen would be our bug, not theirs.
  if (weOpened) {
    document
      .querySelector('ytd-engagement-panel-section-list-renderer[target-id*="transcript"] #visibility-button button')
      ?.click();
  }
  if (weExpanded) document.querySelector('#description-inline-expander #collapse')?.click();

  return segments.length ? segments : null;
}

// --- Strategy 4: Udemy's caption API ----------------------------------------
// Udemy serves captions as VTT through its own API. Same-origin and already
// authorised by the user's session, so no scraping of the player internals.
async function fromUdemyApi() {
  const lectureId = location.pathname.match(/\/lecture\/(\d+)/)?.[1];
  const courseId =
    document.querySelector('[data-clp-course-id]')?.getAttribute('data-clp-course-id') ||
    document.body.innerHTML.match(/"courseId"\s*:\s*"?(\d{4,})"?/)?.[1];
  if (!lectureId || !courseId) return null;
  try {
    const url =
      `${location.origin}/api-2.0/users/me/subscribed-courses/${courseId}/lectures/${lectureId}/` +
      `?fields[lecture]=asset&fields[asset]=captions&fields[caption]=url,locale_id`;
    const json = await fetch(url, { credentials: 'include' }).then((r) => (r.ok ? r.json() : null));
    const captions = json?.asset?.captions || [];
    if (!captions.length) return null;
    const cap = captions.find((c) => /^en/i.test(c.locale_id || '')) || captions[0];
    if (!cap?.url) return null;
    const cues = parseVTT(await fetch(cap.url, { credentials: 'include' }).then((r) => r.text()));
    return cues.length ? cues : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------

async function loadCues(video, adapter, key) {
  if (cache.has(key)) return cache.get(key);

  const strategies = [
    () => fromTextTracks(video),
    () => fromTrackElements(video),
    adapter.name === 'udemy' ? fromUdemyApi : null,
    adapter.name === 'youtube' ? fromYouTubePanel : null,
  ].filter(Boolean);

  for (const run of strategies) {
    let cues = null;
    try {
      cues = await run();
    } catch {
      cues = null; // a broken strategy must never break the chain
    }
    if (cues?.length) {
      cache.set(key, cues);
      return cues;
    }
  }
  return null; // genuinely unavailable — the note simply carries no transcript
}

const slice = (cues, t) => {
  const out = cues.filter((c) => c.start >= t - WINDOW && c.start <= t + WINDOW).map((c) => c.text);
  return out.length ? out.join(' ') : null;
};

/** Slice an already-cached transcript without touching the page. Used to
 *  backfill notes captured before the captions were reachable. */
export function cachedTranscriptAt(adapter, t) {
  const cues = cache.get(`${adapter.name}:${adapter.videoId()}`);
  return cues ? slice(cues, t) : null;
}

export async function transcriptAround(video, t, adapter) {
  const key = `${adapter.name}:${adapter.videoId()}`;
  const cues = await loadCues(video, adapter, key);
  return cues ? slice(cues, t) : null;
}
