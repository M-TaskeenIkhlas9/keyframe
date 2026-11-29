// Prompts and the shared caption contract live here so every provider
// produces byte-identical note structures. Swapping providers must not
// change what a note looks like.

export const CAPTION_SYSTEM = `You caption single frames from lecture and course videos for a student's notes.

Describe what is actually on the frame — the diagram, the slide, the code, the formula — and use the surrounding transcript only to explain it. Name the thing on screen specifically; never write filler like "the instructor explains a concept". If the frame shows code or an equation, transcribe the important part. If the frame is just a talking head with nothing informative on it, say so plainly in the title.`;

export const CHAT_SYSTEM =
  'You answer a student\'s questions about one specific video, using only the notes and transcript excerpts supplied. Cite the [m:ss] timestamp for anything you draw from them. If the answer is not in the material, say so plainly and do not invent it — guessing is worse than useless when the student is going to be examined on this.';

/** Compact the notes into context. Transcript is the most useful part and the
 *  most expensive, so it is included last and trimmed hardest. */
export function chatContext({ video, notes, budget = 6000 }) {
  const head = [`Video: ${video?.title || 'unknown'}`, video?.course ? `Course: ${video.course}` : null]
    .filter(Boolean)
    .join('\n');
  const lines = [];
  for (const n of notes) {
    const parts = [`[${fmtTime(n.t)}]`];
    if (n.ai?.title) parts.push(n.ai.title);
    if (n.ai?.points?.length) parts.push(n.ai.points.join('; '));
    if (n.text) parts.push(`student note: ${n.text}`);
    lines.push(parts.join(' — '));
  }
  let body = lines.join('\n');
  const room = budget - head.length - body.length;
  if (room > 500) {
    const seen = new Set();
    const scraps = [];
    for (const n of notes) {
      const t = (n.transcript || '').slice(0, 400);
      if (t && !seen.has(t)) {
        seen.add(t);
        scraps.push(`[${fmtTime(n.t)}] ${t}`);
      }
    }
    if (scraps.length) body += `\n\nTranscript excerpts:\n${scraps.join('\n').slice(0, room)}`;
  }
  return `${head}\n\nNotes:\n${body}`;
}

export const SUMMARY_SYSTEM =
  'You turn a student\'s timestamped lecture notes into a study document. Write markdown: a short overview, then the material organized by idea rather than by timestamp, keeping the [m:ss] markers inline so each claim stays traceable to the video. End with a "Gaps" section naming what the notes do not cover. Do not pad.';

/** JSON Schema for a caption — the one shape every provider must return. */
export const CAPTION_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'A specific title for this moment, at most 8 words.' },
    points: {
      type: 'array',
      items: { type: 'string' },
      description: '2-4 short bullets explaining what is on screen.',
    },
    terms: {
      type: 'array',
      items: { type: 'string' },
      description: 'Key technical terms visible or spoken, may be empty.',
    },
  },
  required: ['title', 'points', 'terms'],
  additionalProperties: false,
};

export const fmtTime = (t) => {
  const s = Math.floor(t);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

/** The user-turn text for a caption request. */
export function captionContext({ course, lecture, t, transcript }) {
  return [
    course ? `Course: ${course}` : null,
    lecture ? `Lecture: ${lecture}` : null,
    `Timestamp: ${fmtTime(t)}`,
    transcript
      // Trimmed: the nearest ~1200 characters carry the context; the rest is
      // token spend that buys very little caption quality.
      ? `\nTranscript around this moment:\n"""${String(transcript).slice(0, 1200)}"""`
      : '\n(No transcript available for this video.)',
    '\nCaption this moment for my notes.',
  ]
    .filter(Boolean)
    .join('\n');
}

/** Flatten stored notes into the text the summarizer reads. */
export function notesToText(notes) {
  return notes
    .map((n) => {
      const parts = [`[${fmtTime(n.t)}]`];
      if (n.ai?.title) parts.push(n.ai.title);
      if (n.ai?.points?.length) parts.push(n.ai.points.map((p) => `  - ${p}`).join('\n'));
      if (n.text) parts.push(`  My note: ${n.text}`);
      return parts.join('\n');
    })
    .join('\n\n');
}

/** Providers hand back raw text; normalise to the caption contract. */
export function coerceCaption(value) {
  let v = value;
  if (typeof v === 'string') {
    const fenced = v.match(/```(?:json)?\s*([\s\S]*?)```/);
    try {
      v = JSON.parse(fenced ? fenced[1] : v);
    } catch {
      return { title: v.split('\n')[0].slice(0, 80), points: [], terms: [] };
    }
  }
  if (!v || typeof v !== 'object') throw new Error('PARSE_FAILED');
  return {
    title: String(v.title || '').trim(),
    points: Array.isArray(v.points) ? v.points.map(String) : [],
    terms: Array.isArray(v.terms) ? v.terms.map(String) : [],
  };
}
