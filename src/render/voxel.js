// Низкоуровневая воксельная геометрия: слияние коробок в один буфер,
// палитровые утилиты, вывески на canvas и мягкие свечения.

import * as THREE from 'three';

const colorCache = new Map();
const _tmp = new THREE.Color();

export function linearColor(value) {
  if (Array.isArray(value)) return value;
  let c = colorCache.get(value);
  if (!c) {
    _tmp.set(value);
    c = [_tmp.r, _tmp.g, _tmp.b];
    colorCache.set(value, c);
  }
  return c;
}

export function shade(color, f) {
  const [r, g, b] = linearColor(color);
  return [Math.min(1, r * f), Math.min(1, g * f), Math.min(1, b * f)];
}

export function mixColor(a, b, t) {
  const ca = linearColor(a);
  const cb = linearColor(b);
  return [ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t];
}

export function hash2(x, z, seed = 0) {
  const n = Math.sin(x * 127.1 + z * 311.7 + seed * 73.13) * 43758.5453123;
  return n - Math.floor(n);
}

const FACES = [
  // +X
  {
    n: [1, 0, 0],
    v: [
      [1, 0, 1],
      [1, 0, 0],
      [1, 1, 0],
      [1, 1, 1],
    ],
    tint: 0.88,
  },
  // -X
  {
    n: [-1, 0, 0],
    v: [
      [0, 0, 0],
      [0, 0, 1],
      [0, 1, 1],
      [0, 1, 0],
    ],
    tint: 0.88,
  },
  // +Y
  {
    n: [0, 1, 0],
    v: [
      [0, 1, 1],
      [1, 1, 1],
      [1, 1, 0],
      [0, 1, 0],
    ],
    tint: 1.06,
  },
  // -Y
  {
    n: [0, -1, 0],
    v: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 1],
      [0, 0, 1],
    ],
    tint: 0.7,
  },
  // +Z
  {
    n: [0, 0, 1],
    v: [
      [0, 0, 1],
      [1, 0, 1],
      [1, 1, 1],
      [0, 1, 1],
    ],
    tint: 0.96,
  },
  // -Z
  {
    n: [0, 0, -1],
    v: [
      [1, 0, 0],
      [0, 0, 0],
      [0, 1, 0],
      [1, 1, 0],
    ],
    tint: 0.9,
  },
];

/**
 * Собирает произвольное число коробок в одну неиндексированную геометрию.
 * Координаты: x,z — центр, y — нижняя грань; размеры w,h,d.
 */
export class VoxelBatch {
  constructor() {
    this.positions = [];
    this.normals = [];
    this.colors = [];
    this.count = 0;
  }

  box(x, y, z, w, h, d, color, opts = {}) {
    if (w <= 0 || h <= 0 || d <= 0) return this;
    const x0 = x - w / 2;
    const x1 = x + w / 2;
    const y0 = y;
    const y1 = y + h;
    const z0 = z - d / 2;
    const z1 = z + d / 2;
    const rgb = linearColor(color);
    const tintScale = opts.tint === false ? 1 : opts.tint ?? 1;
    for (const face of FACES) {
      const tint = opts.tint === false ? 1 : face.tint * tintScale;
      const r = Math.min(1, rgb[0] * tint);
      const g = Math.min(1, rgb[1] * tint);
      const b = Math.min(1, rgb[2] * tint);
      const pts = face.v;
      // Два треугольника: 0-1-2 и 0-2-3.
      const order = [0, 1, 2, 0, 2, 3];
      for (const oi of order) {
        const p = pts[oi];
        this.positions.push(p[0] ? x1 : x0, p[1] ? y1 : y0, p[2] ? z1 : z0);
        this.normals.push(face.n[0], face.n[1], face.n[2]);
        this.colors.push(r, g, b);
      }
      this.count += 1;
    }
    return this;
  }

