// Mürekkebi gövdenin UV dokusuna işle ama her pikseli karşılık geldiği 3B noktaya göre hesapla ki izler UV dikişlerinde kopmasın ve başka gövdeye taşınabilsin.
import * as THREE from 'three';

export const MAX_SEGMENTS = 48;

// Şablon izdüşümü. Dokuya işlerken ve canlı önizlemede aynı kodu kullan.
export const DECAL_GLSL = /* glsl */`
uniform vec3 uDCenter;
uniform vec3 uDX;
uniform vec3 uDY;
uniform vec3 uDZ;
uniform vec2 uDSize;
uniform float uDWrap;
uniform float uDRadius;
uniform sampler2D uDImage;
uniform vec3 uDColor;
uniform float uDOriginal;
bool decalUv(vec3 p, vec3 n, out vec2 st) {
  vec3 d = p - uDCenter;
  vec3 l = vec3(dot(d, uDX), dot(d, uDY), dot(d, uDZ));
  if (uDWrap < 0.5) {
    float depth = 0.5 * max(uDSize.x, uDSize.y);
    st = l.xy / uDSize + 0.5;
    return abs(l.z) <= depth && dot(n, uDZ) >= 0.12;
  }
  // Silindir eksenini yüzeyin uDRadius kadar içinden ve uDY yönünde geçir.
  vec2 q = vec2(l.x, l.z + uDRadius);
  float rr = length(q);
  float th = atan(q.x, q.y);
  vec3 outward = normalize(uDX * q.x + uDZ * q.y);
  st = vec2(th * uDRadius / uDSize.x + 0.5, l.y / uDSize.y + 0.5);
  return rr >= uDRadius * 0.35 && rr <= uDRadius * 2.2 && dot(n, outward) >= 0.08;
}
vec4 sampleDecal(vec3 p, vec3 n) {
  vec2 st;
  if (!decalUv(p, n, st)) return vec4(0.0);
  if (st.x < 0.0 || st.y < 0.0 || st.x > 1.0 || st.y > 1.0) return vec4(0.0);
  vec4 t = texture2D(uDImage, st);
  // Küçültmede soluklaşan ince çizgileri koyulaştır.
  float a = min(1.0, t.a * 1.6);
  if (uDOriginal > 0.5) return t.a > 0.0 ? vec4(t.rgb / t.a * a, a) : vec4(0.0);
  return vec4(uDColor * a, a);
}
float decalOutline(vec3 p, vec3 n) {
  vec2 st;
  if (!decalUv(p, n, st)) return 0.0;
  vec2 w = fwidth(st) * 1.5;
  vec2 e = min(st, 1.0 - st);
  if (e.x < -w.x || e.y < -w.y) return 0.0;
  float edge = max(1.0 - smoothstep(0.0, w.x, abs(e.x)), 1.0 - smoothstep(0.0, w.y, abs(e.y)));
  float along = abs(e.x) < w.x ? st.y * uDSize.y : st.x * uDSize.x;
  float dash = step(0.5, fract(along / 0.004));
  return edge * dash;
}
`;

export function decalUniforms() {
  return {
    uDCenter: { value: new THREE.Vector3() },
    uDX: { value: new THREE.Vector3(1, 0, 0) },
    uDY: { value: new THREE.Vector3(0, 1, 0) },
    uDZ: { value: new THREE.Vector3(0, 0, 1) },
    uDSize: { value: new THREE.Vector2(0.05, 0.05) },
    uDWrap: { value: 0 },
    uDRadius: { value: 0.05 },
    uDImage: { value: null },
    uDColor: { value: new THREE.Color(0, 0, 0) },
    uDOriginal: { value: 0 },
  };
}

// Şablonun açısı uygulanmış yerel eksenlerini döndür. x sağ, y yukarı, z yüzey normalidir.
export function decalFrame(item) {
  const z = new THREE.Vector3().fromArray(item.normal).normalize();
  const up = new THREE.Vector3().fromArray(item.up);
  const y = up.sub(z.clone().multiplyScalar(up.dot(z))).normalize();
  const x = new THREE.Vector3().crossVectors(y, z).normalize();
  const a = (item.angle || 0) * Math.PI / 180;
  const xr = x.clone().multiplyScalar(Math.cos(a)).add(y.clone().multiplyScalar(Math.sin(a)));
  const yr = y.clone().multiplyScalar(Math.cos(a)).sub(x.clone().multiplyScalar(Math.sin(a)));
  return { x: xr, y: yr, z };
}

