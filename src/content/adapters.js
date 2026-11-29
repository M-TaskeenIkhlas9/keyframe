// Per-site adapters. Everything site-specific lives here; the rest of the
// extension only talks to this interface. A missing adapter is not a failure —
// `generic` handles any plain HTML5 player.

const text = (sel) => document.querySelector(sel)?.textContent?.trim() || '';

/** Pick the video most likely to be the one being watched: biggest on screen. */
export function largestVideo(root = document) {
  const vids = [...root.querySelectorAll('video')].filter((v) => {
    const r = v.getBoundingClientRect();
    return r.width > 160 && r.height > 90;
  });
  if (!vids.length) return null;
  return vids.reduce((best, v) => {
    const a = v.getBoundingClientRect();
    const b = best.getBoundingClientRect();
    return a.width * a.height > b.width * b.height ? v : best;
  });
}

const youtube = {
  name: 'youtube',
  test: () => /(^|\.)youtube\.com$/.test(location.hostname),
  findVideo: () => document.querySelector('#movie_player video, video.html5-main-video') || largestVideo(),
  videoId: () => new URL(location.href).searchParams.get('v'),
  title: () => text('h1.ytd-watch-metadata') || document.title.replace(/ - YouTube$/, ''),
  course: () => text('#owner #channel-name a') || null,
  deepLink: (t) => {
    const id = new URL(location.href).searchParams.get('v');
    return id ? `https://www.youtube.com/watch?v=${id}&t=${Math.floor(t)}s` : location.href;
  },
  // During an ad break the same <video> element plays the ad, so capturing
  // blindly saves a screenshot of a commercial into the student's notes.
  isAd: () => !!document.querySelector('#movie_player.ad-showing, #movie_player.ad-interrupting'),
  // YouTube is an SPA: the document never reloads between videos.
  navEvents: ['yt-navigate-finish', 'yt-page-data-updated'],
};

const udemy = {
  name: 'udemy',
  isAd: () => false,
  test: () => /udemy\.com$/.test(location.hostname),
  findVideo: () => document.querySelector('[data-purpose="video-player"] video') || largestVideo(),
  videoId: () => location.pathname.match(/\/lecture\/(\d+)/)?.[1] || location.pathname,
  title: () =>
    text('[data-purpose="curriculum-item-title"]') ||
    text('section[aria-label] h1') ||
    document.title.replace(/ \| Udemy$/, ''),
  course: () => location.pathname.match(/\/course\/([^/]+)/)?.[1]?.replace(/-/g, ' ') || null,
  // Udemy has no time fragment; we store the seconds and seek in-page instead.
  deepLink: () => location.href.split('#')[0],
  navEvents: [],
};

const coursera = {
  name: 'coursera',
  isAd: () => false,
  test: () => /coursera\.org$/.test(location.hostname),
  findVideo: () => largestVideo(),
  videoId: () => location.pathname.match(/\/lecture\/([^/?#]+)/)?.[1] || location.pathname,
  title: () => text('h1') || document.title,
  course: () => location.pathname.match(/\/learn\/([^/]+)/)?.[1]?.replace(/-/g, ' ') || null,
  deepLink: (t) => `${location.href.split('#')[0]}#t=${Math.floor(t)}`,
  navEvents: [],
};

const vimeo = {
  name: 'vimeo',
  isAd: () => false,
  test: () => /vimeo\.com$/.test(location.hostname),
  findVideo: () => largestVideo(),
  videoId: () => location.pathname.match(/\/(\d+)/)?.[1] || location.pathname,
  title: () => document.title.replace(/ on Vimeo$/, ''),
  course: () => null,
  deepLink: (t) => `${location.href.split('#')[0]}#t=${Math.floor(t)}s`,
  navEvents: [],
};

// Playbook (playbook.com) — a visual asset library people keep course videos in.
// Assets live at /s/<workspace>/<board>/<assetId>?assetToken=…
const playbook = {
  name: 'playbook',
  isAd: () => false,
  isLive: false,
  test: () => /(^|\.)playbook\.com$/.test(location.hostname),
  findVideo: () => largestVideo(),
  // The final path segment identifies the asset; the token is per-session and
  // must not become part of the note's identity.
  videoId: () => location.pathname.split('/').filter(Boolean).pop() || location.pathname,
  title: () =>
    text('h1') ||
    document.title.replace(/\s*[|·-]\s*Playbook.*$/i, '') ||
    'Playbook video',
  // The breadcrumb above the title is the board the asset sits in.
  course: () =>
    text('a[href*="/b/"]') ||
    text('[class*="breadcrumb"] a') ||
    'Playbook',
  deepLink: (t) => `${location.href.split('#')[0]}#t=${Math.floor(t)}`,
  navEvents: [],
};

// --- Live calls -----------------------------------------------------------
// A call is not a recording: `duration` is Infinity and there is no seekable
// timeline, so notes are stamped with wall-clock time and cannot jump back.
// Frames still read out of the <video> normally — a WebRTC MediaStream does
// not taint a canvas.
const meet = {
  name: 'meet',
  isAd: () => false,
  isLive: true,
  test: () => location.hostname === 'meet.google.com',
  // Meet renders every participant into its own <video>; the largest one is
  // the main stage, which is the screen share whenever somebody is presenting.
  findVideo: () => largestVideo(),
  videoId: () => location.pathname.replace(/^\//, '').split('?')[0] || 'call',
  title: () =>
    text('[data-meeting-title]') ||
    document.querySelector('[data-meeting-title]')?.getAttribute('data-meeting-title') ||
    text('div[jsname] > div[role="heading"]') ||
    document.title.replace(/^Meet\s*[–-]\s*/, ''),
  course: () => 'Google Meet',
  deepLink: () => location.href.split('?')[0],
  navEvents: [],
};

const zoomWeb = {
  name: 'zoom',
  isAd: () => false,
  isLive: true,
  // Only the browser client. The desktop app is a native process and no
  // extension can reach inside it.
  test: () => /(^|\.)zoom\.us$/.test(location.hostname),
  findVideo: () => largestVideo(),
  videoId: () => location.pathname.match(/\/(?:wc|j)\/(\d+)/)?.[1] || location.pathname,
  title: () => text('[class*="meeting-title"]') || document.title,
  course: () => 'Zoom',
  deepLink: () => location.href.split('?')[0],
  navEvents: [],
};

const generic = {
  name: 'generic',
  isAd: () => false,
  isLive: false,
  test: () => true,
  findVideo: () => largestVideo(),
  videoId: () => location.pathname,
  title: () => document.title,
  course: () => location.hostname,
  deepLink: (t) => `${location.href.split('#')[0]}#t=${Math.floor(t)}`,
  navEvents: [],
};

const ADAPTERS = [youtube, udemy, coursera, vimeo, playbook, meet, zoomWeb, generic];

export function pickAdapter() {
  return ADAPTERS.find((a) => a.test());
}

/** Stable key for grouping notes: site + the adapter's own id. */
export function videoKey(adapter) {
  return `${adapter.name}:${adapter.videoId()}`;
}
