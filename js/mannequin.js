// Mankeni gerçekçi gövdelerle aynı A duruşunda kur ki çizimler aralarında taşınabilsin.
import * as THREE from 'three';

// Sıralı [t, değer] anahtarları arasında Catmull-Rom ile ara değer bul.
function catmull1(keys, t) {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0][1];
  if (t >= keys[n - 1][0]) return keys[n - 1][1];
  let i = 0;
  while (i < n - 2 && t > keys[i + 1][0]) i++;
  const [t1, p1] = keys[i], [t2, p2] = keys[i + 1];
  const p0 = i > 0 ? keys[i - 1][1] : p1 - (p2 - p1);
  const p3 = i + 2 < n ? keys[i + 2][1] : p2 + (p2 - p1);
  const s = (t - t1) / (t2 - t1);
  const s2 = s * s, s3 = s2 * s;
  return 0.5 * (2 * p1 + (-p0 + p2) * s + (2 * p0 - 5 * p1 + 4 * p2 - p3) * s2 + (-p0 + 3 * p1 - 3 * p2 + p3) * s3);
}

// Parçayı omurga boyunca elips kesitler örerek kur, uçlarını yarım küre gibi kapat.
// spine omurga noktalarıdır ve Catmull-Rom eğrisi olarak örneklenir.
// width yan eksenin, depth ön-arka eksenin [t, yarıçap] anahtarlarıdır.
// caps baştaki ve sondaki kapanma uzunluğudur, metre.
// ref kesitin ön yönünü belirler.
// exp kesit üssüdür. 2 elips verir, büyüdükçe kesit köşeleşir.
// offset kesit merkezini ön yöne kaydıran [t, metre] anahtarlarıdır.
function buildPart(def) {
  const curve = new THREE.CatmullRomCurve3(def.spine, false, 'centripetal');
  const L = curve.getLength();
  const around = 56;
  const along = Math.max(20, Math.round(L / 0.008));
  const ref = def.ref || new THREE.Vector3(0, 0, 1);
  const exp = def.exp || 2;
  const [capStart, capEnd] = def.caps;

  const rings = [];
  for (let i = 0; i <= along; i++) {
    const t = i / along;
    const s = t * L;
    const center = curve.getPointAt(t);
    const T = curve.getTangentAt(t).normalize();
    const N = ref.clone().sub(T.clone().multiplyScalar(ref.dot(T)));
    if (N.lengthSq() < 1e-8) N.set(1, 0, 0);
    N.normalize();
    const B = new THREE.Vector3().crossVectors(N, T).normalize();
    let k = 1;
    if (capStart > 0 && s < capStart) k = Math.sqrt(Math.max(0, 1 - (1 - s / capStart) ** 2));
    if (capEnd > 0 && s > L - capEnd) k = Math.min(k, Math.sqrt(Math.max(0, 1 - (1 - (L - s) / capEnd) ** 2)));
    const rx = catmull1(def.width, t) * k;
    const rz = catmull1(def.depth, t) * k;
    const off = def.offset ? catmull1(def.offset, t) : 0;
    rings.push({ center: center.add(N.clone().multiplyScalar(off)), T, N, B, rx, rz });
  }

  const points = [];
  for (const r of rings) {
    const row = [];
    for (let j = 0; j <= around; j++) {
      const a = (j / around) * Math.PI * 2;
      const c = Math.cos(a), sn = Math.sin(a);
      const cx = Math.sign(c) * Math.pow(Math.abs(c), 2 / exp);
      const sy = Math.sign(sn) * Math.pow(Math.abs(sn), 2 / exp);
      row.push(r.center.clone()
        .add(r.B.clone().multiplyScalar(cx * r.rx))
        .add(r.N.clone().multiplyScalar(sy * r.rz)));
    }
    points.push(row);
  }

  // UV dikdörtgeninin genişliği için ortalama çevreyi Ramanujan formülüyle hesapla.
  let perim = 0;
  for (const r of rings) perim += Math.PI * (3 * (r.rx + r.rz) - Math.sqrt((3 * r.rx + r.rz) * (r.rx + 3 * r.rz)));
  return { points, rings, L, meanPerimeter: perim / rings.length, around };
}

