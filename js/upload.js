import { t } from './i18n.js';

const MAX_SIDE = 2048;
const PREVIEW_SIDE = 560;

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

export function loadImageFile(file) {
  const url = URL.createObjectURL(file);
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error(t('err.imageRead')));
    i.src = url;
  }).finally(() => setTimeout(() => URL.revokeObjectURL(url), 0));
}

function hasTransparency(img) {
  const c = document.createElement('canvas');
  const k = Math.min(1, 256 / Math.max(img.naturalWidth, img.naturalHeight));
  c.width = Math.max(1, Math.round(img.naturalWidth * k));
  c.height = Math.max(1, Math.round(img.naturalHeight * k));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}

// Zemini eşik değerine göre saydam yap ve çizgileri koyulaştır.
// Parlaklığı eşiğin üstündeki pikselleri tamamen sil, eşiğin 0,35 altındakileri olduğu gibi bırak.
function adjust(data, opts) {
  const d = data.data;
  const darken = opts.darken;
  for (let i = 0; i < d.length; i += 4) {
    let a = d[i + 3];
    if (opts.removeBg) {
      const L = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
      const k = Math.min(1, Math.max(0, (opts.cutoff - L) / 0.35));
      a *= k * k * (3 - 2 * k);
    }
    if (darken > 0) {
      a = Math.min(255, a * (1 + 2 * darken));
      d[i] *= 1 - 0.6 * darken; d[i + 1] *= 1 - 0.6 * darken; d[i + 2] *= 1 - 0.6 * darken;
    }
    d[i + 3] = a;
  }
  return data;
}

// Kırpılmış bölgeyi en uzun kenarı maxSide olacak şekilde bir tuvale çiz.
function drawCropped(img, crop, maxSide) {
  const sx = crop.x * img.naturalWidth, sy = crop.y * img.naturalHeight;
  const sw = Math.max(1, crop.w * img.naturalWidth), sh = Math.max(1, crop.h * img.naturalHeight);
  const k = Math.min(1, maxSide / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * k));
  c.height = Math.max(1, Math.round(sh * k));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return { canvas: c, ctx, scaled: k < 1 };
}

const isFullCrop = (c) => c.x <= 0 && c.y <= 0 && c.w >= 1 && c.h >= 1;

// Ayarları tam çözünürlükte uygula. Hiç işlem gerekmeyen fotoğrafı kendi biçiminde sakla ki dosya şişmesin.
export async function processImage(file, img, opts) {
  const touched = opts.removeBg || opts.darken > 0;
  const { canvas, ctx, scaled } = drawCropped(img, opts.crop, MAX_SIDE);
  const photo = file.type === 'image/jpeg' || file.type === 'image/webp';
  if (!touched && photo && !scaled && isFullCrop(opts.crop)) {
    return { mime: file.type, bytes: new Uint8Array(await file.arrayBuffer()) };
  }
  if (touched) ctx.putImageData(adjust(ctx.getImageData(0, 0, canvas.width, canvas.height), opts), 0, 0);
  const mime = !touched && photo ? file.type : 'image/png';
  const blob = await new Promise((res) => canvas.toBlob(res, mime, 0.9));
  return { mime, bytes: new Uint8Array(await blob.arrayBuffer()) };
}

export async function readSvg(file) {
  return { mime: 'image/svg+xml', bytes: new Uint8Array(await file.arrayBuffer()) };
}

