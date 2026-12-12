// "Ask Claude" (F-021): settings for the user's own key and model, and the
// sheet that shows what will be sent, sends one request, and shows the answer
// as a hint ladder with a separate, clearly marked full reveal.

import { MODELS, modelInfo, buildRequest, userMessage, estimateCost, actualCost, askClaude, verifyAnswer, MAX_SEND_CHARS } from '../lib/claude.js';
import { getSettings, updateSettings, getClaudeKey, setClaudeKey } from '../settings.js';
import { h, icon, ICONS, copyText, openSheet, field, raw } from './dom.js';
import { t, getLang } from '../i18n.js';

const KEYS_URL = 'https://platform.claude.com/settings/keys';
let toast = () => {};
let busy = false; // one request at a time
// The last answer, so closing the sheet by mistake never throws away a paid answer.
let last = null; // { sig, answer, check, cost }

const usd = (n) => (n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);

// ---------- Settings ----------

export function initAsk(opts) {
  toast = opts.toast;
  const keyInput = document.getElementById('set-claude-key');
  const model = document.getElementById('set-claude-model');
  model.replaceChildren(...MODELS.map((m) => h('option', { value: m.id }, `${m.name} – ${t(m.note)}`)));
  model.value = getSettings().claudeModel;
  model.addEventListener('change', () => updateSettings({ claudeModel: model.value }));
  document.addEventListener('settingschange', () => { model.value = getSettings().claudeModel; });

  const save = () => {
    const value = keyInput.value.trim();
    if (!value) return;
    if (!/^sk-ant-[A-Za-z0-9_-]{10,}$/.test(value)) {
      toast('That does not look like a Claude API key. It starts with sk-ant-.');
      return;
    }
    const kept = setClaudeKey(value);
    keyInput.value = '';
    renderKeyState();
    toast(kept ? 'Key saved on this device' : 'Key kept until the app is closed (this browser does not allow saving)');
  };
  keyInput.addEventListener('change', save);
  keyInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
  document.getElementById('claude-remove').addEventListener('click', () => {
    setClaudeKey('');
    renderKeyState();
    toast('Key removed from this device');
  });
  window.addEventListener('storage', (e) => { if (e.key === null || e.key === 'pb.claudeKey') renderKeyState(); });
  renderKeyState();
}

function renderKeyState() {
  const key = getClaudeKey();
  document.getElementById('claude-key-state').textContent = key
    ? t('A key is saved on this device (ends in …{end}).', { end: key.slice(-4) })
    : t('No key saved. Ask Claude is off.');
  document.getElementById('claude-remove').hidden = !key;
  document.getElementById('set-claude-key').placeholder = key ? t('Paste a new key to replace it') : 'sk-ant-…';
  // Ask Claude only shows once a key is saved (decision Q12); cache pages check on each visit.
  document.getElementById('solve-ask').hidden = !key;
}

// ---------- The sheet ----------

/**
 * Open the Ask Claude sheet.
 * text: the puzzle text to send (editable); cache: { code, name } when it comes from an imported listing.
 */
