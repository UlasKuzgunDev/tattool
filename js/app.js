import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BODY_INFO, loadBody, createSkinMaterial, createEyeMaterial, swimwearAt, texelSizeMm,
  applyShape, shapeKey, HEIGHT_MIN_CM, HEIGHT_MAX_CM,
} from './bodies.js';
import { PaintEngine, writeDecalUniforms, decalFrame } from './paint.js';
import { TextureLibrary } from './textures.js';
import { bindEraser } from './eraser.js';
import { DraftsDialog } from './drafts.js';
import { transferItems, transferSameMesh } from './transfer.js';
import { Catalog } from './catalog.js';
import { storage } from './storage.js';
import { encodeFile, decodeFile, toBase64Url, fromBase64Url, FILE_EXTENSION, MIME_TYPE } from './fileformat.js';
import { INK_COLORS, SKIN_TONES, SWIMWEAR_COLOR, BRUSH_MIN_MM, BRUSH_MAX_MM } from './constants.js';
import { t, locale, setLang, lang, translateDom, LANGUAGES } from './i18n.js';
import { theme, setTheme } from './theme.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const fmt = (v, d = 1) => v.toLocaleString(locale(), { minimumFractionDigits: d, maximumFractionDigits: d });

const canvas = $('#scene');
const viewport = $('#viewport');

if (!window.WebGL2RenderingContext) {
  document.body.innerHTML = '';
  const p = document.createElement('p');
  p.className = 'noscript';
  p.textContent = t('webgl.missing');
  document.body.append(p);
  throw new Error('WebGL2 yok');
}

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.setClearColor(0x000000, 0);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.6;
const keyLight = new THREE.DirectionalLight(0xfff6ec, 1.5);
keyLight.position.set(1.2, 2.6, 2.4);
scene.add(keyLight);
const rimLight = new THREE.DirectionalLight(0xe8eef8, 0.5);
rimLight.position.set(-2, 1.5, -2);
scene.add(rimLight);

const camera = new THREE.PerspectiveCamera(32, 1, 0.004, 40);

const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
const paintSize = !coarsePointer && renderer.capabilities.maxTextureSize >= 4096 ? 4096 : 2048;
const paint = new PaintEngine(renderer, paintSize);

const skinMat = createSkinMaterial(paint.texture, paintSize);
skinMat.userData.uniforms.uSwimColor.value.set(SWIMWEAR_COLOR);
const skinMesh = new THREE.Mesh(new THREE.BufferGeometry(), skinMat);
skinMesh.frustumCulled = false;
scene.add(skinMesh);
const eyeMat = createEyeMaterial();
const eyeGroup = new THREE.Group();
scene.add(eyeGroup);
const U = skinMat.userData.uniforms;

const makeId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function newDoc(body) {
  return {
    id: makeId(), name: '', body, skin: SKIN_TONES[2].value, swimwear: true, heightCm: null, build: 'medium', healed: false,
    created: new Date().toISOString(), items: [], view: null,
  };
}

const state = {
  tool: 'brush',
  tempOrbit: false,
  brushMm: 1.2,
  eraserMm: 5,
  ink: INK_COLORS[0].value,
  doc: newDoc('mannequin'),
  body: null,
  bodies: {},
  selected: null,
  selectedChanged: false,
  placing: null,
  undo: [],
  redo: [],
  revision: 0,
  transferCache: {},
  stroke: null,
  drag: null,
  pointers: new Set(),
  dirty: false,
  lastDilate: 0,
  hoverHit: null,
  lastPointer: null,
  viewChanged: false,
  saveStatus: null,
  minMm: BRUSH_MIN_MM,
  busy: false,
  pointerPos: new Map(),
  pinch: null,
  handleDrag: null,
};

const textures = new TextureLibrary(renderer, (source) => {
  if (state.doc.items.some((it) => it.type === 'decal' && it.source === source)) redraw();
  if (state.selected && state.selected.source === source) updatePreview(state.selected);
  if (state.placing && state.placing.source === source && state.hoverHit) updatePlacingPreview(state.hoverHit);
});

