// Photo jigsaw: choose a photo, choose how many pieces, then play.
// Pieces wait in a tray (shown a page at a time, so there's no fiddly scrolling).
// Tap a piece, then tap where it goes, or drag it there. Pieces only lock in place
// when they're in the right spot, with a generous margin.

import { h, showScreen, showDialog, toast, confirmDialog } from '../ui.js';
import { generateJigsaw, pieceEdges, edgeCommands, isEdgePiece, TAB_REACH, JIGSAW_PIECES } from './jigsaw-core.js';
import { loadLibrary, listOwnPhotos, addOwnPhoto, deleteOwnPhoto, findPhoto, loadImage } from '../photos.js';
import { encodeCode } from '../codes.js';
import { newSeed } from '../rng.js';
import { openShare } from '../share.js';
import * as store from '../storage.js';

const SIZE_LABELS = { 12: 'Easy', 24: 'Medium', 48: 'Harder', 100: 'Challenging' };

// ---------------------------------------------------------------- choose a photo

export async function jigsawGallery() {
  const [library, own] = await Promise.all([loadLibrary(), listOwnPhotos()]);

  const fileInput = h('input', {
    type: 'file', accept: 'image/*', class: 'visually-hidden', id: 'own-photo-input',
    onchange: async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      toast('Getting your photo ready…', 10000);
      try {
        const photo = await addOwnPhoto(file);
        toast('Photo added.');
        choosePieces(photo);
      } catch {
        toast('Sorry, that photo could not be opened. Please try a different one.', 6000);
      }
    },
  });

  const card = (p) => h('div', { class: 'photo-card' },
    h('button', { class: 'photo-pick', onclick: () => choosePieces(p), 'aria-label': `Use photo: ${p.title}` },
      h('img', { src: p.thumbSrc, alt: '', loading: 'lazy' }),
      h('span', { class: 'photo-title' }, p.title),
    ),
    p.own && h('button', {
      class: 'btn btn-small btn-quiet',
      onclick: async () => {
        if (await confirmDialog('Remove this photo?', `"${p.title}" will be removed from this device.`, 'Remove photo')) {
          await deleteOwnPhoto(p.id);
          jigsawGallery();
        }
      },
    }, 'Remove'),
  );

  showScreen(h('div', { class: 'gallery-screen' },
    h('p', { class: 'lead' }, 'Choose a photo to make into a puzzle.'),
    fileInput,
    h('label', { for: 'own-photo-input', class: 'btn btn-primary btn-wide', role: 'button', tabindex: '0',
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') fileInput.click(); } },
      h('span', { 'aria-hidden': 'true' }, '📷 '), 'Use my own photo'),
    own.length > 0 && h('section', {},
      h('h2', {}, 'My photos'),
      h('p', { class: 'note' }, 'These are only on this device.'),
      h('div', { class: 'photo-grid' }, own.map(card)),
    ),
    h('section', {},
      own.length > 0 && h('h2', {}, 'Family photos'),
      library.length
        ? h('div', { class: 'photo-grid' }, library.map(card))
        : h('p', { class: 'note' }, 'No family photos have been added yet. Use “Use my own photo” above.'),
    ),
  ), { title: 'Jigsaw Puzzle' });
}

// ---------------------------------------------------------------- choose a size

function choosePieces(photo) {
  showScreen(h('div', { class: 'pieces-screen' },
    h('img', { class: 'pieces-preview', src: photo.src, alt: photo.title }),
    h('div', {},
      h('p', { class: 'lead' }, 'How many pieces?'),
      h('div', { class: 'choice-list' },
        JIGSAW_PIECES.map((n) => h('button', {
          class: 'btn btn-choice',
          onclick: () => startNew(photo, n),
        }, h('strong', {}, `${n} pieces`), h('span', {}, SIZE_LABELS[n]))),
      ),
      h('button', { class: 'btn btn-quiet', onclick: jigsawGallery }, '← Choose a different photo'),
    ),
  ), { title: photo.title });
}

