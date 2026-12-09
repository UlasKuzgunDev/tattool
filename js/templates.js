// Çizgileri siyah ve saydam zemin üzerine çiz. Renk, yerleştirirken seçilen mürekkeple değişir.

const f = (n) => Math.round(n * 100) / 100;
const polyline = (pts) => pts.map((p, i) => (i ? 'L' : 'M') + f(p[0]) + ',' + f(p[1])).join(' ');

function svg(w, h, content, sw = 2) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w * 4}" height="${h * 4}">` +
    `<g fill="none" stroke="#000" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${content}</g></svg>`;
}

const deg = (d) => d * Math.PI / 180;
const polar = (cx, cy, r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
const dot = (x, y, r) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="#000" stroke="none"/>`;

// Sivri yaprak çiz. b taban, d birim yön, L uzunluk, w genişliktir.
function leaf(b, d, L, w, vein = true) {
  const tip = [b[0] + d[0] * L, b[1] + d[1] * L];
  const n = [-d[1], d[0]];
  const m = [b[0] + d[0] * L * 0.45, b[1] + d[1] * L * 0.45];
  const c1 = [m[0] + n[0] * w, m[1] + n[1] * w];
  const c2 = [m[0] - n[0] * w, m[1] - n[1] * w];
  let s = `<path d="M${f(b[0])},${f(b[1])} Q${f(c1[0])},${f(c1[1])} ${f(tip[0])},${f(tip[1])} Q${f(c2[0])},${f(c2[1])} ${f(b[0])},${f(b[1])} Z"/>`;
  if (vein) {
    const e = [b[0] + d[0] * L * 0.78, b[1] + d[1] * L * 0.78];
    s += `<path stroke-width="1.1" d="M${f(b[0])},${f(b[1])} L${f(e[0])},${f(e[1])}"/>`;
  }
  return s;
}

function rotate(v, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c];
}

function quad(p0, p1, p2, t) {
  const u = 1 - t;
  return [u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]];
}
function quadTangent(p0, p1, p2, t) {
  const d = [2 * (1 - t) * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]), 2 * (1 - t) * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1])];
  const l = Math.hypot(d[0], d[1]);
  return [d[0] / l, d[1] / l];
}
function sampleQuad(p0, p1, p2, step) {
  const pts = [];
  for (let t = 0; t <= 1.0001; t += step) pts.push(quad(p0, p1, p2, t));
  return pts;
}

function circleFrame(inner) {
  const c = 100, R = 86;
  return `<defs><clipPath id="k"><circle cx="${c}" cy="${c}" r="${R - 1}"/></clipPath></defs>` +
    `<circle cx="${c}" cy="${c}" r="${R}" stroke-width="2.4"/><g clip-path="url(#k)">${inner}</g>`;
}

function moonPhases() {
  const r = 22;
  let s = '';
  const phases = [
    { lit: 'crescent', dir: 1 }, { lit: 'half', dir: 1 }, { lit: 'full' },
    { lit: 'half', dir: -1 }, { lit: 'crescent', dir: -1 },
  ];
  phases.forEach((ph, i) => {
    const cx = 36 + i * 62, cy = 40;
    s += `<circle cx="${cx}" cy="${cy}" r="${r}" stroke-width="1.4"/>`;
    if (ph.lit === 'full') {
      s += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#000"/>`;
      return;
    }
    // Aydınlık kenarı dir=1 için sağ, dir=-1 için sol yarıya koy.
    const outer = ph.dir > 0 ? 1 : 0;
    const terminator = ph.lit === 'half'
      ? `L${cx},${cy - r}`
      : `A${r * 0.55},${r} 0 0 ${ph.dir > 0 ? 0 : 1} ${cx},${cy - r}`;
    s += `<path fill="#000" d="M${cx},${cy - r} A${r},${r} 0 0 ${outer} ${cx},${cy + r} ${terminator} Z"/>`;
  });
  return svg(320, 80, s);
}

