// Сцена «Блокпост-17»: сборка района, камера, синхронизация симуляции с моделями,
// эффекты, меню-диорама и обработка событий боя.

import * as THREE from 'three';
import { buildStaticWorld } from './staticWorld.js';
import { getGlowTexture, disposeSignCache } from './voxel.js';
import { Effects } from './effects.js';
import {
  createOperativeModel,
  createEnemyModel,
  createTurretModel,
  createPickupModel,
  createGrenadeModel,
  createGlobModel,
  disposeModel,
} from './models.js';
import { OPERATIVES, ENEMIES, WEAPONS_BY_ID, GAME } from '../game/config.js';

const TRACER_COLORS = {
  pistol: '#ffe0a8',
  smg: '#ffd28a',
  shotgun: '#ffc47c',
  carbine: '#fff0c2',
  rifle: '#ffe3b0',
  sniper: '#fff8e6',
  lmg: '#ffcf76',
  flamer: '#ff9a3a',
  launcher: '#ff9040',
  plasma: '#72f4ff',
  turret: '#ffcf8a',
};

const MUZZLE_COLORS = {
  pistol: '#ffd27a',
  smg: '#ffcf7a',
  shotgun: '#ffb85c',
  carbine: '#ffe6a8',
  rifle: '#ffd27a',
  sniper: '#fff0c8',
  lmg: '#ffbe58',
  flamer: '#ff8a3a',
  launcher: '#ff7a36',
  plasma: '#6ef2ff',
  turret: '#ffb45c',
};

const WEAPON_WIDTH = {
  pistol: 0.045,
  smg: 0.04,
  shotgun: 0.032,
  carbine: 0.06,
  rifle: 0.045,
  sniper: 0.095,
  lmg: 0.052,
  launcher: 0.11,
  plasma: 0.09,
  turret: 0.04,
};

