// Silginin şablon üzerindeki kısımlarını şablona bağla ki şablon taşınınca, dönünce ve büyüyünce silinen kısım da onunla gitsin.
// Şablona bağlı silgi parçası {pts: [s, t, ...], rs: [...], k} biçimindedir.
// pts şablonun st koordinatıdır, rs yarıçapın s birimindeki değeridir, k bağlandığı andaki genişlik/yükseklik oranıdır.
import * as THREE from 'three';
import { decalFrame } from './paint.js';

// Şablon gölgelendiricisindeki decalUv ile aynı hesabı yap. Yüzeyin arkasındaki noktalarda null döndür.
export function decalSt(it, p) {
  const f = decalFrame(it);
  const d = new THREE.Vector3(p[0] - it.center[0], p[1] - it.center[1], p[2] - it.center[2]);
  const lx = d.dot(f.x), ly = d.dot(f.y), lz = d.dot(f.z);
  const w = it.width, h = it.width * it.aspect;
  if (!it.wrap) {
    if (Math.abs(lz) > 0.5 * Math.max(w, h)) return null;
    return [lx / w + 0.5, ly / h + 0.5];
  }
  const R = it.wrapRadius || 0.05;
  const qx = lx, qy = lz + R;
  const rr = Math.hypot(qx, qy);
  if (rr < R * 0.35 || rr > R * 2.2) return null;
  return [Math.atan2(qx, qy) * R / w + 0.5, ly / h + 0.5];
}

function segDist(p, a, b) {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
  const apx = p[0] - a[0], apy = p[1] - a[1], apz = p[2] - a[2];
  const l2 = abx * abx + aby * aby + abz * abz;
  const h = l2 > 0 ? Math.max(0, Math.min(1, (apx * abx + apy * aby + apz * abz) / l2)) : 0;
  return Math.hypot(apx - abx * h, apy - aby * h, apz - abz * h);
}

function strokeNear(it, p, r) {
  const n = it.r.length;
  const at = (i) => [it.p[i * 3], it.p[i * 3 + 1], it.p[i * 3 + 2]];
  if (n === 1) return Math.hypot(p[0] - it.p[0], p[1] - it.p[1], p[2] - it.p[2]) <= it.r[0] + r;
  for (let i = 0; i < n - 1; i++) {
    if (segDist(p, at(i), at(i + 1)) <= Math.max(it.r[i], it.r[i + 1]) + r) return true;
  }
  return false;
}

// Silginin yarıçapı içinde şablonda mürekkepli piksel varsa true döndür.
function inkWithin(it, st, r, textures) {
  const rs = r / it.width, rt = r / (it.width * it.aspect);
  for (let k = 0; k < 9; k++) {
    const a = (k / 8) * Math.PI * 2, m = k === 8 ? 0 : 0.8;
    const s = st[0] + Math.cos(a) * rs * m, t = st[1] + Math.sin(a) * rt * m;
    if (s < 0 || t < 0 || s > 1 || t > 1) continue;
    if (textures.alphaAt(it.source, s, t) > 0.1) return true;
  }
  return false;
}

// Silgi noktasının altında en üstte duran öğeyi bul. Şablonda yalnızca mürekkepli piksel sayılır.
function topmostAt(items, before, p, r, textures) {
  for (let i = before - 1; i >= 0; i--) {
    const it = items[i];
    if (it.type === 'stroke') {
      if (strokeNear(it, p, r * 0.5)) return null;
    } else if (it.type === 'decal') {
      const st = decalSt(it, p);
      if (st && inkWithin(it, st, r, textures)) return it;
    }
  }
  return null;
}

// Silgi çizgisini şablona düşen ve serbest kalan parçalara ayır.
// Serbest parçalar vücuttaki mürekkebi silmeye devam eder, şablona düşenler şablonun silgi listesine eklenir.
export function bindEraser(items, eraser, textures) {
  const index = items.indexOf(eraser);
  const n = eraser.r.length;
  const owners = [];
  for (let i = 0; i < n; i++) {
    const p = [eraser.p[i * 3], eraser.p[i * 3 + 1], eraser.p[i * 3 + 2]];
    owners.push(topmostAt(items, index, p, eraser.r[i], textures));
  }
  if (!owners.some(Boolean)) return null;

  const world = [];
  const parts = new Map();
  let current = null, currentOwner;
  for (let i = 0; i < n; i++) {
    const owner = owners[i];
    if (!current || owner !== currentOwner) {
      current = { owner, idx: [] };
      currentOwner = owner;
      if (owner) {
        if (!parts.has(owner)) parts.set(owner, []);
        parts.get(owner).push(current);
      } else {
        world.push(current);
      }
    }
    current.idx.push(i);
  }

  const worldItems = world.map((g) => ({
    type: 'stroke', color: eraser.color, erase: true,
    p: g.idx.flatMap((i) => [eraser.p[i * 3], eraser.p[i * 3 + 1], eraser.p[i * 3 + 2]]),
    n: g.idx.flatMap((i) => [eraser.n[i * 3], eraser.n[i * 3 + 1], eraser.n[i * 3 + 2]]),
    r: g.idx.map((i) => eraser.r[i]),
  }));

  const replaced = new Map();
  for (const [decal, groups] of parts) {
    const add = [];
    for (const g of groups) {
      const pts = [], rs = [];
      for (const i of g.idx) {
        const st = decalSt(decal, [eraser.p[i * 3], eraser.p[i * 3 + 1], eraser.p[i * 3 + 2]]);
        if (!st) continue;
        pts.push(st[0], st[1]);
        rs.push(eraser.r[i] / decal.width);
      }
      if (rs.length) add.push({ pts, rs, k: 1 / decal.aspect });
    }
    replaced.set(decal, { ...decal, erase: [...(decal.erase || []), ...add] });
  }

  const out = [];
  for (const it of items) {
    if (it === eraser) out.push(...worldItems);
    else out.push(replaced.get(it) || it);
  }
  return out;
}

// Şablon görselinden bağlı silgi parçalarını çıkarılmış bir kopya üret.
export function erasedCanvas(base, erase) {
  const W = base.width, H = base.height;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.drawImage(base, 0, 0);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.strokeStyle = '#000';
  ctx.fillStyle = '#000';
  ctx.lineCap = 'round';
  for (const part of erase) {
    // Yarıçapı s yönünde W, t yönünde H piksele çevir; dikey ölçekle elipsi dairesel çizgiye indir.
    const ky = (part.k * H) / W;
    ctx.save();
    ctx.scale(1, ky);
    const x = (i) => part.pts[i * 2] * W;
    const y = (i) => ((1 - part.pts[i * 2 + 1]) * H) / ky;
    const count = part.rs.length;
    if (count === 1) {
      ctx.beginPath();
      ctx.arc(x(0), y(0), part.rs[0] * W, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < count - 1; i++) {
      ctx.lineWidth = (part.rs[i] + part.rs[i + 1]) * W;
      ctx.beginPath();
      ctx.moveTo(x(i), y(i));
      ctx.lineTo(x(i + 1), y(i + 1));
      ctx.stroke();
    }
    ctx.restore();
  }
  return c;
}