function mountainSun() {
  let s = `<circle cx="132" cy="80" r="17"/>`;
  s += `<path d="${polyline([[4, 150], [38, 108], [58, 124], [92, 66], [118, 108], [138, 92], [196, 150]])}"/>`;
  s += `<path stroke-width="1.3" d="${polyline([[92, 66], [86, 84], [94, 80], [98, 94]])}"/>`;
  s += `<path stroke-width="1.3" d="${polyline([[38, 108], [36, 118], [42, 116]])}"/>`;
  s += `<path stroke-width="1.3" d="${polyline([[138, 92], [142, 104], [146, 102]])}"/>`;
  for (let i = 0; i < 5; i++) {
    const y = 160 + i * 8.5, k = 70 - i * 9;
    s += `<path stroke-width="1.4" d="M${100 - k},${y} L${100 + k},${y}"/>`;
  }
  s += `<path stroke-width="1.4" d="M52,52 q5,-5 9,0 q4,-5 9,0"/>`;
  s += `<path stroke-width="1.4" d="M68,38 q4,-4 7,0 q3,-4 7,0"/>`;
  return svg(200, 200, circleFrame(s));
}

function wave() {
  let s = '';
  for (let i = 0; i < 7; i++) {
    const base = 92 + i * 15, A = 9 - i * 0.6, phase = i * 0.9;
    const pts = [];
    for (let x = 0; x <= 200; x += 3) pts.push([x, base + A * Math.sin(x / 200 * Math.PI * 3 + phase)]);
    s += `<path stroke-width="${f(2 - i * 0.12)}" d="${polyline(pts)}"/>`;
  }
  s += `<circle cx="100" cy="52" r="20"/>`;
  return svg(200, 200, circleFrame(s));
}

function oliveBranch() {
  const p0 = [34, 176], p1 = [70, 70], p2 = [172, 28];
  let s = `<path stroke-width="2.2" d="${polyline(sampleQuad(p0, p1, p2, 0.02))}"/>`;
  for (let i = 0; i < 11; i++) {
    const t = 0.1 + i * 0.08;
    const side = i % 2 === 0 ? 1 : -1;
    s += leaf(quad(p0, p1, p2, t), rotate(quadTangent(p0, p1, p2, t), deg(42 * side)), 34 - i * 1.3, 7.5);
  }
  s += leaf(quad(p0, p1, p2, 1), quadTangent(p0, p1, p2, 1), 22, 6);
  // Meyveleri ekle.
  for (const [t, side] of [[0.32, 1], [0.56, -1], [0.75, 1]]) {
    const b = quad(p0, p1, p2, t);
    const d = quadTangent(p0, p1, p2, t);
    const n = [-d[1] * side, d[0] * side];
    const m = [b[0] + n[0] * 12, b[1] + n[1] * 12];
    s += `<path stroke-width="1.3" d="M${f(b[0])},${f(b[1])} L${f(m[0] - n[0] * 5)},${f(m[1] - n[1] * 5)}"/>`;
    const a = Math.atan2(n[1], n[0]) * 180 / Math.PI;
    s += `<ellipse cx="${f(m[0])}" cy="${f(m[1])}" rx="6.5" ry="4.6" transform="rotate(${f(a)} ${f(m[0])} ${f(m[1])})"/>`;
  }
  return svg(200, 200, s);
}

function daisy() {
  const cx = 100, cy = 66;
  let s = `<circle cx="${cx}" cy="${cy}" r="12"/>`;
  for (const [x, y] of [[0, 0], [5, 2], [-4, 4], [2, -6], [-6, -3], [6, -4], [-2, 7], [4, 7], [-7, 3]]) {
    s += dot(cx + x, cy + y, 0.9);
  }
  const petals = 16;
  for (let i = 0; i < petals; i++) {
    const a = deg(i * 360 / petals - 90);
    const p1 = polar(cx, cy, 15, a - deg(6));
    const p2 = polar(cx, cy, 15, a + deg(6));
    const tip = polar(cx, cy, 47 + (i % 2) * 3, a);
    const c1 = polar(cx, cy, 40, a - deg(9));
    const c2 = polar(cx, cy, 40, a + deg(9));
    s += `<path d="M${f(p1[0])},${f(p1[1])} Q${f(c1[0])},${f(c1[1])} ${f(tip[0])},${f(tip[1])} Q${f(c2[0])},${f(c2[1])} ${f(p2[0])},${f(p2[1])}"/>`;
    if (i % 2 === 0) {
      const d1 = polar(cx, cy, 22, a), d2 = polar(cx, cy, 36, a);
      s += `<path stroke-width="1" d="M${f(d1[0])},${f(d1[1])} L${f(d2[0])},${f(d2[1])}"/>`;
    }
  }
  const s0 = [cx, cy + 50], s1 = [cx - 10, 140], s2 = [cx + 2, 196];
  s += `<path d="${polyline(sampleQuad(s0, s1, s2, 0.05))}"/>`;
  s += leaf(quad(s0, s1, s2, 0.45), rotate(quadTangent(s0, s1, s2, 0.45), deg(-130)), 32, 7);
  s += leaf(quad(s0, s1, s2, 0.7), rotate(quadTangent(s0, s1, s2, 0.7), deg(125)), 28, 6.5);
  return svg(200, 200, s, 1.9);
}