function startNew(photo, pieces) {
  const puzzle = { game: 'jigsaw', seed: newSeed(), pieces, photo: { id: photo.id, own: photo.own } };
  playJigsaw(puzzle, encodeCode(puzzle));
}

// ---------------------------------------------------------------- play

export async function playJigsaw(puzzle, code) {
  const photo = await findPhoto(puzzle.photo);
  if (!photo) {
    showScreen(h('div', { class: 'message-screen' },
      h('h2', {}, puzzle.photo.own ? 'This photo is only on this device' : 'Photo not found'),
      h('p', {}, puzzle.photo.own
        ? 'This puzzle uses a photo someone added on their own phone or tablet, so it isn’t here. Ask them to pick one of the family photos instead, or add the photo yourself with “Use my own photo”.'
        : 'This puzzle uses a family photo that isn’t here. Family photos are taken down 30 days after they’re added, so it may have expired. If it was added recently, try closing and reopening the app.'),
      h('button', { class: 'btn btn-primary btn-wide', onclick: jigsawGallery }, 'Choose a photo'),
    ), { title: 'Jigsaw Puzzle' });
    return;
  }

  showScreen(h('p', { class: 'lead center' }, 'Getting the puzzle ready…'), { title: photo.title });
  let img;
  try {
    img = await loadImage(photo.src);
  } catch {
    showScreen(h('div', { class: 'message-screen' },
      h('h2', {}, 'The photo could not be loaded'),
      h('p', {}, 'Please check the internet connection and try again.'),
      h('button', { class: 'btn btn-primary btn-wide', onclick: () => playJigsaw(puzzle, code) }, 'Try again'),
    ), { title: photo.title });
    return;
  }

  new JigsawGame(puzzle, code, photo, img).start();
}

class JigsawGame {
  constructor(puzzle, code, photo, img) {
    this.puzzle = puzzle;
    this.code = code;
    this.photo = photo;
    this.img = img;
    // Grid is decided by the photo's own shape, which is identical on every device.
    this.gen = generateJigsaw({ seed: puzzle.seed, pieces: puzzle.pieces, aspect: img.naturalWidth / img.naturalHeight });
    const saved = store.loadSave(code);
    this.placed = new Set(saved?.state?.placed || []);
    this.selected = null;
    this.wrongTries = 0;
    this.page = 0;
    this.edgesOnly = false;
    this.ghost = store.getSettings().jigsawGhost;
    this.hintPiece = null;
  }

  get total() { return this.gen.cols * this.gen.rows; }

  // ---------- setup ----------

  start() {
    this.save(); // so "Continue" on the home screen finds it straight away
    this.buildDom();
    // Wait a frame so the layout has real sizes before drawing.
    requestAnimationFrame(() => {
      this.renderPieces();
      this.layout();
      this.updateStatus();
      if (this.placed.size === this.total) this.win(false);
    });
  }

