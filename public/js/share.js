// The "Share this puzzle" dialog, used by every game.

import { h, showDialog, toast, copyText } from './ui.js';

export function shareLink(code) {
  return location.origin + location.pathname + '#' + code;
}

export function openShare(code, what = 'this puzzle', note = '') {
  const link = shareLink(code);
  const buttons = [];
  if (navigator.share) {
    buttons.push({
      label: 'Send to someone…',
      kind: 'btn-primary',
      onclick: () => navigator.share({ title: 'A puzzle for you', text: code.length > 40 ? `Try ${what}! Open this link:` : `Try ${what}! Open this link, or enter the code ${code}`, url: link }).catch(() => {}),
    });
  }
  buttons.push(
    { label: 'Copy code', keepOpen: true, onclick: async () => toast((await copyText(code)) ? 'Code copied.' : 'Could not copy. You can write the code down instead.') },
    { label: 'Copy link', keepOpen: true, onclick: async () => toast((await copyText(link)) ? 'Link copied.' : 'Could not copy the link.') },
    { label: 'Close' },
  );
  showDialog({
    title: 'Share this puzzle',
    className: 'dialog-share',
    body: h('div', {},
      h('p', {}, 'Anyone with this code gets exactly the same puzzle.'),
      h('p', { class: 'share-code' + (code.length > 40 ? ' share-code-long' : ''), 'aria-label': 'Puzzle code' }, code),
      note && h('p', { class: 'note' }, note),
    ),
    buttons,
  });
}
