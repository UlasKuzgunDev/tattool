import * as THREE from 'three';
import { builtInSvg } from './templates.js';
import { storage } from './storage.js';
import { t } from './i18n.js';
import { erasedCanvas } from './eraser.js';

const MAX_SIDE = 2048;

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(t('err.imageOpen')));
    img.src = url;
  });
}

export function svgDataUrl(svg) {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

// Kaynakları "builtin:<id>" ya da "image:<karma>" anahtarıyla dokuya çevir ve önbellekte tut.
export class TextureLibrary {
  constructor(renderer, onLoaded) {
    this.renderer = renderer;
    this.onLoaded = onLoaded;
    this.textures = new Map();
    this.pending = new Map();
    // Görsel kayıtlarının bellekteki kopyasını tut.
    this.images = new Map();
    this.urls = new Map();
  }

  async registerImage(key, record, persist = true) {
    this.images.set(key, record);
    if (persist) await storage.putImage(key, record);
  }

  async imageRecord(key) {
    if (this.images.has(key)) return this.images.get(key);
    const rec = await storage.getImage(key);
    if (rec) this.images.set(key, rec);
    return rec || null;
  }

  async previewUrl(source) {
    if (this.urls.has(source)) return this.urls.get(source);
    let url = null;
    if (source.startsWith('builtin:')) {
      const svg = builtInSvg(source.slice(8));
      if (svg) url = svgDataUrl(svg);
    } else {
      const rec = await this.imageRecord(source);
      if (rec) url = URL.createObjectURL(new Blob([rec.bytes], { type: rec.mime }));
    }
    if (url) this.urls.set(source, url);
    return url;
  }

  // Kaynağın yükseklik/genişlik oranını döndür.
  async aspect(source) {
    const url = await this.previewUrl(source);
    if (!url) return 1;
    const img = await loadImage(url);
    return (img.naturalHeight || 1) / (img.naturalWidth || 1);
  }

  // Bağlı silgi parçaları çıkarılmış dokuyu üret ve silgi listesine göre önbellekte tut.
  erased(source, erase) {
    if (!this.erasedCache) this.erasedCache = new WeakMap();
    const hit = this.erasedCache.get(erase);
    if (hit && hit.source === source) return hit.tex;
    const base = this.get(source);
    if (!base) return null;
    const tex = this._canvasTexture(erasedCanvas(base.image, erase));
    this.erasedCache.set(erase, { source, tex });
    return tex;
  }

  _canvasTexture(canvas) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.premultiplyAlpha = true;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    return tex;
  }

  // Şablon görselinin st noktasındaki saydamlığını 0-1 aralığında döndür. Görsel yüklenmemişse 1 say.
  alphaAt(source, s, t) {
    const tex = this.textures.get(source);
    if (!tex) return 1;
    if (!this.pixels) this.pixels = new Map();
    let px = this.pixels.get(source);
    if (!px) {
      const c = tex.image;
      px = { w: c.width, h: c.height, data: c.getContext('2d').getImageData(0, 0, c.width, c.height).data };
      this.pixels.set(source, px);
    }
    if (s < 0 || t < 0 || s > 1 || t > 1) return 0;
    const x = Math.min(px.w - 1, Math.floor(s * px.w));
    const y = Math.min(px.h - 1, Math.floor((1 - t) * px.h));
    return px.data[(y * px.w + x) * 4 + 3] / 255;
  }

  get(source) {
    const t = this.textures.get(source);
    if (t) return t;
    this.load(source).catch(() => {});
    return null;
  }

  load(source) {
    if (this.textures.has(source)) return Promise.resolve(this.textures.get(source));
    if (this.pending.has(source)) return this.pending.get(source);
    const p = (async () => {
      const url = await this.previewUrl(source);
      if (!url) throw new Error(t('err.sourceMissing', { src: source }));
      const img = await loadImage(url);
      const w0 = img.naturalWidth || MAX_SIDE, h0 = img.naturalHeight || MAX_SIDE;
      const k = MAX_SIDE / Math.max(w0, h0);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w0 * k));
      canvas.height = Math.max(1, Math.round(h0 * k));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      const tex = this._canvasTexture(canvas);
      this.textures.set(source, tex);
      this.pending.delete(source);
      if (this.onLoaded) this.onLoaded(source);
      return tex;
    })();
    this.pending.set(source, p);
    p.catch(() => this.pending.delete(source));
    return p;
  }
}
