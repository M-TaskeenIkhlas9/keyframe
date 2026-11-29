import { MSG } from '../lib/messages.js';

export const TIER = {
  CANVAS: 'canvas',           // direct frame read — full source resolution
  TAB: 'tab',                 // composited viewport, cropped to the player
  PROTECTED: 'protected',     // DRM; no image obtainable by legitimate means
  UNAVAILABLE: 'unavailable', // transient: no decoded frame, or off screen
};

const MIME = 'image/webp';
const QUALITY = 0.85;

/**
 * Measure a source on a 32x18 downscale.
 *
 * A FRESH canvas every call is not wasteful, it is required: drawing a
 * cross-origin video taints the canvas permanently. A shared analyzer would be
 * poisoned by the first tainted frame and would then report every later
 * source — including a perfectly readable tab screenshot — as unreadable,
 * which silently turns ordinary cross-origin players into "DRM-protected".
 */
function analyze(source) {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 18;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  try {
    ctx.drawImage(source, 0, 0, 32, 18);
  } catch {
    return { ok: false, reason: 'undrawable' };
  }
  let data;
  try {
    data = ctx.getImageData(0, 0, 32, 18).data;
  } catch {
    // SecurityError: the source is cross-origin without CORS. Not blank —
    // just unreadable by this path.
    return { ok: false, reason: 'tainted' };
  }
  let sum = 0;
  let sumSq = 0;
  const n = 32 * 18;
  for (let i = 0; i < n; i++) {
    const l = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
    sum += l;
    sumSq += l * l;
  }
  const mean = sum / n;
  return { ok: true, variance: sumSq / n - mean * mean };
}

/**
 * A DRM-blocked frame comes back as flat black. Real video frames essentially
 * never have near-zero luma variance, so variance is a more reliable
 * protected-content signal than feature-detecting `video.mediaKeys`, which is
 * set on plenty of streams that still draw fine.
 */
function isBlank(source) {
  const a = analyze(source);
  return a.ok ? a.variance < 8 : true;
}

/** True only when the pixels were readable AND flat — the DRM signature. */
function isReadableAndBlank(source) {
  const a = analyze(source);
  return a.ok && a.variance < 8;
}

/**
 * A 64-bit difference hash of the current frame plus an edge-energy score.
 *
 * The hash detects that the picture changed; the edge score says whether the
 * new picture carries any information. Measured across real lecture footage,
 * edge energy runs about 2.5 (a near-black fade) to 24 (a dense diagram), with
 * a median near 10 — so a low floor rejects blank and transition frames without
 * touching genuine content.
 */
export function frameStats(video) {
  const W = 32;
  const H = 18;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  let data;
  try {
    ctx.drawImage(video, 0, 0, W, H);
    ({ data } = ctx.getImageData(0, 0, W, H));
  } catch {
    return null; // tainted or undrawable: slide detection is simply unavailable
  }

  const lum = (i) => data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;

  let edge = 0;
  let n = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W - 1; x++, n++) {
      const i = y * W + x;
      edge += Math.abs(lum(i) - lum(i + 1));
    }
  }

  // dHash on a 9x8 grid resampled out of the same buffer.
  const at = (x, y) => {
    const sx = Math.min(W - 1, Math.round((x / 8) * (W - 1)));
    const sy = Math.min(H - 1, Math.round((y / 7) * (H - 1)));
    return lum(sy * W + sx);
  };
  let bits = 0n;
  let bit = 0;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++, bit++) {
      if (at(x, y) > at(x + 1, y)) bits |= 1n << BigInt(bit);
    }
  }
  return { hash: bits, edge: edge / n };
}

export function hamming(a, b) {
  if (a === null || b === null) return 64;
  let x = a ^ b;
  let n = 0;
  while (x) {
    x &= x - 1n;
    n++;
  }
  return n;
}

function analyzeDataUrl(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(analyze(img));
    img.onerror = () => resolve({ ok: false, reason: 'undecodable' });
    img.src = dataUrl;
  });
}

function cropDataUrl(dataUrl, rect, dpr) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = Math.round(rect.width * dpr);
      c.height = Math.round(rect.height * dpr);
      c.getContext('2d').drawImage(
        img,
        Math.round(rect.left * dpr), Math.round(rect.top * dpr),
        c.width, c.height,
        0, 0, c.width, c.height
      );
      resolve(c.toDataURL(MIME, QUALITY));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/** A frame can only be read once one has actually been decoded. Mid-seek the
 *  element still reports its dimensions but paints nothing. */