  buildDom() {
    this.boardCanvas = h('canvas', { class: 'jig-board', 'aria-label': 'Puzzle board' });
    this.boardWrap = h('div', { class: 'jig-board-wrap' }, this.boardCanvas);
    this.statusText = h('p', { class: 'jig-status-text', role: 'status', 'aria-live': 'polite' });
    this.hintBtn = h('button', { class: 'btn btn-small', onclick: () => this.showHint() }, 'Show me where');
    this.slots = h('div', { class: 'jig-slots' });
    this.pageLabel = h('span', { class: 'jig-page-label' });
    this.prevBtn = h('button', { class: 'btn btn-small', onclick: () => this.turnPage(-1) }, '◀ Back');
    this.nextBtn = h('button', { class: 'btn btn-small', onclick: () => this.turnPage(1) }, 'More ▶');
    this.edgeBtn = h('button', { class: 'btn btn-small', 'aria-pressed': 'false', onclick: () => this.toggleEdges() }, 'Edge pieces only');
    this.tray = h('div', { class: 'jig-tray' },
      h('div', { class: 'jig-tray-bar' }, this.prevBtn, this.pageLabel, this.nextBtn),
      this.slots,
      h('div', { class: 'jig-tray-bar jig-tray-bottom' }, this.edgeBtn),
    );

    showScreen(h('div', { class: 'jig' },
      h('div', { class: 'jig-status' }, this.statusText, this.hintBtn),
      h('div', { class: 'jig-main' }, this.boardWrap, this.tray),
    ), {
      title: this.photo.title,
      className: 'screen-game',
      actions: [
        h('button', { class: 'btn btn-peek', onclick: () => this.peek() }, h('span', { 'aria-hidden': 'true' }, '👁 '), 'Peek'),
        h('button', { class: 'btn', onclick: () => this.share() }, 'Share'),
        h('button', { class: 'btn', onclick: () => this.options() }, 'Options'),
      ],
      onLeave: () => this.destroy(),
    });

    this.onResize = () => {
      clearTimeout(this.resizeTimer);
      this.resizeTimer = setTimeout(() => this.layout(), 120);
    };
    window.addEventListener('resize', this.onResize);
    this.setupBoardInput();
  }

  destroy() {
    window.removeEventListener('resize', this.onResize);
    clearTimeout(this.resizeTimer);
    clearTimeout(this.hintTimer);
    this.endDrag();
  }

  // ---------- rendering the pieces once ----------

  renderPieces() {
    const { cols, rows } = this.gen;
    const nw = this.img.naturalWidth, nh = this.img.naturalHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const boardPx = Math.max(this.boardWrap.clientWidth, this.boardWrap.clientHeight) * dpr;
    // Big enough to look sharp on the board and in the tray, without using too much memory.
    const natCell = Math.min(nw / cols, nh / rows);
    let f = Math.max(170 / natCell, boardPx / Math.max(nw, nh));
    f = Math.min(f, 2, Math.sqrt(4.5e6 / (nw * nh)));
    this.W = nw * f;
    this.H = nh * f;
    this.cw = this.W / cols;
    this.ch = this.H / rows;
    this.s = Math.min(this.cw, this.ch);
    this.m = Math.ceil(TAB_REACH * this.s);

    this.pieces = [];
    for (let i = 0; i < this.total; i++) {
      const { row, col } = pieceEdges(this.gen, i);
      const c = document.createElement('canvas');
      c.width = Math.ceil(this.cw + 2 * this.m);
      c.height = Math.ceil(this.ch + 2 * this.m);
      c.className = 'jig-piece';
      const ctx = c.getContext('2d');
      ctx.translate(this.m - col * this.cw, this.m - row * this.ch);
      ctx.save();
      this.tracePiece(ctx, i);
      ctx.clip();
      ctx.drawImage(this.img, 0, 0, this.W, this.H);
      ctx.restore();
      // a soft outline so the shape reads clearly
      this.tracePiece(ctx, i);
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = Math.max(1.5, this.s * 0.014);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = Math.max(0.75, this.s * 0.006);
      ctx.stroke();
      c.dataset.piece = i;
      this.pieces.push(c);
    }
  }

  /** Outline of piece i in puzzle coordinates (clockwise). */
  tracePiece(ctx, i) {
    const e = pieceEdges(this.gen, i);
    const { cw, ch, s } = this;
    const x0 = e.col * cw, y0 = e.row * ch, x1 = x0 + cw, y1 = y0 + ch;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    emit(ctx, edgeCommands(e.top, cw, s), (u, v) => [x0 + u, y0 + v], false);
    emit(ctx, edgeCommands(e.right, ch, s), (u, v) => [x1 + v, y0 + u], false);
    emit(ctx, edgeCommands(e.bottom, cw, s), (u, v) => [x0 + u, y1 + v], true);
    emit(ctx, edgeCommands(e.left, ch, s), (u, v) => [x0 + v, y0 + u], true);
    ctx.closePath();
  }