// Bu dinleyicileri OrbitControls'tan önce ekle. Gövdede çizim başlarsa kontrolleri o sürükleme boyunca kapat.
canvas.addEventListener('pointerdown', onPointerDown, { capture: true });
canvas.addEventListener('pointermove', onPointerMove);
canvas.addEventListener('pointerup', onPointerUp);
canvas.addEventListener('pointercancel', onPointerUp);
canvas.addEventListener('pointerleave', () => {
  state.lastPointer = null;
  state.hoverHit = null;
  if (!state.stroke) setCursor(null);
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
// Safari'nin sayfayı yakınlaştırma hareketi sahnedeki iki parmak hareketine karışmasın.
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
  viewport.addEventListener(type, (e) => e.preventDefault());
}

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.12;
controls.zoomToCursor = true;
controls.screenSpacePanning = true;
controls.minDistance = 0.05;
controls.maxDistance = 7;
controls.rotateSpeed = 0.8;
controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
controls.addEventListener('change', () => { state.viewChanged = true; });

function resetView() {
  const h = state.body ? state.body.height : 1.7;
  const dist = (h * 0.6) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  controls.target.set(0, h * 0.52, 0);
  camera.position.set(0, h * 0.56, dist);
  controls.update();
}

function showLoading(on) { $('#loading').hidden = !on; }

async function setBody(id, { transfer = true, items = null } = {}) {
  if (!BODY_INFO[id]) id = 'mannequin';
  if (state.body && state.body.id === id && !items) return true;
  finishSelection();
  cancelPlacing();
  showLoading(!state.bodies[id]);
  let body;
  try {
    body = state.bodies[id] || (state.bodies[id] = await loadBody(id));
  } catch (err) {
    showLoading(false);
    toast(t('toast.modelFailed', { msg: err.message }));
    updateBodySwitch();
    return false;
  }
  showLoading(false);
  const prev = state.body;
  const prevSurface = prev ? prev.surface : null;
  const reshaped = applyShape(body, state.doc.heightCm, state.doc.build);
  let next = items;
  let note = null;
  if (!next) {
    next = state.doc.items;
    if (transfer && prev && prev.id !== id && next.length) {
      state.transferCache[prev.id] = { items: next, revision: state.revision };
      const cached = state.transferCache[id];
      if (cached && cached.revision === state.revision) {
        next = cached.items;
        note = t('toast.restored');
      } else {
        next = transferItems(next, { ...prev, surface: prevSurface }, body);
        note = BODY_INFO[id].realistic && BODY_INFO[prev.id].realistic
          ? t('toast.transferExact')
          : t('toast.transferApprox');
      }
    }
  }
  state.body = body;
  state.doc.body = id;
  state.doc.items = next;
  skinMesh.geometry = body.geometry;
  eyeGroup.clear();
  for (const g of body.eyes) eyeGroup.add(new THREE.Mesh(g, eyeMat));
  if (reshaped || body !== prev) refreshBodyMesh();
  redraw();
  updateUndoButtons();
  updateShapeUi();
  updateBodySwitch();
  updateSwimwear();
  updatePanel();
  if (note && prev && prev.id !== id && hiddenBySwimwear(next)) note += ' ' + t('toast.transferUnderSwimwear');
  if (note) toast(note, 5000);
  return true;
}

// Gövdenin konumları değişince boya geometrisini ve en ince fırça değerini yenile.
function refreshBodyMesh() {
  const body = state.body;
  paint.setBody(body.geometry);
  if (!body.texelMm) body.texelMm = texelSizeMm(body.geometry, paintSize);
  state.minMm = Math.max(BRUSH_MIN_MM, Math.ceil(body.texelMm * 10) / 10);
  state.brushMm = Math.max(state.brushMm, state.minMm);
  state.eraserMm = Math.max(state.eraserMm, state.minMm);
}

// Boy ya da yapı değişince gövdeyi yeniden şekillendir ve çizimleri aynı yüzey noktalarına taşı.
function changeShape(heightCm, build) {
  if (state.busy || shapeKey(heightCm, build) === shapeKey(state.doc.heightCm, state.doc.build)) return;
  finishSelection();
  cancelPlacing();
  pushHistory();
  const oldSurface = state.body.surface;
  state.doc.heightCm = heightCm;
  state.doc.build = build;
  applyShape(state.body, heightCm, build);
  state.doc.items = transferSameMesh(state.doc.items, oldSurface, state.body.surface);
  state.transferCache = {};
  refreshBodyMesh();
  redraw();
  updateShapeUi();
  updatePanel();
  commitChange();
}

function updateShapeUi() {
  const h = state.doc.heightCm || (state.body ? Math.round(state.body.height * 100) : '');
  if (document.activeElement !== $('#body-height')) $('#body-height').value = String(h);
  for (const b of $$('#build-switch button')) b.setAttribute('aria-pressed', String(b.dataset.build === (state.doc.build || 'medium')));
}

function swimwearVisible() {
  return !!(state.body && state.body.hasSwimwear && state.doc.swimwear);
}

// Öğelerin bir kısmı mayonun altında kalıyorsa true döndür. Çizgilerde her beşinci noktaya bak.
function hiddenBySwimwear(items) {
  if (!swimwearVisible()) return false;
  const surf = state.body.surface;
  const covered = (p) => {
    const s = surf.closestPoint(p, 0.02);
    return s && swimwearAt(state.body, s.tri, s.bary) > 0.5;
  };
  for (const it of items) {
    if (it.type === 'decal' && covered(it.center)) return true;
    if (it.type === 'stroke' && !it.erase) {
      for (let i = 0; i < it.r.length; i += 5) if (covered([it.p[i * 3], it.p[i * 3 + 1], it.p[i * 3 + 2]])) return true;
    }
  }
  return false;
}

// Bağlı silgisi olan şablonda silinmiş kopyayı, diğerlerinde şablonun kendi dokusunu kullan.
function textureFor(it) {
  return it.erase && it.erase.length ? textures.erased(it.source, it.erase) : textures.get(it.source);
}

function redraw() {
  if (!state.body) return;
  paint.redrawAll(state.doc.items, textureFor, state.selected);
  state.dirty = false;
}

function markDirty() { state.dirty = true; }

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function pick(x, y) {
  if (!state.body) return null;
  const r = canvas.getBoundingClientRect();
  ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const o = raycaster.ray.origin, d = raycaster.ray.direction;
  return state.body.surface.raycast([o.x, o.y, o.z], [d.x, d.y, d.z]);
}

function effectiveTool() { return state.tempOrbit ? 'orbit' : state.tool; }

function brushRadius() {
  return (state.tool === 'eraser' ? state.eraserMm : state.brushMm) / 2000;
}

function takePointer(e) {
  controls.enabled = false;
  try { canvas.setPointerCapture(e.pointerId); } catch { /* yoksay */ }
  e.preventDefault();
  e.stopImmediatePropagation();
}

function releasePointer(e) {
  try { canvas.releasePointerCapture(e.pointerId); } catch { /* yoksay */ }
  controls.enabled = true;
}

function onPointerDown(e) {
  state.pointers.add(e.pointerId);
  state.pointerPos.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!state.body) return;
  if (state.pointers.size > 1) {
    // Şablonu tutan parmağa ikinci parmak eklenirse iki parmakla ölçekle ve döndür.
    if (state.drag && state.selected && !state.pinch) {
      startPinch(state.drag.pointerId, e.pointerId);
      takePointer(e);
      return;
    }
    // İkinci parmak gelirse süren çizimi iptal et.
    if (state.stroke) cancelStroke();
    return;
  }
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  // Her yeni dokunuşta tek parmağı yeniden döndürmeye bağla; çizim başlarsa aşağıda kapatılır.
  if (e.pointerType === 'touch') controls.touches.ONE = THREE.TOUCH.ROTATE;
  const tool = effectiveTool();
  if (tool === 'orbit') return;
  const hit = pick(e.clientX, e.clientY);
  const touch = e.pointerType === 'touch';

  if (state.placing) {
    if (hit) { placeDecal(hit); takePointer(e); state.drag = { pointerId: e.pointerId }; }
    return;
  }
  if (state.selected) {
    if (!hit) return;
    if (decalContains(state.selected, hit.point)) {
      state.drag = { pointerId: e.pointerId };
      takePointer(e);
      return;
    }
    finishSelection();
    if (tool === 'move' && trySelect(hit)) {
      state.drag = { pointerId: e.pointerId };
      takePointer(e);
    } else if (!touch) {
      takePointer(e);
    }
    return;
  }
  if (!hit) return;
  if (tool === 'move') {
    if (trySelect(hit)) {
      state.drag = { pointerId: e.pointerId };
      takePointer(e);
    } else if (!touch) {
      takePointer(e);
    }
    return;
  }
  if (tool === 'brush' || tool === 'eraser') {
    beginStroke(e, hit);
    if (touch) {
      // Dokunuşu kameradan saklama ki ikinci parmak gelince iki parmak hareketi doğru tanınsın.
      // Tek parmağın kamerayı döndürmesini kapat ki çizerken görünüm kıpırdamasın.
      controls.touches.ONE = null;
    } else {
      takePointer(e);
    }
  }
}

function onPointerMove(e) {
  state.lastPointer = { x: e.clientX, y: e.clientY };
  if (state.pointerPos.has(e.pointerId)) state.pointerPos.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (state.pinch && state.pinch.ids.includes(e.pointerId)) {
    updatePinch();
    return;
  }
  if (state.stroke && e.pointerId === state.stroke.pointerId) {
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    const list = evs.length ? evs : [e];
    const from = Math.max(0, state.stroke.item.r.length - 1);
    let item = state.stroke.item;
    for (const ev of list) sampleTo(ev.clientX, ev.clientY, pressureOf(ev));
    if (state.stroke.item === item) paint.stroke(item, from);
    markDirty();
    const last = state.stroke.lastHit;
    if (last) setCursor(last);
    return;
  }
  if (state.drag && e.pointerId === state.drag.pointerId && state.selected) {
    const hit = pick(e.clientX, e.clientY);
    if (hit) moveSelectedTo(hit);
    return;
  }
  if (state.pointers.size > 1) return;
  state.lastPointer = { x: e.clientX, y: e.clientY };
  const hit = pick(e.clientX, e.clientY);
  state.hoverHit = hit;
  if (state.placing) {
    if (hit) updatePlacingPreview(hit); else U.uPreviewOn.value = 0;
    return;
  }
  const tool = effectiveTool();
  if ((tool === 'brush' || tool === 'eraser') && !state.selected && hit) setCursor(hit);
  else setCursor(null);
}