function computeNormals(part) {
  const rowCount = part.points.length, around = part.around;
  const normals = [];
  for (let i = 0; i < rowCount; i++) {
    const row = [];
    for (let j = 0; j <= around; j++) {
      const jj = j % around;
      const right = part.points[i][(jj + 1) % around];
      const left = part.points[i][(jj - 1 + around) % around];
      const up = part.points[Math.min(rowCount - 1, i + 1)][jj];
      const down = part.points[Math.max(0, i - 1)][jj];
      const dTheta = right.clone().sub(left);
      const dT = up.clone().sub(down);
      let n = new THREE.Vector3().crossVectors(dTheta, dT);
      const outward = part.points[i][jj].clone().sub(part.rings[i].center);
      if (n.lengthSq() < 1e-14 || outward.lengthSq() < 1e-12) {
        // Kutupta normali teğet yönüne ver.
        n = part.rings[i].T.clone().multiplyScalar(i < rowCount / 2 ? -1 : 1);
      } else if (n.dot(outward) < 0) n.negate();
      row.push(n.normalize());
    }
    normals.push(row);
  }
  return normals;
}

function v(x, y, z) { return new THREE.Vector3(x, y, z); }

function partDefinitions() {
  const list = [];
  list.push({
    name: 'torso',
    spine: [v(0, 0.775, -0.012), v(0, 0.9, -0.008), v(0, 1.05, -0.012), v(0, 1.22, -0.004), v(0, 1.36, -0.012), v(0, 1.47, -0.02)],
    width: [[0, 0.14], [0.12, 0.17], [0.22, 0.165], [0.38, 0.132], [0.52, 0.14], [0.68, 0.158], [0.82, 0.172], [0.93, 0.15], [1, 0.1]],
    depth: [[0, 0.088], [0.12, 0.1], [0.22, 0.098], [0.38, 0.088], [0.52, 0.094], [0.68, 0.108], [0.82, 0.096], [0.93, 0.075], [1, 0.055]],
    offset: [[0, 0], [0.2, -0.004], [0.4, 0.006], [0.65, 0.02], [0.85, 0.006], [1, 0]],
    caps: [0.07, 0.06], exp: 2.35,
  });
  list.push({
    name: 'neck',
    spine: [v(0, 1.4, -0.02), v(0, 1.49, -0.012), v(0, 1.57, 0.0)],
    width: [[0, 0.056], [0.5, 0.05], [1, 0.048]], depth: [[0, 0.054], [0.5, 0.05], [1, 0.05]],
    caps: [0.02, 0.02],
  });
  list.push({
    name: 'head',
    spine: [v(0, 1.505, 0.035), v(0, 1.6, 0.012), v(0, 1.735, -0.005)],
    width: [[0, 0.03], [0.2, 0.058], [0.45, 0.072], [0.7, 0.077], [1, 0.07]],
    depth: [[0, 0.05], [0.2, 0.08], [0.45, 0.094], [0.7, 0.1], [1, 0.09]],
    offset: [[0, 0.01], [0.3, 0.0], [0.7, -0.012], [1, -0.01]],
    caps: [0.035, 0.075],
  });
  for (const s of [1, -1]) {
    const side = s > 0 ? 'right' : 'left';
    list.push({
      name: 'upper_arm_' + side,
      spine: [v(s * 0.165, 1.395, -0.012), v(s * 0.21, 1.24, -0.016), v(s * 0.255, 1.075, -0.018)],
      width: [[0, 0.05], [0.3, 0.047], [0.75, 0.04], [1, 0.036]], depth: [[0, 0.055], [0.3, 0.05], [0.75, 0.042], [1, 0.038]],
      caps: [0.05, 0.035],
    });
    list.push({
      name: 'forearm_' + side,
      spine: [v(s * 0.255, 1.075, -0.018), v(s * 0.298, 0.965, -0.01), v(s * 0.335, 0.86, -0.002)],
      width: [[0, 0.036], [0.25, 0.04], [1, 0.027]], depth: [[0, 0.036], [0.25, 0.038], [1, 0.022]],
      caps: [0.035, 0.024],
    });
    list.push({
      name: 'hand_' + side,
      spine: [v(s * 0.336, 0.865, 0.0), v(s * 0.37, 0.78, 0.008), v(s * 0.4, 0.69, 0.016)],
      width: [[0, 0.017], [0.4, 0.019], [1, 0.012]], depth: [[0, 0.03], [0.35, 0.046], [0.75, 0.042], [1, 0.03]],
      caps: [0.018, 0.04], exp: 2.2,
    });
    list.push({
      name: 'thigh_' + side,
      spine: [v(s * 0.088, 0.9, -0.006), v(s * 0.095, 0.7, 0.0), v(s * 0.102, 0.475, 0.004)],
      width: [[0, 0.085], [0.2, 0.085], [0.6, 0.068], [1, 0.054]], depth: [[0, 0.095], [0.2, 0.092], [0.6, 0.072], [1, 0.056]],
      caps: [0.08, 0.05],
    });
    list.push({
      name: 'shin_' + side,
      spine: [v(s * 0.102, 0.48, 0.002), v(s * 0.108, 0.3, -0.006), v(s * 0.115, 0.07, -0.01)],
      width: [[0, 0.052], [0.25, 0.054], [0.6, 0.04], [1, 0.031]], depth: [[0, 0.054], [0.25, 0.062], [0.6, 0.042], [1, 0.034]],
      offset: [[0, 0], [0.3, -0.008], [1, 0]],
      caps: [0.05, 0.03],
    });
    list.push({
      name: 'foot_' + side,
      spine: [v(s * 0.115, 0.04, -0.07), v(s * 0.12, 0.035, 0.04), v(s * 0.13, 0.022, 0.175)],
      width: [[0, 0.03], [0.35, 0.038], [0.75, 0.045], [1, 0.035]], depth: [[0, 0.035], [0.35, 0.036], [0.75, 0.022], [1, 0.014]],
      ref: v(0, 1, 0), caps: [0.03, 0.04], exp: 2.3,
    });
  }
  return list;
}