function fern() {
  const p0 = [100, 194], p1 = [86, 100], p2 = [124, 10];
  let s = `<path stroke-width="2" d="${polyline(sampleQuad(p0, p1, p2, 0.02))}"/>`;
  for (let i = 0; i < 14; i++) {
    const t = 0.08 + i * 0.064;
    const b = quad(p0, p1, p2, t);
    const d = quadTangent(p0, p1, p2, t);
    const L = 44 * (1 - t * 0.85);
    for (const side of [1, -1]) s += leaf(b, rotate(d, deg(-62 * side)), L, 4.5 + L * 0.08, false);
  }
  s += leaf(quad(p0, p1, p2, 1), quadTangent(p0, p1, p2, 1), 10, 3, false);
  return svg(200, 200, s, 1.5);
}

function mandala() {
  const c = 100;
  const ring = (n, r0, r1, spread, shift = 0) => {
    let t = '';
    for (let i = 0; i < n; i++) {
      const a = deg(i * 360 / n + shift);
      const p1 = polar(c, c, r0, a - deg(spread));
      const p2 = polar(c, c, r0, a + deg(spread));
      const tip = polar(c, c, r1, a);
      const k1 = polar(c, c, (r0 + r1) * 0.55, a - deg(spread * 1.25));
      const k2 = polar(c, c, (r0 + r1) * 0.55, a + deg(spread * 1.25));
      t += `<path d="M${f(p1[0])},${f(p1[1])} Q${f(k1[0])},${f(k1[1])} ${f(tip[0])},${f(tip[1])} Q${f(k2[0])},${f(k2[1])} ${f(p2[0])},${f(p2[1])}"/>`;
    }
    return t;
  };
  let s = `<circle cx="${c}" cy="${c}" r="8"/>` + dot(c, c, 2.2);
  s += ring(8, 10, 32, 20);
  s += ring(8, 14, 24, 9, 22.5);
  s += `<circle cx="${c}" cy="${c}" r="36"/>`;
  for (let i = 0; i < 32; i++) { const p = polar(c, c, 41, deg(i * 360 / 32)); s += dot(p[0], p[1], 1.3); }
  s += ring(16, 46, 72, 9);
  s += ring(16, 46, 60, 5, 11.25);
  s += `<circle cx="${c}" cy="${c}" r="76"/>`;
  for (let i = 0; i < 32; i++) {
    const p0 = polar(c, c, 76, deg(i * 360 / 32)), p1 = polar(c, c, 76, deg((i + 1) * 360 / 32));
    s += `<path d="M${f(p0[0])},${f(p0[1])} A6,6 0 0 1 ${f(p1[0])},${f(p1[1])}"/>`;
  }
  for (let i = 0; i < 32; i++) { const p = polar(c, c, 90, deg(i * 360 / 32 + 360 / 64)); s += dot(p[0], p[1], 1.6); }
  return svg(200, 200, s, 1.5);
}

