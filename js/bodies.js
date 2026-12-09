import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { buildMannequinGeometry } from './mannequin.js';
import { Surface } from './surface.js';
import { DECAL_GLSL, decalUniforms } from './paint.js';
import { t } from './i18n.js';

export const BODY_INFO = {
  mannequin: { realistic: false },
  female: { realistic: true, url: 'models/female.glb' },
  male: { realistic: true, url: 'models/male.glb' },
};

let gltfLoader = null;
function loader() {
  if (!gltfLoader) {
    const draco = new DRACOLoader();
    draco.setDecoderPath('vendor/three/addons/libs/draco/gltf/');
    gltfLoader = new GLTFLoader();
    gltfLoader.setDRACOLoader(draco);
  }
  return gltfLoader;
}

// Boya UV'sini ve mayo maskesini three'nin yerleşik adlarıyla çakışmayan niteliklere kopyala.
function prepareBodyGeometry(g) {
  g.setAttribute('paintUv', g.attributes.uv);
  const count = g.attributes.position.count;
  const mask = new Float32Array(count);
  const color = g.attributes.color;
  if (color) for (let i = 0; i < count; i++) mask[i] = color.getX(i);
  g.setAttribute('swimwear', new THREE.BufferAttribute(mask, 1));
  return g;
}

// Gövdeyi ayak tabanı y=0 ve x/z merkezi 0 olacak şekilde taşı.
function normalizeTo(geometries, bodyGeometry) {
  bodyGeometry.computeBoundingBox();
  const b = bodyGeometry.boundingBox;
  const shift = new THREE.Vector3(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
  for (const g of geometries) g.translate(shift.x, shift.y, shift.z);
}

export async function loadBody(id) {
  const info = BODY_INFO[id];
  if (id === 'mannequin') {
    const g = buildMannequinGeometry();
    normalizeTo([g], g);
    prepareBodyGeometry(g);
    g.computeBoundingBox();
    return { id, geometry: g, eyes: [], surface: new Surface(g), height: g.boundingBox.max.y, hasSwimwear: false };
  }
  const gltf = await loader().loadAsync(info.url);
  gltf.scene.updateMatrixWorld(true);
  let body = null;
  const eyes = [];
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    if (g.attributes.uv1) body = g;
    else eyes.push(g);
  });
  if (!body) throw new Error(t('err.bodyMesh', { url: info.url }));
  normalizeTo([body, ...eyes], body);
  prepareBodyGeometry(body);
  body.computeBoundingBox();
  return { id, geometry: body, eyes, surface: new Surface(body), height: body.boundingBox.max.y, hasSwimwear: true };
}

// Mürekkep dokusunu, canlı şablon önizlemesini ve mayo katmanını tek gölgelendiricide birleştir.
export function createSkinMaterial(inkTexture, inkSize) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xc68e6b, roughness: 0.62, metalness: 0 });
  const uniforms = {
    uInk: { value: inkTexture },
    uInkTexel: { value: 1 / inkSize },
    uHealed: { value: 0 },
    uSwimOn: { value: 1 },
    uSwimColor: { value: new THREE.Color('#3a3f44') },
    uPreviewOn: { value: 0 },
    uPreviewOutline: { value: 0 },
    uCursor: { value: new THREE.Vector4(0, 0, 0, 0) },
    uCursorN: { value: new THREE.Vector3(0, 0, 1) },
    uCursorOn: { value: 0 },
    uCursorColor: { value: new THREE.Color('#b2361e') },
    ...decalUniforms(),
  };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec2 paintUv;
