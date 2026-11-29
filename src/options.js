const $ = (id) => document.getElementById(id);

const CONSOLES = {
  anthropic: ['console.anthropic.com', 'https://console.anthropic.com/settings/keys', 'sk-ant-…'],
  groq: ['console.groq.com', 'https://console.groq.com/keys', 'gsk_…'],
  xai: ['console.x.ai', 'https://console.x.ai', 'xai-…'],
};

const stored = await chrome.storage.local.get(['provider', 'apiKey', 'model', 'autoSlides', 'models']);
$('provider').value = stored.provider || 'anthropic';
$('key').value = stored.apiKey || '';
$('autoSlides').checked = stored.autoSlides !== false;
renderConsole();
renderModels(stored.models || [], stored.model);

function renderConsole() {
  const [name, url, hint] = CONSOLES[$('provider').value];
  $('consoleHint').innerHTML = `Get a key at <a href="${url}" target="_blank">${name}</a>.`;
  $('key').placeholder = hint;
}

// The model list is fetched from the provider rather than hardcoded, so a
// model released after this extension was written still shows up.
function renderModels(models, selected) {
  const sel = $('model');
  sel.innerHTML = '';
  // "Automatic" must be first and selected by default. Without it, saving
  // without touching this control silently stores whatever happens to be first
  // in the list — which is alphabetical, not sensible, and can easily be a
  // text-only model that cannot read a screenshot at all.
  const auto = document.createElement('option');
  auto.value = '';
  auto.textContent = models.length
    ? 'Automatic — best available for screenshots'
    : '(verify a key to load models)';
  sel.appendChild(auto);
  for (const m of models) {
    const o = document.createElement('option');
    o.value = m.id;
    o.textContent = m.label || m.id;
    sel.appendChild(o);
  }
  sel.value = selected && models.some((m) => m.id === selected) ? selected : '';
}

$('provider').addEventListener('change', () => {
  renderConsole();
  renderModels([], null);
});

function flash(el, text, ok = true) {
  el.textContent = text;
  el.style.color = ok ? '#2a9d4a' : '#d1434a';
  el.dataset.on = '1';
  setTimeout(() => (el.dataset.on = '0'), 4000);
}

$('verify').addEventListener('click', async () => {
  const provider = $('provider').value;
  const apiKey = $('key').value.trim();
  if (!apiKey) return flash($('verifyMsg'), 'Enter a key first', false);
  flash($('verifyMsg'), 'Checking…');
  const r = await chrome.runtime.sendMessage({ type: 'list-models', provider, apiKey });
  if (r?.error) {
    flash($('verifyMsg'), r.error === 'BAD_API_KEY' ? 'Key rejected' : r.error.slice(0, 90), false);
    return;
  }
  await chrome.storage.local.set({ models: r.models });
  renderModels(r.models, stored.model);
  flash($('verifyMsg'), `Key works — ${r.models.length} models`);
});

// captureVisibleTab accepts only <all_urls> or an activeTab grant, so this is
// necessarily broad. It is opt-in, and requested from a real click here
// because chrome.permissions.request needs a gesture on an extension page.
const SHOT_PERM = { origins: ['<all_urls>'] };

async function refreshScreenshotState() {
  const has = await chrome.permissions.contains(SHOT_PERM);
  $('screenshots').checked = has;
  $('screenshotState').textContent = has ? 'Granted.' : 'Not granted.';
  return has;
}
refreshScreenshotState();

$('screenshots').addEventListener('change', async (e) => {
  if (e.target.checked) {
    const granted = await chrome.permissions.request(SHOT_PERM);
    if (!granted) $('screenshots').checked = false;
  } else {
    await chrome.permissions.remove(SHOT_PERM);
  }
  await refreshScreenshotState();
});

$('save').addEventListener('click', async () => {
  const settings = {
    provider: $('provider').value,
    apiKey: $('key').value.trim(),
    autoSlides: $('autoSlides').checked,
  };
  // Only record a model if one was actually chosen; otherwise the provider's
  // own default applies, which is the vision-capable one.
  if ($('model').value) settings.model = $('model').value;
  await chrome.storage.local.set(settings);
  flash($('saved'), 'Saved');
});