function sun() {
  const c = 100;
  let s = `<circle cx="${c}" cy="${c}" r="28"/><circle cx="${c}" cy="${c}" r="22" stroke-width="1.1"/>`;
  for (let i = 0; i < 12; i++) {
    const a = deg(i * 30 - 90);
    const p0 = polar(c, c, 36, a), p1 = polar(c, c, 76, a);
    s += `<path d="M${f(p0[0])},${f(p0[1])} L${f(p1[0])},${f(p1[1])}"/>`;
    const b = a + deg(15);
    const pts = [];
    for (let r = 36; r <= 62; r += 1) {
      const sway = Math.sin((r - 36) / 26 * Math.PI * 2) * 3.2;
      const q = polar(c, c, r, b);
      pts.push([q[0] + Math.cos(b + Math.PI / 2) * sway, q[1] + Math.sin(b + Math.PI / 2) * sway]);
    }
    s += `<path stroke-width="1.4" d="${polyline(pts)}"/>`;
    const d = polar(c, c, 70, b);
    s += dot(d[0], d[1], 1.5);
  }
  return svg(200, 200, s, 1.8);
}

function sparkle(x, y, r) {
  const k = r * 0.22;
  return `<path fill="#000" stroke="none" d="M${x},${y - r} Q${x + k},${y - k} ${x + r},${y} Q${x + k},${y + k} ${x},${y + r} Q${x - k},${y + k} ${x - r},${y} Q${x - k},${y - k} ${x},${y - r} Z"/>`;
}

function constellation() {
  const stars = [[30, 150], [62, 118], [96, 128], [118, 92], [150, 70], [172, 30], [134, 44]];
  let s = `<path stroke-width="1" stroke-dasharray="0.1 4" d="${polyline(stars.slice(0, 6))} M${stars[4][0]},${stars[4][1]} L${stars[6][0]},${stars[6][1]}"/>`;
  const sizes = [5, 7, 4.5, 9, 6, 7.5, 4];
  stars.forEach((p, i) => { s += sparkle(p[0], p[1], sizes[i]); });
  for (const p of [[46, 40], [86, 64], [160, 128], [178, 160], [24, 92], [118, 168], [64, 178]]) s += dot(p[0], p[1], 1.4);
  return svg(200, 200, s);
}

function arrow() {
  let s = `<path d="M18,30 L286,30"/>`;
  s += `<path fill="#000" d="M300,30 L280,22 L285,30 L280,38 Z"/>`;
  for (let i = 0; i < 4; i++) {
    const x = 22 + i * 9;
    s += `<path stroke-width="1.6" d="M${x},30 L${x - 12},18 M${x},30 L${x - 12},42"/>`;
  }
  s += `<path stroke-width="1.3" d="M140,30 L150,24 L160,30 L150,36 Z"/>`;
  s += dot(120, 30, 1.6) + dot(180, 30, 1.6);
  return svg(320, 60, s, 1.8);
}

function snake() {
  const N = 140;
  const center = [], width = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    center.push([100 + 44 * Math.sin(t * Math.PI * 2.3 + 0.2) * (0.55 + 0.45 * t), 36 + t * 150]);
    width.push(t < 0.05 ? 7 + t * 40 : 9 * Math.pow(1 - t, 0.75) + 0.6);
  }
  const left = [], right = [];
  for (let i = 0; i <= N; i++) {
    const a = center[Math.max(0, i - 1)], b = center[Math.min(N, i + 1)];
    const d = [b[0] - a[0], b[1] - a[1]];
    const l = Math.hypot(d[0], d[1]);
    const n = [-d[1] / l, d[0] / l];
    left.push([center[i][0] + n[0] * width[i], center[i][1] + n[1] * width[i]]);
    right.push([center[i][0] - n[0] * width[i], center[i][1] - n[1] * width[i]]);
  }
  let s = `<path d="${polyline(left)} ${polyline(right.slice().reverse()).replace('M', 'L')} Z"/>`;
  for (let i = 10; i < N - 6; i += 5) {
    s += `<path stroke-width="1" d="M${f(left[i][0])},${f(left[i][1])} Q${f(center[i + 2][0])},${f(center[i + 2][1])} ${f(right[i][0])},${f(right[i][1])}"/>`;
  }
  // Başı çiz.
  const h = center[0];
  s += `<path d="M${f(left[3][0])},${f(left[3][1])} C${f(h[0] - 14)},${f(h[1] - 4)} ${f(h[0] - 8)},${f(h[1] - 20)} ${f(h[0])},${f(h[1] - 21)} C${f(h[0] + 8)},${f(h[1] - 20)} ${f(h[0] + 14)},${f(h[1] - 4)} ${f(right[3][0])},${f(right[3][1])}"/>`;
  s += dot(h[0] - 5, h[1] - 10, 1.6) + dot(h[0] + 5, h[1] - 10, 1.6);
  s += `<path stroke-width="1.2" d="M${f(h[0])},${f(h[1] - 21)} L${f(h[0])},${f(h[1] - 30)} M${f(h[0])},${f(h[1] - 30)} L${f(h[0] - 3)},${f(h[1] - 34)} M${f(h[0])},${f(h[1] - 30)} L${f(h[0] + 3)},${f(h[1] - 34)}"/>`;
  return svg(200, 200, s, 1.7);
}

