// Small DOM helpers shared by every screen.

/** h('button', { class: 'big', onclick }, 'Label', childNode, ...) */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const app = () => document.getElementById('app');
let cleanup = null;

/**
 * Replace the whole screen.
 * opts.title: text in the top bar; opts.home: show the Home button (default true);
 * opts.actions: extra top-bar buttons; opts.onLeave: called when the screen is replaced.
 */
export function showScreen(body, opts = {}) {
  if (cleanup) { try { cleanup(); } catch {} }
  cleanup = opts.onLeave || null;
  closeDialog();
  const bar = h('header', { class: 'topbar', hidden: opts.home === false && !opts.title && !opts.actions },
    opts.home === false ? h('span', { class: 'topbar-spacer' }) :
      h('button', { class: 'btn btn-home', onclick: () => window.goHome() }, h('span', { 'aria-hidden': 'true' }, '⌂ '), 'Home'),
    h('h1', { class: 'topbar-title' }, opts.title || ''),
    h('div', { class: 'topbar-actions' }, opts.actions || []),
  );
  const root = app();
  root.replaceChildren(bar, h('main', { class: 'screen ' + (opts.className || '') }, body));
  root.scrollTop = 0;
  window.scrollTo(0, 0);
}

// ---------- dialogs (in-app, large, never browser pop-ups) ----------

let dialogEl = null;

export function closeDialog() {
  if (dialogEl) { dialogEl.remove(); dialogEl = null; }
}

/**
 * showDialog({ title, body, buttons: [{ label, onclick, kind }] , dismiss: true })
 * Tapping outside closes it when dismiss is true.
 */
export function showDialog({ title, body, buttons = [], dismiss = true, className = '' }) {
  closeDialog();
  const card = h('div', { class: 'dialog ' + className, role: 'dialog', 'aria-modal': 'true' },
    title && h('h2', {}, title),
    body,
    h('div', { class: 'dialog-buttons' },
      buttons.map((b) => h('button', {
        class: 'btn ' + (b.kind || ''),
        onclick: () => { if (b.keepOpen !== true) closeDialog(); b.onclick?.(); },
      }, b.label)),
    ),
  );
  dialogEl = h('div', { class: 'overlay', onclick: (e) => { if (dismiss && e.target === dialogEl) closeDialog(); } }, card);
  document.body.append(dialogEl);
  card.querySelector('button')?.focus({ preventScroll: true });
  return card;
}

export function confirmDialog(title, message, yesLabel, noLabel = 'Cancel') {
  return new Promise((resolve) => {
    showDialog({
      title,
      body: h('p', {}, message),
      dismiss: false,
      buttons: [
        { label: noLabel, onclick: () => resolve(false) },
        { label: yesLabel, kind: 'btn-primary', onclick: () => resolve(true) },
      ],
    });
  });
}

// ---------- toast: a short friendly message that fades by itself ----------

let toastTimer = null;
export function toast(msg, ms = 3500) {
  let t = document.getElementById('toast');
  if (!t) {
    t = h('div', { id: 'toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(t);
  }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // older Safari fallback
    const ta = h('textarea', { style: { position: 'fixed', opacity: '0' } });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch {}
    ta.remove();
    return ok;
  }
}
