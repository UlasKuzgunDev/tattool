// Işın ve en yakın nokta sorgularını düzenli bir ızgarayla hızlandır.

const EPS = 1e-9;

export class Surface {
  constructor(geometry) {
    this.pos = geometry.attributes.position.array;
    this.nor = geometry.attributes.normal.array;
    const canonical = geometry.attributes.uv1;
    this.canonical = canonical ? canonical.array : null;
    if (geometry.index) {
      this.idx = geometry.index.array;
    } else {
      const n = this.pos.length / 3;
      this.idx = new Uint32Array(n);
      for (let i = 0; i < n; i++) this.idx[i] = i;
    }
    this.triCount = this.idx.length / 3;
    this._buildGrid();
    if (this.canonical) this._buildCanonicalGrid();
  }

  _buildGrid() {
    const p = this.pos;
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        if (p[i + k] < min[k]) min[k] = p[i + k];
        if (p[i + k] > max[k]) max[k] = p[i + k];
      }
    }
    for (let k = 0; k < 3; k++) { min[k] -= 1e-4; max[k] += 1e-4; }
    const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
    const targetCells = Math.max(64, this.triCount / 2);
    const edge = Math.cbrt((size[0] * size[1] * size[2]) / targetCells);
    const n = size.map((s) => Math.max(1, Math.ceil(s / edge)));
    this.min = min; this.max = max; this.n = n;
    this.cell = [size[0] / n[0], size[1] / n[1], size[2] / n[2]];

    const counts = new Uint32Array(n[0] * n[1] * n[2] + 1);
    const ranges = new Int32Array(this.triCount * 6);
    const idx = this.idx;
    for (let t = 0; t < this.triCount; t++) {
      const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
      for (let k = 0; k < 3; k++) {
        ranges[t * 6 + k] = this._cellK(Math.min(p[a + k], p[b + k], p[c + k]), k);
        ranges[t * 6 + 3 + k] = this._cellK(Math.max(p[a + k], p[b + k], p[c + k]), k);
      }
      for (let x = ranges[t * 6]; x <= ranges[t * 6 + 3]; x++)
        for (let y = ranges[t * 6 + 1]; y <= ranges[t * 6 + 4]; y++)
          for (let z = ranges[t * 6 + 2]; z <= ranges[t * 6 + 5]; z++)
            counts[this._cellIndex(x, y, z) + 1]++;
    }
    for (let i = 1; i < counts.length; i++) counts[i] += counts[i - 1];
    const list = new Uint32Array(counts[counts.length - 1]);
    const fill = counts.slice();
    for (let t = 0; t < this.triCount; t++) {
      for (let x = ranges[t * 6]; x <= ranges[t * 6 + 3]; x++)
        for (let y = ranges[t * 6 + 1]; y <= ranges[t * 6 + 4]; y++)
          for (let z = ranges[t * 6 + 2]; z <= ranges[t * 6 + 5]; z++)
            list[fill[this._cellIndex(x, y, z)]++] = t;
    }
    this.cellStart = counts;
    this.cellList = list;
    this._stamp = new Uint32Array(this.triCount);
    this._stampId = 0;
  }

  _cellK(v, k) {
    const i = Math.floor((v - this.min[k]) / this.cell[k]);
    return Math.min(this.n[k] - 1, Math.max(0, i));
  }

  _cellIndex(x, y, z) {
    return (z * this.n[1] + y) * this.n[0] + x;
  }

  _newStamp() {
    this._stampId++;
    if (this._stampId === 0xffffffff) { this._stamp.fill(0); this._stampId = 1; }
    return this._stampId;
  }

  // Möller–Trumbore ışın-üçgen testi. Kesişme yoksa -1 döndür, ağırlıkları this._u ve this._v içine yaz.
  _rayTri(o, d, t) {
    const p = this.pos, idx = this.idx;
    const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
    const e1x = p[b] - p[a], e1y = p[b + 1] - p[a + 1], e1z = p[b + 2] - p[a + 2];
    const e2x = p[c] - p[a], e2y = p[c + 1] - p[a + 1], e2z = p[c + 2] - p[a + 2];
    const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < EPS) return -1;
    const inv = 1 / det;
    const tx = o[0] - p[a], ty = o[1] - p[a + 1], tz = o[2] - p[a + 2];
    const u = (tx * px + ty * py + tz * pz) * inv;
    if (u < 0 || u > 1) return -1;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
    if (v < 0 || u + v > 1) return -1;
    const tt = (e2x * qx + e2y * qy + e2z * qz) * inv;
    if (tt <= 1e-7) return -1;
    this._u = u; this._v = v;
    return tt;
  }

  // d birim vektör olmalı. Sonuç {t, tri, bary, point, normal} ya da null.
  raycast(o, d) {
    const min = this.min, max = this.max;
    let t0 = 0, t1 = Infinity;
    for (let k = 0; k < 3; k++) {
      if (Math.abs(d[k]) < 1e-12) {
        if (o[k] < min[k] || o[k] > max[k]) return null;
      } else {
        let a = (min[k] - o[k]) / d[k], b = (max[k] - o[k]) / d[k];
        if (a > b) [a, b] = [b, a];
        t0 = Math.max(t0, a); t1 = Math.min(t1, b);
        if (t0 > t1) return null;
      }
    }
    const entry = [o[0] + d[0] * t0, o[1] + d[1] * t0, o[2] + d[2] * t0];
    const h = [this._cellK(entry[0], 0), this._cellK(entry[1], 1), this._cellK(entry[2], 2)];
    const step = [], tMax = [], tDelta = [];
    for (let k = 0; k < 3; k++) {
      if (d[k] > 0) {
        step[k] = 1;
        tMax[k] = (min[k] + (h[k] + 1) * this.cell[k] - o[k]) / d[k];
        tDelta[k] = this.cell[k] / d[k];
      } else if (d[k] < 0) {
        step[k] = -1;
        tMax[k] = (min[k] + h[k] * this.cell[k] - o[k]) / d[k];
        tDelta[k] = -this.cell[k] / d[k];
      } else {
        step[k] = 0; tMax[k] = Infinity; tDelta[k] = Infinity;
      }
    }
    const stamp = this._newStamp();
    let best = Infinity, bestTri = -1, bu = 0, bv = 0;
    for (;;) {
      const ci = this._cellIndex(h[0], h[1], h[2]);
      for (let i = this.cellStart[ci]; i < this.cellStart[ci + 1]; i++) {
        const t = this.cellList[i];
        if (this._stamp[t] === stamp) continue;
        this._stamp[t] = stamp;
        const tt = this._rayTri(o, d, t);
        if (tt > 0 && tt < best) { best = tt; bestTri = t; bu = this._u; bv = this._v; }
      }
      const exit = Math.min(tMax[0], tMax[1], tMax[2]);
      if (best <= exit) break;
      const k = tMax[0] < tMax[1] ? (tMax[0] < tMax[2] ? 0 : 2) : (tMax[1] < tMax[2] ? 1 : 2);
      h[k] += step[k];
      if (h[k] < 0 || h[k] >= this.n[k]) break;
      tMax[k] += tDelta[k];
    }
    if (bestTri < 0) return null;
    return this._result(bestTri, [1 - bu - bv, bu, bv], best);
  }

  _result(t, b, dist) {
    const p = this.pos, n = this.nor, idx = this.idx;
    const i0 = idx[t * 3] * 3, i1 = idx[t * 3 + 1] * 3, i2 = idx[t * 3 + 2] * 3;
    const point = [0, 0, 0], normal = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      point[k] = p[i0 + k] * b[0] + p[i1 + k] * b[1] + p[i2 + k] * b[2];
      normal[k] = n[i0 + k] * b[0] + n[i1 + k] * b[1] + n[i2 + k] * b[2];
    }
    const l = Math.hypot(normal[0], normal[1], normal[2]) || 1;
    normal[0] /= l; normal[1] /= l; normal[2] /= l;
    return { t: dist, tri: t, bary: b, point, normal };
  }

  // En yakın yüzey noktasını bul. maxDist arama sınırıdır, metre.
  closestPoint(q, maxDist = 0.5) {
    const c = [this._cellK(q[0], 0), this._cellK(q[1], 1), this._cellK(q[2], 2)];
    const minCell = Math.min(this.cell[0], this.cell[1], this.cell[2]);
    const stamp = this._newStamp();
    let bestD2 = Infinity, bestTri = -1, bestBary = null;
    const maxRing = Math.ceil(maxDist / minCell) + 1;
    for (let r = 0; r <= maxRing; r++) {
      for (let x = c[0] - r; x <= c[0] + r; x++) {
        if (x < 0 || x >= this.n[0]) continue;
        for (let y = c[1] - r; y <= c[1] + r; y++) {
          if (y < 0 || y >= this.n[1]) continue;
          for (let z = c[2] - r; z <= c[2] + r; z++) {
            if (z < 0 || z >= this.n[2]) continue;
            if (Math.max(Math.abs(x - c[0]), Math.abs(y - c[1]), Math.abs(z - c[2])) !== r) continue;
            const ci = this._cellIndex(x, y, z);
            for (let i = this.cellStart[ci]; i < this.cellStart[ci + 1]; i++) {
              const t = this.cellList[i];
              if (this._stamp[t] === stamp) continue;
              this._stamp[t] = stamp;
              const s = this._closestOnTri(q, t);
              if (s.d2 < bestD2) { bestD2 = s.d2; bestTri = t; bestBary = s.bary; }
            }
          }
        }
      }
      // r halkasının dışındaki her nokta en az r hücre uzaklıktadır, aramayı bitir.
      if (bestTri >= 0 && Math.sqrt(bestD2) <= r * minCell) break;
    }
    if (bestTri < 0) return null;
    return this._result(bestTri, bestBary, Math.sqrt(bestD2));
  }

  // Ericson, Real-Time Collision Detection 5.1.5
  _closestOnTri(q, t) {
    const p = this.pos, idx = this.idx;
    const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
    const ax = p[a], ay = p[a + 1], az = p[a + 2];
    const abx = p[b] - ax, aby = p[b + 1] - ay, abz = p[b + 2] - az;
    const acx = p[c] - ax, acy = p[c + 1] - ay, acz = p[c + 2] - az;
    const apx = q[0] - ax, apy = q[1] - ay, apz = q[2] - az;
    const d1 = abx * apx + aby * apy + abz * apz;
    const d2 = acx * apx + acy * apy + acz * apz;
    let bary;
    if (d1 <= 0 && d2 <= 0) bary = [1, 0, 0];
    else {
      const bpx = q[0] - p[b], bpy = q[1] - p[b + 1], bpz = q[2] - p[b + 2];
      const d3 = abx * bpx + aby * bpy + abz * bpz;
      const d4 = acx * bpx + acy * bpy + acz * bpz;
      if (d3 >= 0 && d4 <= d3) bary = [0, 1, 0];
      else {
        const vc = d1 * d4 - d3 * d2;
        if (vc <= 0 && d1 >= 0 && d3 <= 0) {
          const v = d1 / (d1 - d3);
          bary = [1 - v, v, 0];
        } else {
          const cpx = q[0] - p[c], cpy = q[1] - p[c + 1], cpz = q[2] - p[c + 2];
          const d5 = abx * cpx + aby * cpy + abz * cpz;
          const d6 = acx * cpx + acy * cpy + acz * cpz;
          if (d6 >= 0 && d5 <= d6) bary = [0, 0, 1];
          else {
            const vb = d5 * d2 - d1 * d6;
            if (vb <= 0 && d2 >= 0 && d6 <= 0) {
              const w = d2 / (d2 - d6);
              bary = [1 - w, 0, w];
            } else {
              const va = d3 * d6 - d5 * d4;
              if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
                const w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
                bary = [0, 1 - w, w];
              } else {
                const den = 1 / (va + vb + vc);
                const v = vb * den, w = vc * den;
                bary = [1 - v - w, v, w];
              }
            }
          }
        }
      }
    }
    const x = ax + abx * bary[1] + acx * bary[2];
    const y = ay + aby * bary[1] + acy * bary[2];
    const z = az + abz * bary[1] + acz * bary[2];
    const dx = q[0] - x, dy = q[1] - y, dz = q[2] - z;
    return { d2: dx * dx + dy * dy + dz * dz, bary };
  }

  // Noktadan içeri ışın göndererek uzvun kalınlığını ölç.
  thickness(point, normal) {
    const o = [point[0] - normal[0] * 1e-4, point[1] - normal[1] * 1e-4, point[2] - normal[2] * 1e-4];
    const s = this.raycast(o, [-normal[0], -normal[1], -normal[2]]);
    return s ? s.t : null;
  }

  // Kadın ve erkek gövdenin ortak kanonik UV haritası için arama ızgarasını kur. Mankende bu harita yoktur.
  _buildCanonicalGrid() {
    const k = this.canonical, idx = this.idx;
    let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity;
    for (let i = 0; i < k.length; i += 2) {
      umin = Math.min(umin, k[i]); umax = Math.max(umax, k[i]);
      vmin = Math.min(vmin, k[i + 1]); vmax = Math.max(vmax, k[i + 1]);
    }
    const nu = 360, nv = Math.max(1, Math.round(nu * (vmax - vmin) / (umax - umin)));
    this.cg = { umin, vmin, du: (umax - umin) / nu + 1e-9, dv: (vmax - vmin) / nv + 1e-9, nu, nv };
    const boxes = new Int32Array(this.triCount * 4);
    const counts = new Uint32Array(nu * nv + 1);
    for (let t = 0; t < this.triCount; t++) {
      const a = idx[t * 3] * 2, b = idx[t * 3 + 1] * 2, c = idx[t * 3 + 2] * 2;
      const u0 = this._cgCell(Math.min(k[a], k[b], k[c]), 0), u1 = this._cgCell(Math.max(k[a], k[b], k[c]), 0);
      const v0 = this._cgCell(Math.min(k[a + 1], k[b + 1], k[c + 1]), 1), v1 = this._cgCell(Math.max(k[a + 1], k[b + 1], k[c + 1]), 1);
      boxes.set([u0, u1, v0, v1], t * 4);
      for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) counts[v * nu + u + 1]++;
    }
    for (let i = 1; i < counts.length; i++) counts[i] += counts[i - 1];
    const list = new Uint32Array(counts[counts.length - 1]);
    const fill = counts.slice();
    for (let t = 0; t < this.triCount; t++) {
      const u0 = boxes[t * 4], u1 = boxes[t * 4 + 1], v0 = boxes[t * 4 + 2], v1 = boxes[t * 4 + 3];
      for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) list[fill[v * nu + u]++] = t;
    }
    this.cgStart = counts; this.cgList = list;
  }

  _cgCell(x, axis) {
    const G = this.cg;
    const i = axis === 0 ? Math.floor((x - G.umin) / G.du) : Math.floor((x - G.vmin) / G.dv);
    return Math.min((axis === 0 ? G.nu : G.nv) - 1, Math.max(0, i));
  }

  canonicalUv(tri, b) {
    const k = this.canonical, idx = this.idx;
    const a = idx[tri * 3] * 2, bb = idx[tri * 3 + 1] * 2, c = idx[tri * 3 + 2] * 2;
    return [k[a] * b[0] + k[bb] * b[1] + k[c] * b[2], k[a + 1] * b[0] + k[bb + 1] * b[1] + k[c + 1] * b[2]];
  }

  // Kanonik UV koordinatını bu gövdedeki noktaya çevir.
  pointFromCanonical(uv) {
    const k = this.canonical, idx = this.idx;
    const u = this._cgCell(uv[0], 0), v = this._cgCell(uv[1], 1);
    let best = null, bestErr = Infinity;
    for (let dv = -1; dv <= 1; dv++) {
      for (let du = -1; du <= 1; du++) {
        const uu = u + du, vv = v + dv;
        if (uu < 0 || vv < 0 || uu >= this.cg.nu || vv >= this.cg.nv) continue;
        const ci = vv * this.cg.nu + uu;
        for (let i = this.cgStart[ci]; i < this.cgStart[ci + 1]; i++) {
          const t = this.cgList[i];
          const a = idx[t * 3] * 2, b = idx[t * 3 + 1] * 2, c = idx[t * 3 + 2] * 2;
          const x0 = k[a], y0 = k[a + 1];
          const v0x = k[b] - x0, v0y = k[b + 1] - y0, v1x = k[c] - x0, v1y = k[c + 1] - y0;
          const v2x = uv[0] - x0, v2y = uv[1] - y0;
          const den = v0x * v1y - v1x * v0y;
          if (Math.abs(den) < 1e-14) continue;
          const wb = (v2x * v1y - v1x * v2y) / den;
          const wc = (v0x * v2y - v2x * v0y) / den;
          const wa = 1 - wb - wc;
          const err = Math.max(0, -wa) + Math.max(0, -wb) + Math.max(0, -wc);
          if (err < bestErr) {
            bestErr = err;
            const w = [Math.max(0, wa), Math.max(0, wb), Math.max(0, wc)];
            const s = w[0] + w[1] + w[2];
            best = { t, bary: [w[0] / s, w[1] / s, w[2] / s] };
            if (err === 0) return this._result(t, best.bary, 0);
          }
        }
      }
    }
    return best ? this._result(best.t, best.bary, 0) : null;
  }
}