function onPointerUp(e) {
  state.pointers.delete(e.pointerId);
  state.pointerPos.delete(e.pointerId);
  if (state.pinch && state.pinch.ids.includes(e.pointerId)) {
    state.pinch = null;
    state.drag = null;
    releasePointer(e);
    return;
  }
  if (state.stroke && e.pointerId === state.stroke.pointerId) {
    endStroke();
    releasePointer(e);
    return;
  }
  if (state.drag && e.pointerId === state.drag.pointerId) {
    state.drag = null;
    releasePointer(e);
    return;
  }
  if (!controls.enabled && state.pointers.size === 0) controls.enabled = true;
}

function pressureOf(e) {
  return e.pointerType === 'pen' && e.pressure > 0 ? 0.25 + 0.75 * e.pressure : 1;
}

function setCursor(hit) {
  if (!hit) { U.uCursorOn.value = 0; return; }
  U.uCursorOn.value = 1;
  U.uCursor.value.set(hit.point[0], hit.point[1], hit.point[2], brushRadius());
  U.uCursorN.value.fromArray(hit.normal);
}

function newStrokeItem() {
  const erase = state.tool === 'eraser' && !state.tempOrbit;
  return { type: 'stroke', color: erase ? '#000000' : state.ink, erase, p: [], n: [], r: [] };
}

function beginStroke(e, hit) {
  pushHistory();
  const item = newStrokeItem();
  state.doc.items.push(item);
  state.stroke = { pointerId: e.pointerId, item, created: [item], lastX: e.clientX, lastY: e.clientY, gap: false, lastHit: hit, underSwim: false };
  addPoint(hit, pressureOf(e));
  paint.stroke(item, 0);
  markDirty();
}

function addPoint(hit, pressure) {
  const it = state.stroke.item;
  const r = brushRadius() * pressure;
  const n = it.r.length;
  if (n) {
    const dx = hit.point[0] - it.p[n * 3 - 3], dy = hit.point[1] - it.p[n * 3 - 2], dz = hit.point[2] - it.p[n * 3 - 1];
    if (Math.hypot(dx, dy, dz) < Math.max(r * 0.25, 0.00003)) return;
  }
  it.p.push(...hit.point);
  it.n.push(...hit.normal);
  it.r.push(r);
  state.stroke.lastHit = hit;
  if (!it.erase && swimwearVisible() && swimwearAt(state.body, hit.tri, hit.bary) > 0.5) state.stroke.underSwim = true;
}

// Son konumdan yeni konuma ekranda 2 piksellik adımlarla örnek al ki çizgi yüzeyi izlesin.
function sampleTo(x, y, pressure) {
  const s = state.stroke;
  const dx = x - s.lastX, dy = y - s.lastY;
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 2));
  for (let i = 1; i <= steps; i++) {
    const hit = pick(s.lastX + (dx * i) / steps, s.lastY + (dy * i) / steps);
    if (!hit) { s.gap = true; continue; }
    if (s.gap) {
      // Gövdeden çıkıp geri girildiğinde araya köprü çizme, yeni çizgi başlat.
      paint.stroke(s.item, Math.max(0, s.item.r.length - 2));
      const item = newStrokeItem();
      state.doc.items.push(item);
      s.created.push(item);
      s.item = item;
      s.gap = false;
      addPoint(hit, pressure);
      paint.stroke(item, 0);
      continue;
    }
    addPoint(hit, pressure);
  }
  s.lastX = x; s.lastY = y;
}

function endStroke() {
  const s = state.stroke;
  if (s.underSwim) toast(t('toast.underSwimwear'), 4500);
  state.stroke = null;
  state.doc.items = state.doc.items.filter((it) => it.type !== 'stroke' || it.r.length > 0);
  let rebound = false;
  for (const it of s.created) {
    if (!it.erase || !state.doc.items.includes(it)) continue;
    const out = bindEraser(state.doc.items, it, textures);
    if (out) { state.doc.items = out; rebound = true; }
  }
  if (rebound) redraw();
  else paint.dilate();
  state.dirty = false;
  commitChange();
}

function cancelStroke() {
  state.stroke = null;
  const entry = state.undo.pop();
  state.doc.items = entry ? entry.items : [];
  redraw();
  controls.enabled = true;
  updateUndoButtons();
}

function cameraUp() {
  return new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
}

function wrapRadiusAt(hit) {
  const th = state.body.surface.thickness(hit.point, hit.normal);
  return th ? Math.min(0.2, Math.max(0.015, th / 2)) : 0.05;
}

// Sarılan şablon için uzvun eksenini bul. Uzvun ortasından teğet düzlemdeki yönlere ışın gönder ve en uzun yolu veren yönü seç.
function limbAxis(hit, radius) {
  const n = new THREE.Vector3().fromArray(hit.normal);
  const c = new THREE.Vector3().fromArray(hit.point).addScaledVector(n, -radius);
  const ref = cameraUp();
  const t1 = ref.clone().addScaledVector(n, -ref.dot(n));
  if (t1.lengthSq() < 1e-8) t1.set(1, 0, 0).addScaledVector(n, -n.x);
  t1.normalize();
  const t2 = new THREE.Vector3().crossVectors(n, t1);
  const surf = state.body.surface;
  let best = t1.clone(), bestLen = -1;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI;
    const d = t1.clone().multiplyScalar(Math.cos(a)).addScaledVector(t2, Math.sin(a));
    const f = surf.raycast(c.toArray(), d.toArray());
    const b = surf.raycast(c.toArray(), d.clone().negate().toArray());
    const len = Math.min(f ? f.t : 2, 2) + Math.min(b ? b.t : 2, 2);
    if (len > bestLen) { bestLen = len; best = d; }
  }
  if (best.dot(ref) < 0) best.negate();
  return best.toArray();
}

function makeDecal(p, hit) {
  const wrapRadius = wrapRadiusAt(hit);
  return {
    type: 'decal', source: p.source,
    center: hit.point.slice(), normal: hit.normal.slice(),
    up: p.wrap ? limbAxis(hit, wrapRadius) : cameraUp().toArray(),
    angle: 0,
    width: p.wrap ? 2 * Math.PI * wrapRadius : p.width,
    aspect: p.aspect, wrap: !!p.wrap, wrapRadius,
    color: p.color, original: !!p.original,
  };
}

function decalContains(item, point) {
  const f = decalFrame(item);
  const d = new THREE.Vector3(point[0] - item.center[0], point[1] - item.center[1], point[2] - item.center[2]);
  const lx = d.dot(f.x), ly = d.dot(f.y), lz = d.dot(f.z);
  const w = item.width * 0.5 + 0.003, h = item.width * item.aspect * 0.5 + 0.003;
  if (!item.wrap) return Math.abs(lx) <= w && Math.abs(ly) <= h && Math.abs(lz) <= Math.max(w, h);
  const R = item.wrapRadius || 0.05;
  const qx = lx, qy = lz + R;
  const rr = Math.hypot(qx, qy);
  return rr > R * 0.35 && rr < R * 2.2 && Math.abs(Math.atan2(qx, qy) * R) <= w && Math.abs(ly) <= h;
}

function trySelect(hit) {
  const items = state.doc.items;
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.type === 'decal' && decalContains(it, hit.point)) { select(it); return true; }
  }
  return false;
}

function cloneDecal(it) {
  return { ...it, center: it.center.slice(), normal: it.normal.slice(), up: it.up.slice() };
}