function birds() {
  const bird = (x, y, w, a) => {
    const h = w * 0.42;
    return `<path transform="rotate(${a} ${x} ${y})" d="M${x - w},${y - h * 0.2} Q${x - w * 0.45},${y - h} ${x},${y + h * 0.15} Q${x + w * 0.45},${y - h} ${x + w},${y - h * 0.2}"/>`;
  };
  return svg(200, 200, bird(60, 130, 26, -8) + bird(110, 96, 19, -4) + bird(146, 66, 14, 6) + bird(172, 44, 9, 0), 2.2);
}

function butterfly() {
  const half = `
    <path d="M102,92 C118,58 150,26 178,34 C196,40 188,76 164,90 C150,98 124,100 104,98"/>
    <path d="M104,104 C126,104 158,112 160,138 C162,160 136,168 122,150 C114,140 108,122 103,108"/>
    <path stroke-width="1.1" d="M106,94 C130,80 150,60 168,46 M110,96 C136,92 160,84 176,70 M106,106 C126,116 140,130 146,148"/>
    <circle cx="170" cy="52" r="4.5"/><circle cx="148" cy="142" r="3.5"/>
    <path d="M101,80 C104,60 112,44 126,34"/>${dot(127, 33, 1.8)}`;
  let s = `<g>${half}</g><g transform="translate(200,0) scale(-1,1)">${half}</g>`;
  s += `<ellipse cx="100" cy="102" rx="3.4" ry="22"/><circle cx="100" cy="77" r="4"/>`;
  return svg(200, 200, s, 1.8);
}

function triangleCircle() {
  const c = [100, 108];
  const v = [0, 1, 2].map((i) => polar(c[0], c[1], 70, deg(-90 + i * 120)));
  let s = `<path d="${polyline(v)} Z"/>`;
  s += `<circle cx="${c[0]}" cy="${c[1]}" r="35"/>`;
  s += dot(c[0], c[1] - 28, 14);
  s += `<path stroke-width="1.2" d="M100,10 L100,${f(v[1][1] + 26)}"/>`;
  for (let i = 0; i < 6; i++) s += dot(100, v[1][1] + 34 + i * 7, 1.8 - i * 0.22);
  for (const p of v) s += `<circle cx="${f(p[0])}" cy="${f(p[1])}" r="3.6"/>`;
  return svg(200, 220, s, 1.8);
}

function compass() {
  const c = 100;
  let s = `<circle cx="${c}" cy="${c}" r="84" stroke-width="1.6"/><circle cx="${c}" cy="${c}" r="76" stroke-width="1"/>`;
  for (let i = 0; i < 72; i++) {
    const a = deg(i * 5);
    const len = i % 18 === 0 ? 10 : i % 2 === 0 ? 5 : 3;
    const p0 = polar(c, c, 76, a), p1 = polar(c, c, 76 - len, a);
    s += `<path stroke-width="${i % 18 === 0 ? 1.6 : 0.9}" d="M${f(p0[0])},${f(p0[1])} L${f(p1[0])},${f(p1[1])}"/>`;
  }
  const point = (aDeg, L, W) => {
    const a = deg(aDeg);
    const tip = polar(c, c, L, a);
    const s1 = polar(c, c, W, a - deg(45)), s2 = polar(c, c, W, a + deg(45));
    return `<path d="M${c},${c} L${f(tip[0])},${f(tip[1])} L${f(s1[0])},${f(s1[1])} Z" fill="#000"/>` +
      `<path d="M${c},${c} L${f(tip[0])},${f(tip[1])} L${f(s2[0])},${f(s2[1])} Z"/>`;
  };
  for (let i = 0; i < 4; i++) s += point(-90 + i * 90, 62, 12);
  for (let i = 0; i < 4; i++) s += point(-45 + i * 90, 38, 9);
  s += `<circle cx="${c}" cy="${c}" r="4"/>`;
  return svg(200, 200, s, 1.4);
}

