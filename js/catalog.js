import { BUILT_IN } from './templates.js';
import { INK_COLORS } from './constants.js';
import { storage } from './storage.js';
import { imageKey } from './fileformat.js';
import { t, locale } from './i18n.js';
import { loadImageFile, openUploadEditor, readSvg } from './upload.js';

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of children) if (c != null) e.append(c);
  return e;
}

const number = (n) => (n ? 'No. ' + String(n).padStart(2, '0') : t('catalog.uploaded'));

export class Catalog {
  constructor(root, { textures, onPlace }) {
    this.root = root;
    this.textures = textures;
    this.onPlace = onPlace;
    this.tab = 'catalog';
    this.returnFocus = null;
    this.category = null;
    this.query = '';
    this.uploads = [];
    this.selected = null;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-labelledby', 'catalog-title');
    this.root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close();
      else if (e.key === 'Tab') this._trapTab(e);
    });
    this._build();
    window.addEventListener('langchange', () => {
      this._build();
      if (this.isOpen) this.render();
    });
  }

  _build() {
    this.root.innerHTML = '';
    this.tabsEl = el('nav', { class: 'tabs', 'aria-label': t('catalog.sections') });
    for (const id of ['catalog', 'upload']) {
      this.tabsEl.append(el('button', {
        type: 'button', 'data-tab': id,
        onclick: () => { this.tab = id; this.category = null; this.render(); },
      }, t('catalog.tab.' + id)));
    }
    this.chipsEl = el('div', { class: 'chips' });
    this.searchEl = el('input', {
      type: 'search', class: 'search', placeholder: t('catalog.search'), 'aria-label': t('catalog.searchAria'),
      value: this.query,
      oninput: (e) => { this.query = e.target.value.trim().toLocaleLowerCase(locale()); this.renderGrid(); },
    });
    this.gridEl = el('ul', { class: 'grid' });
    this.detailEl = el('aside', { class: 'detail', 'aria-live': 'polite' });
    this.closeBtn = el('button', { class: 'btn ghost', type: 'button', onclick: () => this.close() }, t('catalog.close'));
    this.root.append(
      el('div', { class: 'catalog-sheet', tabindex: '-1' },
        el('header', { class: 'catalog-head' },
          el('div', {}, el('p', { class: 'eyebrow' }, t('catalog.eyebrow')), el('h2', { id: 'catalog-title' }, t('catalog.title'))),
          this.closeBtn),
        el('div', { class: 'catalog-tools' }, this.tabsEl, this.chipsEl, this.searchEl),
        el('div', { class: 'catalog-body' }, this.gridEl, this.detailEl)));
  }

  _trapTab(e) {
    const items = [...this.root.querySelectorAll('button, input, [tabindex]:not([tabindex="-1"])')]
      .filter((x) => !x.disabled && x.offsetParent !== null && !x.classList.contains('visually-hidden'));
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || !this.root.contains(document.activeElement))) {
      e.preventDefault(); last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault(); first.focus();
    }
  }

  async open() {
    this.returnFocus = document.activeElement;
    this.uploads = (await storage.listUploads()).sort((a, b) => (b.created || '').localeCompare(a.created || ''));
    this.root.hidden = false;
    document.body.classList.add('catalog-open');
    this.render();
    this.root.querySelector('.catalog-sheet').focus({ preventScroll: true });
  }

  // Yerleştirme için kapanırken odağı düğmeye geri verme ki Enter kataloğu yeniden açmasın.
  close(restoreFocus = true) {
    if (this.root.hidden) return;
    this.root.hidden = true;
    document.body.classList.remove('catalog-open');
    if (restoreFocus && this.returnFocus && this.returnFocus.focus) this.returnFocus.focus({ preventScroll: true });
    else if (document.activeElement) document.activeElement.blur();
  }

  get isOpen() { return !this.root.hidden; }

  _entries() {
    const builtIn = BUILT_IN.map((tpl, i) => ({
      source: 'builtin:' + tpl.id, name: t('tpl.' + tpl.id), category: tpl.category, kind: tpl.kind, cm: tpl.cm,
      wrap: !!tpl.wrap, number: i + 1,
    }));
    const uploads = this.uploads.map((u) => ({
      source: u.imageKey, name: u.name || t('catalog.untitledImage'), category: 'uploaded', kind: 'upload', cm: 6,
      wrap: false, uploadId: u.id,
    }));
    return this.tab === 'upload' ? uploads : builtIn;
  }

  render() {
    for (const b of this.tabsEl.children) b.setAttribute('aria-pressed', String(b.dataset.tab === this.tab));
    const cats = [...new Set(this._entries().map((e) => e.category))];
    this.chipsEl.innerHTML = '';
    if (cats.length > 1) {
      for (const c of [null, ...cats]) {
        this.chipsEl.append(el('button', {
          type: 'button', class: 'chip', 'aria-pressed': String(this.category === c),
          onclick: () => { this.category = c; this.render(); },
        }, c ? t('cat.' + c) : t('catalog.allCategories')));
      }
    }
    this.renderGrid();
  }

  renderGrid() {
    let list = this._entries();
    if (this.category) list = list.filter((e) => e.category === this.category);
    if (this.query) list = list.filter((e) => e.name.toLocaleLowerCase(locale()).includes(this.query));
    this.gridEl.innerHTML = '';
    if (this.tab === 'upload') this.gridEl.append(this._uploadCard());
    for (const e of list) this.gridEl.append(this._card(e));
    if (!list.length && this.tab !== 'upload') this.gridEl.append(el('li', { class: 'empty' }, t('catalog.empty')));
    if (this.tab === 'catalog') this.gridEl.append(this._addOwnCard());
    const keep = this.selected && list.find((e) => e.source === this.selected.source);
    this._showDetail(keep || list[0] || null);
  }

  _card(e) {
    const img = el('img', { alt: '', loading: 'lazy', decoding: 'async' });
    this.textures.previewUrl(e.source).then((u) => { if (u) img.src = u; });
    const btn = el('button', { type: 'button', class: 'card', 'data-source': e.source, onclick: () => this._showDetail(e) },
      el('span', { class: 'card-no' }, number(e.number)),
      el('span', { class: 'card-art' }, img),
      el('span', { class: 'card-name' }, e.name),
      el('span', { class: 'card-meta' }, t('cat.' + e.category)));
    return el('li', {}, btn);
  }

  _addOwnCard() {
    return el('li', { class: 'add-own' },
      el('p', { class: 'card-no' }, t('upload.own')),
      el('button', { type: 'button', class: 'btn', onclick: () => { this.tab = 'upload'; this.category = null; this.render(); } }, t('catalog.addOwn')),
      el('p', { class: 'hint' }, t('catalog.addOwnHint')));
  }

  async _addUpload(mime, bytes, name) {
    const key = imageKey(bytes);
    await this.textures.registerImage(key, { mime, name, bytes });
    const upload = { id: key, imageKey: key, name, created: new Date().toISOString() };
    await storage.putUpload(upload);
    this.uploads = [upload, ...this.uploads.filter((u) => u.id !== key)];
    this.selected = { source: key };
    this.tab = 'upload';
    this.render();
  }

  _uploadCard() {
    const status = el('p', { class: 'upload-status', role: 'status' });
    const file = el('input', {
      type: 'file', accept: 'image/png,image/jpeg,image/webp,image/svg+xml', class: 'visually-hidden', id: 'upload-file',
      onchange: async (ev) => {
        const f = ev.target.files[0];
        ev.target.value = '';
        if (!f) return;
        const name = f.name.replace(/\.[^.]+$/, '');
        try {
          if (f.type === 'image/svg+xml') {
            const { mime, bytes } = await readSvg(f);
            await this._addUpload(mime, bytes, name);
            return;
          }
          const img = await loadImageFile(f);
          for (const b of this.gridEl.querySelectorAll('.card')) b.setAttribute('aria-current', 'false');
          openUploadEditor(this.detailEl, f, img, {
            defaultName: name,
            onDone: ({ mime, bytes }, finalName) => this._addUpload(mime, bytes, finalName),
            onCancel: () => this.render(),
          });
        } catch (err) {
          status.textContent = t('upload.failed', { msg: err.message });
        }
      },
    });
    return el('li', { class: 'upload-card' },
      el('p', { class: 'card-no' }, t('upload.own')),
      el('label', { class: 'btn', for: 'upload-file' }, t('upload.choose')),
      file,
      el('p', { class: 'hint' }, t('upload.hint')),
      status);
  }

  _markSelected() {
    for (const b of this.gridEl.querySelectorAll('.card')) {
      b.setAttribute('aria-current', String(!!this.selected && b.dataset.source === this.selected.source));
    }
  }

  _showDetail(e) {
    this.selected = e;
    this._markSelected();
    const d = this.detailEl;
    d.innerHTML = '';
    if (!e) {
      d.append(el('p', { class: 'hint' }, t('catalog.pick')));
      return;
    }
    const img = el('img', { alt: e.name });
    this.textures.previewUrl(e.source).then((u) => { if (u) img.src = u; });
    const isUpload = e.kind === 'upload';
    let color = INK_COLORS[0].value;
    let original = isUpload;

    const swatches = el('div', { class: 'swatches', role: 'radiogroup', 'aria-label': t('brush.inkAria') });
    const paintSwatches = () => {
      for (const s of swatches.children) s.setAttribute('aria-checked', String(s.dataset.value === color));
    };
    for (const c of INK_COLORS) {
      swatches.append(el('button', {
        type: 'button', class: 'swatch', role: 'radio', 'data-value': c.value, title: t(c.key), 'aria-label': t(c.key),
        style: `--c:${c.value}`, onclick: () => { color = c.value; paintSwatches(); },
      }));
    }
    paintSwatches();
    const originalBox = el('input', { type: 'checkbox', id: 'detail-original', checked: original });
    const colorRow = el('div', { class: 'field' }, el('span', { class: 'field-label' }, t('catalog.ink')), swatches);
    const syncOriginal = () => { colorRow.hidden = original; };
    originalBox.addEventListener('change', () => { original = originalBox.checked; syncOriginal(); });
    syncOriginal();

    const place = el('button', {
      type: 'button', class: 'btn primary',
      onclick: () => {
        this.close(false);
        this.onPlace({ source: e.source, width: e.cm / 100, color, original, wrap: e.wrap });
      },
    }, t('catalog.place'));

    d.append(...[
      el('div', { class: 'detail-art' }, img),
      el('p', { class: 'eyebrow' }, number(e.number)),
      el('h3', {}, e.name),
      el('dl', { class: 'facts' },
        el('dt', {}, t('catalog.category')), el('dd', {}, t('cat.' + e.category)),
        el('dt', {}, t('catalog.kind')), el('dd', {}, t('kind.' + e.kind)),
        el('dt', {}, t('catalog.startWidth')), el('dd', {}, e.cm + ' cm'),
        e.wrap ? el('dt', {}, t('catalog.placement')) : null, e.wrap ? el('dd', {}, t('catalog.wraps')) : null),
      isUpload ? el('label', { class: 'check', for: 'detail-original' }, originalBox, t('decal.original')) : null,
      colorRow,
      place,
      el('p', { class: 'hint' }, t('catalog.afterPlace')),
    ].filter(Boolean));
    if (isUpload) {
      d.append(el('button', {
        type: 'button', class: 'btn ghost danger',
        onclick: async () => {
          if (!confirm(t('catalog.removeConfirm', { name: e.name }))) return;
          await storage.deleteUpload(e.uploadId);
          this.uploads = this.uploads.filter((u) => u.id !== e.uploadId);
          this.selected = null;
          this.render();
        },
      }, t('catalog.remove')));
    }
  }
}