export function writeDecalUniforms(u, item, texture) {
  const f = decalFrame(item);
  u.uDCenter.value.fromArray(item.center);
  u.uDX.value.copy(f.x);
  u.uDY.value.copy(f.y);
  u.uDZ.value.copy(f.z);
  u.uDSize.value.set(item.width, item.width * item.aspect);
  u.uDWrap.value = item.wrap ? 1 : 0;
  u.uDRadius.value = item.wrapRadius || 0.05;
  u.uDImage.value = texture;
  u.uDColor.value.set(item.color || '#111111');
  u.uDOriginal.value = item.original ? 1 : 0;
}

const UV_VERTEX = /* glsl */`
attribute vec3 triCenter;
attribute float triRadius;
uniform vec4 uBounds;
varying vec3 vPos;
varying vec3 vNor;
void main() {
  vPos = position;
  vNor = normal;
  // Etki küresinin dışındaki üçgenleri tek noktaya indir ki piksel üretmesinler.
  if (distance(triCenter, uBounds.xyz) > uBounds.w + triRadius) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}
`;

const STROKE_FRAGMENT = /* glsl */`
#define MAX ${MAX_SEGMENTS}
uniform vec4 uA[MAX];
uniform vec4 uB[MAX];
uniform vec3 uN[MAX];
uniform int uCount;
uniform vec3 uColor;
varying vec3 vPos;
varying vec3 vNor;
void main() {
  vec3 n = normalize(vNor);
  float aa = max(length(fwidth(vPos)), 1e-6);
  float cover = 0.0;
  for (int i = 0; i < MAX; i++) {
    if (i >= uCount) break;
    if (dot(n, uN[i]) < -0.25) continue;
    vec3 a = uA[i].xyz, b = uB[i].xyz;
    vec3 ab = b - a;
    float h = clamp(dot(vPos - a, ab) / max(dot(ab, ab), 1e-14), 0.0, 1.0);
    // Doku pikselinden ince çizgiyi en az bir piksel genişlikte tam koyulukta işle.
    float r = max(mix(uA[i].w, uB[i].w, h), aa * 0.75);
    float d = length(vPos - a - ab * h);
    cover = max(cover, 1.0 - smoothstep(r - aa * 0.5, r + aa * 0.5, d));
  }
  if (cover <= 0.0) discard;
  gl_FragColor = vec4(uColor * cover, cover);
}
`;

const DECAL_FRAGMENT = /* glsl */`
${DECAL_GLSL}
varying vec3 vPos;
varying vec3 vNor;
void main() {
  vec4 c = sampleDecal(vPos, normalize(vNor));
  if (c.a <= 0.0) discard;
  gl_FragColor = c;
}
`;

const ISLAND_FRAGMENT = /* glsl */`
void main() { gl_FragColor = vec4(1.0); }
`;

const DILATE_VERTEX = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// Doku süzgeçlemesinde dikiş çizgisi görünmesin diye UV adalarının hemen dışındaki boş pikselleri en yakın ada pikseliyle doldur.
const DILATE_FRAGMENT = /* glsl */`
uniform sampler2D uRaw;
uniform sampler2D uIsland;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  if (texture2D(uIsland, vUv).r > 0.5) { gl_FragColor = texture2D(uRaw, vUv); return; }
  vec4 result = vec4(0.0);
  float best = 99.0;
  for (int y = -3; y <= 3; y++) {
    for (int x = -3; x <= 3; x++) {
      float d = float(x * x + y * y);
      if (d == 0.0 || d >= best) continue;
      vec2 o = vUv + vec2(float(x), float(y)) * uTexel;
      if (texture2D(uIsland, o).r < 0.5) continue;
      best = d;
      result = texture2D(uRaw, o);
    }
  }
  gl_FragColor = result;
}
`;