  // ---------- layout ----------

  layout() {
    if (!this.pieces) return;
    // Board: as big as fits, keeping the photo's shape.
    const aw = this.boardWrap.clientWidth, ah = this.boardWrap.clientHeight;
    const k = Math.min(aw / this.W, ah / this.H);
    this.k = k;
    const bw = Math.floor(this.W * k), bh = Math.floor(this.H * k);
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.dpr = dpr;
    this.boardCanvas.style.width = bw + 'px';
    this.boardCanvas.style.height = bh + 'px';
    this.boardCanvas.width = Math.round(bw * dpr);
    this.boardCanvas.height = Math.round(bh * dpr);
    this.drawBoard();

    // Tray: as many slots as fit; each slot shows the piece at least as big as on the board.
    const tw = this.slots.clientWidth, th = this.slots.clientHeight;
    const pieceW = this.cw + 2 * this.m, pieceH = this.ch + 2 * this.m;
    const onBoard = Math.max(pieceW, pieceH) * k;
    const target = Math.min(140, Math.max(80, onBoard * 0.95));
    const cols = Math.max(2, Math.floor(tw / target));
    const rows = Math.max(1, Math.floor(th / target));
    this.slotSize = Math.floor(Math.min(tw / cols, th / rows));
    this.trayCols = cols;
    this.pageSize = cols * rows;
    this.slots.style.gridTemplateColumns = `repeat(${cols}, ${this.slotSize}px)`;
    this.slots.style.gridAutoRows = this.slotSize + 'px';
    const scale = (this.slotSize - 10) / Math.max(pieceW, pieceH);
    for (const c of this.pieces) {
      c.style.width = c.width * scale + 'px';
      c.style.height = c.height * scale + 'px';
    }
    this.renderTray();
  }