export function openAsk({ text = '', cache = null } = {}) {
  const key = getClaudeKey();
  if (!key) {
    const sheet = openSheet({
      title: 'Ask Claude',
      content: [
        h('p', {}, 'Claude can help with puzzles the built-in solver cannot crack. It uses your own Claude API key, so you pay Anthropic directly for each question (usually a few cents or less).'),
        h('ol', { class: 'steps' },
          h('li', {}, 'Make a key on ', h('a', { class: 'textlink', href: KEYS_URL, target: '_blank', rel: 'noopener' }, 'platform.claude.com'), '. A separate key with a low spending limit is safest.'),
          h('li', {}, 'Paste it under Ask Claude in Settings. It is saved on this device only.')),
        h('div', { class: 'button-row' },
          h('button', {
            type: 'button', class: 'button button--primary',
            onclick: () => { sheet.close(); location.hash = '#/more'; setTimeout(() => document.getElementById('set-claude-key')?.focus(), 50); },
          }, 'Go to Settings')),
      ],
    });
    return;
  }

  const settings = getSettings();
  const model = modelInfo(settings.claudeModel);
  const textBox = h('textarea', { class: 'textarea', rows: 6, maxlength: String(MAX_SEND_CHARS), spellcheck: 'false' });
  textBox.value = String(text || '').slice(0, MAX_SEND_CHARS);
  const question = h('input', { class: 'input', type: 'text', placeholder: 'e.g. I think it is a Vigenère – what is the key?', maxlength: '500' });
  const costLine = h('p', { class: 'muted small' });
  const status = h('div', { 'aria-live': 'polite' });
  const send = h('button', { type: 'button', class: 'button button--primary' }, 'Send to Claude');
  const offlineNote = h('p', { class: 'warning small', hidden: navigator.onLine !== false ? true : null }, 'You are offline. Ask Claude needs a connection.');
  let controller = null;

  const source = cache ? { code: cache.code, name: cache.name } : null;
  const updateCost = () => {
    const msg = userMessage({ text: textBox.value, question: question.value, source, lang: getLang() });
    const est = estimateCost(model.id, msg);
    costLine.textContent = t('{model} · up to about {tokens} tokens in · about {cost} at most for this question.', { model: model.name, tokens: est.inputTokens.toLocaleString(), cost: usd(est.usd) });
    send.disabled = !textBox.value.trim() || busy;
  };
  textBox.addEventListener('input', updateCost);
  question.addEventListener('input', updateCost);

  const form = h('div', { class: 'ask-form' },
    h('p', { class: 'ask-source' }, icon(ICONS.info, { size: 16 }),
      h('span', {}, cache ? t('Text from geocaching.com: {code} {name}', { code: cache.code, name: cache.name }) : 'Your clue from Pocket Brain')),
    field('What is sent', textBox, cache ? 'You can shorten or edit it. This text, your question and the cache code and name are sent.' : 'You can shorten or edit it. Only this text and your question are sent.'),
    field('Your question (optional)', question),
    costLine,
    h('p', { class: 'muted small' }, 'Sent to Anthropic with your key when you tap Send – never automatically. The answer comes as hints, one step at a time.'),
    offlineNote,
    h('div', { class: 'button-row' }, send,
      h('button', {
        type: 'button', class: 'link-button',
        onclick: () => { setClaudeKey(''); renderKeyState(); toast('Key removed from this device'); sheet.close(); },
      }, 'Remove key')),
    status);

  const sheet = openSheet({ title: 'Ask Claude', content: [form], onClose: () => controller?.abort(), backdropCloses: false });
  // Escape must not cancel a question that is on its way.
  sheet.dialog.addEventListener('cancel', (e) => { if (busy) e.preventDefault(); });
  updateCost();
  const signature = () => `${cache?.code || ''}\n${textBox.value.trim()}`;
  if (last && last.sig === signature()) {
    status.replaceChildren(h('p', { class: 'muted small' }, 'Your last answer for this text:'), ladder(last.answer, last.check, null));
  }

  send.addEventListener('click', async () => {
    if (busy) return;
    const sent = textBox.value.trim();
    if (!sent) return;
    if (navigator.onLine === false) { offlineNote.hidden = false; return; }
    busy = true;
    send.disabled = true;
    controller = new AbortController();
    status.replaceChildren(h('p', { class: 'ask-wait' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Asking Claude…'),
      h('button', { type: 'button', class: 'button button--small', onclick: () => controller.abort() }, 'Cancel'));
    try {
      const request = buildRequest({ model: model.id, text: sent, question: question.value, source, lang: getLang() });
      const { answer, usage } = await askClaude({ key: getClaudeKey(), request, signal: controller.signal });
      const check = verifyAnswer(answer, sent);
      const cost = usage ? actualCost(model.id, usage) : null;
      last = { sig: signature(), answer, check, cost };
      status.replaceChildren(ladder(answer, check, cost));
      status.querySelector('button')?.focus();
    } catch (e) {
      status.replaceChildren(h('p', { class: 'warning' }, e?.name === 'AbortError' ? 'Cancelled. Nothing more was sent.' : e.message));
    } finally {
      busy = false;
      updateCost();
    }
  });
}

/** The answer as steps: nudge → method → how to, then a separate full reveal. */
function ladder(answer, check, cost) {
  const steps = [
    ['A nudge', answer.nudge],
    ['What kind of method', answer.methodHint],
    ['How to use it', answer.howTo],
  ].filter(([, text]) => text);
  const box = h('div', { class: 'ladder' });
  const list = h('ol', { class: 'ladder__steps' });
  const reveal = h('div', { class: 'reveal', hidden: true });
  let next = 0;

  const nextButton = h('button', { type: 'button', class: 'button' });
  const showNext = () => {
    const [title, text] = steps[next];
    const item = h('li', { class: 'ladder__step', tabindex: '-1' }, h('strong', {}, title), h('p', {}, raw(text)));
    list.append(item);
    next += 1;
    item.focus();
    update();
  };
  const update = () => {
    if (next < steps.length) {
      nextButton.textContent = t('Show step {n}: {title}', { n: next + 1, title: t(steps[next][0]).toLowerCase() });
    } else {
      nextButton.remove();
      reveal.hidden = false;
    }
  };
  nextButton.addEventListener('click', showNext);

  const revealBtn = h('button', { type: 'button', class: 'button button--reveal' }, icon(ICONS.eye, { size: 18 }), 'Reveal the full solution');
  revealBtn.addEventListener('click', () => {
    const verified = check.status === 'verified';
    const body = h('div', { class: 'reveal__body', tabindex: '-1' },
      answer.solution ? h('p', { class: 'reveal__solution' }, raw(answer.solution)) : h('p', {}, 'Claude did not find the full solution.'),
      answer.explanation ? h('p', { class: 'small' }, raw(answer.explanation)) : null,
      h('p', { class: `verify verify--${verified ? 'ok' : 'warn'}` }, icon(verified ? ICONS.check : ICONS.info, { size: 16, strokeWidth: 2.2 }),
        h('span', {}, verified ? 'Checked on this device: repeating the method gives the same answer.' : `${t('Unverified.')} ${t(check.reason)}`)),
      answer.solution ? h('div', { class: 'button-row' },
        h('button', { type: 'button', class: 'button button--small', onclick: () => copyText(answer.solution, toast) }, icon(ICONS.copy, { size: 16 }), 'Copy')) : null);
    revealBtn.replaceWith(body);
    body.focus();
  });

  reveal.append(h('p', { class: 'reveal__warn' }, 'The next button shows the final answer.'), revealBtn);
  box.append(
    h('p', { class: 'muted small' }, t("Claude's confidence: {level}.", { level: t(answer.confidence) }) + (cost != null ? ` ${t('This question cost about {cost}.', { cost: usd(cost) })}` : '')),
    list,
    ...(steps.length ? [nextButton] : []),
    reveal);
  if (!steps.length) reveal.hidden = false;
  else update();
  return box;
}