function buildPaintGeometry(g) {
  const src = new THREE.BufferGeometry();
  src.setAttribute('position', g.attributes.position);
  src.setAttribute('normal', g.attributes.normal);
  src.setAttribute('uv', g.attributes.uv);
  if (g.index) src.setIndex(g.index);
  const ni = src.index ? src.toNonIndexed() : src;
  const p = ni.attributes.position.array;
  const count = p.length / 3;
  const centers = new Float32Array(count * 3);
  const radii = new Float32Array(count);
  for (let t = 0; t < count; t += 3) {
    const cx = (p[t * 3] + p[t * 3 + 3] + p[t * 3 + 6]) / 3;
    const cy = (p[t * 3 + 1] + p[t * 3 + 4] + p[t * 3 + 7]) / 3;
    const cz = (p[t * 3 + 2] + p[t * 3 + 5] + p[t * 3 + 8]) / 3;
    let r = 0;
    for (let k = 0; k < 3; k++) {
      const i = (t + k) * 3;
      r = Math.max(r, Math.hypot(p[i] - cx, p[i + 1] - cy, p[i + 2] - cz));
    }
    for (let k = 0; k < 3; k++) {
      centers[(t + k) * 3] = cx; centers[(t + k) * 3 + 1] = cy; centers[(t + k) * 3 + 2] = cz;
      radii[t + k] = r;
    }
  }
  ni.setAttribute('triCenter', new THREE.BufferAttribute(centers, 3));
  ni.setAttribute('triRadius', new THREE.BufferAttribute(radii, 1));
  return ni;
}

const OVER_BLEND = {
  side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true,
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
};

