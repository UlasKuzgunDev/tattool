import { storage } from './storage.js';
import { t, locale } from './i18n.js';

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of children) if (c != null) e.append(c);
  return e;
}

export class DraftsDialog {
  constructor(root, { currentId, onOpen, onDeleteCurrent }) {
    this.root = root;
    this.currentId = currentId;
    this.onOpen = onOpen;
    this.onDeleteCurrent = onDeleteCurrent;
    this.returnFocus = null;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'drafts-title');
    root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close();
      else if (e.key === 'Tab') this._trapTab(e);
    });
    root.addEventListener('pointerdown', (e) => { if (e.target === root) this.close(); });
    window.addEventListener('langchange', () => { if (this.isOpen) this.render(); });
  }

  get isOpen() { return !this.root.hidden; }

  _trapTab(e) {
    const items = [...this.root.querySelectorAll('button')].filter((x) => !x.disabled && x.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  async open() {
    this.returnFocus = document.activeElement;
    this.root.hidden = false;
    await this.render();
    this.root.querySelector('.catalog-sheet').focus({ preventScroll: true });
  }

  close(restoreFocus = true) {
    if (this.root.hidden) return;
    this.root.hidden = true;
    if (restoreFocus && this.returnFocus && this.returnFocus.focus) this.returnFocus.focus({ preventScroll: true });
  }

  async render() {
    const drafts = (await storage.listDrafts()).sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
    const current = this.currentId();
    const list = el('ul', { class: 'draft-list' });
    for (const d of drafts) {
      const when = d.updated ? new Date(d.updated).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }) : '';
      const name = d.name || t('doc.placeholder');
      const isCurrent = d.id === current;
      list.append(el('li', { class: 'draft-row' + (isCurrent ? ' is-current' : '') },
        el('div', { class: 'draft-info' },
          el('span', { class: 'draft-name' }, name),
          el('span', { class: 'draft-meta' }, [t('body.' + d.body), (d.count === 1 ? t('drafts.countOne') : t('drafts.count', { n: d.count || 0 })), when].join(' · '))),
        isCurrent
          ? el('span', { class: 'draft-badge' }, t('drafts.current'))
          : el('button', { type: 'button', class: 'btn', onclick: () => { this.close(false); this.onOpen(d.id); } }, t('drafts.open')),
        el('button', {
          type: 'button', class: 'btn ghost danger',
          onclick: async () => {
            if (!confirm(t('drafts.confirmDelete', { name }))) return;
            await storage.deleteDraft(d.id);
            if (isCurrent) this.onDeleteCurrent();
            this.render();
          },
        }, t('drafts.delete'))));
    }
    this.root.innerHTML = '';
    this.root.append(el('div', { class: 'catalog-sheet drafts-sheet', tabindex: '-1' },
      el('header', { class: 'catalog-head' },
        el('div', {}, el('p', { class: 'eyebrow' }, t('top.file')), el('h2', { id: 'drafts-title' }, t('drafts.title'))),
        el('button', { type: 'button', class: 'btn ghost', onclick: () => this.close() }, t('catalog.close'))),
      el('div', { class: 'drafts-body' },
        drafts.length ? list : el('p', { class: 'hint' }, t('drafts.empty')),
        el('p', { class: 'hint' }, t('drafts.note')))));
  }
}
