// Groq — fast inference for open models. NOT xAI's Grok; different company,
// different API. Keys are prefixed `gsk_`. The API is OpenAI-compatible, so
// this is plain fetch: Groq publishes no JS SDK, and pulling in the OpenAI SDK
// only to change a base URL is not worth the bundle weight.
import { CAPTION_SYSTEM, SUMMARY_SYSTEM, CHAT_SYSTEM, CAPTION_SCHEMA, captionContext, chatContext, notesToText, coerceCaption } from './prompts.js';

const BASE = 'https://api.groq.com/openai/v1';

// Only a subset of Groq's catalogue accepts images, so the default is the
// vision-capable one — a text-only default would break captions silently.
export const DEFAULT_MODEL = 'qwen/qwen3.6-27b';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Free-tier capacity errors are common and transient; back off rather than
 *  surfacing "over capacity" to a student mid-lecture. */
async function call(apiKey, body, { retries = 5 } = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${BASE}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
    });

    if (res.ok) {
      const json = await res.json();
      const choice = json.choices?.[0];
      if (choice?.finish_reason === 'content_filter') throw new Error('REFUSED');
      // Some Groq models (gpt-oss) put the answer in `reasoning` and leave
      // `content` empty when they think first.
      return choice?.message?.content || choice?.message?.reasoning || '';
    }

    const detail = await res.text().catch(() => '');
    if (res.status === 401 || res.status === 403) throw new Error('BAD_API_KEY');

    const transient = res.status === 429 || res.status >= 500 || /over capacity/i.test(detail);
    if (transient && attempt < retries) {
      // Honour the server's own backoff when it gives one.
      const retryAfter = Number(res.headers.get('retry-after'));
      await sleep(Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(retryAfter * 1000, 20000)
        : Math.min(800 * 2 ** attempt, 15000));
      continue;
    }
    if (res.status === 429) throw new Error('RATE_LIMITED');
    throw new Error(`Groq ${res.status}: ${detail.slice(0, 200)}`);
  }
}

/** Reasoning models can wrap their answer in <think>…</think>. Structured
 *  output usually suppresses it, but strip it defensively. */
const stripThinking = (s) => String(s).replace(/<think>[\s\S]*?<\/think>/g, '').trim();

const TEXT_ONLY = /content must be a string|does not support image|image_url/i;
const NO_REASONING_PARAM = /reasoning_effort/i;

// The free tier caps OUTPUT tokens per minute at 1000, and Qwen is a reasoning
// model that spends most of a small budget thinking before it writes anything —
// which truncates the JSON and gets it rejected as invalid. Turning reasoning
// off brings a caption in at ~180 completion tokens.
const BUDGET = { max_tokens: 900, reasoning_effort: 'none' };

/** Not every model accepts `reasoning_effort`; drop it if the server objects. */
async function callTolerant(apiKey, body) {
  try {
    return await call(apiKey, body);
  } catch (e) {
    if (!NO_REASONING_PARAM.test(String(e.message))) throw e;
    const { reasoning_effort, ...rest } = body;
    return call(apiKey, rest);
  }
}

export async function describeFrame({ apiKey, model, dataUrl, transcript, course, lecture, t }) {
  const text = captionContext({ course, lecture, t, transcript });
  const response_format = {
    type: 'json_schema',
    json_schema: { name: 'caption', strict: true, schema: CAPTION_SCHEMA },
  };
  const system = { role: 'system', content: CAPTION_SYSTEM };

  const withImage = {
    model,
    ...BUDGET,
    messages: [
      system,
      {
        role: 'user',
        content: [
          { type: 'image_url', image_url: { url: dataUrl } },
          { type: 'text', text },
        ],
      },
    ],
    response_format,
  };

  if (dataUrl) {
    try {
      return coerceCaption(stripThinking(await callTolerant(apiKey, withImage)));
    } catch (e) {
      // The user may have selected a text-only model. Rather than failing, fall
      // back to captioning from the transcript alone and say nothing about the
      // frame we could not look at.
      if (!TEXT_ONLY.test(String(e.message))) throw e;
    }
  }

  const textOnly = {
    model,
    ...BUDGET,
    messages: [
      system,
      {
        role: 'user',
        content: `${text}\n\n(No image is available to this model — caption from the transcript alone, and do not describe the picture.)`,
      },
    ],
    response_format,
  };
  return coerceCaption(stripThinking(await callTolerant(apiKey, textOnly)));
}

export async function summarizeLecture({ apiKey, model, course, lecture, notes }) {
  const out = await callTolerant(apiKey, {
    model,
    // Same output-per-minute ceiling applies; a tighter summary is better than
    // a rejected one. Paid Groq tiers raise this considerably.
    max_tokens: 1000,
    reasoning_effort: 'none',
    messages: [
      { role: 'system', content: SUMMARY_SYSTEM },
      {
        role: 'user',
        content: `Course: ${course || 'unknown'}\nLecture: ${lecture || 'unknown'}\n\nNotes:\n\n${notesToText(notes)}`,
      },
    ],
  });
  return stripThinking(out);
}

export async function listModels(apiKey) {
  const res = await fetch(`${BASE}/models`, { headers: { Authorization: `Bearer ${apiKey}` } });
  if (!res.ok) throw new Error(res.status === 401 ? 'BAD_API_KEY' : `Groq ${res.status}`);
  const json = await res.json();
  return (json.data || [])
    .map((m) => m.id)
    .filter((id) => !/whisper|guard|orpheus/.test(id)) // not chat models
    .sort()
    .map((id) => ({ id, label: id === DEFAULT_MODEL ? `${id} (vision)` : id }));
}

export async function answerQuestion({ apiKey, model, video, notes, question, history }) {
  const out = await callTolerant(apiKey, {
    model,
    max_tokens: 1000,
    reasoning_effort: 'none',
    messages: [
      { role: 'system', content: CHAT_SYSTEM },
      { role: 'user', content: chatContext({ video, notes }) },
      ...history.slice(-6).map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: question },
    ],
  });
  return stripThinking(out);
}