export class PaintEngine {
  constructor(renderer, size) {
    this.renderer = renderer;
    this.size = size;
    const common = { depthBuffer: false, stencilBuffer: false };
    this.rtRaw = new THREE.WebGLRenderTarget(size, size, {
      ...common, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false,
    });
    this.rtDisplay = new THREE.WebGLRenderTarget(size, size, {
      ...common, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true,
    });
    this.rtDisplay.texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    this.rtIsland = new THREE.WebGLRenderTarget(size, size, {
      ...common, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false,
    });

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.uvScene = new THREE.Scene();
    this.bounds = { value: new THREE.Vector4(0, 0, 0, 1e6) };

    this.strokeMat = new THREE.ShaderMaterial({
      vertexShader: UV_VERTEX, fragmentShader: STROKE_FRAGMENT,
      uniforms: {
        uBounds: this.bounds,
        uA: { value: new Float32Array(MAX_SEGMENTS * 4) },
        uB: { value: new Float32Array(MAX_SEGMENTS * 4) },
        uN: { value: new Float32Array(MAX_SEGMENTS * 3) },
        uCount: { value: 0 },
        uColor: { value: new THREE.Color() },
      },
      ...OVER_BLEND,
    });
    this.decalMat = new THREE.ShaderMaterial({
      vertexShader: UV_VERTEX, fragmentShader: DECAL_FRAGMENT,
      uniforms: { uBounds: this.bounds, ...decalUniforms() },
      ...OVER_BLEND,
    });
    this.islandMat = new THREE.ShaderMaterial({
      vertexShader: UV_VERTEX, fragmentShader: ISLAND_FRAGMENT,
      uniforms: { uBounds: { value: new THREE.Vector4(0, 0, 0, 1e6) } },
      side: THREE.DoubleSide, depthTest: false, depthWrite: false,
    });

    this.dilateScene = new THREE.Scene();
    this.dilateMat = new THREE.ShaderMaterial({
      vertexShader: DILATE_VERTEX, fragmentShader: DILATE_FRAGMENT,
      uniforms: {
        uRaw: { value: this.rtRaw.texture },
        uIsland: { value: this.rtIsland.texture },
        uTexel: { value: new THREE.Vector2(1 / size, 1 / size) },
      },
      depthTest: false, depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.dilateMat);
    quad.frustumCulled = false;
    this.dilateScene.add(quad);

    this.uvMesh = null;
  }

  get texture() { return this.rtDisplay.texture; }

  setBody(geometry) {
    if (this.uvMesh) {
      this.uvScene.remove(this.uvMesh);
      this.uvMesh.geometry.dispose();
    }
    this.uvMesh = new THREE.Mesh(buildPaintGeometry(geometry), this.islandMat);
    this.uvMesh.frustumCulled = false;
    this.uvScene.add(this.uvMesh);
    this._draw(this.rtIsland, this.islandMat, true);
    this.clear();
  }

  _draw(rt, mat, clear = false) {
    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    const prevAuto = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(rt);
    if (clear) { r.setClearColor(0x000000, 0); r.clear(true, false, false); }
    if (mat) {
      this.uvMesh.material = mat;
      r.render(this.uvScene, this.camera);
    }
    r.setRenderTarget(prevTarget);
    r.autoClear = prevAuto;
  }

  clear() {
    this._draw(this.rtRaw, null, true);
    this.dilate();
  }

  dilate() {
    const r = this.renderer;
    const prev = r.getRenderTarget();
    r.setRenderTarget(this.rtDisplay);
    r.render(this.dilateScene, this.camera);
    r.setRenderTarget(prev);
  }

  // Çizgiyi `from` parçasından başlayarak işle. i. parça i. noktadan i+1. noktaya gider.
  stroke(item, from = 0) {
    const p = item.p, n = item.n, r = item.r;
    const pointCount = r.length;
    if (pointCount === 0) return;
    const segCount = Math.max(1, pointCount - 1);
    const u = this.strokeMat.uniforms;
    u.uColor.value.set(item.erase ? '#000000' : item.color);
    // Silgide hedef rengi 1 - kapsama ile çarp.
    this.strokeMat.blendSrc = item.erase ? THREE.ZeroFactor : THREE.OneFactor;
    for (let s = Math.max(0, from); s < segCount; s += MAX_SEGMENTS) {
      const count = Math.min(MAX_SEGMENTS, segCount - s);
      const A = u.uA.value, B = u.uB.value, N = u.uN.value;
      let cx = 0, cy = 0, cz = 0;
      for (let k = 0; k < count; k++) {
        const i = s + k, j = Math.min(pointCount - 1, i + 1);
        A[k * 4] = p[i * 3]; A[k * 4 + 1] = p[i * 3 + 1]; A[k * 4 + 2] = p[i * 3 + 2]; A[k * 4 + 3] = r[i];
        B[k * 4] = p[j * 3]; B[k * 4 + 1] = p[j * 3 + 1]; B[k * 4 + 2] = p[j * 3 + 2]; B[k * 4 + 3] = r[j];
        const nx = n[i * 3] + n[j * 3], ny = n[i * 3 + 1] + n[j * 3 + 1], nz = n[i * 3 + 2] + n[j * 3 + 2];
        const l = Math.hypot(nx, ny, nz) || 1;
        N[k * 3] = nx / l; N[k * 3 + 1] = ny / l; N[k * 3 + 2] = nz / l;
        cx += p[i * 3] + p[j * 3]; cy += p[i * 3 + 1] + p[j * 3 + 1]; cz += p[i * 3 + 2] + p[j * 3 + 2];
      }
      cx /= count * 2; cy /= count * 2; cz /= count * 2;
      let radius = 0;
      for (let k = 0; k < count; k++) {
        radius = Math.max(radius,
          Math.hypot(A[k * 4] - cx, A[k * 4 + 1] - cy, A[k * 4 + 2] - cz) + A[k * 4 + 3],
          Math.hypot(B[k * 4] - cx, B[k * 4 + 1] - cy, B[k * 4 + 2] - cz) + B[k * 4 + 3]);
      }
      this.bounds.value.set(cx, cy, cz, radius + 1e-4);
      u.uCount.value = count;
      this._draw(this.rtRaw, this.strokeMat);
    }
  }

  decal(item, texture) {
    if (!texture) return;
    writeDecalUniforms(this.decalMat.uniforms, item, texture);
    const w = item.width, h = item.width * item.aspect;
    let radius = Math.hypot(w, h) * 0.5 + 0.5 * Math.max(w, h);
    if (item.wrap) {
      const R = (item.wrapRadius || 0.05) * 2.3;
      radius = Math.hypot(h * 0.5, R) + R;
    }
    this.bounds.value.set(item.center[0], item.center[1], item.center[2], radius);
    this._draw(this.rtRaw, this.decalMat);
  }

  // Tüm öğeleri sırayla yeniden işle. Canlı düzenlenen şablon önizlemede göründüğü için `skip` ile atlanır.
  redrawAll(items, textureFor, skip = null) {
    this._draw(this.rtRaw, null, true);
    for (const it of items) {
      if (it === skip) continue;
      if (it.type === 'stroke') this.stroke(it, 0);
      else if (it.type === 'decal') this.decal(it, textureFor(it));
    }
    this.dilate();
  }

  dispose() {
    this.rtRaw.dispose(); this.rtDisplay.dispose(); this.rtIsland.dispose();
  }
}
