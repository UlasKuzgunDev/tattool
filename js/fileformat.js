// Biçimin tanımı FORMAT.md ve FORMAT.tr.md dosyalarındadır. Burada değişiklik yaparsan ikisini de güncelle.
import { t } from './i18n.js';
import { BUILT_IN } from './templates.js';

export const MAGIC = 'TATU';
export const FORMAT_VERSION = 1;
export const FILE_EXTENSION = '.tattoo';
export const MIME_TYPE = 'application/x-tattool';

const POSITION_SCALE = 20000; // 0,05 mm adım
const POSITION_OFFSET = [0, 0.9, 0]; // y aralığını int16 sınırına sığdır.
const RADIUS_SCALE = 100000; // 0,01 mm adım
const MAX_UNPACKED = 50 * 1024 * 1024;
const BODIES = ['mannequin', 'female', 'male'];
const HEX = /^#[0-9a-f]{6}$/i;

const round6 = (v) => Math.round(v * 1e6) / 1e6;
const roundArr = (a) => a.map(round6);

async function deflate(bytes) {
  const cs = new CompressionStream('deflate-raw');
  const out = new Response(new Blob([bytes]).stream().pipeThrough(cs));
  return new Uint8Array(await out.arrayBuffer());
}

// Sıkıştırılmış gövdeyi parça parça aç ve MAX_UNPACKED sınırını aşarsa dur.
async function inflate(bytes) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_UNPACKED) {
      await reader.cancel();
      throw new FormatError(t('err.tooLarge'));
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.byteLength; }
  return out;
}

function encodeStroke(item) {
  const n = item.r.length;
  const normalBytes = n * 3 + ((n * 3) % 2);
  const buf = new ArrayBuffer(n * 6 + normalBytes + n * 2);
  const dv = new DataView(buf);
  let o = 0;
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      const q = Math.round((item.p[i * 3 + k] - POSITION_OFFSET[k]) * POSITION_SCALE);
      dv.setInt16(o, Math.max(-32768, Math.min(32767, q)), true); o += 2;
    }
  }
  for (let i = 0; i < n * 3; i++) { dv.setInt8(o, Math.round(item.n[i] * 127)); o += 1; }
  o += normalBytes - n * 3;
  for (let i = 0; i < n; i++) {
    dv.setUint16(o, Math.max(1, Math.min(65535, Math.round(item.r[i] * RADIUS_SCALE))), true); o += 2;
  }
  return new Uint8Array(buf);
}

function decodeStroke(bytes, n, scale, offset, radiusScale) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const p = new Array(n * 3), nr = new Array(n * 3), r = new Array(n);
  let o = 0;
  for (let i = 0; i < n * 3; i++) { p[i] = dv.getInt16(o, true) / scale + offset[i % 3]; o += 2; }
  for (let i = 0; i < n; i++) {
    const x = dv.getInt8(o) / 127, y = dv.getInt8(o + 1) / 127, z = dv.getInt8(o + 2) / 127;
    const l = Math.hypot(x, y, z) || 1;
    nr[i * 3] = x / l; nr[i * 3 + 1] = y / l; nr[i * 3 + 2] = z / l;
    o += 3;
  }
  o += (n * 3) % 2;
  for (let i = 0; i < n; i++) { r[i] = dv.getUint16(o, true) / radiusScale; o += 2; }
  return { p, n: nr, r };
}

// Belgede kullanılan görselleri dosyaya göm, kullanılmayanları atla.
export async function encodeFile(doc, images) {
  const blobs = [];
  const addBlob = (b) => { blobs.push(b); return blobs.length - 1; };
  const used = new Set();
  const items = doc.items.map((it) => {
    if (it.type === 'stroke') {
      return { type: 'stroke', color: it.color, erase: !!it.erase, count: it.r.length, blob: addBlob(encodeStroke(it)) };
    }
    if (it.source.startsWith('image:')) used.add(it.source);
    return {
      type: 'decal', source: it.source,
      center: roundArr(it.center), normal: roundArr(it.normal), up: roundArr(it.up),
      angle: round6(it.angle || 0), width: round6(it.width), aspect: round6(it.aspect),
      wrap: !!it.wrap, wrapRadius: round6(it.wrapRadius || 0.05),
      color: it.color, original: !!it.original,
      ...(it.erase && it.erase.length ? { erase: it.erase.map(encodeErase) } : {}),
    };
  });
  const imageList = [];
  for (const key of used) {
    const img = images.get(key);
    if (!img) continue;
    imageList.push({ key, mime: img.mime, name: img.name || '', blob: addBlob(img.bytes) });
  }
  const json = {
    format: 'tattool', version: FORMAT_VERSION,
    name: doc.name || '', body: doc.body, skin: doc.skin, swimwear: !!doc.swimwear,
    heightCm: doc.heightCm || null, build: doc.build || 'medium', healed: !!doc.healed,
    created: doc.created, modified: new Date().toISOString(),
    view: doc.view ? { position: roundArr(doc.view.position), target: roundArr(doc.view.target) } : null,
    positionScale: POSITION_SCALE, positionOffset: POSITION_OFFSET, radiusScale: RADIUS_SCALE,
    images: imageList, items,
    blobs: blobs.map((b) => ({ length: b.byteLength })),
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const total = 4 + jsonBytes.byteLength + blobs.reduce((a, b) => a + b.byteLength, 0);
  const body = new Uint8Array(total);
  new DataView(body.buffer).setUint32(0, jsonBytes.byteLength, true);
  body.set(jsonBytes, 4);
  let o = 4 + jsonBytes.byteLength;
  for (const b of blobs) { body.set(b, o); o += b.byteLength; }

  const packed = await deflate(body);
  const out = new Uint8Array(8 + packed.byteLength);
  for (let i = 0; i < 4; i++) out[i] = MAGIC.charCodeAt(i);
  out[4] = FORMAT_VERSION;
  out[5] = 1;
  out.set(packed, 8);
  return out;
}

export class FormatError extends Error {}

export async function decodeFile(bytes) {
  if (bytes.byteLength < 12) throw new FormatError(t('err.fileShort'));
  for (let i = 0; i < 4; i++) {
    if (bytes[i] !== MAGIC.charCodeAt(i)) throw new FormatError(t('err.notSketch'));
  }
  const version = bytes[4];
  if (version > FORMAT_VERSION) throw new FormatError(t('err.newerVersion', { v: version }));
  const flags = bytes[5];
  try {
    return await decodeBody(flags & 1 ? await inflate(bytes.subarray(8)) : bytes.subarray(8));
  } catch (err) {
    if (err instanceof FormatError) throw err;
    throw new FormatError(t('err.corrupt'));
  }
}

const round4 = (v) => Math.round(v * 1e4) / 1e4;
const encodeErase = (e) => ({ pts: e.pts.map(round4), rs: e.rs.map(round6), k: round6(e.k) });

function decodeErase(e) {
  if (!e || !Array.isArray(e.pts) || !Array.isArray(e.rs) || e.pts.length !== e.rs.length * 2) return null;
  if (!e.pts.every(Number.isFinite) || !e.rs.every((r) => r > 0) || !(e.k > 0)) return null;
  return { pts: e.pts, rs: e.rs, k: e.k };
}

const isVec3 = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);