function triangleBand() {
  let s = `<path d="M0,8 L600,8 M0,62 L600,62" stroke-width="2.4"/><path d="M0,14 L600,14 M0,56 L600,56" stroke-width="1"/>`;
  const n = 20, w = 600 / n;
  for (let i = 0; i < n; i++) {
    const x = i * w;
    s += `<path ${i % 2 === 0 ? 'fill="#000"' : ''} d="M${f(x)},20 L${f(x + w)},20 L${f(x + w / 2)},50 Z"/>`;
    s += dot(x + w, 44, 1.8);
  }
  return svg(600, 70, s, 1.6);
}

function dotBand() {
  let s = `<path d="M0,6 L600,6 M0,74 L600,74" stroke-width="2"/>`;
  for (let row = 0; row < 9; row++) {
    const y = 14 + row * 6.5;
    const r = 2.2 * (1 - Math.abs(row - 4) / 4 * 0.7);
    const shift = row % 2 ? 3.25 : 0;
    for (let x = 4 + shift; x < 600; x += 6.5) s += dot(x, y, r);
  }
  return svg(600, 80, s);
}

// id değerlerini değiştirme, kayıt dosyaları bunlara başvurur.
// kind 'tattoo' dövmeyi, 'pattern' bant desenini belirtir. cm önerilen başlangıç genişliğidir.
export const BUILT_IN = [
  { id: 'daisy', category: 'botanical', kind: 'tattoo', build: daisy, cm: 7 },
  { id: 'olive-branch', category: 'botanical', kind: 'tattoo', build: oliveBranch, cm: 9 },
  { id: 'fern', category: 'botanical', kind: 'tattoo', build: fern, cm: 10 },
  { id: 'mountain-sun', category: 'line', kind: 'tattoo', build: mountainSun, cm: 6 },
  { id: 'wave', category: 'line', kind: 'tattoo', build: wave, cm: 6 },
  { id: 'arrow', category: 'line', kind: 'tattoo', build: arrow, cm: 12 },
  { id: 'moon-phases', category: 'sky', kind: 'tattoo', build: moonPhases, cm: 10 },
  { id: 'sun', category: 'sky', kind: 'tattoo', build: sun, cm: 6 },
  { id: 'constellation', category: 'sky', kind: 'tattoo', build: constellation, cm: 7 },
  { id: 'mandala', category: 'geometric', kind: 'tattoo', build: mandala, cm: 9 },
  { id: 'triangle-circle', category: 'geometric', kind: 'tattoo', build: triangleCircle, cm: 6 },
  { id: 'compass', category: 'geometric', kind: 'tattoo', build: compass, cm: 8 },
  { id: 'snake', category: 'animal', kind: 'tattoo', build: snake, cm: 9 },
  { id: 'birds', category: 'animal', kind: 'tattoo', build: birds, cm: 6 },
  { id: 'butterfly', category: 'animal', kind: 'tattoo', build: butterfly, cm: 6 },
  { id: 'triangle-band', category: 'band', kind: 'pattern', build: triangleBand, cm: 26, wrap: true },
  { id: 'dot-band', category: 'band', kind: 'pattern', build: dotBand, cm: 26, wrap: true },
];

const cache = new Map();
export function builtInSvg(id) {
  if (cache.has(id)) return cache.get(id);
  const t = BUILT_IN.find((x) => x.id === id);
  if (!t) return null;
  const s = t.build();
  cache.set(id, s);
  return s;
}