function select(item) {
  pushHistory();
  const copy = cloneDecal(item);
  state.doc.items[state.doc.items.indexOf(item)] = copy;
  state.selected = copy;
  state.selectedChanged = false;
  setTool('move');
  redraw();
  updatePreview(copy);
  updatePanel();
}


function finishSelection() {
  if (!state.selected) return;
  const changed = state.selectedChanged;
  state.selected = null;
  state.drag = null;
  U.uPreviewOn.value = 0;
  if (!changed) {
    const entry = state.undo.pop();
    if (entry) state.doc.items = entry.items;
  } else {
    commitChange();
  }
  redraw();
  updatePanel();
  updateUndoButtons();
}

function deleteSelected() {
  if (!state.selected) return;
  state.doc.items = state.doc.items.filter((it) => it !== state.selected);
  state.selectedChanged = true;
  finishSelection();
}

function updatePreview(item) {
  const tex = textureFor(item);
  if (!tex) { U.uPreviewOn.value = 0; return; }
  writeDecalUniforms(U, item, tex);
  U.uPreviewOn.value = 1;
  U.uPreviewOutline.value = item === state.selected ? 1 : 0;
}

function changeSelected(fn) {
  if (!state.selected) return;
  fn(state.selected);
  state.selectedChanged = true;
  updatePreview(state.selected);
  updateDecalPanel();
}

const MIN_SIZE = 0.005, MAX_SIZE = 0.6;
const clampSize = (v) => Math.min(MAX_SIZE, Math.max(MIN_SIZE, v));

function startPinch(a, b) {
  const p = state.pointerPos.get(a), q = state.pointerPos.get(b);
  const it = state.selected;
  state.pinch = {
    ids: [a, b],
    d0: Math.max(1, Math.hypot(q.x - p.x, q.y - p.y)),
    a0: Math.atan2(q.y - p.y, q.x - p.x),
    w0: it.width, angle0: it.angle || 0,
  };
}

function updatePinch() {
  const pn = state.pinch;
  const p = state.pointerPos.get(pn.ids[0]), q = state.pointerPos.get(pn.ids[1]);
  if (!p || !q) return;
  const k = Math.hypot(q.x - p.x, q.y - p.y) / pn.d0;
  // Ekranda y aşağı doğru artar; saat yönünün tersine dönüşü pozitif açı say.
  const da = -(Math.atan2(q.y - p.y, q.x - p.x) - pn.a0) * 180 / Math.PI;
  changeSelected((it) => {
    it.width = clampSize(pn.w0 * k);
    it.angle = snapAngle(normalizeAngle(pn.angle0 + da));
  });
}

function normalizeAngle(a) {
  return ((((a + 180) % 360) + 360) % 360) - 180;
}

// Seçili şablonun köşe, kenar ve merkez noktalarını 3B olarak hesapla. Sarılı şablonda noktaları silindir üzerine koy.
function decalAnchors(it) {
  const f = decalFrame(it);
  const c = new THREE.Vector3().fromArray(it.center);
  const w = it.width, h = it.width * it.aspect;
  let at;
  if (!it.wrap) {
    at = (u, v) => c.clone().addScaledVector(f.x, u * w).addScaledVector(f.y, v * h);
  } else {
    const R = it.wrapRadius || 0.05;
    const axis = c.clone().addScaledVector(f.z, -R);
    at = (u, v) => {
      const th = Math.max(-Math.PI * 0.9, Math.min(Math.PI * 0.9, (u * w) / R));
      return axis.clone().addScaledVector(f.x, R * Math.sin(th)).addScaledVector(f.z, R * Math.cos(th)).addScaledVector(f.y, v * h);
    };
  }
  return {
    center: c, normal: f.z,
    nw: at(-0.5, 0.5), ne: at(0.5, 0.5), sw: at(-0.5, -0.5), se: at(0.5, -0.5),
    e: at(0.5, 0), n: at(0, 0.5),
  };
}

function toScreen(v) {
  const r = viewport.getBoundingClientRect();
  const p = v.clone().project(camera);
  return { x: (p.x + 1) / 2 * r.width, y: (1 - p.y) / 2 * r.height, front: p.z < 1 };
}

const handleBox = () => $('#decal-handles');

function updateHandles() {
  const box = handleBox();
  const it = state.selected;
  if (!it || state.pinch) { box.hidden = true; return; }
  const an = decalAnchors(it);
  const toCam = camera.position.clone().sub(an.center).normalize();
  if (toCam.dot(an.normal) < 0.05) { box.hidden = true; return; }
  box.hidden = false;
  const c = toScreen(an.center);
  const place = (name, p) => {
    const el = box.querySelector(`[data-handle="${name}"]`);
    el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
  };
  for (const k of ['nw', 'ne', 'sw', 'se', 'e', 'n']) place(k, toScreen(an[k]));
  const n = toScreen(an.n);
  const dx = n.x - c.x, dy = n.y - c.y, l = Math.hypot(dx, dy) || 1;
  place('rotate', { x: n.x + (dx / l) * 28, y: n.y + (dy / l) * 28 });
}

function onHandleDown(e) {
  const el = e.target.closest('[data-handle]');
  if (!el || !state.selected) return;
  e.preventDefault();
  e.stopPropagation();
  el.setPointerCapture(e.pointerId);
  // Şablonu tutan parmak varken tutamağa değen ikinci parmak da iki parmak hareketini başlatsın.
  if (state.drag && !state.pinch) {
    state.pointerPos.set(e.pointerId, { x: e.clientX, y: e.clientY });
    startPinch(state.drag.pointerId, e.pointerId);
    return;
  }
  const it = state.selected;
  const r = viewport.getBoundingClientRect();
  const c = toScreen(new THREE.Vector3().fromArray(it.center));
  const cx = c.x + r.left, cy = c.y + r.top;
  state.handleDrag = {
    type: el.dataset.handle, pointerId: e.pointerId, cx, cy,
    d0: Math.max(1, Math.hypot(e.clientX - cx, e.clientY - cy)),
    a0: Math.atan2(e.clientY - cy, e.clientX - cx),
    w0: it.width, h0: it.width * it.aspect, angle0: it.angle || 0,
  };
}

function onHandleMove(e) {
  if (state.pinch && state.pinch.ids.includes(e.pointerId)) {
    state.pointerPos.set(e.pointerId, { x: e.clientX, y: e.clientY });
    updatePinch();
    return;
  }
  const hd = state.handleDrag;
  if (!hd || e.pointerId !== hd.pointerId) return;
  const k = Math.hypot(e.clientX - hd.cx, e.clientY - hd.cy) / hd.d0;
  changeSelected((it) => {
    if (hd.type === 'rotate') {
      const da = -(Math.atan2(e.clientY - hd.cy, e.clientX - hd.cx) - hd.a0) * 180 / Math.PI;
      it.angle = snapAngle(normalizeAngle(hd.angle0 + da));
    } else if (hd.type === 'e') {
      it.width = clampSize(hd.w0 * k);
      it.aspect = hd.h0 / it.width;
    } else if (hd.type === 'n') {
      it.aspect = clampSize(hd.h0 * k) / hd.w0;
    } else {
      it.width = clampSize(hd.w0 * k);
    }
  });
}

