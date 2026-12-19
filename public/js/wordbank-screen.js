// "Word List" screen: add and remove words, back up to a file, load from a file.

import { h, showScreen, showDialog, toast, confirmDialog } from './ui.js';
import { loadWords, allTags, addWord, removeWord, replaceAll, mergeWords, exportJson, parseImport } from './wordbank.js';

/** onBack: optional function for a "Back" button (e.g. return to word search setup). */
export async function openWordBank(onBack) {
  const words = await loadWords();
  const tags = allTags(words);

  const wordIn = h('input', { type: 'text', class: 'text-input', id: 'wb-word', autocomplete: 'off', autocorrect: 'off', spellcheck: false, maxlength: 30 });
  const tagIn = h('input', { type: 'text', class: 'text-input', id: 'wb-tag', list: 'wb-tags', autocomplete: 'off', maxlength: 30 });
  const clueIn = h('input', { type: 'text', class: 'text-input', id: 'wb-clue', autocomplete: 'off', maxlength: 120 });
  const msg = h('p', { class: 'error', role: 'alert' });

  const add = async () => {
    const err = await addWord({ word: wordIn.value, tag: tagIn.value, clue: clueIn.value });
    if (err) { msg.textContent = err; wordIn.focus(); return; }
    toast(`Added “${wordIn.value.trim()}”.`);
    const keepTag = tagIn.value;
    await openWordBank(onBack);
    document.getElementById('wb-tag').value = keepTag; // handy when adding several to one group
    document.getElementById('wb-word').focus();
  };

  const fileIn = h('input', {
    type: 'file', accept: '.json,application/json,text/plain', class: 'visually-hidden', id: 'wb-file',
    onchange: async () => {
      const file = fileIn.files?.[0];
      if (!file) return;
      let incoming;
      try { incoming = parseImport(await file.text()); } catch (e) {
        showDialog({ title: 'Could not load that file', body: h('p', {}, e.message), buttons: [{ label: 'OK', kind: 'btn-primary' }] });
        return;
      }
      showDialog({
        title: `Found ${incoming.length} words`,
        body: h('p', {}, 'Add them to your list, or replace your whole list with them?'),
        buttons: [
          { label: 'Cancel' },
          { label: 'Replace my list', onclick: async () => {
            if (await confirmDialog('Replace your list?', `Your ${words.length} words will be swapped for these ${incoming.length}.`, 'Replace')) {
              await replaceAll(incoming);
              toast('Word list replaced.');
              openWordBank(onBack);
            }
          } },
          { label: 'Add to my list', kind: 'btn-primary', onclick: async () => {
            const n = await mergeWords(incoming);
            toast(n ? `Added ${n} new word${n === 1 ? '' : 's'}.` : 'Those words were already in your list.');
            openWordBank(onBack);
          } },
        ],
      });
    },
  });

  const exportFile = () => {
    const blob = new Blob([exportJson(words)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'puzzle-words.json' });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast('Backup file saved.');
  };

  const groups = [...tags, ''].map((t) => ({
    tag: t,
    list: words.filter((w) => (w.tag || '').toLowerCase() === t.toLowerCase())
      .sort((a, b) => a.word.localeCompare(b.word)),
  })).filter((g) => g.list.length);

  showScreen(h('div', { class: 'narrow wordbank' },
    onBack && h('button', { class: 'btn btn-quiet', onclick: onBack }, '← Back'),
    h('p', { class: 'lead' }, 'These words are used to make word puzzles. Put them in groups to make themed puzzles.'),
    h('form', { class: 'wb-form', onsubmit: (e) => { e.preventDefault(); add(); } },
      h('label', { for: 'wb-word' }, 'New word or name'), wordIn,
      h('label', { for: 'wb-tag' }, 'Group (optional), e.g. Family'), tagIn,
      h('datalist', { id: 'wb-tags' }, tags.map((t) => h('option', { value: t }))),
      h('label', { for: 'wb-clue' }, 'Clue for crosswords (optional)'), clueIn,
      msg,
      h('button', { class: 'btn btn-primary btn-wide', type: 'submit' }, 'Add word'),
    ),
    h('h2', {}, `Your words (${words.length})`),
    groups.map((g) => h('section', { class: 'wb-group' },
      h('h3', {}, g.tag || 'No group', h('span', { class: 'note' }, ` · ${g.list.length}`)),
      h('ul', { class: 'wb-list' }, g.list.map((w) => h('li', {},
        h('div', { class: 'wb-text' }, h('strong', {}, w.word), w.clue && h('span', { class: 'note' }, w.clue)),
        h('button', {
          class: 'btn btn-small', 'aria-label': `Remove ${w.word}`,
          onclick: async () => {
            if (await confirmDialog('Remove this word?', `“${w.word}” will be taken out of the list.`, 'Remove')) {
              await removeWord(w);
              openWordBank(onBack);
            }
          },
        }, 'Remove'),
      ))),
    )),
    h('h2', {}, 'Backup'),
    h('p', { class: 'note' }, 'Save your words to a file, or load a word file someone sent you.'),
    h('div', { class: 'toggle-row' },
      h('button', { class: 'btn', onclick: exportFile }, 'Save a backup file'),
      fileIn,
      h('label', { class: 'btn', for: 'wb-file', role: 'button', tabindex: '0',
        onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') fileIn.click(); } }, 'Load words from a file'),
    ),
  ), { title: 'Word List' });
}
