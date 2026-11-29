// xAI (Grok). The API is OpenAI-compatible, so this is plain fetch rather
// than an SDK — xAI publishes no official JS client, and pulling in the
// OpenAI SDK just to change a base URL is not worth the bundle weight.
import { CAPTION_SYSTEM, SUMMARY_SYSTEM, CHAT_SYSTEM, CAPTION_SCHEMA, captionContext, chatContext, notesToText, coerceCaption } from './prompts.js';

const BASE = 'https://api.x.ai/v1';
export const DEFAULT_MODEL = 'grok-4';

async function call(apiKey, body) {
  const res = await fetch(`${BASE}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    if (res.status === 401 || res.status === 403) throw new Error('BAD_API_KEY');
    if (res.status === 429) throw new Error('RATE_LIMITED');
    // A wrong model id is the most common 404/400 here, and the raw message
    // names it — surface that rather than a generic failure.
    throw new Error(`xAI ${res.status}: ${detail.slice(0, 300)}`);
  }
  const json = await res.json();
  const choice = json.choices?.[0];
  if (choice?.finish_reason === 'content_filter') throw new Error('REFUSED');
  return choice?.message?.content ?? '';
}

export async function describeFrame({ apiKey, model, dataUrl, transcript, course, lecture, t }) {
  const content = [];
  if (dataUrl) {
    // OpenAI-compatible vision input: a data URL is accepted inline.
    content.push({ type: 'image_url', image_url: { url: dataUrl, detail: 'high' } });
  }
  content.push({ type: 'text', text: captionContext({ course, lecture, t, transcript }) });

  const text = await call(apiKey, {
    model,
    messages: [
      { role: 'system', content: CAPTION_SYSTEM },
      { role: 'user', content },
    ],
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'caption', strict: true, schema: CAPTION_SCHEMA },
    },
  });
  return coerceCaption(text);
}

export async function summarizeLecture({ apiKey, model, course, lecture, notes }) {
  return call(apiKey, {
    model,
    messages: [
      { role: 'system', content: SUMMARY_SYSTEM },
      {
        role: 'user',
        content: `Course: ${course || 'unknown'}\nLecture: ${lecture || 'unknown'}\n\nNotes:\n\n${notesToText(notes)}`,
      },
    ],
  });
}

export async function listModels(apiKey) {
  const res = await fetch(`${BASE}/models`, { headers: { Authorization: `Bearer ${apiKey}` } });
  if (!res.ok) throw new Error(res.status === 401 ? 'BAD_API_KEY' : `xAI ${res.status}`);
  const json = await res.json();
  return (json.data || []).map((m) => ({ id: m.id, label: m.id }));
}

export async function answerQuestion({ apiKey, model, video, notes, question, history }) {
  return call(apiKey, {
    model,
    messages: [
      { role: 'system', content: CHAT_SYSTEM },
      { role: 'user', content: chatContext({ video, notes }) },
      ...history.slice(-6).map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: question },
    ],
  });
}