function onHandleUp(e) {
  if (state.pinch && state.pinch.ids.includes(e.pointerId)) {
    state.pointerPos.delete(e.pointerId);
    state.pinch = null;
    state.drag = null;
    controls.enabled = true;
    return;
  }
  if (state.handleDrag && e.pointerId === state.handleDrag.pointerId) state.handleDrag = null;
}

function moveSelectedTo(hit) {
  changeSelected((it) => {
    it.center = hit.point.slice();
    it.normal = hit.normal.slice();
    if (it.wrap) {
      it.wrapRadius = wrapRadiusAt(hit);
      it.up = limbAxis(hit, it.wrapRadius);
    }
  });
}

async function startPlacing(opts) {
  finishSelection();
  try {
    const [aspect] = await Promise.all([textures.aspect(opts.source), textures.load(opts.source)]);
    state.placing = { ...opts, aspect };
  } catch (err) {
    toast(t('toast.templateFailed', { msg: err.message }));
    return;
  }
  setTool('move');
  viewport.classList.add('is-placing');
  updatePanel();
}

function cancelPlacing() {
  if (!state.placing) return;
  state.placing = null;
  U.uPreviewOn.value = 0;
  viewport.classList.remove('is-placing');
  updatePanel();
}

function updatePlacingPreview(hit) {
  updatePreview(makeDecal(state.placing, hit));
}

function placeDecal(hit) {
  const item = makeDecal(state.placing, hit);
  state.placing = null;
  viewport.classList.remove('is-placing');
  pushHistory();
  state.doc.items.push(item);
  state.selected = item;
  state.selectedChanged = true;
  setTool('move');
  redraw();
  updatePreview(item);
  updatePanel();
  if (swimwearVisible() && swimwearAt(state.body, hit.tri, hit.bary) > 0.5) toast(t('toast.underSwimwear'), 4500);
}

// Geçmiş kaydı vücudu da tutar ki vücut değişimi geri alınabilsin.
function pushHistory() {
  state.undo.push({ body: state.body.id, shape: currentShape(), items: state.doc.items.slice() });
  if (state.undo.length > 120) state.undo.shift();
  state.redo = [];
}

function commitChange() {
  state.revision++;
  updateUndoButtons();
  updateEmptyState();
  scheduleSave();
}

function currentShape() {
  return { heightCm: state.doc.heightCm, build: state.doc.build };
}

async function stepHistory(from, to) {
  if (state.stroke || state.busy) return;
  finishSelection();
  cancelPlacing();
  if (!from.length) return;
  const entry = from.pop();
  const current = { body: state.body.id, shape: currentShape(), items: state.doc.items };
  const shape = entry.shape || current.shape;
  const shapeChanged = shapeKey(shape.heightCm, shape.build) !== shapeKey(state.doc.heightCm, state.doc.build);
  state.busy = true;
  try {
    if (entry.body !== state.body.id || shapeChanged) {
      state.doc.heightCm = shape.heightCm;
      state.doc.build = shape.build;
      if (!(await setBody(entry.body, { items: entry.items }))) { from.push(entry); return; }
    } else {
      state.doc.items = entry.items;
      redraw();
    }
    to.push(current);
    state.revision++;
    scheduleSave();
  } finally {
    state.busy = false;
    updateUndoButtons();
    updateEmptyState();
  }
}

const undo = () => stepHistory(state.undo, state.redo);
const redo = () => stepHistory(state.redo, state.undo);

function updateUndoButtons() {
  $('#undo').disabled = !state.undo.length;
  $('#redo').disabled = !state.redo.length;
}

async function collectImages() {
  const map = new Map();
  for (const it of state.doc.items) {
    if (it.type === 'decal' && it.source.startsWith('image:') && !map.has(it.source)) {
      const rec = await textures.imageRecord(it.source);
      if (rec) map.set(it.source, rec);
    }
  }
  return map;
}

async function encodeDocument() {
  state.doc.view = { position: camera.position.toArray(), target: controls.target.toArray() };
  return encodeFile(state.doc, await collectImages());
}

let saveTimer = 0;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 700);
}

// Açık taslağı hemen kaydet. İçinde öğe ya da adı olmayan taslağı listeye ekleme.
async function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  const doc = state.doc;
  if (!doc.items.length && !doc.name) return;
  try {
    const bytes = await encodeDocument();
    await storage.putDraft({
      id: doc.id, name: doc.name || '', body: doc.body, count: doc.items.length,
      updated: new Date().toISOString(), bytes,
    });
    await storage.setCurrentId(doc.id);
    state.saveStatus = { ok: true, at: new Date() };
  } catch {
    state.saveStatus = { ok: false };
  }
  renderSaveStatus();
}

// Başka bir taslağa geçmeden önce bekleyen kaydı yaz.
async function flushSave() {
  if (saveTimer) await saveNow();
}

function renderSaveStatus() {
  const st = state.saveStatus;
  const el = $('#save-state');
  if (!st) { el.textContent = ''; return; }
  el.textContent = st.ok
    ? t('save.ok', { time: st.at.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) })
    : t('save.failed');
}

async function loadDecoded({ doc, images, skipped }, id = null) {
  for (const im of images) await textures.registerImage(im.key, { mime: im.mime, name: im.name, bytes: im.bytes });
  finishSelection();
  cancelPlacing();
  const items = doc.items || [];
  const base = newDoc(doc.body);
  state.doc = { ...base, ...doc, id: id || base.id, skin: doc.skin || base.skin, items };
  state.saveStatus = null;
  renderSaveStatus();
  if (id) storage.setCurrentId(id).catch(() => {});
  state.transferCache = {};
  const ok = await setBody(state.doc.body, { items });
  if (!ok) return false;
  state.undo = [];
  state.redo = [];
  updateUndoButtons();
  if (skipped) toast(t('toast.skippedTemplates', { n: skipped }), 5000);
  state.revision++;
  applyDocToUi();
  if (doc.view && doc.view.position && doc.view.target) {
    camera.position.fromArray(doc.view.position);
    controls.target.fromArray(doc.view.target);
    controls.update();
  } else {
    resetView();
  }
  return true;
}

function fileName() {
  const fallback = t('file.defaultName');
  const base = (state.doc.name || fallback).trim()
    .replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '-').slice(0, 60) || fallback;
  return base + FILE_EXTENSION;
}

const EXPORT_LONG_SIDE = 2400;

// Ekrandaki görünümü yüksek çözünürlükte çiz ve sahne zeminiyle birlikte PNG olarak indir.
async function exportPng() {
  finishSelection();
  cancelPlacing();
  setCursor(null);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const maxSide = Math.min(renderer.capabilities.maxTextureSize, EXPORT_LONG_SIDE);
  const k = maxSide / Math.max(w, h);
  const W = Math.round(w * k), H = Math.round(h * k);
  const prevRatio = renderer.getPixelRatio();
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  renderer.render(scene, camera);
  const shot = new Image();
  shot.src = canvas.toDataURL('image/png');
  renderer.setPixelRatio(prevRatio);
  renderer.setSize(w, h, false);
  await shot.decode();
  const out = document.createElement('canvas');
  out.width = W; out.height = H;
  const ctx = out.getContext('2d');
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--stage').trim() || '#d6cfc2';
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(shot, 0, 0);
  const blob = await new Promise((res) => out.toBlob(res, 'image/png'));
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName().replace(/\.tattoo$/, '') + '.png';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast(t('toast.saved', { name: a.download }));
}