const WEAPON_SHAKE = {
  pistol: 0.055,
  smg: 0.03,
  shotgun: 0.22,
  carbine: 0.11,
  rifle: 0.06,
  sniper: 0.32,
  lmg: 0.045,
  flamer: 0.02,
  launcher: 0.35,
  plasma: 0.14,
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const _raycaster = new THREE.Raycaster();
const _groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _hit = new THREE.Vector3();
const _v = new THREE.Vector3();

export class GameRenderer {
  constructor(canvas, floatLayer) {
    this.canvas = canvas;
    this.floatLayer = floatLayer;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, 16 / 9, 0.1, 180);
    this.effects = new Effects(this.scene, this.camera, floatLayer);

    this.mode = 'none';
    this.level = null;
    this.worldRoot = null;
    this.disposables = [];
    this.flickers = [];
    this.spawnBeacons = [];
    this.ambient = null;
    this.fireAccum = 0;

    this.ops = new Map();
    this.enemies = new Map();
    this.turrets = new Map();
    this.pickups = new Map();
    this.projectiles = new Map();
    this.grenadeRings = new Map();
    this.downedRings = new Map();
    this.recoil = new Map();
    this.firingTimers = new Map();
    this.demo = { ops: [], zombies: [], bases: [] };

    this.activeRing = null;
    this.reviveRing = null;
    this.reticle = null;
    this.bossTelegraph = null;
    this.bossOuter = null;
    this.bossDisc = null;

    this.time = 0;
    this.menuTime = 0;
    this.focus = new THREE.Vector3(0, 0, 3);
    this.shake = 0;
    this.snapCamera = true;
    this.aimPoint = { x: 0, z: -3 };
    this.waveBanner = null;

    this.resize = this.resize.bind(this);
    this.onContextLost = (e) => {
      e.preventDefault();
    };
    this.onContextRestored = () => {
      this.resize();
    };
    window.addEventListener('resize', this.resize);
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    this.resize();
  }

  dispose() {
    window.removeEventListener('resize', this.resize);
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.disposeWorld();
    this.effects.clear();
    disposeSignCache();
    this.renderer.dispose();
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.effects.setViewport(w, h);
  }

  // ── Сборка и очистка мира ──────────────────────────────────────────────────

  disposeWorld() {
    for (const entry of this.ops.values()) disposeModel(entry.model);
    for (const m of this.enemies.values()) disposeModel(m);
    for (const e of this.turrets.values()) disposeModel(e.model);
    for (const e of this.pickups.values()) disposeModel(e.model);
    for (const e of this.projectiles.values()) disposeModel(e.model);
    for (const e of this.demo.ops) disposeModel(e.model);
    for (const e of this.demo.zombies) disposeModel(e.model);
    this.ops.clear();
    this.enemies.clear();
    this.turrets.clear();
    this.pickups.clear();
    this.projectiles.clear();
    this.grenadeRings.clear();
    this.downedRings.clear();
    this.demo = { ops: [], zombies: [], bases: [] };

    for (const d of this.disposables) {
      if (d.geometry) d.geometry.dispose();
      if (d.material) {
        if (Array.isArray(d.material)) d.material.forEach((m) => m.dispose());
        else d.material.dispose();
      }
    }
    this.disposables = [];
    this.flickers = [];
    this.spawnBeacons = [];
    this.ambient = null;
    this.activeRing = null;
    this.reviveRing = null;
    this.reticle = null;
    this.bossTelegraph = null;
    this.bossOuter = null;
    this.bossDisc = null;

    if (this.worldRoot) {
      this.scene.remove(this.worldRoot);
      this.worldRoot = null;
    }
    this.scene.fog = null;
    this.effects.clear();
    this.recoil.clear();
    this.firingTimers.clear();
    this.world = null;
    this.level = null;
    this.mode = 'none';
  }

  buildWorld(level) {
    this.disposeWorld();
    this.level = level;
    const theme = level.theme;
    this.scene.background = new THREE.Color(theme.sky);
    this.scene.fog = new THREE.FogExp2(theme.fog, theme.fogDensity);
    this.renderer.toneMappingExposure = theme.exposure ?? 1.05;

    const root = new THREE.Group();
    root.name = 'world';
    this.worldRoot = root;
    this.scene.add(root);

    const built = buildStaticWorld(level);
    this.world = built;

    const groundMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.04 });
    const groundMesh = new THREE.Mesh(built.groundGeo, groundMat);
    groundMesh.receiveShadow = true;
    root.add(groundMesh);
    this.disposables.push({ geometry: built.groundGeo, material: groundMat });

    const solidMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.06 });
    const solidMesh = new THREE.Mesh(built.solidGeo, solidMat);
    solidMesh.castShadow = true;
    solidMesh.receiveShadow = true;
    root.add(solidMesh);
    this.disposables.push({ geometry: built.solidGeo, material: solidMat });

    const emisMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: true });
    const emisMesh = new THREE.Mesh(built.emissiveGeo, emisMat);
    emisMesh.renderOrder = 1;
    root.add(emisMesh);
    this.disposables.push({ geometry: built.emissiveGeo, material: emisMat });

    for (const mesh of built.signs) {
      root.add(mesh);
      this.disposables.push({ geometry: mesh.geometry, material: mesh.material });
    }

    // Лужи.
    const puddleGeo = new THREE.CircleGeometry(1, 26);
    for (const p of built.puddles) {
      const mat = new THREE.MeshStandardMaterial({
        color: p.toxic ? '#3b5f2f' : '#0b1a21',
        roughness: 0.08,
        metalness: 0.55,
        transparent: true,
        opacity: p.toxic ? 0.72 : 0.6,
      });
      const mesh = new THREE.Mesh(puddleGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(p.x, p.y ?? 0.1, p.z);
      mesh.scale.set(p.r * 1.25, p.r * 0.76, 1);
      mesh.renderOrder = 1;
      root.add(mesh);
      this.disposables.push({ material: mat });
    }
    this.disposables.push({ geometry: puddleGeo });

    // Свечения: спрайты и световые пятна на земле.
    const glowTex = getGlowTexture();
    const glowGeo = new THREE.PlaneGeometry(1, 1);
    for (const g of built.glows) {
      if (g.ground) {
        const mat = new THREE.MeshBasicMaterial({
          map: glowTex,
          color: g.color,
          transparent: true,
          opacity: g.opacity,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
          fog: true,
        });
        const mesh = new THREE.Mesh(glowGeo, mat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(g.x, g.y ?? 0.09, g.z);
        mesh.scale.set(g.scale, g.scale, 1);
        mesh.renderOrder = 2;
        root.add(mesh);
        this.disposables.push({ material: mat });
        if (g.flicker) this.flickers.push({ mat, base: g.opacity, speed: 7 + (g.x % 3), phase: g.x * 1.7 + g.z * 0.6, depth: 0.35 });
      } else {
        const mat = new THREE.SpriteMaterial({
          map: glowTex,
          color: g.color,
          transparent: true,
          opacity: g.opacity,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
          fog: true,
        });
        const sp = new THREE.Sprite(mat);
        sp.position.set(g.x, g.y, g.z);
        sp.scale.set(g.scale, g.scale, 1);
        sp.renderOrder = 4;
        root.add(sp);
        this.disposables.push({ material: mat });
        if (g.flicker) this.flickers.push({ mat, base: g.opacity, speed: 11 + (Math.abs(g.x) % 5), phase: g.x * 2.3 + g.z, depth: 0.45 });
      }
    }
    this.disposables.push({ geometry: glowGeo });

    // Свет.
    const hemi = new THREE.HemisphereLight(theme.hemiSky, theme.hemiGround, theme.hemiIntensity);
    root.add(hemi);
    const sun = new THREE.DirectionalLight(theme.sun, theme.sunIntensity);
    sun.position.set(theme.sunPos[0], theme.sunPos[1], theme.sunPos[2]);
    sun.target.position.set(0, 0, -2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = Math.min(-27, level.bounds.minX - 6);
    sun.shadow.camera.right = Math.max(27, level.bounds.maxX + 6);
    sun.shadow.camera.top = 24;
    sun.shadow.camera.bottom = -22;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 75;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.035;
    root.add(sun);
    root.add(sun.target);
    const fill = new THREE.DirectionalLight(theme.fill, theme.fillIntensity);
    fill.position.set(theme.fillPos[0], theme.fillPos[1], theme.fillPos[2]);
    root.add(fill);

    // Тёплые/холодные точечные источники у фонарей.
    const pointDefs =
      level.id === 'hospital'
        ? [
            { x: -2.4, y: 4.6, z: -4.8, color: '#bfe9ff', intensity: 36, dist: 15 },
            { x: 8.2, y: 4.6, z: -4.8, color: '#bfe9ff', intensity: 30, dist: 14 },
            { x: 0, y: 3.4, z: -10.2, color: '#ff5a45', intensity: 26, dist: 12 },
          ]
        : [
            { x: -3.0, y: 4.8, z: -5.4, color: '#ffb35c', intensity: 60, dist: 16 },
            { x: 9.0, y: 4.8, z: -5.4, color: '#ffb35c', intensity: 48, dist: 15 },
            { x: -9.2, y: 4.8, z: 5.4, color: '#ffb35c', intensity: 42, dist: 14 },
            { x: 8.6, y: 4.8, z: 5.4, color: '#ffb35c', intensity: 36, dist: 13 },
          ];
    for (const pd of pointDefs) {
      const pl = new THREE.PointLight(pd.color, pd.intensity, pd.dist, 2);
      pl.position.set(pd.x, pd.y, pd.z);
      root.add(pl);
    }

    // Атмосферные частицы.
    this.createAmbient(root, level);

    // Маяки точек прорыва.
    const beaconGeo = new THREE.RingGeometry(0.55, 0.78, 28);
    for (const sp of level.spawns) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#ff5a3c',
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        fog: false,
      });
      const ring = new THREE.Mesh(beaconGeo, mat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(sp.x, 0.075, sp.z);
      ring.renderOrder = 2;
      root.add(ring);
      this.disposables.push({ material: mat });
      const smat = new THREE.SpriteMaterial({
        map: glowTex,
        color: '#ff5a3c',
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        fog: false,
      });
      const spr = new THREE.Sprite(smat);
      spr.position.set(sp.x, 0.45, sp.z);
      spr.scale.set(1.9, 1.9, 1);
      root.add(spr);
      this.disposables.push({ material: smat });
      this.spawnBeacons.push({ x: sp.x, z: sp.z, ring, ringMat: mat, spr, sprMat: smat, phase: sp.x * 0.7 + sp.z * 1.3 });
    }
    this.disposables.push({ geometry: beaconGeo });

    this.createGameRings(root);
  }

  createAmbient(root, level) {
    const theme = level.theme;
    const count = 170;
    const positions = new Float32Array(count * 3);
    const speeds = new Float32Array(count);
    const phases = new Float32Array(count);
    const b = level.bounds;
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = b.minX - 6 + Math.random() * (b.maxX - b.minX + 12);
      positions[i * 3 + 1] = 0.4 + Math.random() * 7.5;
      positions[i * 3 + 2] = b.minZ - 6 + Math.random() * (b.maxZ - b.minZ + 12);
      speeds[i] = 0.18 + Math.random() * 0.45;
      phases[i] = Math.random() * 6.28;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: getGlowTexture(),
      color: theme.particleColor,
      size: theme.particle === 'ash' ? 0.12 : 0.1,
      transparent: true,
      opacity: theme.particle === 'ash' ? 0.52 : 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
      toneMapped: false,
      fog: true,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    root.add(points);
    this.disposables.push({ geometry: geo, material: mat });
    this.ambient = { points, positions, speeds, phases, count, style: theme.particle };
  }

  createGameRings(root) {
    const ringGeo = new THREE.RingGeometry(0.58, 0.74, 40);
    const activeMat = new THREE.MeshBasicMaterial({
      color: '#ffd27a',
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    this.activeRing = new THREE.Mesh(ringGeo, activeMat);
    this.activeRing.rotation.x = -Math.PI / 2;
    this.activeRing.position.y = 0.115;
    this.activeRing.renderOrder = 3;
    this.activeRing.visible = false;
    root.add(this.activeRing);
    this.disposables.push({ material: activeMat });

    const thinGeo = new THREE.RingGeometry(0.82, 0.88, 40);
    const thinMat = new THREE.MeshBasicMaterial({
      color: '#fff0c8',
      transparent: true,
      opacity: 0.5,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    this.activeRingThin = new THREE.Mesh(thinGeo, thinMat);
    this.activeRingThin.rotation.x = -Math.PI / 2;
    this.activeRingThin.position.y = 0.117;
    this.activeRingThin.renderOrder = 3;
    this.activeRingThin.visible = false;
    root.add(this.activeRingThin);
    this.disposables.push({ material: thinMat });
    this.disposables.push({ geometry: ringGeo }, { geometry: thinGeo });

    const downedMat = new THREE.MeshBasicMaterial({
      color: '#ff5540',
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    for (const op of OPERATIVES) {
      const ring = new THREE.Mesh(ringGeo, downedMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.119;
      ring.renderOrder = 3;
      ring.visible = false;
      root.add(ring);
      this.downedRings.set(op.id, ring);
    }
    this.disposables.push({ material: downedMat });

    const reviveMat = new THREE.MeshBasicMaterial({
      color: '#8dffd0',
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    this.reviveRing = new THREE.Mesh(new THREE.RingGeometry(0.72, 0.86, 40), reviveMat);
    this.reviveRing.rotation.x = -Math.PI / 2;
    this.reviveRing.position.y = 0.121;
    this.reviveRing.renderOrder = 3;
    this.reviveRing.visible = false;
    root.add(this.reviveRing);
    this.disposables.push({ material: reviveMat, geometry: this.reviveRing.geometry });

    // Прицел.
    const reticle = new THREE.Group();
    const retMat = new THREE.MeshBasicMaterial({
      color: '#ffd27a',
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    const r1 = new THREE.Mesh(new THREE.RingGeometry(0.27, 0.36, 32), retMat);
    r1.rotation.x = -Math.PI / 2;
    r1.renderOrder = 4;
    reticle.add(r1);
    const tickGeo = new THREE.BoxGeometry(1, 1, 1);
    for (const [dx, dz, w, d] of [
      [0, 0.55, 0.06, 0.26],
      [0, -0.55, 0.06, 0.26],
      [0.55, 0, 0.26, 0.06],
      [-0.55, 0, 0.26, 0.06],
    ]) {
      const tick = new THREE.Mesh(tickGeo, retMat);
      tick.position.set(dx, 0, dz);
      tick.scale.set(w, 0.03, d);
      tick.renderOrder = 4;
      reticle.add(tick);
    }
    const dot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 0.1), retMat);
    dot.position.y = 0;
    dot.renderOrder = 4;
    reticle.add(dot);
    reticle.position.y = 0.125;
    reticle.renderOrder = 4;
    reticle.visible = false;
    root.add(reticle);
    this.reticle = reticle;
    this.reticleMat = retMat;
    this.disposables.push({ material: retMat, geometry: r1.geometry }, { geometry: tickGeo }, { geometry: dot.geometry });

    // Телеграф удара босса.
    const bossGroup = new THREE.Group();
    const bossMat = new THREE.MeshBasicMaterial({
      color: '#ff5a3c',
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    const outer = new THREE.Mesh(new THREE.RingGeometry(0.93, 1.0, 64), bossMat);
    outer.rotation.x = -Math.PI / 2;
    outer.renderOrder = 3;
    bossGroup.add(outer);
    const discMat = new THREE.MeshBasicMaterial({
      color: '#ff5a3c',
      transparent: true,
      opacity: 0.17,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 48), discMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.005;
    disc.renderOrder = 3;
    bossGroup.add(disc);
    bossGroup.position.y = 0.123;
    bossGroup.renderOrder = 3;
    bossGroup.visible = false;
    root.add(bossGroup);
    this.bossTelegraph = bossGroup;
    this.bossOuter = { mesh: outer, mat: bossMat };
    this.bossDisc = { mesh: disc, mat: discMat };
    this.disposables.push({ material: bossMat, geometry: outer.geometry }, { material: discMat, geometry: disc.geometry });

    // Кольца под гранатами.
    const gGeo = new THREE.RingGeometry(0.88, 1, 44);
    const gMat = new THREE.MeshBasicMaterial({
      color: '#ffb84a',
      transparent: true,
      opacity: 0.8,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    this.grenadeRingGeo = gGeo;
    this.grenadeRingMat = gMat;
    this.disposables.push({ geometry: gGeo, material: gMat });
  }

  // ── Меню-диорама ───────────────────────────────────────────────────────────

  showMenu(level) {
    if (!this.world || this.level !== level) this.buildWorld(level);
    this.clearTransient();
    this.mode = 'menu';
    this.menuTime = 0;
    this.time = 0;
    this.effects.clear();
    this.shake = 0;
    this.demo = { ops: [], zombies: [], bases: [] };
    this.renderer.toneMappingExposure = (level.theme.exposure ?? 1.05) * 1.38;

    const showcaseWeapons = { bars: 'rifle', pill: 'smg', shtyr: 'shotgun', osa: 'sniper' };
    const slots =
      level.id === 'hospital'
        ? [
            { x: 3.0, z: 1.8, phase: 0.2 },
            { x: 1.4, z: 2.8, phase: 1.4 },
            { x: 4.6, z: 2.9, phase: 2.6 },
            { x: 3.1, z: 4.0, phase: 3.8 },
          ]
        : [
            { x: 12.0, z: 1.8, phase: 0.2 },
            { x: 10.6, z: 1.0, phase: 1.4 },
            { x: 13.0, z: 2.6, phase: 2.6 },
            { x: 11.8, z: 3.6, phase: 3.8 },
          ];
    OPERATIVES.forEach((def, i) => {
      const model = createOperativeModel(def.id, showcaseWeapons[def.id] || 'pistol');
      this.worldRoot.add(model.group);
      const base = slots[i];
      model.group.position.set(base.x, 0.02, base.z);
      model.group.rotation.y = base.facing;
      this.demo.ops.push({ model, base, opId: def.id, weaponId: showcaseWeapons[def.id] });
    });

    const zombieSets =
      level.id === 'hospital'
        ? [
            { type: 'walker', x: 0.8, z: -3.0, rx: 1.6, rz: 0.8, speed: 0.22, phase: 0.3 },
            { type: 'runner', x: 10.8, z: -2.2, rx: 1.4, rz: 1.0, speed: 0.36, phase: 2.0 },
            { type: 'walker', x: 8.8, z: -6.6, rx: 1.5, rz: 0.6, speed: 0.2, phase: 4.1 },
            { type: 'brute', x: 1.2, z: 0.2, rx: 1.2, rz: 0.5, speed: 0.12, phase: 1.2 },
          ]
        : [
            { type: 'walker', x: 8.6, z: -2.6, rx: 1.8, rz: 0.9, speed: 0.22, phase: 0.3 },
            { type: 'runner', x: 15.2, z: -2.6, rx: 1.5, rz: 0.9, speed: 0.36, phase: 2.0 },
            { type: 'walker', x: 13.4, z: -6.8, rx: 1.4, rz: 0.6, speed: 0.18, phase: 4.1 },
            { type: 'spitter', x: 18.0, z: 0.2, rx: 0.9, rz: 0.7, speed: 0.14, phase: 1.2 },
          ];
    for (const z of zombieSets) {
      const def = ENEMIES[z.type];
      const fake = {
        ...def,
        type: z.type,
        id: `demo-${z.type}`,
        palette: def.palette,
        x: z.x,
        z: z.z,
        facing: 0.5,
        animPhase: z.phase,
        hitFlash: 0,
        burnTime: 0,
        windup: 0,
        windupMax: 0,
        attackAnim: 0,
      };
      const model = createEnemyModel(fake);
      this.worldRoot.add(model.group);
      this.demo.zombies.push({ model, fake, spec: z });
    }
    this.demo.bases = slots;
    this.effects.setViewport(window.innerWidth, window.innerHeight);
    this.updateMenu(0.016);
  }

  clearTransient() {
    for (const entry of this.ops.values()) disposeModel(entry.model);
    for (const m of this.enemies.values()) disposeModel(m);
    for (const e of this.turrets.values()) disposeModel(e.model);
    for (const e of this.pickups.values()) disposeModel(e.model);
    for (const e of this.projectiles.values()) disposeModel(e.model);
    for (const e of this.demo.ops) disposeModel(e.model);
    for (const e of this.demo.zombies) disposeModel(e.model);
    for (const e of this.grenadeRings.values()) {
      if (this.worldRoot) this.worldRoot.remove(e.mesh);
      e.mat.dispose();
    }
    this.ops.clear();
    this.enemies.clear();
    this.turrets.clear();
    this.pickups.clear();
    this.projectiles.clear();
    this.grenadeRings.clear();
    this.demo = { ops: [], zombies: [], bases: [] };
    this.recoil.clear();
    this.firingTimers.clear();
    if (this.activeRing) this.activeRing.visible = false;
    if (this.activeRingThin) this.activeRingThin.visible = false;
    for (const ring of this.downedRings.values()) ring.visible = false;
    if (this.reviveRing) this.reviveRing.visible = false;
    if (this.reticle) this.reticle.visible = false;
    if (this.bossTelegraph) this.bossTelegraph.visible = false;
    for (const b of this.spawnBeacons) b.ring.visible = true;
  }

  startRun(sim) {
    if (!this.world || this.level !== sim.level) this.buildWorld(sim.level);
    this.clearTransient();
    this.effects.clear();
    this.renderer.toneMappingExposure = sim.level.theme.exposure ?? 1.05;
    this.mode = 'game';
    this.time = 0;
    this.shake = 0;
    this.snapCamera = true;
    this.sim = sim;
    const s = sim.state;
    for (const op of s.operatives) {
      const model = createOperativeModel(op.id, op.weaponId);
      this.worldRoot.add(model.group);
      model.group.position.set(op.x, 0.02, op.z);
      this.ops.set(op.id, { model, weaponId: op.weaponId, recoil: 0 });
      this.recoil.set(op.id, 0);
      this.firingTimers.set(op.id, 0);
    }
    this.focus.set(s.operatives[0].x, 0, s.operatives[0].z);
    this.updateGame(sim, 0.016);
  }

  // ── Обновление меню и игры ─────────────────────────────────────────────────

  updateMenu(dt) {
    if (this.mode !== 'menu') return;
    this.menuTime += dt;
    this.time += dt;
    const t = this.menuTime;
    // Камера медленно дышит, показывая улицу и отряд.
    const hospital = this.level && this.level.id === 'hospital';
    const camX = (hospital ? 2.8 : 10.8) + Math.sin(t * 0.1) * 1.3;
    const camZ = 25.2 + Math.cos(t * 0.08) * 0.7;
    this.camera.position.set(camX, 13.3 + Math.sin(t * 0.07) * 0.3, camZ);
    this.camera.lookAt(hospital ? 1.1 : 9.1, 4.0, -5.8);

    for (const entry of this.demo.ops) {
      const faceCam = Math.atan2(this.camera.position.x - entry.base.x, this.camera.position.z - entry.base.z);
      const fake = {
        x: entry.base.x,
        z: entry.base.z,
        facing: faceCam + Math.sin(t * 0.37 + entry.base.phase) * 0.08,
        moving: false,
        walkPhase: 0,
        downed: false,
        hitFlash: 0,
      };
      entry.model.update(fake, dt, this.time, 0, false);
    }
    for (const entry of this.demo.zombies) {
      const spec = entry.spec;
      const nx = spec.x + Math.sin(t * spec.speed + spec.phase) * spec.rx;
      const nz = spec.z + Math.cos(t * spec.speed * 0.8 + spec.phase * 1.3) * spec.rz;
      const dx = nx - entry.fake.x;
      const dz = nz - entry.fake.z;
      if (Math.abs(dx) + Math.abs(dz) > 0.0001) entry.fake.facing = Math.atan2(dx, dz);
      entry.fake.x = nx;
      entry.fake.z = nz;
      entry.fake.animPhase += dt * (spec.type === 'runner' ? 7 : 4.2);
      entry.model.update(entry.fake, this.time);
      entry.model.group.visible = true;
    }
    this.updateAmbient(dt);
    this.updateFlickers(dt);
    this.effects.update(dt);
  }

  updateGame(sim, dt) {
    if (this.mode !== 'game') return;
    this.time += dt;
    const s = sim.state;
    const active = sim.activeOp || s.operatives[0];
    if (!active) return;

    // Камера с упреждением к прицелу.
    const lookX = active.x + (s.lastAimX - active.x) * 0.16;
    const lookZ = active.z + (s.lastAimZ - active.z) * 0.16;
    const cam = this.level.camera;
    const tx = clamp(lookX, cam.minX, cam.maxX);
    const tz = clamp(lookZ, cam.minZ, cam.maxZ);
    if (this.snapCamera) {
      this.focus.set(tx, 0, tz);
      this.snapCamera = false;
    } else {
      const k = 1 - Math.exp(-dt * 6.5);
      this.focus.x += (tx - this.focus.x) * k;
      this.focus.z += (tz - this.focus.z) * k;
    }
    this.shake = Math.max(0, this.shake - dt * 3.8) * Math.exp(-dt * 4.5);
    const sx = (Math.random() - 0.5) * this.shake * 0.55;
    const sy = (Math.random() - 0.5) * this.shake * 0.4;
    this.camera.position.set(this.focus.x + sx, 24 + sy, this.focus.z + 17.5 + sx * 0.4);
    this.camera.lookAt(this.focus.x, 0.45, this.focus.z - 1.35);
    if (this.camera.fov !== 35) {
      this.camera.fov = 35;
      this.camera.updateProjectionMatrix();
    }

    // Бойцы.
    for (const op of s.operatives) {
      let entry = this.ops.get(op.id);
      if (!entry) {
        const model = createOperativeModel(op.id, op.weaponId);
        this.worldRoot.add(model.group);
        entry = { model, weaponId: op.weaponId, recoil: 0 };
        this.ops.set(op.id, entry);
        this.recoil.set(op.id, 0);
      }
      if (entry.weaponId !== op.weaponId) {
        entry.model.setWeapon(op.weaponId);
        entry.weaponId = op.weaponId;
      }
      let rec = this.recoil.get(op.id) || 0;
      rec = Math.max(0, rec - dt * 9);
      this.recoil.set(op.id, rec);
      let fireT = this.firingTimers.get(op.id) || 0;
      fireT = Math.max(0, fireT - dt);
      this.firingTimers.set(op.id, fireT);
      entry.model.update(op, dt, this.time, rec, fireT > 0);
    }

    // Активное кольцо и раненые.
    if (this.activeRing && active) {
      const accent = active.def.color;
      this.activeRing.visible = true;
      this.activeRingThin.visible = true;
      this.activeRing.position.set(active.x, 0.115, active.z);
      this.activeRingThin.position.set(active.x, 0.117, active.z);
      this.activeRing.material.color.set(accent);
      const pulse = 1 + Math.sin(this.time * 3.6) * 0.045;
      this.activeRing.scale.setScalar(pulse);
      this.activeRingThin.scale.setScalar(pulse * 1.02);
      this.activeRing.rotation.z = this.time * 0.45;
    }
    for (const op of s.operatives) {
      const ring = this.downedRings.get(op.id);
      if (!ring) continue;
      if (op.downed) {
        ring.visible = true;
        ring.position.set(op.x, 0.119, op.z);
        const p = 0.86 + Math.sin(this.time * 5 + op.x) * 0.14;
        ring.scale.setScalar(p);
      } else {
        ring.visible = false;
      }
    }
    if (this.reviveRing) {
      const cand = s.reviveCandidate;
      if (cand) {
        const op = s.operatives.find((o) => o.id === cand.opId);
        if (op) {
          this.reviveRing.visible = true;
          this.reviveRing.position.set(op.x, 0.121, op.z);
          const prog = s.revive && s.revive.opId === op.id ? s.revive.progress : 0;
          this.reviveRing.scale.setScalar(0.9 + prog * 1.4 + Math.sin(this.time * 5) * 0.05);
          this.reviveRing.material.opacity = 0.45 + prog * 0.5;
        }
      } else {
        this.reviveRing.visible = false;
      }
    }

    // Прицел.
    if (this.reticle) {
      this.reticle.visible = !active.downed;
      this.reticle.position.set(s.lastAimX, 0.125, s.lastAimZ);
      const firePulse = (this.firingTimers.get(active.id) || 0) / 0.12;
      this.reticle.scale.setScalar(1 - firePulse * 0.18 + Math.sin(this.time * 3) * 0.03);
      this.reticle.rotation.y = this.time * 0.25;
      if (this.reticleMat) this.reticleMat.opacity = 0.72 + firePulse * 0.25;
    }

    // Телеграф босса.
    if (this.bossTelegraph) {
      const boss = s.boss;
      if (boss && boss.windup > 0) {
        const dur = boss.windupMax || 0.85;
        const prog = 1 - boss.windup / dur;
        this.bossTelegraph.visible = true;
        this.bossTelegraph.position.set(boss.x, 0.123, boss.z);
        const radius = (boss.slam && boss.slam.radius) || (ENEMIES.boss.slam.radius);
        this.bossOuter.mesh.scale.setScalar(radius * (0.94 + Math.sin(this.time * 18) * 0.025));
        this.bossOuter.mat.opacity = 0.72 + prog * 0.28;
        this.bossDisc.mesh.scale.setScalar(Math.max(0.05, radius * prog));
        this.bossDisc.mat.opacity = 0.12 + prog * 0.22;
      } else {
        this.bossTelegraph.visible = false;
      }
    }

    this.syncEnemies(sim);
    this.syncTurrets(sim);
    this.syncPickups(sim);
    this.syncProjectiles(sim);
    this.updateAmbient(dt);
    this.updateFlickers(dt);
    this.updateFire(dt);
    this.effects.update(dt);
  }

  syncEnemies(sim) {
    const s = sim.state;
    const seen = new Set();
    for (const enemy of s.enemies) {
      if (enemy.dead) continue;
      seen.add(enemy.id);
      let model = this.enemies.get(enemy.id);
      if (!model) {
        model = createEnemyModel(enemy);
        this.worldRoot.add(model.group);
        this.enemies.set(enemy.id, model);
      }
      model.update(enemy, this.time);
    }
    for (const [id, model] of this.enemies) {
      if (!seen.has(id)) {
        disposeModel(model);
        this.enemies.delete(id);
      }
    }
  }

  syncTurrets(sim) {
    const s = sim.state;
    const seen = new Set();
    for (const turret of s.turrets) {
      seen.add(turret.id);
      let entry = this.turrets.get(turret.id);
      if (!entry) {
        const model = createTurretModel();
        this.worldRoot.add(model.group);
        entry = { model };
        this.turrets.set(turret.id, entry);
      }
      entry.model.update(turret, this.time);
    }
    for (const [id, entry] of this.turrets) {
      if (!seen.has(id)) {
        disposeModel(entry.model);
        this.turrets.delete(id);
      }
    }
  }

  syncPickups(sim) {
    const s = sim.state;
    const seen = new Set();
    for (const p of s.pickups) {
      seen.add(p.id);
      let entry = this.pickups.get(p.id);
      if (!entry) {
        const model = createPickupModel();
        this.worldRoot.add(model.group);
        entry = { model };
        this.pickups.set(p.id, entry);
      }
      entry.model.update(p, this.time);
    }
    for (const [id, entry] of this.pickups) {
      if (!seen.has(id)) {
        disposeModel(entry.model);
        this.pickups.delete(id);
      }
    }
  }

  syncProjectiles(sim) {
    const s = sim.state;
    const seen = new Set();
    for (const proj of s.projectiles) {
      seen.add(proj.id);
      let entry = this.projectiles.get(proj.id);
      if (!entry) {
        if (proj.kind === 'grenade') {
          const model = createGrenadeModel();
          this.worldRoot.add(model.group);
          entry = { model, kind: 'grenade' };
          // Кольцо места падения.
          if (this.grenadeRingGeo && this.worldRoot) {
            const mat = this.grenadeRingMat.clone();
            mat.opacity = 0.8;
            const mesh = new THREE.Mesh(this.grenadeRingGeo, mat);
            mesh.rotation.x = -Math.PI / 2;
            mesh.position.set(proj.targetX, 0.128, proj.targetZ);
            mesh.scale.setScalar(proj.radius * 0.8);
            mesh.renderOrder = 4;
            this.worldRoot.add(mesh);
            this.grenadeRings.set(proj.id, { mesh, mat, char: proj });
          }
        } else {
          const model = createGlobModel();
          this.worldRoot.add(model.group);
          entry = { model, kind: 'glob' };
        }
        this.projectiles.set(proj.id, entry);
      }
      entry.model.update(proj, this.time);
      if (proj.kind === 'glob') {
        if (Math.random() < 0.55) {
          this.effects.spawnParticle({
            x: proj.x + (Math.random() - 0.5) * 0.2,
            y: 0.8 + Math.random() * 0.2,
            z: proj.z + (Math.random() - 0.5) * 0.2,
            vx: (Math.random() - 0.5) * 0.4,
            vy: 0.3 + Math.random() * 0.4,
            vz: (Math.random() - 0.5) * 0.4,
            size: 0.08 + Math.random() * 0.07,
            color: Math.random() < 0.5 ? '#b8ff56' : '#7dae3a',
            life: 0.35,
            gravity: 1.0,
            drag: 1.5,
          });
        }
        const gr = this.grenadeRings.get(proj.id);
        if (gr) {
          gr.mesh.position.set(proj.x, 0.085, proj.z);
          gr.mesh.scale.setScalar(0.9 + Math.sin(this.time * 10) * 0.08);
        }
      } else if (proj.kind === 'grenade') {
        const gr = this.grenadeRings.get(proj.id);
        if (gr) {
          const pulse = 1 + Math.sin(this.time * 12) * 0.07;
          gr.mesh.scale.setScalar(proj.radius * 0.8 * pulse);
          gr.mat.opacity = 0.55 + Math.sin(this.time * 12) * 0.2;
        }
      }
    }
    for (const [id, entry] of this.projectiles) {
      if (!seen.has(id)) {
        disposeModel(entry.model);
        this.projectiles.delete(id);
        const gr = this.grenadeRings.get(id);
        if (gr) {
          if (this.worldRoot) this.worldRoot.remove(gr.mesh);
          gr.mat.dispose();
          this.grenadeRings.delete(id);
        }
      }
    }
  }

  updateAmbient(dt) {
    if (!this.ambient) return;
    const { positions, speeds, phases, count, style, points } = this.ambient;
    const t = this.time;
    for (let i = 0; i < count; i += 1) {
      const ix = i * 3;
      if (style === 'ash') {
        positions[ix] += Math.sin(t * 0.55 + phases[i]) * dt * 0.35;
        positions[ix + 1] -= speeds[i] * dt * 0.6;
        positions[ix + 2] += Math.cos(t * 0.45 + phases[i]) * dt * 0.25;
        if (positions[ix + 1] < 0.25) positions[ix + 1] = 7.2 + (i % 5) * 0.3;
      } else {
        positions[ix] += Math.sin(t * 0.4 + phases[i]) * dt * 0.4;
        positions[ix + 1] += Math.sin(t * 0.7 + phases[i] * 1.7) * dt * 0.18;
        positions[ix + 2] += Math.cos(t * 0.35 + phases[i]) * dt * 0.3;
        if (positions[ix + 1] > 7.6) positions[ix + 1] = 0.6;
        if (positions[ix + 1] < 0.4) positions[ix + 1] = 7.2;
      }
    }
    points.geometry.attributes.position.needsUpdate = true;
  }

  updateFlickers(dt) {
    const t = this.time;
    for (const f of this.flickers) {
      const n =
        Math.sin(t * f.speed + f.phase) * 0.6 +
        Math.sin(t * f.speed * 2.7 + f.phase * 1.9) * 0.35 +
        Math.sin(t * f.speed * 7.3 + f.phase * 0.7) * 0.25;
      f.mat.opacity = clamp(f.base * (1 + n * f.depth), 0.02, 1);
    }
    // Пульс маяков.
    for (const b of this.spawnBeacons) {
      const p = 0.55 + 0.45 * Math.sin(t * 3.4 + b.phase);
      b.ringMat.opacity = 0.16 + p * 0.32;
      b.sprMat.opacity = 0.2 + p * 0.32;
      b.ring.scale.setScalar(0.9 + p * 0.22);
      b.spr.scale.setScalar(1.5 + p * 0.6);
    }
    // Угли из горящих бочек.
    if (this.world && this.world.firePoints && this.world.firePoints.length && this.mode !== 'none') {
      this.fireAccum += dt;
      while (this.fireAccum > 0.11) {
        this.fireAccum -= 0.11;
        const fp = this.world.firePoints[Math.floor(Math.random() * this.world.firePoints.length)];
        this.effects.spawnParticle({
          x: fp.x + (Math.random() - 0.5) * 0.4,
          y: fp.y + Math.random() * 0.3,
          z: fp.z + (Math.random() - 0.5) * 0.4,
          vx: (Math.random() - 0.5) * 0.7,
          vy: 0.8 + Math.random() * 1.4,
          vz: (Math.random() - 0.5) * 0.7,
          size: 0.05 + Math.random() * 0.08,
          color: Math.random() < 0.5 ? '#ffca6a' : '#ff7a35',
          life: 0.7 + Math.random() * 0.9,
          gravity: -0.6,
          drag: 0.5,
          shrink: true,
        });
      }
    } else {
      this.fireAccum = 0;
    }
  }

  updateFire(dt) {
    if (!this.sim || !this.world) return;
    // Лёгкое мерцание огня на активном бойце при стрельбе очередью — уже через вспышки.
  }

  // ── События боя ────────────────────────────────────────────────────────────

  onEvent(e) {
    if (this.mode !== 'game') return;
    switch (e.type) {
      case 'shot':
        this.handleShot(e);
        break;
      case 'hit':
        this.handleHit(e);
        break;
      case 'kill':
        this.handleKill(e);
        break;
      case 'explosion':
        this.effects.explosion(e.x, e.z, e.radius);
        this.addShake(0.85);
        break;
      case 'rail':
        this.effects.railBeam({ x: e.fromX, z: e.fromZ }, { x: e.toX, z: e.toZ }, e.hits || []);
        this.addShake(0.55);
        break;
      case 'heal':
        for (const t of e.targets || []) {
          this.effects.healBurst(t.x, t.z);
          if (t.amount > 0) this.effects.addFloat(t.x, 1.8, t.z, `+${t.amount}`, 'heal');
        }
        for (const id of e.revived || []) {
          const op = this.sim?.state.operatives.find((o) => o.id === id);
          if (op) {
            this.effects.reviveBurst(op.x, op.z);
            this.effects.addFloat(op.x, 1.8, op.z, 'ПОДНЯТ', 'heal');
          }
        }
        break;
      case 'revive': {
        this.effects.reviveBurst(e.x, e.z);
        this.effects.addFloat(e.x, 1.7, e.z, 'В СТРОЮ', 'heal');
        break;
      }
      case 'pickup':
        this.effects.healBurst(e.x, e.z);
        this.effects.addFloat(e.x, 1.5, e.z, `+${e.amount} HP`, 'heal');
        break;
      case 'downed': {
        const ring = this.downedRings.get(e.opId);
        if (ring) ring.position.set(e.x, 0.072, e.z);
        this.effects.addRing(e.x, e.z, { startR: 0.3, endR: 2.4, life: 0.5, color: '#ff5540', opacity: 0.95 });
        this.effects.burst(e.x, 1.0, e.z, { count: 8, colors: ['#ff6a54', '#ffd0b0', '#b82e24'], speed: 2.6, up: 2.2, size: 0.12, life: 0.55, gravity: 8 });
        this.effects.addFloat(e.x, 2.1, e.z, 'РАНЕН', 'danger');
        this.addShake(0.6);
        break;
      }
      case 'opDamaged': {
        if ((e.source === 'melee' || e.source === 'bossSlam' || e.source === 'spit') && e.x !== undefined) {
          this.effects.burst(e.x, 1.0, e.z, { count: 5, colors: ['#ff6a54', '#b53028', '#ffd0b0'], speed: 2.2, up: 1.8, size: 0.09, life: 0.45, gravity: 9 });
          if (this.sim && e.opId === this.sim.state.activeId) this.addShake(e.source === 'bossSlam' ? 0.7 : 0.35);
        }
        break;
      }
      case 'enemyAttack': {
        const op = this.sim?.state.operatives.find((o) => o.id === e.targetOpId);
        if (op) {
          this.effects.burst(op.x, 1.0, op.z, { count: 4, colors: ['#ff8a5a', '#d64a32', '#ffe0b0'], speed: 1.8, up: 1.5, size: 0.08, life: 0.35, gravity: 9 });
          if (e.targetOpId === this.sim.state.activeId) this.addShake(0.28);
        }
        break;
      }
      case 'spawn':
        this.effects.spawnPuff(e.x, e.z, e.boss ? '#ff5a3c' : '#ff7a4a');
        this.effects.addRing(e.x, e.z, { startR: 0.2, endR: e.boss ? 3.4 : 1.8, life: 0.55, color: '#ff5a3c', opacity: 0.75 });
        if (e.boss) this.addShake(0.45);
        break;
      case 'bossRoar':
        if (e.x !== undefined) {
          this.effects.addRing(e.x, e.z, { startR: 0.5, endR: 5.4, life: 0.7, color: '#ff4c3d', opacity: 0.9 });
          this.effects.addRing(e.x, e.z, { startR: 0.3, endR: 3.0, life: 0.5, color: '#ffd0a0', opacity: 0.7 });
        }
        this.addShake(0.9);
        break;
      case 'bossWindup':
        this.addShake(0.22);
        break;
      case 'bossSlam':
        this.effects.slamRing(e.x, e.z, e.radius || 3.6);
        this.addShake(1.15);
        break;
      case 'spit':
        this.effects.addFlash(e.fromX, 1.15, e.fromZ, { color: '#b8ff56', size: 1.3, life: 0.14, opacity: 0.8 });
        break;
      case 'spitHit':
        this.effects.addRing(e.x, e.z, { startR: 0.15, endR: 1.4, life: 0.35, color: '#b8ff56', opacity: 0.85 });
        this.effects.burst(e.x, 0.8, e.z, { count: 8, colors: ['#b8ff56', '#8bd03a', '#e6ff9a'], speed: 2.2, up: 1.6, size: 0.1, life: 0.45, gravity: 8 });
        break;
      case 'drop':
        this.effects.addRing(e.x, e.z, { startR: 0.2, endR: 1.4, life: 0.5, color: '#8dffd0', opacity: 0.7 });
        break;
      case 'ability':
        if (e.abilityId === 'turret') {
          this.effects.dustPuff(e.x, e.z, '#9fb5b0');
          this.effects.addRing(e.x, e.z, { startR: 0.2, endR: 1.6, life: 0.45, color: '#ffb347', opacity: 0.8 });
        } else if (e.abilityId === 'grenade') {
          this.effects.dustPuff(e.fromX, e.fromZ, '#8b8373');
        } else if (e.abilityId === 'medkit') {
          this.effects.addRing(e.x, e.z, { startR: 0.3, endR: 3.0, life: 0.6, color: '#8dffd0', opacity: 0.6 });
        }
        break;
      case 'turretEnd':
        this.effects.addRing(e.x, e.z, { startR: 0.4, endR: 1.4, life: 0.35, color: '#ffb347', opacity: 0.55 });
        break;
      case 'defeat':
        this.addShake(0.9);
        break;
      default:
        break;
    }
  }

  handleShot(e) {
    const weapon = WEAPONS_BY_ID[e.weaponId];
    const color = TRACER_COLORS[e.weaponId] || '#ffd9a0';
    const from = new THREE.Vector3(e.fromX, 1.08, e.fromZ);
    let entry = null;
    if (e.source === 'op' || e.source === 'ai') {
      entry = this.ops.get(e.opId);
      if (entry && entry.model.muzzle) {
        entry.model.muzzle.getWorldPosition(from);
        from.y = Math.max(0.8, from.y);
      }
      if (entry) {
        const prev = this.recoil.get(e.opId) || 0;
        const target = e.weaponId === 'sniper' ? 1.0 : e.weaponId === 'shotgun' ? 1.0 : e.weaponId === 'smg' ? 0.45 : 0.62;
        this.recoil.set(e.opId, Math.max(prev, target));
        this.firingTimers.set(e.opId, 0.12);
      }
    } else if (e.source === 'turret') {
      const tur = this.turrets.get(e.turretId);
      from.set(e.fromX, 1.15, e.fromZ);
      if (tur && tur.model && tur.model.head) {
        // Ствол турели смотрит вперёд по facing; используем позицию турели.
      }
    }

    if (e.flame) {
      this.effects.flamePuff(from.x, from.y, from.z, e.dirX, e.dirZ, e.range || 8);
      this.effects.muzzleFlash(from, { color: MUZZLE_COLORS.flamer, size: 1.6, life: 0.08 });
      return;
    }

    const muzzleSize = e.weaponId === 'shotgun' ? 2.1 : e.weaponId === 'sniper' ? 2.3 : e.weaponId === 'rifle' ? 1.5 : 1.2;
    this.effects.muzzleFlash(from, { color: MUZZLE_COLORS[e.weaponId] || '#ffd27a', size: muzzleSize, life: 0.065 });
    const width = WEAPON_WIDTH[e.weaponId] || 0.045;
    const rays = e.rays || [];
    for (const ray of rays) {
      const to = new THREE.Vector3(ray.toX, 0.95 + Math.random() * 0.2, ray.toZ);
      this.effects.addTracer(from, to, {
        color,
        width: e.weaponId === 'sniper' ? width : width * (0.85 + Math.random() * 0.3),
        life: e.weaponId === 'sniper' ? 0.2 : 0.085 + Math.random() * 0.04,
        opacity: 0.95,
      });
      if (ray.world) {
        this.effects.dustPuff(ray.toX, ray.toZ, '#9a968a');
        this.effects.addFlash(ray.toX, 1.0, ray.toZ, { color: '#ffd9a0', size: 0.7, life: 0.07, opacity: 0.6 });
      }
    }
    if (e.source === 'op') {
      this.addShake(WEAPON_SHAKE[e.weaponId] || 0.04);
    }
  }

  handleHit(e) {
    if (e.quiet) {
      if (Math.random() < 0.35) {
        this.effects.spawnParticle({
          x: e.x + (Math.random() - 0.5) * 0.4,
          y: 1.0 + Math.random() * 0.5,
          z: e.z + (Math.random() - 0.5) * 0.4,
          vx: (Math.random() - 0.5) * 0.6,
          vy: 0.8 + Math.random() * 0.8,
          vz: (Math.random() - 0.5) * 0.6,
          size: 0.07 + Math.random() * 0.06,
          color: Math.random() < 0.5 ? '#ffb24a' : '#ff7a2e',
          life: 0.45,
          gravity: -0.8,
          drag: 0.8,
        });
      }
      return;
    }
    this.effects.hitBurst(e.x, e.z, e.enemyType === 'boss' ? '#ffb46a' : e.enemyType === 'spitter' ? '#c8ff62' : '#b6e86a', e.killed || e.source === 'ability');
    const showDmg = e.byPlayer || e.source === 'ability';
    if (showDmg) {
      if (e.crit) {
        this.effects.addFloat(e.x, e.boss ? 2.6 : 1.75, e.z, `★${e.damage}`, 'scrap');
      } else {
        this.effects.addDamage(e.enemyId, e.x, e.z, e.damage, { boss: !!e.boss });
      }
    }
    if (e.byPlayer) this.addShake(0.018);
  }

  handleKill(e) {
    const def = ENEMIES[e.enemyType];
    const model = this.enemies.get(e.enemyId);
    if (model) {
      disposeModel(model);
      this.enemies.delete(e.enemyId);
    }
    this.effects.gibBurst(e.x, e.z, def?.palette, !!e.boss);
    this.effects.addFloat(e.x, e.boss ? 2.4 : 1.65, e.z, `+${e.scrap}`, 'scrap');
    if (e.boss) {
      this.addShake(1.35);
      this.effects.addRing(e.x, e.z, { startR: 1.0, endR: 8.0, life: 0.8, color: '#ffc07a', opacity: 0.85 });
    } else if (e.sourceOpId === this.sim?.state.activeId) {
      this.addShake(0.05);
    }
  }

  addShake(v) {
    this.shake = Math.min(2.0, this.shake + v);
  }

  // ── Ввод/камера/рендер ─────────────────────────────────────────────────────

  screenToGround(clientX, clientY) {
    const ndcX = (clientX / window.innerWidth) * 2 - 1;
    const ndcY = -(clientY / window.innerHeight) * 2 + 1;
    _raycaster.setFromCamera({ x: ndcX, y: ndcY }, this.camera);
    const ok = _raycaster.ray.intersectPlane(_groundPlane, _hit);
    if (!ok) return null;
    return { x: _hit.x, z: _hit.z };
  }

  worldToScreen(x, y, z) {
    _v.set(x, y, z).project(this.camera);
    return {
      x: (_v.x * 0.5 + 0.5) * window.innerWidth,
      y: (-_v.y * 0.5 + 0.5) * window.innerHeight,
      visible: _v.z > -1 && _v.z < 1,
    };
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