// Yüklenecek görseli hazırlama düzenleyicisini kökün içine kur.
export function openUploadEditor(root, file, img, { defaultName, onDone, onCancel }) {
  const opts = { crop: { x: 0, y: 0, w: 1, h: 1 }, removeBg: !hasTransparency(img), cutoff: 0.95, darken: 0 };
  const base = drawCropped(img, { x: 0, y: 0, w: 1, h: 1 }, PREVIEW_SIDE);
  const baseData = base.ctx.getImageData(0, 0, base.canvas.width, base.canvas.height);
  const view = el('canvas', { class: 'upload-preview', width: base.canvas.width, height: base.canvas.height });
  const vctx = view.getContext('2d');
  const work = document.createElement('canvas');
  work.width = base.canvas.width; work.height = base.canvas.height;
  const wctx = work.getContext('2d');

  const render = () => {
    const copy = new ImageData(new Uint8ClampedArray(baseData.data), baseData.width, baseData.height);
    wctx.putImageData(adjust(copy, opts), 0, 0);
    const W = view.width, H = view.height;
    vctx.clearRect(0, 0, W, H);
    vctx.drawImage(work, 0, 0);
    if (!isFullCrop(opts.crop)) {
      const { x, y, w, h } = opts.crop;
      vctx.fillStyle = 'rgba(29, 27, 24, 0.45)';
      vctx.fillRect(0, 0, W, y * H);
      vctx.fillRect(0, (y + h) * H, W, H - (y + h) * H);
      vctx.fillRect(0, y * H, x * W, h * H);
      vctx.fillRect((x + w) * W, y * H, W - (x + w) * W, h * H);
      vctx.setLineDash([6, 4]);
      vctx.strokeStyle = '#b2361e';
      vctx.lineWidth = 1.5;
      vctx.strokeRect(x * W + 0.75, y * H + 0.75, w * W - 1.5, h * H - 1.5);
    }
  };

  let dragFrom = null;
  const rel = (e) => {
    const r = view.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  view.addEventListener('pointerdown', (e) => { view.setPointerCapture(e.pointerId); dragFrom = rel(e); });
  view.addEventListener('pointermove', (e) => {
    if (!dragFrom) return;
    const p = rel(e);
    const x = Math.min(p[0], dragFrom[0]), y = Math.min(p[1], dragFrom[1]);
    const w = Math.abs(p[0] - dragFrom[0]), h = Math.abs(p[1] - dragFrom[1]);
    if (w > 0.02 && h > 0.02) { opts.crop = { x, y, w, h }; render(); }
  });
  view.addEventListener('pointerup', () => { dragFrom = null; });

  const bg = el('input', { type: 'checkbox', id: 'edit-bg', checked: opts.removeBg });
  const cutoff = el('input', { type: 'range', min: '60', max: '100', value: String(opts.cutoff * 100), 'aria-labelledby': 'edit-cutoff-label' });
  const darken = el('input', { type: 'range', min: '0', max: '100', value: '0', 'aria-labelledby': 'edit-darken-label' });
  const cutoffField = el('div', { class: 'field' }, el('span', { class: 'field-label', id: 'edit-cutoff-label' }, t('upload.threshold')), cutoff);
  bg.addEventListener('change', () => { opts.removeBg = bg.checked; cutoffField.hidden = !bg.checked; render(); });
  cutoff.addEventListener('input', () => { opts.cutoff = Number(cutoff.value) / 100; render(); });
  darken.addEventListener('input', () => { opts.darken = Number(darken.value) / 100; render(); });
  cutoffField.hidden = !opts.removeBg;

  const nameIn = el('input', { type: 'text', class: 'line-input', value: defaultName, maxlength: '60', 'aria-label': t('upload.nameAria') });
  const status = el('p', { class: 'upload-status', role: 'status' });
  const add = el('button', {
    type: 'button', class: 'btn primary',
    onclick: async () => {
      add.disabled = true;
      status.textContent = t('upload.processing');
      try {
        await onDone(await processImage(file, img, opts), nameIn.value.trim() || defaultName);
      } catch (err) {
        status.textContent = t('upload.failed', { msg: err.message });
        add.disabled = false;
      }
    },
  }, t('upload.add'));

  root.innerHTML = '';
  root.append(
    el('p', { class: 'eyebrow' }, t('upload.own')),
    el('h3', {}, t('upload.editTitle')),
    el('div', { class: 'upload-stage' }, view),
    el('div', { class: 'field-row' },
      el('p', { class: 'hint' }, t('upload.cropHint')),
      el('button', { type: 'button', class: 'btn ghost', onclick: () => { opts.crop = { x: 0, y: 0, w: 1, h: 1 }; render(); } }, t('upload.cropReset'))),
    el('label', { class: 'check', for: 'edit-bg' }, bg, t('upload.removeBg')),
    cutoffField,
    el('div', { class: 'field' }, el('span', { class: 'field-label', id: 'edit-darken-label' }, t('upload.darken')), darken),
    el('label', { class: 'field' }, el('span', { class: 'field-label' }, t('upload.nameAria')), nameIn),
    el('div', { class: 'button-row' }, add, el('button', { type: 'button', class: 'btn ghost', onclick: onCancel }, t('upload.cancel'))),
    status);
  render();
}
