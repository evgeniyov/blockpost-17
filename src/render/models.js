// Динамические воксельные модели: бойцы отряда, заражённые, турель, подборы.
// Все модели собраны из коробок и умеют процедурно анимироваться.

import * as THREE from 'three';
import { OPERATIVES_BY_ID } from '../game/config.js';
import { getGlowTexture } from './voxel.js';

const BOX = new THREE.BoxGeometry(1, 1, 1);
const TAU = Math.PI * 2;

function matFactory() {
  const cache = new Map();
  const list = [];
  const std = (color, opts = {}) => {
    const key = `${color}|${opts.rough ?? 0.78}|${opts.metal ?? 0.06}|${opts.emissive ?? ''}|${opts.emissiveIntensity ?? 0}`;
    if (cache.has(key)) return cache.get(key);
    const m = new THREE.MeshStandardMaterial({
      color,
      roughness: opts.rough ?? 0.78,
      metalness: opts.metal ?? 0.06,
      flatShading: true,
      emissive: opts.emissive ? new THREE.Color(opts.emissive) : new THREE.Color(0x000000),
      emissiveIntensity: opts.emissiveIntensity ?? 0,
    });
    m.userData.baseEmissive = m.emissive.clone();
    m.userData.baseEmissiveIntensity = m.emissiveIntensity;
    cache.set(key, m);
    list.push(m);
    return m;
  };
  const basic = (color, opts = {}) => {
    const key = `basic|${color}|${opts.opacity ?? 1}|${opts.blending ?? ''}`;
    if (cache.has(key)) return cache.get(key);
    const m = new THREE.MeshBasicMaterial({
      color,
      toneMapped: false,
      transparent: (opts.opacity ?? 1) < 1,
      opacity: opts.opacity ?? 1,
      depthWrite: opts.depthWrite ?? true,
      blending: opts.blending ?? THREE.NormalBlending,
    });
    cache.set(key, m);
    return m;
  };
  return { std, basic, list };
}

function part(parent, w, h, d, x, y, z, mat, opts = {}) {
  const m = new THREE.Mesh(BOX, mat);
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  m.castShadow = opts.cast !== false;
  m.receiveShadow = false;
  if (opts.rotX) m.rotation.x = opts.rotX;
  if (opts.rotY) m.rotation.y = opts.rotY;
  if (opts.rotZ) m.rotation.z = opts.rotZ;
  parent.add(m);
  return m;
}

