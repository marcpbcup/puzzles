// "Word List" screen: add, change and remove words, back up to a file, load from a file.

import { h, showScreen, showDialog, toast, confirmDialog } from './ui.js';
import {
  loadWords, allTags, wordsWithTag, addWord, updateWord, removeWord, replaceAll, mergeWords, exportJson, parseImport, MAX_TAGS,
} from './wordbank.js';

const NO_GROUP = '\u0000none';

/** onBack: optional function for a "Back" button (e.g. return to word search setup). */
export async function openWordBank(onBack) {
  const words = await loadWords();

  // form state survives re-drawing the screen
  const form = { text: '', clue: '', tags: [], editing: null, newGroup: '', error: '' };
  let filter = '';

  const startEdit = (w) => {
    Object.assign(form, { text: w.text, clue: w.clue, tags: [...w.tags], editing: w, newGroup: '', error: '' });
    render();
    document.getElementById('wb-word')?.scrollIntoView({ block: 'center' });
    document.getElementById('wb-word')?.focus();
  };

  const clearForm = (keepTags) => {
    Object.assign(form, { text: '', clue: '', tags: keepTags ? form.tags : [], editing: null, newGroup: '', error: '' });
  };

  const submit = async () => {
    const entry = { text: form.text, tags: form.tags, clue: form.clue };
    const wasEditing = !!form.editing;
    const err = wasEditing ? await updateWord(form.editing, entry) : await addWord(entry);
    if (err) { form.error = err; render(); document.getElementById('wb-word')?.focus(); return; }
    toast(wasEditing ? `Saved “${form.text.trim()}”.` : `Added “${form.text.trim()}”.`);
    // keep the chosen groups when adding several words to the same group
    clearForm(!wasEditing);
    render();
    document.getElementById('wb-word')?.focus();
  };

  const addGroup = () => {
    const g = form.newGroup.trim().replace(/\s+/g, ' ').slice(0, 30);
    if (!g) return;
    if (form.tags.length >= MAX_TAGS) { form.error = `A word can be in at most ${MAX_TAGS} groups.`; render(); return; }
    const known = allTags(words).find((t) => t.toLowerCase() === g.toLowerCase());
    const name = known || g;
    if (!form.tags.some((t) => t.toLowerCase() === name.toLowerCase())) form.tags.push(name);
    form.newGroup = '';
    form.error = '';
    render();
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
            toast(n ? `Added ${n} new word${n === 1 ? '' : 's'}.` : 'No new words. Any new groups or clues were added.');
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

  let firstDraw = true;
  function render() {
    // re-drawing keeps the reader's place on the page (except the first time)
    const keepY = firstDraw ? 0 : (document.scrollingElement?.scrollTop || 0);
    const tags = allTags(words);
    // groups typed for this word that aren't in the list yet still get a button
    const formTags = [...tags, ...form.tags.filter((t) => !tags.some((k) => k.toLowerCase() === t.toLowerCase()))];
    const hasTag = (t) => form.tags.some((x) => x.toLowerCase() === t.toLowerCase());

    const wordIn = h('input', {
      type: 'text', class: 'text-input', id: 'wb-word', autocomplete: 'off', autocorrect: 'off', spellcheck: false,
      maxlength: 30, value: form.text, oninput: (e) => { form.text = e.target.value; },
    });
    const clueIn = h('input', {
      type: 'text', class: 'text-input', id: 'wb-clue', autocomplete: 'off', maxlength: 120,
      value: form.clue, oninput: (e) => { form.clue = e.target.value; },
    });
    const groupIn = h('input', {
      type: 'text', class: 'text-input', id: 'wb-newgroup', autocomplete: 'off', maxlength: 30, placeholder: 'e.g. Grandkids',
      value: form.newGroup, oninput: (e) => { form.newGroup = e.target.value; },
      onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); addGroup(); } },
    });

    const shown = filter === NO_GROUP ? words.filter((w) => !w.tags.length) : wordsWithTag(words, filter);
    const list = [...shown].sort((a, b) => a.text.localeCompare(b.text));
    const anyUngrouped = words.some((w) => !w.tags.length);
    const filterBtn = (value, label, count) => h('button', {
      class: 'btn btn-toggle btn-small' + (filter === value ? ' on' : ''), 'aria-pressed': String(filter === value),
      onclick: () => { filter = value; render(); },
    }, `${label} (${count})`);

    showScreen(h('div', { class: 'narrow wordbank' },
      onBack && h('button', { class: 'btn btn-quiet', onclick: onBack }, '← Back'),
      h('p', { class: 'lead' }, 'These words make the word searches and crosswords. Put them in groups, such as one for each grandchild, to make puzzles from just that group.'),

      h('form', { class: 'wb-form' + (form.editing ? ' editing' : ''), onsubmit: (e) => { e.preventDefault(); submit(); } },
        h('h2', { class: 'wb-form-title' }, form.editing ? `Change “${form.editing.text}”` : 'Add a word'),
        h('label', { for: 'wb-word' }, 'Word'), wordIn,
        h('p', { class: 'note' }, 'Letters only. Accents are fine (Pokémon); puzzles use plain capitals (POKEMON).'),
        h('span', { class: 'wb-label' }, 'Groups (tap to choose, any number)'),
        h('div', { class: 'toggle-row' },
          formTags.map((t) => h('button', {
            type: 'button', class: 'btn btn-toggle btn-small' + (hasTag(t) ? ' on' : ''), 'aria-pressed': String(hasTag(t)),
            onclick: () => {
              form.tags = hasTag(t) ? form.tags.filter((x) => x.toLowerCase() !== t.toLowerCase()) : [...form.tags, t];
              render();
            },
          }, t)),
        ),
        h('label', { for: 'wb-newgroup' }, 'New group'),
        h('div', { class: 'wb-row' }, groupIn, h('button', { type: 'button', class: 'btn', onclick: addGroup }, 'Add group')),
        h('label', { for: 'wb-clue' }, 'Clue for crosswords'), clueIn,
        h('p', { class: 'error', role: 'alert' }, form.error),
        h('div', { class: 'wb-row' },
          h('button', { class: 'btn btn-primary btn-wide', type: 'submit' }, form.editing ? 'Save changes' : 'Add word'),
          form.editing && h('button', { type: 'button', class: 'btn', onclick: () => { clearForm(false); render(); } }, 'Cancel'),
        ),
      ),

      h('h2', {}, `Your words (${words.length})`),
      h('div', { class: 'toggle-row wb-filter' },
        filterBtn('', 'All', words.length),
        tags.map((t) => filterBtn(t, t, wordsWithTag(words, t).length)),
        anyUngrouped && filterBtn(NO_GROUP, 'No group', words.filter((w) => !w.tags.length).length),
      ),
      h('ul', { class: 'wb-list' }, list.map((w) => h('li', { class: form.editing === w ? 'editing' : '' },
        h('div', { class: 'wb-text' },
          h('strong', {}, w.text),
          w.clue ? h('span', { class: 'note' }, w.clue) : h('span', { class: 'note wb-noclue' }, 'No clue yet (crosswords skip it)'),
          w.tags.length > 0 && h('span', { class: 'wb-tags' }, w.tags.map((t) => h('span', { class: 'wb-chip' }, t))),
        ),
        h('div', { class: 'wb-actions' },
          h('button', { class: 'btn btn-small', 'aria-label': `Change ${w.text}`, onclick: () => startEdit(w) }, 'Change'),
          h('button', {
            class: 'btn btn-small', 'aria-label': `Remove ${w.text}`,
            onclick: async () => {
              if (await confirmDialog('Remove this word?', `“${w.text}” will be taken out of the list.`, 'Remove')) {
                await removeWord(w);
                if (form.editing === w) clearForm(false);
                render();
              }
            },
          }, 'Remove'),
        ),
      ))),

      h('h2', {}, 'Backup'),
      h('p', { class: 'note' }, 'Save your words to a file, or load a word file someone sent you.'),
      h('div', { class: 'toggle-row' },
        h('button', { class: 'btn', onclick: exportFile }, 'Save a backup file'),
        fileIn,
        h('label', { class: 'btn', for: 'wb-file', role: 'button', tabindex: '0',
          onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') fileIn.click(); } }, 'Load words from a file'),
      ),
    ), { title: 'Word List' });
    if (!firstDraw) document.scrollingElement?.scrollTo(0, keepY);
    firstDraw = false;
  }

  render();
}
