import * as anthropic from './anthropic.js';
import * as xai from './xai.js';
import * as groq from './groq.js';

export const PROVIDERS = {
  anthropic: { label: 'Claude (Anthropic)', mod: anthropic, keyHint: 'sk-ant-…',
               console: 'https://console.anthropic.com/settings/keys' },
  groq:      { label: 'Groq (Llama, Qwen, GPT-OSS)', mod: groq, keyHint: 'gsk_…',
               console: 'https://console.groq.com/keys' },
  xai:       { label: 'Grok (xAI)',         mod: xai,       keyHint: 'xai-…',
               console: 'https://console.x.ai' },
};

export const DEFAULT_PROVIDER = 'anthropic';

async function config() {
  const s = await chrome.storage.local.get(['provider', 'apiKey', 'model']);
  const provider = s.provider || DEFAULT_PROVIDER;
  const entry = PROVIDERS[provider];
  if (!entry) throw new Error('NO_API_KEY');
  if (!s.apiKey) throw new Error('NO_API_KEY');
  return { mod: entry.mod, apiKey: s.apiKey, model: s.model || entry.mod.DEFAULT_MODEL };
}

export async function describeFrame(args) {
  const { mod, apiKey, model } = await config();
  return mod.describeFrame({ ...args, apiKey, model });
}

export async function answerQuestion(args) {
  const { mod, apiKey, model } = await config();
  return mod.answerQuestion({ ...args, apiKey, model });
}

export async function summarizeLecture(args) {
  const { mod, apiKey, model } = await config();
  return mod.summarizeLecture({ ...args, apiKey, model });
}

/** Used by the options page to populate the model list and validate a key. */
export async function listModels(provider, apiKey) {
  const entry = PROVIDERS[provider];
  if (!entry) throw new Error('Unknown provider');
  return entry.mod.listModels(apiKey);
}