attribute float swimwear;
varying vec2 vPaintUv;
varying float vSwim;
varying vec3 vBodyPos;
varying vec3 vBodyNor;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vPaintUv = paintUv;
vSwim = swimwear;
vBodyPos = position;
vBodyNor = normal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uInk;
uniform float uInkTexel;
uniform float uHealed;
uniform float uSwimOn;
uniform vec3 uSwimColor;
uniform float uPreviewOn;
uniform float uPreviewOutline;
uniform vec4 uCursor;
uniform vec3 uCursorN;
uniform float uCursorOn;
uniform vec3 uCursorColor;
varying vec2 vPaintUv;
varying float vSwim;
varying vec3 vBodyPos;
varying vec3 vBodyNor;
${DECAL_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec4 ink = texture2D(uInk, vPaintUv);
  vec3 c = diffuseColor.rgb * (1.0 - ink.a) + ink.rgb;
  if (uHealed > 0.5) {
    // İyileşmiş dövmeye yaklaş: mürekkebi komşu piksellerle yumuşat, rengi biraz soldur,
    // tenle çarparak karıştır ve tenin biraz görünmesine izin ver.
    vec4 soft = ink * 0.6;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.785398;
      soft += texture2D(uInk, vPaintUv + vec2(cos(a), sin(a)) * uInkTexel * 1.2) * 0.05;
    }
    float alpha = min(1.0, soft.a * 1.25) * 0.92;
    vec3 col = soft.a > 0.0 ? soft.rgb / soft.a : vec3(0.0);
    col = mix(col, vec3(dot(col, vec3(0.299, 0.587, 0.114))), 0.15);
    col *= mix(vec3(1.0), diffuseColor.rgb * 1.4, 0.35);
    c = mix(diffuseColor.rgb, col, alpha);
  }
  if (uPreviewOn > 0.5) {
    vec4 d = sampleDecal(vBodyPos, normalize(vBodyNor));
    c = c * (1.0 - d.a) + d.rgb;
    if (uPreviewOutline > 0.5) c = mix(c, uCursorColor, decalOutline(vBodyPos, normalize(vBodyNor)) * 0.9);
  }
  float w = max(fwidth(vSwim), 1e-4);
  float swim = clamp((vSwim - 0.5) / w + 0.5, 0.0, 1.0) * uSwimOn;
  diffuseColor.rgb = mix(c, uSwimColor, swim);
  // Fırça imlecini gerçek çapında ince bir halka olarak çiz.
  if (uCursorOn > 0.5 && dot(normalize(vBodyNor), uCursorN) > -0.2) {
    float aa = max(length(fwidth(vBodyPos)), 1e-6);
    float ring = 1.0 - smoothstep(aa * 0.6, aa * 1.6, abs(distance(vBodyPos, uCursor.xyz) - uCursor.w));
    diffuseColor.rgb = mix(diffuseColor.rgb, uCursorColor, ring * 0.9);
  }
}`);
  };
  return mat;
}

export function createEyeMaterial() {
  return new THREE.MeshStandardMaterial({ color: 0xa87a5c, roughness: 0.7, metalness: 0 });
}

// Yüzey noktasının mayo maskesindeki değerini döndür. 0,5 üstü örtülü bölgedir.
export function swimwearAt(body, tri, bary) {
  const m = body.geometry.attributes.swimwear.array;
  const idx = body.geometry.index ? body.geometry.index.array : null;
  const v = (k) => (idx ? idx[tri * 3 + k] : tri * 3 + k);
  return m[v(0)] * bary[0] + m[v(1)] * bary[1] + m[v(2)] * bary[2];
}

// Boya dokusunun bir pikselinin vücut üzerindeki ortalama boyunu mm olarak hesapla.
export function texelSizeMm(geometry, size) {
  const p = geometry.attributes.position.array;
  const uv = geometry.attributes.uv.array;
  const idx = geometry.index ? geometry.index.array : null;
  const count = idx ? idx.length : p.length / 3;
  let area3 = 0, areaUv = 0;
  for (let i = 0; i < count; i += 3) {
    const a = idx ? idx[i] : i, b = idx ? idx[i + 1] : i + 1, c = idx ? idx[i + 2] : i + 2;
    const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
    const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
    area3 += 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    const su = uv[b * 2] - uv[a * 2], sv = uv[b * 2 + 1] - uv[a * 2 + 1];
    const tu = uv[c * 2] - uv[a * 2], tv = uv[c * 2 + 1] - uv[a * 2 + 1];
    areaUv += 0.5 * Math.abs(su * tv - sv * tu);
  }
  return Math.sqrt(area3 / (areaUv * size * size)) * 1000;
}

// Yapı ayarı için bölge eksenleri. Mankenin A duruşundaki parça eksenlerinden alındı ve 1,735 m boya göredir.
const REF_HEIGHT = 1.735;
const REGIONS = [
  { name: 'torso', a: [0, 0.8, 0], b: [0, 1.42, 0] },
  { name: 'neck', a: [0, 1.42, -0.01], b: [0, 1.56, 0] },
  { name: 'head', a: [0, 1.56, 0.01], b: [0, 1.74, 0] },
];
for (const s of [1, -1]) {
  REGIONS.push(
    { name: 'upperArm', a: [s * 0.165, 1.395, -0.012], b: [s * 0.255, 1.075, -0.018] },
    { name: 'forearm', a: [s * 0.255, 1.075, -0.018], b: [s * 0.335, 0.86, 0] },
    { name: 'hand', a: [s * 0.336, 0.865, 0], b: [s * 0.4, 0.69, 0.016] },
    { name: 'thigh', a: [s * 0.088, 0.9, -0.006], b: [s * 0.102, 0.475, 0.004] },
    { name: 'shin', a: [s * 0.102, 0.48, 0.002], b: [s * 0.115, 0.07, -0.01] },
    { name: 'foot', a: [s * 0.115, 0.04, -0.07], b: [s * 0.13, 0.022, 0.175] },
  );
}

// Yapıya göre bölgelerin çevre katsayıları. Orta yapı modeli olduğu gibi bırakır.
export const BUILDS = {
  thin: { torso: 0.9, upperArm: 0.88, forearm: 0.92, thigh: 0.88, shin: 0.92 },
  medium: {},
  large: { torso: 1.18, upperArm: 1.15, forearm: 1.08, thigh: 1.15, shin: 1.08 },
};

export const HEIGHT_MIN_CM = 140;
export const HEIGHT_MAX_CM = 210;

export function shapeKey(heightCm, build) {
  return (heightCm ? Math.round(heightCm) : 'auto') + '/' + (BUILDS[build] ? build : 'medium');
}

// Gövdeyi boya göre ölçekle ve yapıya göre bölge bölge kalınlaştır ya da incelt.
// Özgün konumları ilk çağrıda sakla ki her seferinde özgün şekilden hesaplansın.
export function applyShape(body, heightCm, build) {
  const key = shapeKey(heightCm, build);
  if (body.shapeKey === key) return false;
  const pos = body.geometry.attributes.position;
  if (!body.basePositions) {
    body.basePositions = pos.array.slice();
    body.baseHeight = body.height;
    body.baseEyes = body.eyes.map((g) => g.attributes.position.array.slice());
  }
  const base = body.basePositions;
  const factors = BUILDS[build] || BUILDS.medium;
  const k = heightCm ? (heightCm / 100) / body.baseHeight : 1;
  const r = body.baseHeight / REF_HEIGHT;
  const regs = REGIONS.map((g) => ({
    a: g.a.map((v) => v * r), b: g.b.map((v) => v * r), f: factors[g.name] || 1,
  }));
  const out = pos.array;
  const proj = [0, 0, 0];
  for (let i = 0; i < base.length; i += 3) {
    const x = base[i], y = base[i + 1], z = base[i + 2];
    let wSum = 0, dx = 0, dy = 0, dz = 0;
    for (const g of regs) {
      const abx = g.b[0] - g.a[0], aby = g.b[1] - g.a[1], abz = g.b[2] - g.a[2];
      const l2 = abx * abx + aby * aby + abz * abz;
      const h = Math.max(0, Math.min(1, ((x - g.a[0]) * abx + (y - g.a[1]) * aby + (z - g.a[2]) * abz) / l2));
      proj[0] = g.a[0] + abx * h; proj[1] = g.a[1] + aby * h; proj[2] = g.a[2] + abz * h;
      const ox = x - proj[0], oy = y - proj[1], oz = z - proj[2];
      const d2 = ox * ox + oy * oy + oz * oz;
      // Yakın eksenin ağırlığını yüksek tut ki eklemlerde etki yumuşakça geçsin.
      const w = 1 / (d2 * d2 + 1e-10);
      wSum += w;
      dx += w * (g.f - 1) * ox; dy += w * (g.f - 1) * oy; dz += w * (g.f - 1) * oz;
    }
    out[i] = (x + dx / wSum) * k;
    out[i + 1] = (y + dy / wSum) * k;
    out[i + 2] = (z + dz / wSum) * k;
  }
  pos.needsUpdate = true;
  body.eyes.forEach((g, j) => {
    const src = body.baseEyes[j], dst = g.attributes.position.array;
    for (let i = 0; i < src.length; i++) dst[i] = src[i] * k;
    g.attributes.position.needsUpdate = true;
    g.computeBoundingSphere();
  });
  body.geometry.computeBoundingBox();
  body.geometry.computeBoundingSphere();
  body.height = body.geometry.boundingBox.max.y;
  body.surface = new Surface(body.geometry);
  body.texelMm = null;
  body.shapeKey = key;
  return true;
}