async function saveToFile() {
  finishSelection();
  const bytes = await encodeDocument();
  const url = URL.createObjectURL(new Blob([bytes], { type: MIME_TYPE }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName();
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast(t('toast.saved', { name: a.download }));
}

async function openFile(file) {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const decoded = await decodeFile(bytes);
    await flushSave();
    if (await loadDecoded(decoded)) {
      scheduleSave();
      toast(t('toast.opened', { name: file.name }));
    }
  } catch (err) {
    toast(t('toast.openFailed', { msg: err.message }));
  }
}

const LINK_LIMIT = 32000;

async function copyLink() {
  finishSelection();
  const bytes = await encodeDocument();
  const url = location.origin + location.pathname + '#t=' + toBase64Url(bytes);
  if (url.length > LINK_LIMIT) {
    if (confirm(t('toast.linkTooLong', { n: url.length.toLocaleString(locale()) }))) saveToFile();
    return;
  }
  const hasImages = state.doc.items.some((it) => it.type === 'decal' && it.source.startsWith('image:'));
  const extra = hasImages ? t('toast.linkHasImages') : '';
  let copied = false;
  try { await navigator.clipboard.writeText(url); copied = true; } catch { /* yoksay */ }
  if (!copied) window.prompt(t('prompt.copyLink'), url);
  if (url.length > 8000) toast(t('toast.linkLong', { n: url.length.toLocaleString(locale()) }) + extra, 7000);
  else if (copied) toast(t('toast.linkCopied') + extra, extra ? 5000 : 3200);
}

async function newDocument({ save = true } = {}) {
  finishSelection();
  cancelPlacing();
  if (save) await flushSave();
  state.doc = newDoc(state.body.id);
  state.saveStatus = null;
  renderSaveStatus();
  state.transferCache = {};
  state.undo = [];
  state.redo = [];
  state.revision++;
  applyDocToUi();
  redraw();
  updateUndoButtons();
  updateEmptyState();
  scheduleSave();
}

async function openDraft(id) {
  try {
    await flushSave();
    const draft = await storage.getDraft(id);
    if (!draft) return;
    await loadDecoded(await decodeFile(draft.bytes), id);
  } catch (err) {
    toast(t('toast.openFailed', { msg: err.message }));
  }
}

async function openFromHash() {
  const m = location.hash.match(/^#t=([A-Za-z0-9_-]+)$/);
  if (!m) return false;
  history.replaceState(null, '', location.pathname + location.search);
  let decoded;
  try {
    decoded = await decodeFile(fromBase64Url(m[1]));
  } catch (err) {
    toast(t('toast.linkFailed', { msg: err.message }));
    return false;
  }
  await flushSave();
  const ok = await loadDecoded(decoded);
  if (ok) scheduleSave();
  return ok;
}

let toastTimer = 0;
function toast(text, ms = 3200) {
  const box = $('#toast');
  box.textContent = text;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, ms);
}

function buildSwatches(container, list, getValue, onPick) {
  container.innerHTML = '';
  list.forEach((c, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.setAttribute('role', 'radio');
    b.dataset.value = c.value;
    if (c.key) b.dataset.labelKey = c.key;
    else b.dataset.toneIndex = String(i + 1);
    b.style.setProperty('--c', c.value);
    b.addEventListener('click', () => { onPick(c.value); refreshSwatches(container, getValue()); });
    container.append(b);
  });
  labelSwatches(container);
  refreshSwatches(container, getValue());
}

function labelSwatches(container) {
  for (const b of container.children) {
    const label = b.dataset.labelKey ? t(b.dataset.labelKey) : t('skin.tone', { n: b.dataset.toneIndex });
    b.title = label;
    b.setAttribute('aria-label', label);
  }
}

function refreshSwatches(container, value) {
  for (const b of container.children) b.setAttribute('aria-checked', String(b.dataset.value.toLowerCase() === String(value).toLowerCase()));
}

function updateHint() {
  let text = t('hint.' + effectiveTool());
  const touch = coarsePointer ? '.touch' : '';
  if (state.placing) text = t('hint.placing' + touch);
  else if (state.selected) text = t('hint.selected' + touch);
  $('#hint').textContent = text;
  viewport.classList.toggle('show-hint', !!(state.placing || state.selected));
}

function updateEmptyState() {
  $('#empty-state').hidden = state.doc.items.length > 0 || !!state.placing || !!state.selected;
}

const sliderToMm = (v, min, max) => min * Math.pow(max / min, v / 1000);
const mmToSlider = (mm, min, max) => String(Math.round(1000 * Math.log(mm / min) / Math.log(max / min)));
const WIDTH_MIN_CM = 0.5, WIDTH_MAX_CM = 60;

// Açıyı ±3° içindeyse 0, ±45, ±90, ±135 ve ±180 değerlerine yapıştır.
function snapAngle(a) {
  for (const m of [-180, -135, -90, -45, 0, 45, 90, 135, 180]) if (Math.abs(a - m) <= 3) return m;
  return a;
}

function parseNumber(text) {
  return Number(String(text).trim().replace(/\s/g, '').replace(',', '.'));
}

function setTool(tool) {
  if (tool !== 'move' && state.selected) finishSelection();
  if (tool !== 'move' && state.placing) cancelPlacing();
  state.tool = tool;
  for (const b of $$('.tool[data-tool]')) b.setAttribute('aria-pressed', String(b.dataset.tool === tool));
  viewport.classList.toggle('is-drawing', tool === 'brush' || tool === 'eraser');
  if (tool !== 'brush' && tool !== 'eraser') setCursor(null);
  updatePanel();
}

function updatePanel() {
  const tool = state.tool;
  for (const el of $$('#panel [data-for]')) el.hidden = !el.dataset.for.split(' ').includes(tool);
  $('#brush-title').textContent = t(tool === 'eraser' ? 'eraser.title' : 'brush.title');
  const mm = tool === 'eraser' ? state.eraserMm : state.brushMm;
  $('#brush-size').value = mmToSlider(mm, state.minMm, BRUSH_MAX_MM);
  $('#brush-size-out').textContent = fmt(mm, mm < 10 ? 1 : 0) + ' mm';
  $('#brush-min-note').textContent = t('brush.minNote', { mm: fmt(state.minMm) });
  $('#placing-info').hidden = !state.placing;
  $('#decal-empty').hidden = !!state.selected || !!state.placing;
  $('#decal-empty-text').textContent = t(state.doc.items.some((it) => it.type === 'decal') ? 'decal.empty' : 'decal.none');
  $('#decal-props').hidden = !state.selected;
  updateDecalPanel();
  updateHint();
  updateUndoButtons();
  updateEmptyState();
}

function templateName(source) {
  if (source.startsWith('builtin:')) {
    return t('tpl.' + source.slice(8));
  }
  const rec = textures.images.get(source);
  return rec && rec.name ? rec.name : t('kind.upload');
}

function updateDecalPanel() {
  const it = state.selected;
  if (!it) return;
  const cm = it.width * 100;
  $('#decal-name').textContent = templateName(it.source);
  $('#decal-width').value = mmToSlider(cm, WIDTH_MIN_CM, WIDTH_MAX_CM);
  if (document.activeElement !== $('#decal-width-num')) $('#decal-width-num').value = fmt(cm);
  if (document.activeElement !== $('#decal-height-num')) $('#decal-height-num').value = fmt(cm * it.aspect);
  $('#decal-measure').textContent = it.wrap
    ? t('decal.wrapped', { c: fmt(cm), h: fmt(cm * it.aspect) })
    : t('decal.size', { w: fmt(cm), h: fmt(cm * it.aspect) });
  $('#decal-angle').value = String(Math.round(it.angle));
  if (document.activeElement !== $('#decal-angle-num')) $('#decal-angle-num').value = String(Math.round(it.angle));
  $('#decal-wrap').checked = !!it.wrap;
  const isImage = it.source.startsWith('image:');
  $('#decal-original-wrap').hidden = !isImage;
  $('#decal-original').checked = !!it.original;
  $('#decal-color-field').hidden = !!it.original;
  refreshSwatches($('#decal-swatches'), it.color);
  $('#decal-custom').value = it.color || '#151515';
}

function updateBodySwitch() {
  const id = state.body ? state.body.id : 'mannequin';
  for (const b of $$('#body-switch button')) b.setAttribute('aria-pressed', String(b.dataset.body === id));
}

function updateSwimwear() {
  const has = !!(state.body && state.body.hasSwimwear);
  $('#swimwear').checked = !!state.doc.swimwear;
  $('#swimwear-wrap').hidden = !has;
  $('#swimwear-wrap').title = t('swim.title.on');
  U.uSwimOn.value = has && state.doc.swimwear ? 1 : 0;
}

function updateHealed() {
  $('#healed').checked = !!state.doc.healed;
  U.uHealed.value = state.doc.healed ? 1 : 0;
}

function setSkin(value) {
  skinMat.color.set(value);
  eyeMat.color.set(value).multiplyScalar(0.8);
}

function applyDocToUi() {
  setSkin(state.doc.skin);
  refreshSwatches($('#skin-swatches'), state.doc.skin);
  $('#doc-name').value = state.doc.name || '';
  updateSwimwear();
  updateHealed();
  updatePanel();
}

function updateSettingsUi() {
  for (const b of $$('#lang-switch button')) b.setAttribute('aria-pressed', String(b.dataset.lang === lang()));
  for (const b of $$('#theme-switch button')) b.setAttribute('aria-pressed', String(b.dataset.themeValue === theme()));
}

function onLangChange() {
  for (const id of ['#skin-swatches', '#ink-swatches', '#decal-swatches']) labelSwatches($(id));
  updatePanel();
  updateSwimwear();
  renderSaveStatus();
  updateSettingsUi();
}

function bindUi() {
  const langBox = $('#lang-switch');
  for (const l of LANGUAGES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.lang = l.code;
    b.textContent = l.label;
    b.addEventListener('click', () => setLang(l.code));
    langBox.append(b);
  }
  for (const b of $$('#theme-switch button')) b.addEventListener('click', () => setTheme(b.dataset.themeValue));
  window.addEventListener('langchange', onLangChange);
  window.addEventListener('themechange', updateSettingsUi);
  updateSettingsUi();

  const topbar = $('.topbar');
  $('#settings-toggle').addEventListener('click', () => {
    const open = !topbar.classList.contains('settings-open');
    topbar.classList.toggle('settings-open', open);
    $('#settings-toggle').setAttribute('aria-expanded', String(open));
  });
  $('#placing-cancel').addEventListener('click', cancelPlacing);
  $('#body-height').addEventListener('change', (e) => {
    const v = parseNumber(e.target.value);
    const h = Number.isFinite(v) ? Math.round(Math.min(HEIGHT_MAX_CM, Math.max(HEIGHT_MIN_CM, v))) : null;
    changeShape(h, state.doc.build);
    updateShapeUi();
  });
  for (const b of $$('#build-switch button')) b.addEventListener('click', () => changeShape(state.doc.heightCm, b.dataset.build));
  const handles = handleBox();
  handles.addEventListener('pointerdown', onHandleDown);
  handles.addEventListener('pointermove', onHandleMove);
  handles.addEventListener('pointerup', onHandleUp);
  handles.addEventListener('pointercancel', onHandleUp);

  for (const b of $$('.tool[data-tool]')) b.addEventListener('click', () => setTool(b.dataset.tool));
  $('#undo').addEventListener('click', undo);
  $('#redo').addEventListener('click', redo);
  $('#reset-view').addEventListener('click', resetView);

  for (const b of $$('#body-switch button')) {
    b.addEventListener('click', async () => {
      if (state.busy || (state.body && state.body.id === b.dataset.body)) return;
      finishSelection();
      cancelPlacing();
      pushHistory();
      state.busy = true;
      const ok = await setBody(b.dataset.body, { transfer: true });
      state.busy = false;
      if (ok) scheduleSave(); else state.undo.pop();
      updateUndoButtons();
    });
  }

  buildSwatches($('#skin-swatches'), SKIN_TONES, () => state.doc.skin, (v) => {
    state.doc.skin = v;
    setSkin(v);
    scheduleSave();
  });

  $('#healed').addEventListener('change', (e) => {
    state.doc.healed = e.target.checked;
    updateHealed();
    scheduleSave();
  });
  $('#swimwear').addEventListener('change', (e) => {
    state.doc.swimwear = e.target.checked;
    if (e.target.checked && hiddenBySwimwear(state.doc.items)) toast(t('toast.transferUnderSwimwear'), 4500);
    updateSwimwear();
    scheduleSave();
  });

  buildSwatches($('#ink-swatches'), INK_COLORS, () => state.ink, (v) => { state.ink = v; $('#ink-custom').value = v; });
  $('#ink-custom').addEventListener('input', (e) => {
    state.ink = e.target.value;
    refreshSwatches($('#ink-swatches'), state.ink);
  });

  $('#brush-size').addEventListener('input', (e) => {
    const mm = sliderToMm(Number(e.target.value), state.minMm, BRUSH_MAX_MM);
    if (state.tool === 'eraser') state.eraserMm = mm; else state.brushMm = mm;
    $('#brush-size-out').textContent = fmt(mm, mm < 10 ? 1 : 0) + ' mm';
  });

  $('#decal-width').addEventListener('input', (e) => changeSelected((it) => {
    it.width = sliderToMm(Number(e.target.value), WIDTH_MIN_CM, WIDTH_MAX_CM) / 100;
  }));
  $('#decal-width-num').addEventListener('change', (e) => {
    const v = parseNumber(e.target.value);
    const cm = Math.min(WIDTH_MAX_CM, Math.max(WIDTH_MIN_CM, Number.isFinite(v) && v > 0 ? v : 1));
    changeSelected((it) => { it.width = cm / 100; });
    e.target.value = fmt(cm);
  });
  $('#decal-height-num').addEventListener('change', (e) => {
    const v = parseNumber(e.target.value);
    const cm = Math.min(WIDTH_MAX_CM, Math.max(WIDTH_MIN_CM, Number.isFinite(v) && v > 0 ? v : 1));
    changeSelected((it) => { it.aspect = cm / 100 / it.width; });
    e.target.value = fmt(cm);
  });
  $('#decal-ratio-reset').addEventListener('click', async () => {
    const it = state.selected;
    if (!it) return;
    const aspect = await textures.aspect(it.source);
    if (state.selected === it) changeSelected((d) => { d.aspect = aspect; });
  });
  $('#decal-angle').addEventListener('input', (e) => changeSelected((it) => { it.angle = snapAngle(Number(e.target.value)); }));
  $('#decal-angle-num').addEventListener('change', (e) => {
    const v = parseNumber(e.target.value);
    const a = Number.isFinite(v) ? ((((Math.round(v) + 180) % 360) + 360) % 360) - 180 : 0;
    changeSelected((it) => { it.angle = a; });
    e.target.value = String(a);
  });
  $('#decal-wrap').addEventListener('change', (e) => changeSelected((it) => {
    it.wrap = e.target.checked;
    if (it.wrap) {
      const s = state.body.surface.closestPoint(it.center, 0.05);
      if (s) {
        it.wrapRadius = wrapRadiusAt(s);
        it.up = limbAxis(s, it.wrapRadius);
      }
    }
  }));
  $('#decal-original').addEventListener('change', (e) => changeSelected((it) => { it.original = e.target.checked; }));
  buildSwatches($('#decal-swatches'), INK_COLORS, () => (state.selected ? state.selected.color : ''), (v) => changeSelected((it) => { it.color = v; }));
  $('#decal-custom').addEventListener('input', (e) => changeSelected((it) => { it.color = e.target.value; }));
  $('#decal-done').addEventListener('click', finishSelection);
  $('#decal-delete').addEventListener('click', deleteSelected);

  $('#doc-name').addEventListener('input', (e) => { state.doc.name = e.target.value; scheduleSave(); });
  $('#empty-catalog').addEventListener('click', () => $('#open-catalog').click());

  const menuBtn = $('#file-menu-button');
  const menuList = $('#file-menu .menu-list');
  const closeMenu = () => { menuList.hidden = true; menuBtn.setAttribute('aria-expanded', 'false'); };
  menuList.addEventListener('keydown', (e) => {
    const items = [...menuList.querySelectorAll('button')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); closeMenu(); menuBtn.focus(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
  });
  menuBtn.addEventListener('click', () => {
    const open = menuList.hidden;
    menuList.hidden = !open;
    menuBtn.setAttribute('aria-expanded', String(open));
    if (open) menuList.querySelector('button').focus();
  });
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#file-menu')) closeMenu(); });
  menuList.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    closeMenu();
    const a = b.dataset.action;
    if (a === 'new') newDocument();
    else if (a === 'open') $('#open-file').click();
    else if (a === 'save') saveToFile();
    else if (a === 'link') copyLink();
    else if (a === 'png') exportPng();
    else if (a === 'drafts') drafts.open();
  });
  $('#open-file').addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) openFile(f);
  });

  // Sahneye bırakılan .tattoo dosyasını aç.
  viewport.addEventListener('dragover', (e) => { e.preventDefault(); });
  viewport.addEventListener('drop', (e) => {
    e.preventDefault();
    const f = e.dataTransfer.files[0];
    if (f && f.name.toLowerCase().endsWith(FILE_EXTENSION)) openFile(f);
  });

  const drafts = new DraftsDialog($('#drafts'), {
    currentId: () => state.doc.id,
    onOpen: (id) => openDraft(id),
    onDeleteCurrent: () => newDocument({ save: false }),
  });

  const catalog = new Catalog($('#catalog'), { textures, onPlace: (opts) => startPlacing(opts) });
  $('#open-catalog').addEventListener('click', () => { finishSelection(); cancelPlacing(); catalog.open(); });
  $('#catalog').addEventListener('pointerdown', (e) => { if (e.target === $('#catalog')) catalog.close(); });

  window.addEventListener('keydown', (e) => {
    const inField = e.target.closest('input, textarea, select') && e.target.type !== 'checkbox' && e.target.type !== 'range';
    if (catalog.isOpen || drafts.isOpen) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z' && !inField) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && e.key.toLowerCase() === 'y' && !inField) { e.preventDefault(); redo(); return; }
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); saveToFile(); return; }
    if (inField) return;
    if (e.key === 'Escape') { if (state.placing) cancelPlacing(); else finishSelection(); return; }
    // Enter ve Boşluk kısayollarını yalnızca sahne odaktayken çalıştır ki odaklı düğmeler bu tuşlarla çalışsın.
    const onStage = e.target === document.body || e.target === canvas;
    if (e.key === 'Enter' && state.selected && onStage) { finishSelection(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && state.selected) { e.preventDefault(); deleteSelected(); return; }
    if (e.key === ' ' && !e.repeat && onStage) {
      e.preventDefault(); state.tempOrbit = true; setCursor(null); updateHint(); return;
    }
    if (mod || e.altKey) return;
    const map = { b: 'brush', e: 'eraser', v: 'move', r: 'orbit' };
    const tool = map[e.key.toLowerCase()];
    if (tool) setTool(tool);
  });
  window.addEventListener('keyup', (e) => {
    if (e.key === ' ') { state.tempOrbit = false; updateHint(); }
  });
  window.addEventListener('hashchange', () => { openFromHash(); });
}

