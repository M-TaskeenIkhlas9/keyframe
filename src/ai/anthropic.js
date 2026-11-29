import Anthropic from '@anthropic-ai/sdk';
import { CAPTION_SYSTEM, SUMMARY_SYSTEM, CHAT_SYSTEM, CAPTION_SCHEMA, captionContext, chatContext, notesToText, coerceCaption } from './prompts.js';

export const DEFAULT_MODEL = 'claude-opus-5';

/** Captions are short and high-volume, so they run at low effort. The
 *  end-of-lecture synthesis runs at high effort — effort is the cost lever to
 *  reach for before downgrading the model. */
const CAPTION_EFFORT = 'low';
const SUMMARY_EFFORT = 'high';

const client = (apiKey) =>
  // The SDK refuses to run in a browser-like context without this. A service
  // worker is the right place for it: the key never reaches the page.
  new Anthropic({ apiKey, dangerouslyAllowBrowser: true });

function imageBlock(dataUrl) {
  const [meta, b64] = dataUrl.split(',');
  const media_type = meta.match(/data:([^;]+)/)?.[1] || 'image/webp';
  return { type: 'image', source: { type: 'base64', media_type, data: b64 } };
}

export async function describeFrame({ apiKey, model, dataUrl, transcript, course, lecture, t }) {
  const content = [];
  if (dataUrl) content.push(imageBlock(dataUrl));
  content.push({ type: 'text', text: captionContext({ course, lecture, t, transcript }) });

  const res = await client(apiKey).messages.create({
    model,
    max_tokens: 2000,
    system: CAPTION_SYSTEM,
    output_config: {
      effort: CAPTION_EFFORT,
      format: { type: 'json_schema', schema: CAPTION_SCHEMA },
    },
    messages: [{ role: 'user', content }],
  });

  if (res.stop_reason === 'refusal') throw new Error('REFUSED');
  const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  return coerceCaption(text);
}

export async function summarizeLecture({ apiKey, model, course, lecture, notes }) {
  const stream = client(apiKey).beta.messages.stream({
    model,
    max_tokens: 64000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: SUMMARY_EFFORT },
    system: SUMMARY_SYSTEM,
    messages: [
      {
        role: 'user',
        content: `Course: ${course || 'unknown'}\nLecture: ${lecture || 'unknown'}\n\nNotes:\n\n${notesToText(notes)}`,
      },
    ],
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === 'refusal') throw new Error('REFUSED');
  return msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
}

export async function listModels(apiKey) {
  const res = await client(apiKey).models.list({ limit: 50 });
  return res.data.map((m) => ({ id: m.id, label: m.display_name || m.id }));
}

export async function answerQuestion({ apiKey, model, video, notes, question, history }) {
  const res = await client(apiKey).messages.create({
    model,
    max_tokens: 4000,
    system: CHAT_SYSTEM,
    output_config: { effort: 'medium' },
    messages: [
      { role: 'user', content: chatContext({ video, notes }) },
      ...history.slice(-6).map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: question },
    ],
  });
  if (res.stop_reason === 'refusal') throw new Error('REFUSED');
  return res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
}