  // Коробка с поворотом вокруг оси Y (для мелких деталей и наклонных щитов).
  boxY(x, y, z, w, h, d, color, angle, opts = {}) {
    if (Math.abs(angle) < 1e-5) return this.box(x, y, z, w, h, d, color, opts);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const x0 = -w / 2;
    const x1 = w / 2;
    const z0 = -d / 2;
    const z1 = d / 2;
    const y0 = y;
    const y1 = y + h;
    const rgb = linearColor(color);
    const transform = (lx, lz) => [x + lx * cos + lz * sin, z - lx * sin + lz * cos];
    for (const face of FACES) {
      const [nx, nz] = [face.n[0], face.n[2]];
      const wnx = nx * cos + nz * sin;
      const wnz = -nx * sin + nz * cos;
      const tint = opts.tint === false ? 1 : face.tint;
      const r = Math.min(1, rgb[0] * tint);
      const g = Math.min(1, rgb[1] * tint);
      const b = Math.min(1, rgb[2] * tint);
      const order = [0, 1, 2, 0, 2, 3];
      for (const oi of order) {
        const p = face.v[oi];
        const lx = p[0] ? x1 : x0;
        const lz = p[2] ? z1 : z0;
        const [wx, wz] = transform(lx, lz);
        this.positions.push(wx, p[1] ? y1 : y0, wz);
        this.normals.push(wnx, face.n[1], wnz);
        this.colors.push(r, g, b);
      }
      this.count += 1;
    }
    return this;
  }

  buildGeometry() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    return geo;
  }
}

// ── Текстуры и вывески ───────────────────────────────────────────────────────

let glowTexture = null;
export function getGlowTexture() {
  if (glowTexture) return glowTexture;
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.22, 'rgba(255,255,255,0.72)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.22)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  glowTexture = new THREE.CanvasTexture(c);
  glowTexture.colorSpace = THREE.NoColorSpace;
  glowTexture.minFilter = THREE.LinearFilter;
  glowTexture.magFilter = THREE.LinearFilter;
  return glowTexture;
}

const signCache = new Map();

export function makeSignTexture(text, opts = {}) {
  const {
    color = '#ffcf7a',
    bg = '#0b1116',
    border = '#3c4a50',
    cross = false,
    sub = '',
    width = 512,
  } = opts;
  const key = `${text}|${color}|${bg}|${border}|${cross}|${sub}|${width}`;
  if (signCache.has(key)) return signCache.get(key);
  const approxRatio = opts.heightRatio || 0.24;
  const w = width;
  const h = Math.max(96, Math.round(w * approxRatio));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  // Лёгкая сетка/шум.
  ctx.globalAlpha = 0.08;
  ctx.fillStyle = '#ffffff';
  for (let yy = 0; yy < h; yy += 4) ctx.fillRect(0, yy, w, 1);
  ctx.globalAlpha = 1;
  // Рамка.
  ctx.strokeStyle = border;
  ctx.lineWidth = Math.max(3, h * 0.045);
  ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth);
  // Аварийные полосы по краю.
  const stripeW = Math.max(8, h * 0.07);
  for (let i = -h; i < w; i += stripeW * 2) {
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.moveTo(i, h - 3);
    ctx.lineTo(i + stripeW, h - 3);
    ctx.lineTo(i + stripeW + h * 0.5, h - 3 - Math.min(14, h * 0.14));
    ctx.lineTo(i + h * 0.5, h - 3 - Math.min(14, h * 0.14));
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  let textLeft = w * 0.07;
  let textRight = w * 0.93;
  if (cross) {
    const cs = h * 0.48;
    const cx = w * 0.12;
    const cy = h * 0.5;
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 16;
    ctx.fillRect(cx - cs * 0.16, cy - cs * 0.5, cs * 0.32, cs);
    ctx.fillRect(cx - cs * 0.5, cy - cs * 0.16, cs, cs * 0.32);
    ctx.shadowBlur = 0;
    textLeft = w * 0.2;
  }
  // Подпись.
  const maxTextW = textRight - textLeft;
  let fontSize = Math.round(h * 0.48);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const font = (size) => `700 ${size}px "Russo One", "Arial Black", sans-serif`;
  ctx.font = font(fontSize);
  let measured = ctx.measureText(text).width;
  while (measured > maxTextW && fontSize > 14) {
    fontSize -= 2;
    ctx.font = font(fontSize);
    measured = ctx.measureText(text).width;
  }
  const textY = sub ? h * 0.44 : h * 0.52;
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = Math.max(8, h * 0.14);
  ctx.fillText(text, (textLeft + textRight) / 2, textY);
  ctx.shadowBlur = 0;
  if (sub) {
    ctx.font = `600 ${Math.round(h * 0.19)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = border;
    ctx.fillText(sub, (textLeft + textRight) / 2, h * 0.79);
  }
  // Лёгкое затемнение по краям.
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, 'rgba(0,0,0,0.18)');
  grad.addColorStop(0.35, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  signCache.set(key, tex);
  return tex;
}

export function disposeSignCache() {
  for (const tex of signCache.values()) tex.dispose();
  signCache.clear();
}