const NICE_CM = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100];
function updateScaleBar() {
  if (state.viewChanged) {
    state.viewChanged = false;
    if (!state.stroke && !state.drag) state.hoverHit = state.lastPointer ? pick(state.lastPointer.x, state.lastPointer.y) : null;
  }
  const dist = state.hoverHit ? state.hoverHit.t : camera.position.distanceTo(controls.target);
  const pxPerM = canvas.clientHeight / (2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  let cm = NICE_CM[0];
  for (const c of NICE_CM) { if ((c / 100) * pxPerM <= 140) cm = c; }
  const px = (cm / 100) * pxPerM;
  const bar = $('#scale .scale-bar');
  bar.style.width = px.toFixed(1) + 'px';
  $('#scale .scale-text').textContent = cm < 1 ? Math.round(cm * 10) + ' mm' : cm + ' cm';
}

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const pr = renderer.getPixelRatio();
  if (canvas.width !== Math.round(w * pr) || canvas.height !== Math.round(h * pr)) {
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  }
}

function loop(t) {
  requestAnimationFrame(loop);
  resize();
  controls.update();
  if (state.dirty && t - state.lastDilate > 60) {
    paint.dilate();
    state.dirty = false;
    state.lastDilate = t;
  }
  updateScaleBar();
  updateHandles();
  renderer.render(scene, camera);
}

