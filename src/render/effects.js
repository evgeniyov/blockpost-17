// Экранные и мировые эффекты: воксельные частицы, трассеры, кольца, вспышки,
// всплывающие числа урона и урона/лечения.

import * as THREE from 'three';
import { getGlowTexture } from './voxel.js';

const MAX_PARTICLES = 300;
const TRACER_POOL = 28;
const RING_POOL = 22;
const FLASH_POOL = 26;

const _dummy = new THREE.Object3D();
const _v = new THREE.Vector3();
const _color = new THREE.Color();

export class Effects {
  constructor(scene, camera, floatLayer) {
    this.scene = scene;
    this.camera = camera;
    this.floatLayer = floatLayer;
    this.viewW = window.innerWidth;
    this.viewH = window.innerHeight;
    this.time = 0;
    this.enabled = true;

    // ── Частицы (InstancedMesh) ──
    this.particles = [];
    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        size: 0.1,
        life: 0,
        maxLife: 1,
        gravity: 0,
        drag: 0,
        bounce: false,
        color: '#ffffff',
      });
    }
    this.particleMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ toneMapped: false, fog: true }),
      MAX_PARTICLES,
    );
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;
    this.particleMesh.castShadow = false;
    this.particleMesh.receiveShadow = false;
    this.particleMesh.renderOrder = 5;
    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      _dummy.position.set(0, -10, 0);
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
      this.particleMesh.setColorAt(i, _color.set('#ffffff'));
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    scene.add(this.particleMesh);
    this.particleCursor = 0;

    // ── Трассеры ──
    this.tracers = [];
    const tracerGeo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < TRACER_POOL; i += 1) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#ffd9a0',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        fog: false,
      });
      const mesh = new THREE.Mesh(tracerGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 6;
      scene.add(mesh);
      this.tracers.push({ mesh, mat, life: 0, maxLife: 0.1, baseOpacity: 1, active: false });
    }

    // ── Кольца ──
    this.rings = [];
    const ringGeo = new THREE.RingGeometry(0.86, 1, 56);
    for (let i = 0; i < RING_POOL; i += 1) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#ffb84a',
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        fog: false,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      mesh.renderOrder = 4;
      scene.add(mesh);
      this.rings.push({ mesh, mat, life: 0, maxLife: 1, active: false, startR: 0.2, endR: 2, opacity: 0.8, y: 0.07, mode: 'expand' });
    }
    this.ringCursor = 0;

    // ── Вспышки-спрайты ──
    this.flashes = [];
    const glow = getGlowTexture();
    for (let i = 0; i < FLASH_POOL; i += 1) {
      const mat = new THREE.SpriteMaterial({
        map: glow,
        color: '#ffd9a0',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        fog: false,
      });
      const sp = new THREE.Sprite(mat);
      sp.visible = false;
      sp.renderOrder = 7;
      scene.add(sp);
      this.flashes.push({ sp, mat, life: 0, maxLife: 0.16, active: false, startSize: 1, endSize: 2, opacity: 1 });
    }
    this.flashCursor = 0;

    this.floats = [];
    this.dmgAgg = new Map();
  }

  setViewport(w, h) {
    this.viewW = w;
    this.viewH = h;
  }

  clear() {
    for (const p of this.particles) p.active = false;
    for (const t of this.tracers) {
      t.active = false;
      t.life = 0;
      t.mesh.visible = false;
    }
    for (const r of this.rings) {
      r.active = false;
      r.life = 0;
      r.mesh.visible = false;
    }
    for (const f of this.flashes) {
      f.active = false;
      f.life = 0;
      f.sp.visible = false;
    }
    for (const fl of this.floats) fl.el.remove();
    this.floats = [];
    this.dmgAgg.clear();
  }

  // ── Частицы ────────────────────────────────────────────────────────────────

  spawnParticle(p) {
    let slot = null;
    for (let k = 0; k < MAX_PARTICLES; k += 1) {
      const idx = (this.particleCursor + k) % MAX_PARTICLES;
      if (!this.particles[idx].active) {
        slot = idx;
        break;
      }
    }
    if (slot === null) {
      slot = this.particleCursor % MAX_PARTICLES;
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
    }
    const q = this.particles[slot];
    q.active = true;
    q.x = p.x;
    q.y = p.y;
    q.z = p.z;
    q.vx = p.vx ?? 0;
    q.vy = p.vy ?? 0;
    q.vz = p.vz ?? 0;
    q.size = p.size ?? 0.1;
    q.life = p.life ?? 0.5;
    q.maxLife = q.life;
    q.gravity = p.gravity ?? 9;
    q.drag = p.drag ?? 0.6;
    q.bounce = !!p.bounce;
    q.color = p.color ?? '#ffffff';
    q.rotX = p.rotX ?? Math.random() * 3;
    q.rotY = p.rotY ?? Math.random() * 3;
    q.rotVX = p.rotVX ?? (Math.random() - 0.5) * 8;
    q.rotVY = p.rotVY ?? (Math.random() - 0.5) * 8;
    q.shrink = p.shrink !== false;
    this.particleMesh.setColorAt(slot, _color.set(q.color));
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
  }

  burst(x, y, z, opts = {}) {
    const {
      count = 8,
      colors = ['#ffcf6a', '#ff8a3a'],
      speed = 3,
      up = 2,
      size = 0.12,
      life = 0.55,
      gravity = 9,
      spread = 1,
      drag = 0.8,
      direction = null,
    } = opts;
    for (let i = 0; i < count; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.35 + Math.random() * 0.85);
      let vx = Math.cos(a) * sp * spread;
      let vz = Math.sin(a) * sp * spread;
      let vy = up * (0.35 + Math.random() * 0.9);
      if (direction) {
        vx += direction.x * speed * 0.6;
        vz += direction.z * speed * 0.6;
      }
      this.spawnParticle({
        x: x + (Math.random() - 0.5) * 0.25,
        y: y + (Math.random() - 0.5) * 0.25,
        z: z + (Math.random() - 0.5) * 0.25,
        vx,
        vy,
        vz,
        size: size * (0.55 + Math.random() * 0.9),
        life: life * (0.6 + Math.random() * 0.7),
        gravity,
        drag,
        bounce: true,
        color: colors[Math.floor(Math.random() * colors.length)],
      });
    }
  }

  // ── Трассеры, кольца, вспышки ──────────────────────────────────────────────

  addTracer(from, to, opts = {}) {
    const { color = '#ffd9a0', width = 0.05, life = 0.1, opacity = 0.95 } = opts;
    let slot = null;
    for (const t of this.tracers) {
      if (!t.active) {
        slot = t;
        break;
      }
    }
    if (!slot) {
      slot = this.tracers.reduce((a, b) => (a.life < b.life ? a : b));
    }
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.05) return;
    slot.mesh.position.set(from.x + dx / 2, from.y + dy / 2, from.z + dz / 2);
    slot.mesh.lookAt(to.x, to.y, to.z);
    slot.mesh.scale.set(width, width, len);
    slot.mat.color.set(color);
    slot.mat.opacity = opacity;
    slot.mesh.visible = true;
    slot.life = life;
    slot.maxLife = life;
    slot.baseOpacity = opacity;
    slot.active = true;
  }

  addRing(x, z, opts = {}) {
    const {
      startR = 0.4,
      endR = 3,
      life = 0.45,
      color = '#ffb84a',
      opacity = 0.85,
      y = 0.08,
      ease = true,
    } = opts;
    let slot = null;
    for (const r of this.rings) {
      if (!r.active) {
        slot = r;
        break;
      }
    }
    if (!slot) {
      slot = this.rings.reduce((a, b) => (a.life < b.life ? a : b));
    }
    slot.active = true;
    slot.life = life;
    slot.maxLife = life;
    slot.startR = startR;
    slot.endR = endR;
    slot.opacity = opacity;
    slot.y = y;
    slot.ease = ease;
    slot.mesh.position.set(x, y, z);
    slot.mesh.scale.setScalar(startR);
    slot.mat.color.set(color);
    slot.mat.opacity = opacity;
    slot.mesh.visible = true;
    return slot;
  }

  addFlash(x, y, z, opts = {}) {
    const { color = '#ffd9a0', size = 2, life = 0.14, opacity = 0.9, endSize = size * 1.7 } = opts;
    let slot = null;
    for (const f of this.flashes) {
      if (!f.active) {
        slot = f;
        break;
      }
    }
    if (!slot) {
      slot = this.flashes.reduce((a, b) => (a.life < b.life ? a : b));
    }
    slot.active = true;
    slot.life = life;
    slot.maxLife = life;
    slot.startSize = size;
    slot.endSize = endSize;
    slot.opacity = opacity;
    slot.sp.position.set(x, y, z);
    slot.sp.scale.set(size, size, 1);
    slot.mat.color.set(color);
    slot.mat.opacity = opacity;
    slot.sp.visible = true;
    return slot;
  }

  // ── Всплывающие числа ──────────────────────────────────────────────────────

  project(x, y, z) {
    _v.set(x, y, z).project(this.camera);
    return {
      x: (_v.x * 0.5 + 0.5) * this.viewW,
      y: (-_v.y * 0.5 + 0.5) * this.viewH,
      visible: _v.z < 1 && _v.z > -1,
    };
  }

  addFloat(x, y, z, text, cls = '') {
    if (!this.floatLayer) return;
    const p = this.project(x, y, z);
    if (!p.visible) return;
    const el = document.createElement('div');
    el.className = `float-num ${cls}`;
    el.textContent = text;
    el.style.left = `${p.x}px`;
    el.style.top = `${p.y}px`;
    this.floatLayer.appendChild(el);
    const obj = { el, life: 0.95 };
    this.floats.push(obj);
    window.setTimeout(() => {
      el.remove();
      const idx = this.floats.indexOf(obj);
      if (idx >= 0) this.floats.splice(idx, 1);
    }, 950);
  }

  addDamage(enemyId, x, z, amount, opts = {}) {
    const { boss = false, heal = false } = opts;
    const now = this.time;
    const existing = this.dmgAgg.get(enemyId);
    if (existing && now - existing.last < 0.14) {
      existing.amount += amount;
      existing.last = now;
      existing.el.textContent = `${existing.amount}`;
      if (boss) existing.el.classList.add('boss');
      return;
    }
    if (existing) existing.el.remove();
    const p = this.project(x, 1.35 + Math.min(1.2, amount / 150), z);
    if (!p.visible) return;
    const el = document.createElement('div');
    el.className = `float-num dmg${boss ? ' boss' : ''}${heal ? ' heal' : ''}`;
    el.textContent = `${amount}`;
    el.style.left = `${p.x + (Math.random() - 0.5) * 22}px`;
    el.style.top = `${p.y}px`;
    this.floatLayer.appendChild(el);
    const obj = { el, life: 0.85, amount, last: now };
    this.dmgAgg.set(enemyId, obj);
    window.setTimeout(() => {
      el.remove();
      if (this.dmgAgg.get(enemyId) === obj) this.dmgAgg.delete(enemyId);
    }, 900);
  }

  // ── Готовые эффекты ────────────────────────────────────────────────────────

  muzzleFlash(pos, opts = {}) {
    const { color = '#ffd27a', size = 1.4, life = 0.07 } = opts;
    this.addFlash(pos.x, pos.y, pos.z, { color, size, life, endSize: size * 1.9, opacity: 0.95 });
  }

  hitBurst(x, z, color = '#b6e86a', big = false) {
    this.burst(x, 1.05, z, {
      count: big ? 12 : 6,
      colors: [color, '#e8f5a0', '#6d8c45', '#3d4d2d'],
      speed: big ? 3.4 : 2.2,
      up: big ? 3.2 : 2.2,
      size: big ? 0.16 : 0.1,
      life: 0.5,
      gravity: 10,
    });
    this.addFlash(x, 1.1, z, { color: '#fff1c2', size: big ? 1.1 : 0.7, life: 0.09, opacity: 0.75 });
  }

  gibBurst(x, z, palette, boss = false) {
    const colors = [
      palette?.skin || '#8fae62',
      palette?.cloth || '#3d4a3b',
      palette?.pants || '#2c3439',
      palette?.accent || '#b7d06a',
      '#5c6f38',
      '#2b3324',
    ];
    const count = boss ? 34 : 13;
    this.burst(x, 1.0, z, {
      count,
      colors,
      speed: boss ? 5.2 : 3.2,
      up: boss ? 5.5 : 3.4,
      size: boss ? 0.28 : 0.17,
      life: boss ? 1.1 : 0.7,
      gravity: 12,
      drag: 0.5,
      spread: 1.1,
    });
    this.addFlash(x, 1.1, z, { color: boss ? '#ffb46a' : '#d8ff9a', size: boss ? 5.0 : 1.9, life: boss ? 0.22 : 0.1, opacity: 0.85 });
    if (boss) {
      this.addRing(x, z, { startR: 0.8, endR: 6.2, life: 0.55, color: '#ff7a4a', opacity: 0.9 });
      this.addRing(x, z, { startR: 0.4, endR: 3.4, life: 0.4, color: '#ffe0a8', opacity: 0.8 });
      this.burst(x, 1.2, z, { count: 22, colors: ['#ffca78', '#ff7a3a', '#6b3a24', '#3a2f28'], speed: 4.5, up: 3.5, size: 0.22, life: 0.9, gravity: 6 });
    }
  }

  explosion(x, z, radius = 4.5) {
    this.addFlash(x, 1.2, z, { color: '#fff0c0', size: radius * 2.2, life: 0.14, opacity: 1 });
    this.addFlash(x, 1.0, z, { color: '#ff8a3a', size: radius * 3.0, life: 0.3, opacity: 0.85 });
    this.addRing(x, z, { startR: 0.4, endR: radius * 1.5, life: 0.38, color: '#ffe2a8', opacity: 1 });
    this.addRing(x, z, { startR: 0.2, endR: radius * 2.3, life: 0.6, color: '#ff9b4a', opacity: 0.65 });
    this.burst(x, 0.8, z, { count: 26, colors: ['#ffe6a8', '#ffb24a', '#ff7a2e', '#ffd36a'], speed: 7, up: 4.5, size: 0.2, life: 0.75, gravity: 8, drag: 0.9 });
    this.burst(x, 0.5, z, { count: 22, colors: ['#494c48', '#6f736a', '#333833', '#8b8373'], speed: 4.2, up: 2.4, size: 0.3, life: 1.2, gravity: 1.5, drag: 0.5, spread: 1.2 });
    // Светящиеся угли на земле.
    for (let i = 0; i < 10; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * radius * 0.85;
      this.spawnParticle({
        x: x + Math.cos(a) * r,
        y: 0.15,
        z: z + Math.sin(a) * r,
        vx: (Math.random() - 0.5) * 0.8,
        vy: 0.6 + Math.random() * 1.2,
        vz: (Math.random() - 0.5) * 0.8,
        size: 0.07 + Math.random() * 0.11,
        color: i % 2 ? '#ffd36a' : '#ff8a3a',
        life: 0.7 + Math.random() * 0.8,
        gravity: -0.8,
        drag: 0.6,
        shrink: true,
      });
    }
  }

  healBurst(x, z) {
    this.addRing(x, z, { startR: 0.3, endR: 2.1, life: 0.55, color: '#8dffd0', opacity: 0.95 });
    this.burst(x, 0.6, z, { count: 10, colors: ['#b9ffe4', '#6ff0c2', '#e9fff8'], speed: 1.2, up: 1.8, size: 0.11, life: 0.85, gravity: -2.2, drag: 0.8, spread: 0.6 });
    this.addFlash(x, 1.0, z, { color: '#9dffdd', size: 2.6, life: 0.28, opacity: 0.55 });
  }

  reviveBurst(x, z) {
    this.addRing(x, z, { startR: 0.2, endR: 2.4, life: 0.55, color: '#ffe2a8', opacity: 1 });
    this.addRing(x, z, { startR: 0.1, endR: 1.4, life: 0.4, color: '#8dffd0', opacity: 0.9 });
    this.burst(x, 0.5, z, { count: 12, colors: ['#fff0c2', '#8dffd0', '#ffd27a'], speed: 2.2, up: 2.8, size: 0.1, life: 0.75, gravity: -1.5, drag: 0.8 });
  }

  spawnPuff(x, z, color = '#ff6a4a') {
    this.addRing(x, z, { startR: 0.2, endR: 1.7, life: 0.5, color, opacity: 0.75 });
    this.burst(x, 0.3, z, { count: 8, colors: ['#4a4f4a', '#6d6f65', '#2f3432'], speed: 1.6, up: 1.6, size: 0.2, life: 0.8, gravity: -0.6, drag: 0.7 });
  }

  dustPuff(x, z, color = '#8b8373') {
    this.burst(x, 0.2, z, { count: 5, colors: [color, '#5e5f58', '#3a3d39'], speed: 1.2, up: 1.0, size: 0.13, life: 0.5, gravity: 2.5, drag: 0.9 });
  }

  flamePuff(x, y, z, dirX, dirZ, range) {
    const count = 5;
    for (let i = 0; i < count; i += 1) {
      const dist = 0.35 + Math.random() * range * 0.85;
      const lateral = (Math.random() - 0.5) * (0.35 + dist * 0.42);
      const px = x + dirX * dist - dirZ * lateral;
      const pz = z + dirZ * dist + dirX * lateral;
      const colors = ['#fff0a8', '#ffc24a', '#ff8a2e', '#ff5a22', '#ffd36a'];
      this.spawnParticle({
        x: px,
        y: y + (Math.random() - 0.5) * 0.35,
        z: pz,
        vx: dirX * (2.4 + Math.random() * 3.2) - dirZ * lateral * 2.2,
        vy: 0.7 + Math.random() * 1.5,
        vz: dirZ * (2.4 + Math.random() * 3.2) + dirX * lateral * 2.2,
        size: 0.1 + Math.random() * 0.22 + dist * 0.035,
        color: colors[Math.floor(Math.random() * colors.length)],
        life: 0.28 + Math.random() * 0.32,
        gravity: -2.2,
        drag: 1.4,
        expand: true,
        shrink: false,
      });
    }
    this.addFlash(x + dirX * 1.1, y + 0.15, z + dirZ * 1.1, { color: '#ff9b3a', size: 2.2, life: 0.1, opacity: 0.48 });
  }

  railBeam(from, to, hits = []) {
    const dir = new THREE.Vector3(to.x - from.x, 0, to.z - from.z);
    const len = dir.length();
    if (len < 0.1) return;
    const fromV = new THREE.Vector3(from.x, 1.15, from.z);
    const toV = new THREE.Vector3(to.x, 1.15, to.z);
    this.addTracer(fromV, toV, { color: '#fff6da', width: 0.24, life: 0.28, opacity: 1 });
    this.addTracer(fromV, toV, { color: '#c8b4ff', width: 0.5, life: 0.2, opacity: 0.5 });
    this.addFlash(from.x, 1.2, from.z, { color: '#e6dcff', size: 3.0, life: 0.16, opacity: 0.9 });
    this.addFlash(to.x, 1.2, to.z, { color: '#fff0cf', size: 3.2, life: 0.2, opacity: 0.85 });
    this.addRing(to.x, to.z, { startR: 0.2, endR: 2.2, life: 0.4, color: '#d8c8ff', opacity: 0.85 });
    for (const h of hits) {
      this.hitBurst(h.x, h.z, '#d8ff9a', true);
      this.addRing(h.x, h.z, { startR: 0.15, endR: 1.3, life: 0.3, color: '#fff0cf', opacity: 0.8 });
    }
  }

  slamRing(x, z, radius) {
    this.addRing(x, z, { startR: radius * 0.25, endR: radius * 1.35, life: 0.5, color: '#ff6a4a', opacity: 0.95 });
    this.addRing(x, z, { startR: radius * 0.1, endR: radius * 0.9, life: 0.38, color: '#ffd0a0', opacity: 0.85 });
    this.addFlash(x, 1.3, z, { color: '#ff9b5a', size: radius * 1.5, life: 0.2, opacity: 0.8 });
    this.burst(x, 0.5, z, { count: 26, colors: ['#7b756a', '#a19480', '#4c4a43', '#d6b384'], speed: 5.2, up: 2.8, size: 0.28, life: 0.95, gravity: 5, drag: 0.7, spread: 1.2 });
    this.burst(x, 0.6, z, { count: 14, colors: ['#ffca78', '#ff8a3a', '#ffe6a8'], speed: 5, up: 3.4, size: 0.15, life: 0.6, gravity: 8, drag: 0.8 });
  }

  // ── Обновление ─────────────────────────────────────────────────────────────

  update(dt) {
    this.time += dt;
    // Частицы.
    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      const p = this.particles[i];
      if (!p.active) {
        _dummy.position.set(0, -10, 0);
        _dummy.scale.setScalar(0);
        _dummy.rotation.set(0, 0, 0);
        _dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _dummy.position.set(0, -10, 0);
        _dummy.scale.setScalar(0);
        _dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      p.vy -= p.gravity * dt;
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp;
      p.vz *= damp;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.bounce && p.y < 0.08) {
        p.y = 0.08;
        p.vy = Math.abs(p.vy) * 0.34;
        p.vx *= 0.7;
        p.vz *= 0.7;
      }
      p.rotX += (p.rotVX || 0) * dt;
      p.rotY += (p.rotVY || 0) * dt;
      const k = p.shrink ? Math.min(1, p.life / p.maxLife) : Math.min(1, 1.1 - (p.life / p.maxLife) * 0.5);
      const sc = Math.max(0.001, p.size * (p.shrink ? Math.min(1, k * 1.6) : k));
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.rotation.set(p.rotX || 0, p.rotY || 0, 0);
      _dummy.scale.setScalar(sc);
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;

    // Трассеры.
    for (const t of this.tracers) {
      if (!t.active) continue;
      t.life -= dt;
      if (t.life <= 0) {
        t.active = false;
        t.mesh.visible = false;
        continue;
      }
      t.mat.opacity = t.baseOpacity * (t.life / t.maxLife);
    }

    // Кольца.
    for (const r of this.rings) {
      if (!r.active) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const k = 1 - r.life / r.maxLife;
      const e = r.ease ? 1 - (1 - k) * (1 - k) : k;
      r.mesh.scale.setScalar(r.startR + (r.endR - r.startR) * e);
      r.mat.opacity = r.opacity * (1 - k * 0.85);
    }

    // Вспышки.
    for (const f of this.flashes) {
      if (!f.active) continue;
      f.life -= dt;
      if (f.life <= 0) {
        f.active = false;
        f.sp.visible = false;
        continue;
      }
      const k = 1 - f.life / f.maxLife;
      const s = f.startSize + (f.endSize - f.startSize) * k;
      f.sp.scale.set(s, s, 1);
      f.mat.opacity = f.opacity * (1 - k);
    }
  }
}