async function decodeBody(body) {
  const dv = new DataView(body.buffer, body.byteOffset, body.byteLength);
  const jsonLen = dv.getUint32(0, true);
  if (4 + jsonLen > body.byteLength) throw new FormatError(t('err.corrupt'));
  const json = JSON.parse(new TextDecoder().decode(body.subarray(4, 4 + jsonLen)));
  // Eski adla kaydedilmiş dosyaları da kabul et.
  if (json.format !== 'tattool' && json.format !== 'tattoo-sketch') throw new FormatError(t('err.unknownFormat'));
  const blobs = [];
  let o = 4 + jsonLen;
  for (const b of json.blobs) {
    if (!(b.length >= 0) || o + b.length > body.byteLength) throw new FormatError(t('err.corrupt'));
    blobs.push(body.subarray(o, o + b.length));
    o += b.length;
  }

  const images = json.images.filter((im) => blobs[im.blob])
    .map((im) => ({ key: String(im.key), mime: String(im.mime), name: String(im.name || ''), bytes: blobs[im.blob].slice() }));
  const imageKeys = new Set(images.map((im) => im.key));
  const builtIn = new Set(BUILT_IN.map((b) => 'builtin:' + b.id));
  let skipped = 0;
  const items = [];
  for (const it of json.items) {
    if (it.type === 'stroke') {
      const blob = blobs[it.blob];
      const n = it.count | 0;
      if (!blob || n <= 0 || blob.byteLength < n * 8 + ((n * 3) % 2)) throw new FormatError(t('err.corrupt'));
      const s = decodeStroke(blob, n, json.positionScale, json.positionOffset, json.radiusScale);
      items.push({ type: 'stroke', color: HEX.test(it.color) ? it.color : '#151515', erase: !!it.erase, ...s });
    } else if (it.type === 'decal') {
      if (!builtIn.has(it.source) && !imageKeys.has(it.source)) { skipped++; continue; }
      if (!isVec3(it.center) || !isVec3(it.normal) || !isVec3(it.up) || !(it.width > 0) || !(it.aspect > 0)) {
        throw new FormatError(t('err.corrupt'));
      }
      items.push({
        type: 'decal', source: it.source, center: it.center, normal: it.normal, up: it.up,
        angle: Number(it.angle) || 0, width: it.width, aspect: it.aspect, wrap: !!it.wrap,
        wrapRadius: it.wrapRadius > 0 ? it.wrapRadius : 0.05,
        color: HEX.test(it.color) ? it.color : '#151515', original: !!it.original,
        ...(Array.isArray(it.erase) ? { erase: it.erase.map(decodeErase).filter(Boolean) } : {}),
      });
    }
  }
  const view = json.view && isVec3(json.view.position) && isVec3(json.view.target) ? json.view : null;
  const doc = {
    name: typeof json.name === 'string' ? json.name.slice(0, 80) : '',
    body: BODIES.includes(json.body) ? json.body : 'mannequin',
    skin: HEX.test(json.skin) ? json.skin : null,
    swimwear: json.swimwear !== false,
    heightCm: json.heightCm >= 140 && json.heightCm <= 210 ? Math.round(json.heightCm) : null,
    build: ['thin', 'medium', 'large'].includes(json.build) ? json.build : 'medium',
    healed: json.healed === true,
    created: json.created, modified: json.modified, view, items,
  };
  return { doc, images, skipped };
}

// Paylaşım bağlantısı dosya baytlarını base64url olarak #t= parçasında taşır.
export function toBase64Url(bytes) {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text) {
  const b = text.replace(/-/g, '+').replace(/_/g, '/');
  const s = atob(b + '==='.slice((b.length + 3) % 4));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// Görsel içeriğinden iki FNV-1a 32 bit karmasıyla kısa ve kararlı bir anahtar üret.
export function imageKey(bytes) {
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ bytes.length;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i]; h1 = Math.imul(h1, 0x01000193);
    h2 ^= bytes[bytes.length - 1 - i]; h2 = Math.imul(h2, 0x01000193);
  }
  return 'image:' + (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}