async function init() {
  translateDom();
  bindUi();
  // Dokunmatik cihazda yanlışlıkla çizgi çekilmesin diye Döndür aracıyla başla.
  setTool(coarsePointer ? 'orbit' : 'brush');
  await setBody('mannequin', { items: [] });
  applyDocToUi();
  resetView();
  showLoading(false);
  requestAnimationFrame(loop);

  // Önce açık kalan taslağı yükle, ardından bağlantı varsa onu yeni taslak olarak aç.
  try {
    const legacy = await storage.takeLegacyWork();
    if (legacy) {
      await loadDecoded(await decodeFile(legacy));
      await saveNow();
    } else {
      const id = await storage.getCurrentId();
      const draft = id && await storage.getDraft(id);
      if (draft) await loadDecoded(await decodeFile(draft.bytes), id);
    }
  } catch { /* yoksay */ }
  await openFromHash();
  updatePanel();
}

init();

// Yerel geliştirmede ve ?debug ile açıldığında testler için uygulama durumunu dışa aç.
if (['localhost', '127.0.0.1'].includes(location.hostname) || new URLSearchParams(location.search).has('debug')) {
  window.__app = { state, paint, camera, controls, setBody, startPlacing, placeDecal, pick, redraw, encodeDocument, loadDecoded };
}