  drawBoard() {
    const ctx = this.boardCanvas.getContext('2d');
    const css = getComputedStyle(document.documentElement);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.boardCanvas.width, this.boardCanvas.height);
    const t = this.k * this.dpr;
    ctx.setTransform(t, 0, 0, t, 0, 0);
    ctx.fillStyle = css.getPropertyValue('--board').trim() || '#efe6d6';
    ctx.fillRect(0, 0, this.W, this.H);
    const done = this.placed.size === this.total;
    if (this.ghost && !done) {
      ctx.globalAlpha = 0.28;
      ctx.drawImage(this.img, 0, 0, this.W, this.H);
      ctx.globalAlpha = 1;
    }
    // faint outlines of the empty spots
    if (!done) {
      ctx.strokeStyle = css.getPropertyValue('--board-line').trim() || 'rgba(0,0,0,.25)';
      ctx.lineWidth = 1.2 / t;
      for (let i = 0; i < this.total; i++) {
        if (this.placed.has(i)) continue;
        this.tracePiece(ctx, i);
        ctx.stroke();
      }
    }
    for (const i of this.placed) {
      const { row, col } = pieceEdges(this.gen, i);
      ctx.drawImage(this.pieces[i], col * this.cw - this.m, row * this.ch - this.m);
    }
    if (done) ctx.drawImage(this.img, 0, 0, this.W, this.H); // seamless finished picture
    if (this.hintPiece != null && this.hintOn) {
      this.tracePiece(ctx, this.hintPiece);
      ctx.fillStyle = 'rgba(255, 170, 0, 0.45)';
      ctx.fill();
      ctx.strokeStyle = '#d9480f';
      ctx.lineWidth = 5 / t;
      ctx.stroke();
    }
  }

  // ---------- tray ----------

  trayPieces() {
    return this.gen.order.filter((i) => !this.placed.has(i) && (!this.edgesOnly || isEdgePiece(this.gen, i)));
  }

  renderTray() {
    const list = this.trayPieces();
    const pages = Math.max(1, Math.ceil(list.length / this.pageSize));
    this.page = Math.min(this.page, pages - 1);
    const start = this.page * this.pageSize;
    const shown = list.slice(start, start + this.pageSize);
    this.slots.replaceChildren(...shown.map((i) => {
      const slot = h('button', {
        class: 'jig-slot' + (this.selected === i ? ' selected' : ''),
        'aria-label': 'Puzzle piece' + (this.selected === i ? ' (chosen)' : ''),
        'aria-pressed': this.selected === i ? 'true' : 'false',
      }, this.pieces[i]);
      this.setupSlotInput(slot, i);
      return slot;
    }));
    const finished = this.placed.size === this.total;
    if (!list.length) {
      this.slots.append(h('p', { class: 'jig-empty' }, finished
        ? 'Finished! 🎉'
        : 'All the edge pieces are done! Tap “Show all pieces”.'));
    }
    this.edgeBtn.hidden = finished;
    this.pageLabel.textContent = finished ? '' : list.length > shown.length
      ? `${this.edgesOnly ? 'Edge pieces' : 'Pieces'} ${start + 1}–${start + shown.length} of ${list.length}`
      : `${list.length} ${this.edgesOnly ? 'edge ' : ''}piece${list.length === 1 ? '' : 's'} left`;
    this.prevBtn.disabled = this.page === 0;
    this.nextBtn.disabled = this.page >= pages - 1;
    this.prevBtn.style.visibility = this.nextBtn.style.visibility = pages > 1 ? '' : 'hidden';
    this.edgeBtn.textContent = this.edgesOnly ? 'Show all pieces' : 'Edge pieces only';
    this.edgeBtn.setAttribute('aria-pressed', String(this.edgesOnly));
  }

  turnPage(d) {
    this.page += d;
    this.renderTray();
  }

  toggleEdges() {
    this.edgesOnly = !this.edgesOnly;
    this.page = 0;
    this.renderTray();
  }

  select(i) {
    this.selected = this.selected === i ? null : i;
    this.wrongTries = 0;
    this.clearHint();
    this.renderTray();
    this.updateStatus();
  }

  updateStatus() {
    const n = this.placed.size, total = this.total;
    let msg;
    if (n === total) msg = 'All done — well done!';
    else if (this.selected != null) msg = 'Now tap where this piece goes on the picture.';
    else if (n === 0) msg = 'Tap a piece, then tap where it goes. You can also drag it.';
    else msg = `${n} of ${total} pieces placed. Tap a piece to choose it.`;
    this.statusText.textContent = msg;
    this.hintBtn.hidden = this.selected == null;
  }

  // ---------- input ----------

  setupSlotInput(slot, i) {
    slot.addEventListener('pointerdown', (e) => {
      if (e.button > 0) return;
      e.preventDefault();
      const startX = e.clientX, startY = e.clientY;
      slot.setPointerCapture?.(e.pointerId);
      let dragging = false;
      const move = (ev) => {
        if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 10) {
          dragging = true;
          this.beginDrag(i, slot);
        }
        if (dragging) this.moveDrag(ev.clientX, ev.clientY);
      };
      const up = (ev) => {
        slot.removeEventListener('pointermove', move);
        slot.removeEventListener('pointerup', up);
        slot.removeEventListener('pointercancel', cancel);
        if (dragging) this.dropDrag(ev.clientX, ev.clientY);
        else this.select(i);
      };
      const cancel = () => {
        slot.removeEventListener('pointermove', move);
        slot.removeEventListener('pointerup', up);
        slot.removeEventListener('pointercancel', cancel);
        this.endDrag();
      };
      slot.addEventListener('pointermove', move);
      slot.addEventListener('pointerup', up);
      slot.addEventListener('pointercancel', cancel);
    });
    // keyboard / switch access
    slot.addEventListener('click', (e) => { if (e.detail === 0) this.select(i); });
  }

  setupBoardInput() {
    let down = null;
    this.boardCanvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
    this.boardCanvas.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 20) { down = null; return; }
      down = null;
      if (this.placed.size === this.total) return;
      if (this.selected == null) {
        this.statusText.textContent = 'First tap a piece in the tray, then tap here.';
        this.flash(this.tray);
        return;
      }
      this.tryPlace(this.selected, e.clientX, e.clientY);
    });
  }

  beginDrag(i, slot) {
    this.endDrag();
    this.clearHint();
    const src = this.pieces[i];
    // shown at board size (but never tiny), centred under the finger
    const scale = Math.max(this.k, 64 / Math.max(src.width, src.height));
    const c = document.createElement('canvas');
    c.width = src.width;
    c.height = src.height;
    c.getContext('2d').drawImage(src, 0, 0);
    c.className = 'jig-drag';
    c.style.width = src.width * scale + 'px';
    c.style.height = src.height * scale + 'px';
    document.body.append(c);
    this.drag = { i, el: c, slot, w: src.width * scale, h: src.height * scale };
    slot.classList.add('dragging');
  }

  moveDrag(x, y) {
    if (!this.drag) return;
    this.drag.el.style.transform = `translate(${x - this.drag.w / 2}px, ${y - this.drag.h / 2}px)`;
  }

  dropDrag(x, y) {
    if (!this.drag) return;
    const { i } = this.drag;
    const r = this.boardCanvas.getBoundingClientRect();
    const pad = 30;
    const overBoard = x > r.left - pad && x < r.right + pad && y > r.top - pad && y < r.bottom + pad;
    this.endDrag();
    if (overBoard) this.tryPlace(i, x, y);
  }

  endDrag() {
    if (!this.drag) return;
    this.drag.el.remove();
    this.drag.slot.classList.remove('dragging');
    this.drag = null;
  }

  /** (x, y) in screen pixels. Places the piece if it's close enough to its home. */
  tryPlace(i, x, y) {
    const r = this.boardCanvas.getBoundingClientRect();
    const px = (x - r.left) / this.k, py = (y - r.top) / this.k;
    const { row, col } = pieceEdges(this.gen, i);
    const cx = (col + 0.5) * this.cw, cy = (row + 0.5) * this.ch;
    const distScreen = Math.hypot(px - cx, py - cy) * this.k;
    const tolerance = Math.max(0.75 * Math.max(this.cw, this.ch) * this.k, 34);
    if (distScreen <= tolerance) {
      this.place(i);
    } else {
      this.wrongTries++;
      this.selected = i;
      this.renderTray();
      this.updateStatus();
      this.statusText.textContent = this.wrongTries >= 2
        ? 'Not quite. Tap “Show me where” if you’d like a little help.'
        : 'Not quite — try another spot.';
    }
  }

  place(i) {
    this.placed.add(i);
    this.selected = null;
    this.wrongTries = 0;
    this.clearHint();
    this.save();
    this.drawBoard();
    this.renderTray();
    this.updateStatus();
    if (navigator.vibrate) navigator.vibrate(15);
    if (this.placed.size === this.total) setTimeout(() => this.win(true), 350);
  }

  showHint() {
    if (this.selected == null) return;
    this.hintPiece = this.selected;
    let blinks = 0;
    clearTimeout(this.hintTimer);
    const step = () => {
      this.hintOn = blinks % 2 === 0;
      this.drawBoard();
      if (++blinks < 7) this.hintTimer = setTimeout(step, 450);
      else { this.hintOn = true; this.drawBoard(); }
    };
    step();
    this.statusText.textContent = 'It goes in the orange spot. Tap there.';
  }

  clearHint() {
    if (this.hintPiece == null) return;
    clearTimeout(this.hintTimer);
    this.hintPiece = null;
    this.hintOn = false;
    this.drawBoard();
  }

  flash(el) {
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
  }

  // ---------- saving ----------

  save() {
    store.writeSave(this.code, {
      game: 'jigsaw',
      title: `Jigsaw — ${this.photo.title}`,
      progress: `${this.placed.size} of ${this.total} pieces`,
      done: this.placed.size === this.total,
      state: { placed: [...this.placed] },
    });
  }

  // ---------- top bar actions ----------

  peek() {
    const close = () => overlay.remove();
    const overlay = h('div', { class: 'overlay peek', onclick: close },
      h('img', { src: this.photo.src, alt: this.photo.title }),
      h('button', { class: 'btn btn-primary', onclick: close }, 'Close picture'),
    );
    document.body.append(overlay);
  }

  share() {
    openShare(this.code, 'this jigsaw puzzle', this.photo.own
      ? 'Note: this is one of your own photos, so the puzzle will only open on this device.'
      : '');
  }

  options() {
    showDialog({
      title: 'Options',
      body: h('p', { class: 'note' }, `${this.total} pieces · ${this.placed.size} placed`),
      className: 'dialog-menu',
      buttons: [
        { label: this.ghost ? 'Hide faint picture on board' : 'Show faint picture on board', onclick: () => {
          this.ghost = !this.ghost;
          store.setSetting('jigsawGhost', this.ghost);
          this.drawBoard();
        } },
        { label: this.edgesOnly ? 'Show all pieces in the tray' : 'Show only edge pieces in the tray', onclick: () => this.toggleEdges() },
        { label: 'Change number of pieces', onclick: () => choosePieces(this.photo) },
        { label: 'Choose a different photo', onclick: jigsawGallery },
        { label: 'Start this puzzle again', onclick: async () => {
          if (await confirmDialog('Start again?', 'All the pieces go back in the tray.', 'Start again')) {
            this.placed.clear();
            this.selected = null;
            this.page = 0;
            this.save();
            this.drawBoard();
            this.renderTray();
            this.updateStatus();
          }
        } },
        { label: 'Close', kind: 'btn-primary' },
      ],
    });
  }

  win(fresh) {
    this.drawBoard();
    this.updateStatus();
    showDialog({
      title: fresh ? 'You did it! 🎉' : 'This puzzle is finished',
      className: 'dialog-win',
      body: h('div', {},
        h('p', {}, `All ${this.total} pieces are in place.`),
        this.photo.caption && h('p', { class: 'caption' }, this.photo.caption),
      ),
      buttons: [
        { label: 'Look at the picture' },
        { label: 'Same photo, new puzzle', onclick: () => startNew(this.photo, this.puzzle.pieces) },
        { label: 'Choose another photo', onclick: jigsawGallery },
        { label: 'Home', kind: 'btn-primary', onclick: () => window.goHome() },
      ],
    });
  }
}

/** Draw edge commands forwards or backwards, mapping edge space to puzzle space. */
function emit(ctx, cmds, map, reverse) {
  if (!reverse) {
    for (const c of cmds) {
      if (c[0] === 'L') ctx.lineTo(...map(c[1], c[2]));
      else ctx.bezierCurveTo(...map(c[1], c[2]), ...map(c[3], c[4]), ...map(c[5], c[6]));
    }
    return;
  }
  // build segments with their start points, then walk them backwards
  const segs = [];
  let prev = [0, 0];
  for (const c of cmds) {
    const end = c[0] === 'L' ? [c[1], c[2]] : [c[5], c[6]];
    segs.push({ c, start: prev });
    prev = end;
  }
  for (let k = segs.length - 1; k >= 0; k--) {
    const { c, start } = segs[k];
    if (c[0] === 'L') ctx.lineTo(...map(...start));
    else ctx.bezierCurveTo(...map(c[3], c[4]), ...map(c[1], c[2]), ...map(...start));
  }
}