function group(parent, x = 0, y = 0, z = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

function applyFlash(model, flash, burn) {
  const mode = flash > 0 ? 'flash' : burn > 0 ? 'burn' : 'none';
  if (model._glowMode === mode) return;
  model._glowMode = mode;
  for (const m of model.stdMats) {
    if (mode === 'flash') {
      m.emissive.set(model.isOperative ? '#ff8a66' : '#ffd09a');
      m.emissiveIntensity = model.isOperative ? 0.16 : 0.2;
    } else if (mode === 'burn') {
      m.emissive.set('#ff6a22');
      m.emissiveIntensity = 0.42;
    } else {
      m.emissive.copy(m.userData.baseEmissive);
      m.emissiveIntensity = m.userData.baseEmissiveIntensity;
    }
  }
}

function addGlowSprite(parent, color, size, x, y, z, opacity = 0.7) {
  const mat = new THREE.SpriteMaterial({
    map: getGlowTexture(),
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(size, size, 1);
  sp.position.set(x, y, z);
  parent.add(sp);
  return sp;
}

// ── Оружие в руках ───────────────────────────────────────────────────────────

function buildGun(weaponId, mf) {
  const g = new THREE.Group();
  const metal = mf.std('#232a2e', { rough: 0.45, metal: 0.55 });
  const steel = mf.std('#4a555b', { rough: 0.4, metal: 0.6 });
  const dark = mf.std('#14191c', { rough: 0.7, metal: 0.2 });
  const wood = mf.std('#5d412d', { rough: 0.82, metal: 0.02 });
  const olive = mf.std('#435043', { rough: 0.8, metal: 0.05 });
  const orange = mf.std('#c9762d', { rough: 0.65, metal: 0.1 });
  const red = mf.std('#8a3c2d', { rough: 0.62, metal: 0.25 });
  const brass = mf.std('#b58a45', { rough: 0.4, metal: 0.65 });
  let muzzleZ = 0.45;
  let muzzleY = 0.12;
  let muzzleX = 0;

  if (weaponId === 'smg') {
    part(g, 0.13, 0.17, 0.5, 0, 0.08, 0.16, metal);
    part(g, 0.06, 0.07, 0.24, 0, 0.1, 0.52, steel);
    part(g, 0.07, 0.13, 0.22, 0, 0.06, -0.14, dark);
    part(g, 0.09, 0.25, 0.1, 0, -0.14, 0.14, steel);
    part(g, 0.08, 0.2, 0.1, 0, -0.12, -0.02, dark, { rotX: -0.18 });
    part(g, 0.1, 0.06, 0.16, 0, 0.19, 0.22, orange);
    muzzleZ = 0.66;
    muzzleY = 0.1;
  } else if (weaponId === 'shotgun') {
    part(g, 0.13, 0.16, 0.5, 0, 0.08, 0.2, metal);
    part(g, 0.1, 0.1, 0.52, 0, 0.1, 0.68, steel);
    part(g, 0.16, 0.14, 0.22, 0, 0.02, 0.4, wood);
    part(g, 0.12, 0.18, 0.36, 0, 0.04, -0.18, wood);
    part(g, 0.08, 0.12, 0.12, 0, -0.08, -0.06, dark);
    part(g, 0.11, 0.07, 0.16, 0, 0.19, 0.22, dark);
    muzzleZ = 0.96;
    muzzleY = 0.1;
  } else if (weaponId === 'rifle') {
    part(g, 0.14, 0.18, 0.56, 0, 0.08, 0.18, metal);
    part(g, 0.065, 0.07, 0.36, 0, 0.1, 0.63, steel);
    part(g, 0.12, 0.16, 0.36, 0, 0.05, -0.25, olive);
    part(g, 0.12, 0.29, 0.15, 0, -0.16, 0.14, olive);
    part(g, 0.08, 0.2, 0.1, 0, -0.12, -0.04, dark, { rotX: -0.2 });
    part(g, 0.13, 0.1, 0.28, 0, 0.16, 0.34, orange);
    part(g, 0.1, 0.06, 0.14, 0, 0.2, 0.24, dark);
    muzzleZ = 0.82;
    muzzleY = 0.1;
  } else if (weaponId === 'sniper') {
    part(g, 0.14, 0.18, 0.74, 0, 0.08, 0.2, olive);
    part(g, 0.055, 0.06, 0.66, 0, 0.1, 0.88, steel);
    part(g, 0.13, 0.2, 0.44, 0, 0.04, -0.34, olive);
    part(g, 0.12, 0.13, 0.38, 0, 0.22, 0.28, dark);
    part(g, 0.14, 0.14, 0.08, 0, 0.24, 0.47, steel);
    part(g, 0.14, 0.14, 0.08, 0, 0.24, 0.09, steel);
    part(g, 0.08, 0.2, 0.1, 0, -0.12, -0.04, dark, { rotX: -0.2 });
    part(g, 0.09, 0.24, 0.12, 0, -0.14, 0.14, dark);
    part(g, 0.04, 0.06, 0.3, -0.09, -0.03, 0.86, steel);
    part(g, 0.04, 0.06, 0.3, 0.09, -0.03, 0.86, steel);
    muzzleZ = 1.22;
    muzzleY = 0.1;
  } else if (weaponId === 'carbine') {
    part(g, 0.13, 0.16, 0.62, 0, 0.08, 0.2, metal);
    part(g, 0.06, 0.065, 0.44, 0, 0.1, 0.72, steel);
    part(g, 0.11, 0.16, 0.36, 0, 0.05, -0.26, wood);
    part(g, 0.1, 0.22, 0.12, 0, -0.14, 0.14, dark);
    part(g, 0.11, 0.09, 0.22, 0, 0.2, 0.22, dark);
    part(g, 0.08, 0.05, 0.14, 0, 0.16, 0.44, brass);
    muzzleZ = 0.96;
    muzzleY = 0.1;
  } else if (weaponId === 'lmg') {
    part(g, 0.2, 0.22, 0.64, 0, 0.09, 0.2, metal);
    part(g, 0.09, 0.09, 0.46, 0, 0.12, 0.72, steel);
    part(g, 0.14, 0.18, 0.34, 0, 0.06, -0.24, dark);
    part(g, 0.24, 0.24, 0.24, 0, -0.14, 0.16, olive);
    part(g, 0.18, 0.08, 0.22, 0, 0.24, 0.24, steel);
    part(g, 0.05, 0.08, 0.26, -0.11, -0.02, 0.74, dark);
    part(g, 0.05, 0.08, 0.26, 0.11, -0.02, 0.74, dark);
    muzzleZ = 0.98;
    muzzleY = 0.12;
  } else if (weaponId === 'launcher') {
    part(g, 0.18, 0.18, 0.44, 0, 0.08, 0.14, dark);
    part(g, 0.26, 0.26, 0.26, 0, 0.06, 0.26, olive);
    part(g, 0.16, 0.16, 0.46, 0, 0.1, 0.62, steel);
    part(g, 0.18, 0.18, 0.08, 0, 0.1, 0.85, orange);
    part(g, 0.12, 0.16, 0.3, 0, 0.04, -0.22, wood);
    muzzleZ = 0.92;
    muzzleY = 0.1;
  } else if (weaponId === 'plasma') {
    const cyan = mf.basic('#6ef2ff');
    part(g, 0.16, 0.2, 0.68, 0, 0.09, 0.22, dark);
    part(g, 0.12, 0.07, 0.56, 0, 0.14, 0.66, steel);
    part(g, 0.12, 0.07, 0.56, 0, 0.04, 0.66, steel);
    part(g, 0.07, 0.06, 0.62, 0, 0.09, 0.6, cyan, { cast: false });
    part(g, 0.12, 0.18, 0.34, 0, 0.06, -0.24, metal);
    part(g, 0.11, 0.2, 0.14, 0, -0.13, 0.14, cyan, { cast: false });
    muzzleZ = 1.0;
    muzzleY = 0.09;
  } else if (weaponId === 'flamer') {
    part(g, 0.18, 0.2, 0.46, 0, 0.08, 0.16, metal);
    part(g, 0.15, 0.15, 0.34, 0, 0.1, 0.54, steel);
    part(g, 0.18, 0.15, 0.16, 0, 0.15, 0.66, brass);
    part(g, 0.18, 0.24, 0.28, 0, -0.12, 0.14, red);
    part(g, 0.07, 0.16, 0.08, 0, -0.16, 0.14, steel);
    part(g, 0.08, 0.08, 0.08, 0, 0.1, 0.77, mf.basic('#ffb347'));
    part(g, 0.1, 0.2, 0.1, 0, 0.04, -0.12, dark, { rotX: -0.15 });
    // Запасной баллон на спине.
    const tank = new THREE.Group();
    tank.position.set(0, 0, 0);
    g.add(tank);
    muzzleZ = 0.82;
    muzzleY = 0.1;
  } else {
    // Пистолет.
    part(g, 0.11, 0.16, 0.34, 0, 0.08, 0.13, metal);
    part(g, 0.06, 0.07, 0.16, 0, 0.1, 0.37, steel);
    part(g, 0.1, 0.22, 0.12, 0, -0.08, 0.0, wood, { rotX: -0.16 });
    part(g, 0.09, 0.05, 0.1, 0, 0.17, 0.2, dark);
    muzzleZ = 0.47;
    muzzleY = 0.1;
  }

  const muzzle = new THREE.Object3D();
  muzzle.position.set(muzzleX, muzzleY, muzzleZ);
  g.add(muzzle);
  return { group: g, muzzle, muzzleZ };
}

// ── Бойцы отряда ─────────────────────────────────────────────────────────────

export function createOperativeModel(opId, weaponId = 'pistol') {
  const def = OPERATIVES_BY_ID[opId];
  const mf = matFactory();
  const root = new THREE.Group();
  root.position.y = 0.02;
  const body = group(root, 0, 0, 0);

  const pants = mf.std('#242c32', { rough: 0.86 });
  const boots = mf.std('#14191c', { rough: 0.82 });
  const vest = mf.std('#20262a', { rough: 0.8 });
  const vestPlate = mf.std('#2e363b', { rough: 0.72, metal: 0.14 });
  const dark = mf.std('#151b1e', { rough: 0.8 });
  const accent = mf.std(def.color, { rough: 0.62, metal: 0.08 });
  const accentDark = mf.std(def.colorDark, { rough: 0.7, metal: 0.06 });
  const skin = mf.std(def.skin, { rough: 0.84 });
  const hair = mf.std(def.hair, { rough: 0.9 });
  const eye = mf.basic('#ffffff');
  const metal = mf.std('#3d474c', { rough: 0.45, metal: 0.5 });
  const redCross = mf.std('#d84535', { rough: 0.6 });
  const visor = mf.basic(def.colorSoft);

  // Ноги.
  const legL = group(body, -0.18, 0.68, 0);
  const legR = group(body, 0.18, 0.68, 0);
  for (const [leg, side] of [
    [legL, -1],
    [legR, 1],
  ]) {
    part(leg, 0.25, 0.5, 0.28, 0, -0.25, 0, pants);
    part(leg, 0.27, 0.2, 0.34, 0, -0.58, 0.05, boots);
    part(leg, 0.26, 0.1, 0.3, 0, -0.36, 0.02, vestPlate);
    if (opId === 'shtyr') part(leg, 0.27, 0.12, 0.3, 0, -0.16, 0.03, accentDark);
    part(leg, side * 0.14, 0.1, 0.22, side * 0.03, -0.44, 0.04, accentDark);
  }

  // Корпус.
  part(body, 0.68, 0.16, 0.42, 0, 0.7, 0, dark);
  part(body, 0.64, 0.62, 0.4, 0, 1.02, 0, vest);
  part(body, 0.56, 0.44, 0.1, 0, 1.06, 0.23, vestPlate);
  part(body, 0.5, 0.1, 0.08, 0, 1.25, 0.26, accent);
  part(body, 0.14, 0.13, 0.06, 0, 0.78, 0.22, accentDark);
  // Подсумки.
  for (const sx of [-0.22, 0, 0.22]) {
    part(body, 0.16, 0.17, 0.1, sx, 0.88, 0.25, dark);
  }
  // Наплечники.
  for (const s of [-1, 1]) {
    part(body, 0.28, 0.19, 0.37, s * 0.42, 1.27, 0, vestPlate);
    part(body, 0.3, 0.07, 0.39, s * 0.42, 1.36, 0, accent);
  }

  // Голова.
  const head = group(body, 0, 1.36, 0.02);
  part(head, 0.46, 0.44, 0.44, 0, 0.24, 0, skin);
  part(head, 0.12, 0.06, 0.04, -0.11, 0.28, 0.225, dark);
  part(head, 0.12, 0.06, 0.04, 0.11, 0.28, 0.225, dark);
  part(head, 0.07, 0.07, 0.035, -0.11, 0.28, 0.245, eye);
  part(head, 0.07, 0.07, 0.035, 0.11, 0.28, 0.245, eye);
  part(head, 0.3, 0.08, 0.06, 0, 0.1, 0.22, hair);

  if (opId === 'bars') {
    // Кепка, борода, рация.
    part(head, 0.5, 0.18, 0.48, 0, 0.46, 0, accentDark);
    part(head, 0.46, 0.07, 0.22, 0, 0.44, 0.3, accentDark);
    part(head, 0.36, 0.16, 0.08, 0, 0.12, 0.225, hair);
    part(head, 0.42, 0.06, 0.06, 0, 0.21, 0.235, hair);
    part(head, 0.12, 0.09, 0.05, 0, 0.47, 0.25, accent);
    part(body, 0.5, 0.56, 0.22, 0, 1.08, -0.3, dark);
    part(body, 0.38, 0.34, 0.08, 0, 1.1, -0.43, accentDark);
    part(body, 0.06, 0.62, 0.06, -0.26, 1.3, -0.38, metal);
    part(body, 0.1, 0.1, 0.1, -0.26, 1.92, -0.38, mf.basic('#ffd27a'));
  } else if (opId === 'pill') {
    // Белый медшлем с крестом, повязка, аптечка.
    part(head, 0.54, 0.26, 0.52, 0, 0.43, 0, mf.std('#d9e6e2', { rough: 0.6 }));
    part(head, 0.56, 0.08, 0.3, 0, 0.42, 0.28, mf.std('#d9e6e2', { rough: 0.6 }));
    part(head, 0.1, 0.28, 0.05, 0, 0.52, 0.275, redCross);
    part(head, 0.28, 0.1, 0.05, 0, 0.52, 0.275, redCross);
    part(head, 0.34, 0.12, 0.07, 0, 0.1, 0.225, mf.std('#b9d9d2', { rough: 0.7 }));
    part(body, 0.52, 0.58, 0.24, 0, 1.08, -0.31, mf.std('#c9d9d4', { rough: 0.68 }));
    part(body, 0.12, 0.32, 0.06, 0, 1.12, -0.44, redCross);
    part(body, 0.32, 0.12, 0.06, 0, 1.12, -0.44, redCross);
    part(body, 0.12, 0.2, 0.36, -0.43, 1.02, 0.02, accent);
  } else if (opId === 'shtyr') {
    // Оранжевая каска, очки, инструментальный ранец.
    part(head, 0.56, 0.22, 0.54, 0, 0.43, 0, accent);
    part(head, 0.58, 0.07, 0.26, 0, 0.42, 0.31, accent);
    part(head, 0.48, 0.13, 0.07, 0, 0.29, 0.245, dark);
    part(head, 0.13, 0.09, 0.04, -0.12, 0.29, 0.28, visor);
    part(head, 0.13, 0.09, 0.04, 0.12, 0.29, 0.28, visor);
    part(body, 0.56, 0.62, 0.26, 0, 1.06, -0.32, mf.std('#3a3e38', { rough: 0.78 }));
    part(body, 0.4, 0.12, 0.06, 0, 1.28, -0.46, accent);
    part(body, 0.12, 0.34, 0.14, -0.2, 0.94, -0.44, accentDark);
    part(body, 0.36, 0.08, 0.3, 0, 1.44, -0.24, metal);
    part(body, 0.3, 0.1, 0.32, 0.42, 1.15, 0.0, accent);
  } else {
    // Оса: капюшон, визор, плащ-накидка.
    part(head, 0.58, 0.36, 0.55, 0, 0.39, -0.02, accentDark);
    part(head, 0.34, 0.13, 0.06, 0, 0.28, 0.25, visor);
    part(head, 0.46, 0.2, 0.1, 0, 0.17, 0.22, accentDark);
    part(body, 0.56, 0.64, 0.26, 0, 1.04, -0.31, accentDark);
    part(body, 0.6, 0.34, 0.14, 0, 0.8, -0.36, mf.std('#241f36', { rough: 0.86 }));
    part(body, 0.12, 0.24, 0.14, 0.4, 1.0, 0.06, accent);
    part(body, 0.1, 0.1, 0.06, 0.22, 1.25, 0.25, visor);
  }

  // Руки.
  const armL = group(body, -0.44, 1.26, 0.02);
  const armR = group(body, 0.44, 1.26, 0.02);
  for (const [arm, s] of [
    [armL, -1],
    [armR, 1],
  ]) {
    part(arm, 0.2, 0.46, 0.23, 0, -0.24, 0, vest);
    part(arm, 0.22, 0.14, 0.25, 0, -0.5, 0.02, dark);
    part(arm, 0.21, 0.13, 0.25, 0, -0.55, 0.08, skin);
    part(arm, 0.24, 0.1, 0.26, 0, -0.05, 0, accent);
    if (opId === 'pill') part(arm, 0.22, 0.1, 0.25, 0, -0.3, 0, accent);
  }
  armL.rotation.x = -0.88;
  armR.rotation.x = -1.08;
  armL.rotation.z = 0.1;
  armR.rotation.z = -0.06;

  // Оружие.
  const gunPivot = group(body, 0.33, 1.05, 0.34);
  let gun = null;
  let muzzle = null;
  function setWeapon(wid) {
    if (gun) {
      gunPivot.remove(gun.group);
      gun = null;
    }
    const built = buildGun(wid || 'pistol', mf);
    gun = built;
    muzzle = built.muzzle;
    gunPivot.add(built.group);
  }
  setWeapon(weaponId);

  return {
    group: root,
    isOperative: true,
    body,
    legL,
    legR,
    armL,
    armR,
    head,
    gunPivot,
    stdMats: mf.list,
    get muzzle() {
      return muzzle;
    },
    setWeapon,
    update(op, dt, time, recoil = 0, firing = false) {
      root.position.x = op.x;
      root.position.z = op.z;
      root.rotation.y = op.facing;
      const moveAmt = op.moving ? 1 : 0;
      const swing = Math.sin(op.walkPhase || 0);
      const downed = !!op.downed;
      applyFlash(this, op.hitFlash || 0, 0);
      if (downed) {
        body.position.y = 0.14;
        body.position.z = 0;
        body.rotation.x = 1.16;
        body.rotation.z = 0.08;
        legL.rotation.x = -0.2;
        legR.rotation.x = 0.22;
        armL.rotation.x = -0.2;
        armR.rotation.x = -0.2;
        gunPivot.visible = false;
        root.position.y = 0.02;
        return;
      }
      gunPivot.visible = true;
      body.rotation.x = 0.02 + moveAmt * 0.05 - recoil * 0.035;
      body.rotation.z = 0;
      body.position.y = (moveAmt ? Math.abs(Math.cos(op.walkPhase || 0)) * 0.055 : Math.sin(time * 2.1 + (op.x || 0)) * 0.012) + recoil * 0.015;
      body.position.z = -recoil * 0.04;
      legL.rotation.x = moveAmt ? swing * 0.62 : 0;
      legR.rotation.x = moveAmt ? -swing * 0.62 : 0;
      const aimBob = Math.sin(time * 2.4 + 0.4) * 0.025;
      armL.rotation.x = -0.88 + aimBob + recoil * 0.08;
      armR.rotation.x = -1.08 + aimBob * 0.6 + recoil * 0.12;
      head.rotation.x = -0.04 + (firing ? -0.04 : 0);
      head.rotation.y = Math.sin(time * 1.3 + 1.2) * 0.035;
      gunPivot.position.z = 0.34 - recoil * 0.15;
      gunPivot.position.y = 1.05 + recoil * 0.025;
      gunPivot.rotation.x = -recoil * 0.1 + (firing ? -0.02 : 0);
    },
  };
}

// ── Заражённые ───────────────────────────────────────────────────────────────

export function createEnemyModel(enemy) {
  const type = enemy.type;
  const pal = enemy.palette;
  const mf = matFactory();
  const root = new THREE.Group();
  root.position.y = 0.02;
  const body = group(root, 0, 0, 0);
  const skin = mf.std(pal.skin, { rough: 0.86 });
  const skinDark = mf.std(shadeHex(pal.skin, 0.72), { rough: 0.9 });
  const cloth = mf.std(pal.cloth, { rough: 0.9 });
  const clothDark = mf.std(shadeHex(pal.cloth, 0.68), { rough: 0.92 });
  const pants = mf.std(pal.pants, { rough: 0.9 });
  const accent = mf.std(pal.accent, { rough: 0.78 });
  const dark = mf.std('#13181a', { rough: 0.86 });
  const metal = mf.std('#4b555a', { rough: 0.5, metal: 0.5 });
  const rust = mf.std('#6f4b34', { rough: 0.82, metal: 0.2 });
  const eyeMat = mf.basic(pal.eye);
  const glowMat = mf.basic('#b8ff56');

  const cfg = {
    walker: { scale: 1, torso: [0.62, 0.58, 0.36], leg: [0.24, 0.62, 0.26], arm: [0.2, 0.52, 0.22], head: [0.44, 0.42, 0.42], lean: 0.12, armPose: -1.32 },
    runner: { scale: 0.97, torso: [0.52, 0.56, 0.32], leg: [0.21, 0.7, 0.24], arm: [0.18, 0.56, 0.2], head: [0.4, 0.4, 0.4], lean: 0.34, armPose: -1.42 },
    bomber: { scale: 1.04, torso: [0.68, 0.62, 0.46], leg: [0.24, 0.6, 0.26], arm: [0.2, 0.52, 0.22], head: [0.42, 0.4, 0.42], lean: 0.22, armPose: -1.05 },
    stalker: { scale: 1.0, torso: [0.54, 0.62, 0.32], leg: [0.2, 0.74, 0.22], arm: [0.18, 0.62, 0.2], head: [0.4, 0.4, 0.4], lean: 0.38, armPose: -1.48 },
    brute: { scale: 1.2, torso: [0.96, 0.86, 0.56], leg: [0.34, 0.62, 0.36], arm: [0.32, 0.68, 0.34], head: [0.48, 0.44, 0.46], lean: 0.16, armPose: -1.18 },
    spitter: { scale: 1.06, torso: [0.7, 0.64, 0.48], leg: [0.24, 0.58, 0.26], arm: [0.19, 0.52, 0.22], head: [0.48, 0.42, 0.44], lean: 0.24, armPose: -0.85 },
    boss: { scale: 1.9, torso: [1.0, 0.92, 0.6], leg: [0.36, 0.66, 0.38], arm: [0.36, 0.78, 0.38], head: [0.5, 0.46, 0.48], lean: 0.14, armPose: -1.1 },
  }[type] || { scale: 1, torso: [0.62, 0.58, 0.36], leg: [0.24, 0.62, 0.26], arm: [0.2, 0.52, 0.22], head: [0.44, 0.42, 0.42], lean: 0.12, armPose: -1.32 };

  const S = cfg.scale;
  const legLen = cfg.leg[1];
  const hipY = legLen + 0.02;
  const torsoH = cfg.torso[1];

  // Ноги.
  const legL = group(body, -cfg.leg[0] * 0.62 * S, hipY * S, 0);
  const legR = group(body, cfg.leg[0] * 0.62 * S, hipY * S, 0);
  for (const [leg, s] of [
    [legL, -1],
    [legR, 1],
  ]) {
    part(leg, cfg.leg[0] * S, legLen * 0.62 * S, cfg.leg[2] * S, 0, -legLen * 0.31 * S, 0, pants);
    part(leg, cfg.leg[0] * 1.08 * S, legLen * 0.38 * S, cfg.leg[2] * 1.25 * S, 0, -legLen * 0.8 * S, 0.04 * S, dark);
    part(leg, cfg.leg[0] * 0.92 * S, 0.12 * S, cfg.leg[2] * 0.96 * S, 0, -legLen * 0.44 * S, 0.03 * S, skinDark);
    if (type === 'brute' || type === 'boss') {
      part(leg, cfg.leg[0] * 1.12 * S, 0.18 * S, cfg.leg[2] * 1.1 * S, 0, -legLen * 0.38 * S, 0.04 * S, metal);
    }
  }

  // Корпус.
  const torsoY = hipY * S + torsoH * 0.05;
  const torso = group(body, 0, torsoY, 0);
  part(torso, cfg.torso[0] * S, torsoH * S, cfg.torso[2] * S, 0, torsoH * 0.42 * S, 0, cloth);
  // Рваная одежда и открытая кожа.
  part(torso, cfg.torso[0] * 0.55 * S, 0.2 * S, 0.05 * S, -cfg.torso[0] * 0.16 * S, torsoH * 0.55 * S, cfg.torso[2] * 0.5 * S + 0.02, clothDark);
  part(torso, cfg.torso[0] * 0.34 * S, 0.26 * S, 0.06 * S, cfg.torso[0] * 0.2 * S, torsoH * 0.36 * S, cfg.torso[2] * 0.5 * S + 0.02, skin);
  part(torso, cfg.torso[0] * 0.24 * S, 0.14 * S, 0.06 * S, -cfg.torso[0] * 0.12 * S, torsoH * 0.28 * S, cfg.torso[2] * 0.5 * S + 0.03, accent);
  part(body, cfg.torso[0] * 0.86 * S, 0.12 * S, cfg.torso[2] * 0.92 * S, 0, torsoY + 0.02 * S, 0, dark);

  if (type === 'brute') {
    part(torso, 0.9 * S, 0.24 * S, 0.2 * S, 0, torsoH * 0.72 * S, cfg.torso[2] * 0.5 * S + 0.08, metal);
    part(torso, 0.5 * S, 0.14 * S, 0.06 * S, 0, torsoH * 0.72 * S, cfg.torso[2] * 0.5 * S + 0.2, accent);
    for (const s of [-1, 1]) {
      part(torso, 0.34 * S, 0.22 * S, 0.34 * S, s * cfg.torso[0] * 0.46 * S, torsoH * 0.83 * S, 0, dark);
      part(torso, 0.26 * S, 0.1 * S, 0.4 * S, s * cfg.torso[0] * 0.5 * S, torsoH * 0.94 * S, 0, rust);
    }
    // Шипы на спине.
    for (const s of [-1, 0, 1]) {
      part(torso, 0.12 * S, 0.38 * S, 0.12 * S, s * 0.26 * S, torsoH * 0.9 * S, -cfg.torso[2] * 0.5 * S - 0.08, metal);
    }
  } else if (type === 'spitter') {
    // Вздутое брюхо и светящиеся мешки.
    part(torso, 0.72 * S, 0.42 * S, 0.38 * S, 0, torsoH * 0.28 * S, 0.16 * S, skin);
    for (const [sx, sy, sz] of [
      [-0.38, 0.52, -0.04],
      [0.38, 0.52, -0.04],
      [0, 0.68, -0.24],
    ]) {
      part(torso, 0.24 * S, 0.28 * S, 0.24 * S, sx * S, sy * S, sz * S, glowMat, { cast: false });
      part(torso, 0.14 * S, 0.16 * S, 0.14 * S, sx * S, (sy + 0.02) * S, (sz + 0.13) * S, mf.basic('#e6ff9a'), { cast: false });
    }
    part(torso, 0.34 * S, 0.1 * S, 0.05 * S, 0, torsoH * 0.66 * S, 0.21 * S, glowMat, { cast: false });
  } else if (type === 'boss') {
    const bossAccent = mf.basic(pal.accent || '#ff4c3d');
    part(torso, 0.92 * S, 0.34 * S, 0.24 * S, 0, torsoH * 0.72 * S, cfg.torso[2] * 0.5 * S + 0.08, metal);
    part(torso, 0.44 * S, 0.16 * S, 0.08 * S, 0, torsoH * 0.78 * S, cfg.torso[2] * 0.5 * S + 0.22, bossAccent);
    part(torso, 0.14 * S, 0.34 * S, 0.08 * S, 0, torsoH * 0.68 * S, cfg.torso[2] * 0.5 * S + 0.22, bossAccent);
    for (const s of [-1, 1]) {
      part(torso, 0.42 * S, 0.26 * S, 0.42 * S, s * cfg.torso[0] * 0.48 * S, torsoH * 0.86 * S, 0, dark);
      part(torso, 0.36 * S, 0.12 * S, 0.48 * S, s * cfg.torso[0] * 0.5 * S, torsoH * 0.98 * S, 0, rust);
      part(torso, 0.14 * S, 0.32 * S, 0.14 * S, s * cfg.torso[0] * 0.56 * S, torsoH * 1.04 * S, -0.02, metal);
      part(torso, 0.1 * S, 0.2 * S, 0.1 * S, s * cfg.torso[0] * 0.56 * S, torsoH * 1.18 * S, -0.02, bossAccent);
      part(torso, 0.08 * S, 0.4 * S, 0.06 * S, s * cfg.torso[0] * 0.32 * S, torsoH * 0.42 * S, cfg.torso[2] * 0.5 * S + 0.02, bossAccent);
    }
    if (enemy.bossArchetype === 'matriarch') {
      // Кислотные мешки на спине Матки.
      for (const sx of [-0.34, 0, 0.34]) {
        part(torso, 0.26 * S, 0.34 * S, 0.28 * S, sx * S, torsoH * 0.72 * S, -cfg.torso[2] * 0.5 * S - 0.14, bossAccent, { cast: false });
      }
    } else if (enemy.bossArchetype === 'juggernaut') {
      // Тяжёлый таранный щит спереди.
      part(torso, 1.06 * S, 0.54 * S, 0.18 * S, 0, torsoH * 0.62 * S, cfg.torso[2] * 0.5 * S + 0.26, metal);
      part(torso, 0.84 * S, 0.12 * S, 0.08 * S, 0, torsoH * 0.62 * S, cfg.torso[2] * 0.5 * S + 0.36, bossAccent, { cast: false });
    }
    part(body, 0.66 * S, 0.1 * S, 0.1 * S, 0.28 * S, torsoY + 0.2 * S, 0.32 * S, rust);
  } else if (type === 'bomber') {
    // Светящаяся канистра с реагентом на груди и спине.
    const warnMat = mf.basic('#ff6b2b');
    part(torso, 0.48 * S, 0.42 * S, 0.32 * S, 0, torsoH * 0.48 * S, cfg.torso[2] * 0.5 * S + 0.12, warnMat, { cast: false });
    part(torso, 0.44 * S, 0.5 * S, 0.28 * S, 0, torsoH * 0.52 * S, -cfg.torso[2] * 0.5 * S - 0.12, warnMat, { cast: false });
    part(torso, 0.16 * S, 0.16 * S, 0.16 * S, 0, torsoH * 0.86 * S, -cfg.torso[2] * 0.5 * S - 0.12, mf.basic('#ffe66b'), { cast: false });
  } else if (type === 'stalker') {
    // Тёмный плащ и алые лезвия-прожилки.
    const crimson = mf.basic('#ff4778');
    part(torso, 0.56 * S, 0.26 * S, 0.2 * S, 0, torsoH * 0.78 * S, -0.1 * S, dark);
    part(torso, 0.12 * S, 0.42 * S, 0.06 * S, 0, torsoH * 0.48 * S, cfg.torso[2] * 0.5 * S + 0.03, crimson, { cast: false });
  } else if (type === 'runner') {
    // Капюшон и рваная толстовка.
    part(torso, 0.62 * S, 0.3 * S, 0.22 * S, 0, torsoH * 0.72 * S, 0.14 * S, shadeMat(mf, pal.cloth, 1.18));
    part(torso, 0.4 * S, 0.12 * S, 0.08 * S, 0, torsoH * 0.5 * S, cfg.torso[2] * 0.5 * S + 0.03, accent);
  } else {
    // Ходок: пятно на груди и свисающая ткань.
    part(torso, 0.26 * S, 0.2 * S, 0.06 * S, -0.05 * S, torsoH * 0.5 * S, cfg.torso[2] * 0.5 * S + 0.04, skinDark);
    part(torso, 0.22 * S, 0.34 * S, 0.08 * S, -cfg.torso[0] * 0.3 * S, torsoH * 0.24 * S, -cfg.torso[2] * 0.42 * S, clothDark);
  }

  // Руки.
  const shoulderY = torsoY + torsoH * 0.82 * S;
  const armL = group(body, -cfg.torso[0] * 0.58 * S, shoulderY, 0.04);
  const armR = group(body, cfg.torso[0] * 0.58 * S, shoulderY, 0.04);
  for (const [arm, s] of [
    [armL, -1],
    [armR, 1],
  ]) {
    part(arm, cfg.arm[0] * S, cfg.arm[1] * 0.66 * S, cfg.arm[2] * S, 0, -cfg.arm[1] * 0.33 * S, 0, cloth);
    part(arm, cfg.arm[0] * 1.08 * S, cfg.arm[1] * 0.22 * S, cfg.arm[2] * 1.05 * S, 0, -cfg.arm[1] * 0.74 * S, 0.02, skinDark);
    part(arm, cfg.arm[0] * 1.12 * S, cfg.arm[1] * 0.22 * S, cfg.arm[2] * 1.12 * S, 0, -cfg.arm[1] * 0.89 * S, 0.04, skin);
    if (type === 'brute' || type === 'boss') {
      part(arm, cfg.arm[0] * 1.18 * S, cfg.arm[1] * 0.36 * S, cfg.arm[2] * 1.18 * S, 0, -cfg.arm[1] * 0.44 * S, 0.01, metal);
      part(arm, cfg.arm[0] * 1.24 * S, 0.14 * S, cfg.arm[2] * 1.24 * S, 0, -cfg.arm[1] * 0.62 * S, 0.02, rust);
      part(arm, 0.12 * S, 0.2 * S, 0.12 * S, s * 0.16 * S, -cfg.arm[1] * 0.72 * S, 0.1, mf.basic('#ff5a3c'));
    }
    if (type === 'runner') part(arm, cfg.arm[0] * 1.05 * S, 0.12 * S, cfg.arm[2] * 1.05 * S, 0, -cfg.arm[1] * 0.2 * S, 0, accent);
  }
  armL.rotation.x = cfg.armPose;
  armR.rotation.x = cfg.armPose;
  armL.rotation.z = 0.14;
  armR.rotation.z = -0.14;

  // Голова.
  const head = group(body, 0, torsoY + torsoH * 0.98 * S + 0.12 * S, 0.04);
  part(head, cfg.head[0] * S, cfg.head[1] * S, cfg.head[2] * S, 0, 0, 0, skin);
  part(head, cfg.head[0] * 0.9 * S, 0.12 * S, cfg.head[2] * 0.7 * S, 0, -cfg.head[1] * 0.42 * S, 0.06 * S, skinDark);
  part(head, 0.12 * S, 0.08 * S, 0.05 * S, -0.12 * S, 0.06 * S, cfg.head[2] * 0.5 * S + 0.01, eyeMat, { cast: false });
  part(head, 0.12 * S, 0.08 * S, 0.05 * S, 0.12 * S, 0.06 * S, cfg.head[2] * 0.5 * S + 0.01, eyeMat, { cast: false });
  part(head, 0.3 * S, 0.1 * S, 0.06 * S, 0, -0.14 * S, cfg.head[2] * 0.5 * S + 0.01, dark);
  if (type === 'runner') {
    part(head, cfg.head[0] * 1.16 * S, cfg.head[1] * 0.52 * S, cfg.head[2] * 1.12 * S, 0, 0.18 * S, -0.03 * S, cloth);
    part(head, cfg.head[0] * 1.14 * S, cfg.head[1] * 0.26 * S, 0.1 * S, 0, 0.05 * S, -cfg.head[2] * 0.56 * S, clothDark);
  } else if (type === 'spitter') {
    part(head, cfg.head[0] * 1.1 * S, 0.12 * S, cfg.head[2] * 0.9 * S, 0, 0.06 * S, 0.06 * S, glowMat, { cast: false });
    part(head, 0.16 * S, 0.18 * S, 0.08 * S, 0, -0.18 * S, cfg.head[2] * 0.46 * S, glowMat, { cast: false });
  } else if (type === 'boss') {
    part(head, cfg.head[0] * 1.1 * S, 0.18 * S, cfg.head[2] * 1.08 * S, 0, 0.25 * S, -0.02, metal);
    part(head, cfg.head[0] * 1.12 * S, 0.1 * S, cfg.head[2] * 1.1 * S, 0, 0.16 * S, 0.02, rust);
    for (const s of [-1, 1]) {
      part(head, 0.14 * S, 0.3 * S, 0.14 * S, s * 0.26 * S, 0.36 * S, -0.02, metal);
      part(head, 0.1 * S, 0.16 * S, 0.1 * S, s * 0.26 * S, 0.54 * S, -0.02, mf.basic('#ff4c3d'));
    }
  } else {
    part(head, cfg.head[0] * 0.78 * S, 0.12 * S, cfg.head[2] * 0.85 * S, 0.04 * S, 0.24 * S, -0.04 * S, dark);
  }
  if (type === 'walker' || type === 'brute') {
    part(head, 0.14 * S, 0.1 * S, 0.08 * S, 0.06 * S, -0.02 * S, cfg.head[2] * 0.47 * S, skinDark);
  }

  let glowSprite = null;
  if (type === 'boss' || type === 'spitter') {
    glowSprite = addGlowSprite(root, type === 'boss' ? '#ff5a3c' : '#b8ff56', type === 'boss' ? 3.2 : 1.4, 0, type === 'boss' ? 2.1 : 1.0, 0.4, 0.32);
  }

  const model = {
    group: root,
    body,
    legL,
    legR,
    armL,
    armR,
    head,
    torso,
    stdMats: mf.list,
    type,
    update(enemy, time) {
      root.position.x = enemy.x;
      root.position.z = enemy.z;
      root.rotation.y = enemy.facing;
      const ph = enemy.animPhase || 0;
      applyFlash(model, enemy.hitFlash || 0, enemy.burnTime || 0);
      const windup = enemy.windup > 0 ? enemy.windup / Math.max(0.01, enemy.windupMax || 1) : 0;
      const attack = enemy.attackAnim > 0 ? enemy.attackAnim / 0.3 : 0;
      const speedFactor = type === 'runner' ? 1.35 : type === 'brute' || type === 'boss' ? 0.72 : 1;
      const stride = Math.sin(ph) * (type === 'boss' ? 0.42 : 0.58);
      legL.rotation.x = stride * speedFactor;
      legR.rotation.x = -stride * speedFactor;
      let bob = Math.abs(Math.cos(ph)) * (type === 'boss' ? 0.08 : 0.045);
      let lean = cfg.lean + (type === 'runner' ? 0.08 : 0);
      let armPose = cfg.armPose + Math.sin(ph * 1.0 + 0.5) * (type === 'runner' ? 0.18 : 0.08);
      if (type === 'boss') {
        armPose = -1.02 + Math.sin(ph) * 0.12;
        if (windup > 0) {
          armPose = -2.45 + windup * 0.4;
          lean = -0.18 * (1 - windup * 0.4);
          bob += 0.06;
        } else if (attack > 0) {
          armPose = -0.72;
          lean = 0.38;
        }
      } else if (type === 'brute') {
        if (attack > 0) {
          armPose = -0.85;
          lean = 0.36;
        }
      } else if (attack > 0) {
        armPose = -0.8;
        lean = 0.34;
      }
      if (type === 'spitter') {
        torso.rotation.z = Math.sin(time * 2.2 + ph * 0.2) * 0.045;
        armPose += Math.sin(time * 2.8) * 0.06;
      } else {
        torso.rotation.z = Math.sin(ph) * 0.045;
      }
      armL.rotation.x = armPose;
      armR.rotation.x = armPose + (type === 'walker' ? 0.08 : 0.02);
      armL.rotation.z = 0.15;
      armR.rotation.z = -0.15;
      head.rotation.x = -0.12 + Math.sin(ph * 0.5) * 0.08 + (windup > 0 ? -0.25 : 0);
      head.rotation.z = Math.sin(ph * 0.9) * 0.08;
      body.position.y = bob + (windup > 0 ? 0.1 : 0);
      body.position.z = -attack * 0.24 + (type === 'runner' ? 0.06 : 0);
      body.rotation.x = lean;
      if (glowSprite) {
        const pulse = 0.24 + Math.sin(time * 4 + ph) * 0.09 + (windup > 0 ? 0.18 : 0);
        glowSprite.material.opacity = pulse;
      }
    },
  };
  root.userData.enemyId = enemy.id;
  return model;
}

function shadeHex(hex, f) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(f);
  return `#${c.getHexString()}`;
}

function shadeMat(mf, hex, f) {
  return mf.std(shadeHex(hex, f), { rough: 0.88 });
}

// ── Турель, подборы, снаряды ─────────────────────────────────────────────────

export function createTurretModel() {
  const mf = matFactory();
  const root = new THREE.Group();
  root.position.y = 0.02;
  const metal = mf.std('#3d484d', { rough: 0.45, metal: 0.55 });
  const dark = mf.std('#1d2427', { rough: 0.6, metal: 0.3 });
  const accent = mf.std('#ff8a3d', { rough: 0.55, metal: 0.15 });
  const basic = mf.basic('#ffb347');
  // Тренога.
  for (const [a, x, z] of [
    [0, -0.44, 0.34],
    [1, 0.44, 0.34],
    [2, 0, -0.46],
  ]) {
    part(root, 0.15, 0.56, 0.15, x * 0.55, 0.22, z * 0.55, metal, { rotZ: a === 0 ? 0.35 : a === 1 ? -0.35 : 0, rotX: a === 2 ? -0.35 : 0 });
  }
  part(root, 0.56, 0.18, 0.56, 0, 0.52, 0, dark);
  part(root, 0.46, 0.34, 0.46, 0, 0.7, 0, metal);
  const head = group(root, 0, 1.06, 0);
  part(head, 0.58, 0.36, 0.62, 0, 0, 0, metal);
  part(head, 0.44, 0.2, 0.24, 0, 0.22, 0.02, dark);
  part(head, 0.18, 0.18, 1.04, 0, 0.03, 0.6, dark);
  part(head, 0.26, 0.26, 0.28, 0, 0.05, 1.14, metal);
  part(head, 0.12, 0.12, 0.14, 0, 0.05, 1.3, basic, { cast: false });
  part(head, 0.16, 0.14, 0.16, 0, 0.2, 0.36, accent);
  part(head, 0.34, 0.26, 0.38, -0.42, -0.06, -0.02, accent);
  part(root, 0.06, 0.66, 0.06, 0.26, 1.16, -0.2, metal);
  part(root, 0.14, 0.14, 0.14, 0.26, 1.82, -0.2, basic, { cast: false });
  const glow = addGlowSprite(root, '#ffb05a', 2.0, 0, 1.5, 0.6, 0.35);
  return {
    group: root,
    head,
    update(turret, time) {
      root.position.x = turret.x;
      root.position.z = turret.z;
      root.rotation.y = turret.facing || 0;
      glow.material.opacity = 0.26 + Math.sin(time * 5 + turret.id) * 0.08;
    },
  };
}

export function createPickupModel() {
  const mf = matFactory();
  const root = new THREE.Group();
  const white = mf.std('#d7e2dd', { rough: 0.55 });
  const green = mf.std('#3f7a6e', { rough: 0.6 });
  const red = mf.basic('#ff6a54');
  const box = group(root, 0, 0.55, 0);
  part(box, 0.62, 0.42, 0.48, 0, 0, 0, white);
  part(box, 0.66, 0.1, 0.52, 0, 0.21, 0, green);
  part(box, 0.12, 0.3, 0.04, 0, 0.02, 0.25, red, { cast: false });
  part(box, 0.32, 0.12, 0.04, 0, 0.02, 0.25, red, { cast: false });
  part(box, 0.44, 0.06, 0.06, 0, 0.27, 0, mf.std('#8b9a96', { rough: 0.5 }));
  const glow = addGlowSprite(root, '#8dffcf', 2.3, 0, 0.55, 0, 0.42);
  return {
    group: root,
    update(pickup, time) {
      root.position.x = pickup.x;
      root.position.z = pickup.z;
      box.position.y = 0.55 + Math.sin(time * 2.3 + (pickup.bob || 0)) * 0.09;
      box.rotation.y = time * 1.1 + (pickup.bob || 0);
      const fade = pickup.ttl && pickup.ttl < 5 ? 0.35 + Math.abs(Math.sin(time * 8)) * 0.65 : 1;
      glow.material.opacity = 0.3 * fade + Math.sin(time * 3.1) * 0.08;
      box.visible = fade > 0.35 || Math.sin(time * 14) > -0.4;
    },
  };
}

export function createGrenadeModel() {
  const mf = matFactory();
  const root = new THREE.Group();
  const body = part(root, 0.26, 0.3, 0.26, 0, 0, 0, mf.std('#3f4a37', { rough: 0.7, metal: 0.2 }));
  part(root, 0.16, 0.08, 0.16, 0, 0.17, 0, mf.std('#232a24', { rough: 0.5, metal: 0.4 }));
  const light = part(root, 0.1, 0.08, 0.1, 0, 0.24, 0, mf.basic('#ff5a3c'), { cast: false });
  const glow = addGlowSprite(root, '#ff8a4a', 1.0, 0, 0.1, 0, 0.5);
  return {
    group: root,
    update(proj) {
      root.position.set(proj.x, proj.y ?? 1.0, proj.z);
      root.rotation.x = (proj.t || 0) * 9;
      root.rotation.z = (proj.t || 0) * 6;
      light.visible = Math.sin((proj.t || 0) * 30) > 0;
    },
  };
}

export function createGlobModel() {
  const mf = matFactory();
  const root = new THREE.Group();
  const core = mf.basic('#c8ff62');
  const shell = new THREE.MeshStandardMaterial({ color: '#7da83a', emissive: '#6fae2e', emissiveIntensity: 0.9, roughness: 0.4 });
  part(root, 0.36, 0.34, 0.36, 0, 0, 0, shell, { cast: false });
  part(root, 0.2, 0.18, 0.2, 0.08, 0.1, 0.08, core, { cast: false });
  part(root, 0.14, 0.14, 0.14, -0.16, -0.06, 0.1, core, { cast: false });
  const glow = addGlowSprite(root, '#b8ff56', 1.6, 0, 0, 0, 0.55);
  return {
    group: root,
    glow,
    update(proj, time) {
      root.position.set(proj.x, 0.85 + Math.sin(time * 10 + proj.id) * 0.08, proj.z);
      root.rotation.y = time * 4;
      root.rotation.x = time * 3;
    },
  };
}

export { addGlowSprite };

// Освобождает материалы модели (общая геометрия коробки не трогается).
export function disposeModel(model) {
  if (!model || !model.group) return;
  const mats = new Set();
  model.group.traverse((obj) => {
    if (obj.material) {
      if (Array.isArray(obj.material)) obj.material.forEach((m) => mats.add(m));
      else mats.add(obj.material);
    }
  });
  for (const m of mats) {
    if (m.isSpriteMaterial && m.map && m.map !== getGlowTexture()) m.map.dispose();
    m.dispose();
  }
  if (model.group.parent) model.group.parent.remove(model.group);
}
