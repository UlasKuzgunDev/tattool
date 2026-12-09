import * as THREE from 'three';

// Kadın ve erkek gövde arasında ortak UV haritasını kullanarak birebir taşı.
// Mankenle gerçekçi gövdeler arasında boy oranıyla ölçekle ve en yakın yüzey noktasına oturt.
function makeMapper(from, to) {
  if (from.id === to.id) return (p) => ({ point: p.slice(), normal: null });
  const exact = from.surface.canonical && to.surface.canonical;
  if (exact) {
    return (p) => {
      const s = from.surface.closestPoint(p, 0.05);
      if (!s) return null;
      const uv = from.surface.canonicalUv(s.tri, s.bary);
      return to.surface.pointFromCanonical(uv);
    };
  }
  const k = to.height / from.height;
  return (p) => to.surface.closestPoint([p[0] * k, p[1] * k, p[2] * k], 0.25);
}

export function transferItems(items, from, to) {
  return mapItems(items, makeMapper(from, to), to.surface);
}

function mapItems(items, map, surface) {
  const out = [];
  for (const it of items) {
    if (it.type === 'stroke') {
      const p = [], n = [], r = [];
      for (let i = 0; i < it.r.length; i++) {
        const src = [it.p[i * 3], it.p[i * 3 + 1], it.p[i * 3 + 2]];
        const m = map(src);
        if (!m) continue;
        p.push(...m.point);
        n.push(...(m.normal || [it.n[i * 3], it.n[i * 3 + 1], it.n[i * 3 + 2]]));
        r.push(it.r[i]);
      }
      if (r.length) out.push({ ...it, p, n, r });
    } else if (it.type === 'decal') {
      const c = map(it.center);
      if (!c) continue;
      const tip = [it.center[0] + it.up[0] * 0.01, it.center[1] + it.up[1] * 0.01, it.center[2] + it.up[2] * 0.01];
      const t = map(tip);
      const normal = c.normal || it.normal;
      let up = it.up;
      if (t) {
        const u = new THREE.Vector3(t.point[0] - c.point[0], t.point[1] - c.point[1], t.point[2] - c.point[2]);
        if (u.lengthSq() > 1e-12) up = u.normalize().toArray();
      }
      let wrapRadius = it.wrapRadius;
      if (it.wrap) {
        const th = surface.thickness(c.point, normal);
        if (th) wrapRadius = Math.min(0.2, Math.max(0.015, th / 2));
      }
      out.push({ ...it, center: c.point, normal, up, wrapRadius });
    }
  }
  return out;
}

// Aynı üçgen yapısındaki gövdenin yeni şekline çizimleri birebir taşı.
export function transferSameMesh(items, oldSurface, newSurface) {
  const map = (p) => {
    const s = oldSurface.closestPoint(p, 0.05);
    return s ? newSurface._result(s.tri, s.bary, 0) : null;
  };
  return mapItems(items, map, newSurface);
}