export function buildMannequinGeometry() {
  const parts = partDefinitions().map((d) => ({ def: d, ...buildPart(d) }));

  // Her parçaya alanıyla orantılı bir UV dikdörtgeni ayır ve raflara diz.
  const boxes = parts.map((p, i) => ({ i, w: p.meanPerimeter, h: p.L }));
  const totalArea = boxes.reduce((a, b) => a + b.w * b.h, 0);
  const order = [...boxes].sort((a, b) => b.h - a.h);
  let scale = 1 / Math.sqrt(totalArea * 1.6);
  const gap = 0.006;
  let fits = false;
  for (let attempt = 0; attempt < 60 && !fits; attempt++) {
    let x = gap, y = gap, shelfH = 0;
    fits = true;
    for (const b of order) {
      const w = b.w * scale, h = b.h * scale;
      if (x + w + gap > 1) { x = gap; y += shelfH + gap; shelfH = 0; }
      if (y + h + gap > 1) { fits = false; break; }
      b.x = x; b.y = y; b.sw = w; b.sh = h;
      x += w + gap; shelfH = Math.max(shelfH, h);
    }
    if (!fits) scale *= 0.97;
  }

  const position = [], normal = [], uv = [], index = [];
  for (let pi = 0; pi < parts.length; pi++) {
    const p = parts[pi];
    const b = boxes[pi];
    const nrm = computeNormals(p);
    const base = position.length / 3;
    const rowCount = p.points.length;
    for (let i = 0; i < rowCount; i++) {
      for (let j = 0; j <= p.around; j++) {
        const q = p.points[i][j];
        position.push(q.x, q.y, q.z);
        const n = nrm[i][j];
        normal.push(n.x, n.y, n.z);
        uv.push(b.x + (j / p.around) * b.sw, b.y + (i / (rowCount - 1)) * b.sh);
      }
    }
    // Yüzler dışa baksın diye sarma yönünü seç.
    const mid = Math.floor(rowCount / 2);
    const a0 = p.points[mid][0], a1 = p.points[mid + 1][0], a2 = p.points[mid][1];
    const face = new THREE.Vector3().crossVectors(a1.clone().sub(a0), a2.clone().sub(a0));
    const flip = face.dot(nrm[mid][0]) < 0;
    const stride = p.around + 1;
    for (let i = 0; i < rowCount - 1; i++) {
      for (let j = 0; j < p.around; j++) {
        const i0 = base + i * stride + j, i1 = i0 + stride, i2 = i0 + 1, i3 = i1 + 1;
        if (flip) index.push(i0, i2, i1, i2, i3, i1);
        else index.push(i0, i1, i2, i2, i1, i3);
      }
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}
