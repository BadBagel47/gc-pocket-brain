// Field notes file (F-019): logs chosen on cache pages, saved as a drafts file for
// geocaching.com. Each file holds new logs and logs changed since the last file.

import { listMarks, listImported, markExported } from '../lib/store.js';
import { pickForExport, buildFieldNotes, encodeUtf16le, logSignature } from '../lib/fieldnotes.js';
import { h, openSheet, raw } from './dom.js';
import { t, tn } from '../i18n.js';

const DRAFTS_URL = 'https://www.geocaching.com/account/drafts';
let toast = () => {};

export function initFieldNotes(opts) {
  toast = opts.toast;
  document.getElementById('imp-fieldnotes').addEventListener('click', () => openFieldNotes().catch(() => toast('Could not read your logs on this device.')));
}

/** The marks as export items, split into new, changed and earlier logs. */
async function collect(cachesIn = null) {
  const [marks, caches] = await Promise.all([listMarks(), cachesIn || listImported()]);
  const byCode = new Map(caches.map((c) => [c.code, c]));
  const items = marks.map((mark) => {
    const cache = byCode.get(mark.code);
    // Found on geocaching.com since (a newer file says so) and never exported: no Found it draft.
    return { mark, cacheType: cache?.type || '', name: cache?.name || '', foundOnline: Boolean(cache?.foundInFile && !mark.exportedSig) };
  });
  return pickForExport(items);
}

/**
 * How many logs there are (UI-23): `total` with any log at all (the button shows then,
 * also without imported caches) and `fresh` new or changed since the last file.
 */
export async function draftCounts(caches = null) {
  const { fresh, changed, unchanged } = await collect(caches);
  return { total: fresh.length + changed.length + unchanged.length, fresh: fresh.length + changed.length };
}

async function openFieldNotes() {
  const { fresh, changed, unchanged } = await collect();

  const steps = h('ol', { class: 'steps' },
    h('li', {}, 'On geocaching.com, open ', h('a', { class: 'textlink', href: DRAFTS_URL, target: '_blank', rel: 'noopener' }, 'Drafts'), ', choose Upload drafts and pick the file.'),
    h('li', {}, 'Each log is then a draft there: read it through and post it.'));

  if (!fresh.length && !changed.length && !unchanged.length) {
    openSheet({ title: 'Log drafts', content: [
      h('p', {}, 'No logs yet. On a cache page, choose Log as (Found it, Didn\'t find it or Write note) or tick Needs maintenance, and the log ends up here.'),
    ] });
    return;
  }

  const all = h('input', { type: 'checkbox', id: 'fn-all' });
  const summary = h('p', { class: 'fn-summary', role: 'status' });
  const saveBtn = h('button', { type: 'button', class: 'button button--primary' }, 'Save the file');
  const chosen = () => [...fresh, ...changed, ...(all.checked ? unchanged : [])];
  const update = () => {
    const n = chosen().length;
    summary.textContent = n
      ? tn('The file will hold logs for {n} cache.', 'The file will hold logs for {n} caches.', n)
      : t('Nothing new since the last file.');
    saveBtn.disabled = n === 0;
  };
  all.addEventListener('change', update);

  const changedList = changed.length ? h('div', { class: 'note-box small fn-changed' },
    h('p', {}, tn('Changed since the last file: delete the old draft for this cache on geocaching.com, so it is not logged twice.',
      'Changed since the last file: delete the old drafts for these caches on geocaching.com, so they are not logged twice.', changed.length)),
    h('ul', {}, changed.map((i) => h('li', {}, raw(`${i.mark.code}${i.name ? ` – ${i.name}` : ''}`))))) : null;

  let sheet;
  saveBtn.addEventListener('click', async () => {
    const list = chosen();
    if (!list.length) return;
    const bytes = encodeUtf16le(buildFieldNotes(list));
    const url = URL.createObjectURL(new Blob([bytes], { type: 'text/plain;charset=utf-16le' }));
    const a = h('a', { href: url, download: 'geocache_visits.txt' });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    // Only remember the logs as exported once the file really was saved (a save dialog
    // can be cancelled, and downloads in an installed iPhone app are unreliable).
    const yes = h('button', { type: 'button', class: 'button button--primary', onclick: async () => {
      try {
        await markExported(list.map((i) => ({ code: i.mark.code, sig: logSignature(i.mark, i.cacheType, i) })));
      } catch {
        toast('The file was saved, but this device could not remember it.');
        return;
      }
      toast(tn('Saved a file with logs for {n} cache.', 'Saved a file with logs for {n} caches.', list.length));
      sheet.close();
      document.dispatchEvent(new CustomEvent('pb-drafts-changed')); // the link's count changes
    } }, 'Yes, it is saved');
    const no = h('button', { type: 'button', class: 'button', onclick: () => { confirmBox.remove(); saveBtn.hidden = false; saveBtn.focus(); } }, 'No, try again');
    const confirmBox = h('div', { class: 'note-box fn-confirm' }, h('p', {}, 'Did the file save? Only then are these logs left out of the next file.'), h('div', { class: 'button-row' }, yes, no));
    saveBtn.hidden = true;
    saveBtn.after(confirmBox);
    yes.focus();
  });

  update();
  sheet = openSheet({ title: 'Log drafts', content: [
    h('p', {}, fresh.length ? tn('New logs for {n} cache.', 'New logs for {n} caches.', fresh.length) : '', ' ', changed.length ? tn('{n} cache changed since the last file.', '{n} caches changed since the last file.', changed.length) : ''),
    changedList,
    unchanged.length ? h('label', { class: 'check', for: 'fn-all' }, all,
      h('span', {}, tn('Also include {n} log from an earlier file', 'Also include {n} logs from earlier files', unchanged.length),
        h('span', { class: 'muted small block' }, 'Only if they never reached geocaching.com: otherwise they become duplicate drafts.'))) : null,
    summary,
    h('div', { class: 'button-row' }, saveBtn),
    h('h3', { class: 'fn-steps-title' }, 'How to log them'),
    steps,
  ] });
}