function waitForDecodedFrame(video, timeoutMs = 1500) {
  if (video.readyState >= 2) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v) => {
      if (settled) return;
      settled = true;
      resolve(v);
    };
    const timer = setTimeout(() => finish(video.readyState >= 2), timeoutMs);
    if (typeof video.requestVideoFrameCallback === 'function') {
      video.requestVideoFrameCallback(() => {
        clearTimeout(timer);
        finish(true);
      });
    } else {
      video.addEventListener('loadeddata', () => {
        clearTimeout(timer);
        finish(true);
      }, { once: true });
    }
  });
}

function onScreen(video) {
  const r = video.getBoundingClientRect();
  return r.width > 0 && r.height > 0 &&
    r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
}

/**
 * The capture ladder. Try the cheapest, highest-fidelity path first and fall
 * back; never return a black rectangle and call it a screenshot.
 *
 * Crucially, a blank frame is NOT by itself evidence of DRM. A video that is
 * mid-seek or scrolled out of the viewport also reads back blank, and calling
 * either of those "DRM-protected" is a lie the user cannot act on. Only a
 * frame that is decoded AND on screen AND still blank has actually been
 * refused by the media pipeline.
 */
/**
 * A copy scaled down for the model. A 1280x720 frame costs thousands of vision
 * tokens and buys nothing — slides and code stay perfectly legible at 640px
 * wide, and the full-resolution frame is still what gets stored and exported.
 */
export function downscaleForAI(dataUrl, maxW = 640) {
  if (!dataUrl) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxW / (img.naturalWidth || maxW));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round((img.naturalWidth || maxW) * scale));
      c.height = Math.max(1, Math.round((img.naturalHeight || maxW) * scale));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/webp', 0.7));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export async function captureFrame(video) {
  const decoded = await waitForDecodedFrame(video);
  if (!decoded) {
    return { dataUrl: null, tier: TIER.UNAVAILABLE, reason: 'no-frame', w: 0, h: 0 };
  }

  // ---- Tier A: read the frame straight out of the media element. ----------
  // This is NOT an OS screenshot, so the compositor/HDCP black-frame problem
  // that breaks PrtSc on course sites does not apply here.
  if (video.videoWidth && video.videoHeight) {
    try {
      const c = document.createElement('canvas');
      c.width = video.videoWidth;
      c.height = video.videoHeight;
      c.getContext('2d').drawImage(video, 0, 0);
      if (!isBlank(c)) {
        return { dataUrl: c.toDataURL(MIME, QUALITY), tier: TIER.CANVAS, w: c.width, h: c.height };
      }
    } catch {
      // SecurityError => cross-origin taint. Fall through to the tab capture.
    }
  }

  // Tier B composites the viewport, so an off-screen player cannot be in it.
  // Report that honestly instead of letting it fall through to a DRM verdict.
  if (!onScreen(video)) {
    return { dataUrl: null, tier: TIER.UNAVAILABLE, reason: 'offscreen', w: 0, h: 0 };
  }

  // ---- Tier B: composited viewport, cropped to the player. ----------------
  // Catches cross-origin iframe players that Tier A cannot reach into.
  const rect = video.getBoundingClientRect();
  const shot = await chrome.runtime.sendMessage({ type: MSG.CAPTURE_TAB });

  if (shot?.error === 'NO_PERMISSION') {
    return { dataUrl: null, tier: TIER.UNAVAILABLE, reason: 'no-screenshot-permission', w: 0, h: 0 };
  }
  if (!shot?.dataUrl) {
    return { dataUrl: null, tier: TIER.UNAVAILABLE, reason: 'screenshot-failed', w: 0, h: 0 };
  }

  const cropped = await cropDataUrl(shot.dataUrl, rect, window.devicePixelRatio || 1);
  const a = await analyzeDataUrl(cropped);

  if (a.ok && a.variance >= 8) {
    return { dataUrl: cropped, tier: TIER.TAB, w: Math.round(rect.width), h: Math.round(rect.height) };
  }

  // ---- Tier C: genuinely protected. --------------------------------------
  // Only claim DRM when we actually READ the screenshot's pixels and they were
  // flat. If the screenshot itself was unreadable we know nothing about the
  // video's protection, and saying "DRM" would be a guess dressed as a fact.
  if (a.ok) {
    // Decoded frame + on screen + a readable screenshot that is still blank
    // means hardware-secure decode. We do not attempt to work around EME —
    // that is circumvention, and it would get the extension pulled.
    return { dataUrl: null, tier: TIER.PROTECTED, reason: 'drm', w: 0, h: 0 };
  }
  return { dataUrl: null, tier: TIER.UNAVAILABLE, reason: 'screenshot-unreadable', w: 0, h: 0 };
}
