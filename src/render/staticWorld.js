// Сборка статического воксельного района: земля, дома, машины, укрытия,
// вывески и точки свечения. Всё сливается в несколько буферов ради производительности.

import * as THREE from 'three';
import { getVisualBounds } from '../game/levels.js';
import { mulberry32 } from '../game/config.js';
import {
  VoxelBatch,
  shade,
  mixColor,
  hash2,
  makeSignTexture,
} from './voxel.js';

const BUILDING_PALETTES = {
  apartment: {
    wall: '#3b454d',
    plinth: '#222a2f',
    trim: '#4c5860',
    roof: '#1f262b',
    frame: '#161d21',
    wood: '#6b563c',
  },
  shop: {
    wall: '#4a3e34',
    plinth: '#2b241e',
    trim: '#6a5845',
    roof: '#231f1b',
    frame: '#1b1613',
    wood: '#7a6244',
  },
  pharmacy: {
    wall: '#2e4643',
    plinth: '#1d2b2a',
    trim: '#46615d',
    roof: '#182423',
    frame: '#121d1c',
    wood: '#6b5a45',
  },
  hospital: {
    wall: '#3a4a50',
    plinth: '#232f33',
    trim: '#51646b',
    roof: '#1d272b',
    frame: '#151e22',
    wood: '#6b563c',
  },
  clinic: {
    wall: '#34454b',
    plinth: '#1f2a2e',
    trim: '#4a5e65',
    roof: '#1a2428',
    frame: '#131b1f',
    wood: '#6b563c',
  },
};

function buildingCfg(variant) {
  switch (variant) {
    case 'shop':
      return { rowsStart: 5.45, rowStep: 3.0, litChance: 0.42, boarded: 0.16 };
    case 'pharmacy':
      return { rowsStart: 5.45, rowStep: 3.0, litChance: 0.46, boarded: 0.12 };
    case 'hospital':
      return { rowsStart: 5.0, rowStep: 2.65, litChance: 0.52, boarded: 0.1 };
    case 'clinic':
      return { rowsStart: 5.6, rowStep: 3.0, litChance: 0.46, boarded: 0.12 };
    default:
      return { rowsStart: 4.25, rowStep: 3.0, litChance: 0.4, boarded: 0.18 };
  }
}

export function buildStaticWorld(level) {
  const theme = level.theme;
  const solid = new VoxelBatch();
  const emis = new VoxelBatch();
  const ground = new VoxelBatch();
  const signs = [];
  const glows = [];
  const firePoints = [];
  const puddles = [];

  const ctx = {
    level,
    theme,
    solid,
    emis,
    ground,
    signs,
    glows,
    firePoints,
    puddles,
    glow(x, y, z, color, scale = 2, opacity = 0.55, opts = {}) {
      glows.push({ x, y, z, color, scale, opacity, flicker: !!opts.flicker, ground: false });
    },
    groundGlow(x, z, color, scale = 5, opacity = 0.22, opts = {}) {
      glows.push({ x, y: opts.y ?? 0.09, z, color, scale, opacity, flicker: !!opts.flicker, ground: true });
    },
    sign(opts) {
      const {
        text,
        x,
        y,
        z,
        w,
        h,
        color = '#ffcf7a',
        bg = '#0b1116',
        border = '#3c4a50',
        cross = false,
        sub = '',
        backing = true,
        backingColor = '#080d10',
        heightRatio,
      } = opts;
      const tex = makeSignTexture(text, { color, bg, border, cross, sub, heightRatio });
      const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, fog: true });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      mesh.position.set(x, y, z);
      mesh.renderOrder = 3;
      signs.push(mesh);
      if (backing) {
        solid.box(x, y - h / 2 - 0.09, z - 0.07, w + 0.24, h + 0.18, 0.1, backingColor);
      }
      return mesh;
    },
  };

  addGround(ctx);
  addBackdrop(ctx);
  for (const prop of level.props) {
    if (prop.kind === 'building') addBuilding(prop, ctx);
    else if (prop.kind === 'car') addCar(prop, ctx);
    else if (prop.kind === 'bus') addBus(prop, ctx);
    else addProp(prop, ctx);
  }
  addCheckpointSign(ctx);

  return {
    solidGeo: solid.buildGeometry(),
    emissiveGeo: emis.buildGeometry(),
    groundGeo: ground.buildGeometry(),
    signs,
    glows,
    firePoints,
    puddles,
  };
}

// ── Земля ────────────────────────────────────────────────────────────────────

function surfaceY(level, x, z) {
  const g = level.ground;
  if (g.style === 'avenue') {
    if (z >= g.road.zMin - 0.5 && z <= g.road.zMax + 0.5) return 0.012;
    return 0.082;
  }
  const c = g.courtyard;
  if (x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ) return 0.088;
  return 0.05;
}

function addGround(ctx) {
  const { level, theme, ground, glows, puddles } = ctx;
  const g = level.ground;
  const vb = getVisualBounds(level);
  const x0 = Math.floor(vb.minX) - 6;
  const x1 = Math.ceil(vb.maxX) + 6;
  const z0 = Math.floor(vb.minZ) - 7;
  const z1 = Math.ceil(vb.maxZ) + 6;

  if (g.style === 'avenue') {
    for (let xi = x0; xi < x1; xi += 1) {
      for (let zi = z0; zi < z1; zi += 1) {
        const xc = xi + 0.5;
        const zc = zi + 0.5;
        const isRoad = zc >= g.road.zMin && zc <= g.road.zMax;
        const isSidewalk = !isRoad && zc >= -12.5 && zc <= 12.2;
        let base;
        let top;
        if (isRoad) {
          base = theme.road;
          top = 0;
        } else if (isSidewalk) {
          base = theme.sidewalk;
          top = 0.07;
        } else {
          base = '#171d20';
          top = 0.02;
        }
        const patch = 0.92 + hash2(Math.floor(xc / 3), Math.floor(zc / 3), 2) * 0.12;
        const grain = 0.94 + hash2(xi, zi, 1) * 0.13;
        ground.box(xc, -0.3, zc, 1.002, top + 0.3, 1.002, shade(base, patch * grain));
      }
    }

    // Бордюры с разрывами под переходами.
    const cross = g.crosswalks || [];
    const segments = [];
    let segStart = -40;
    for (const cw of cross) {
      const a = cw.x - cw.w / 2 - 0.8;
      const b = cw.x + cw.w / 2 + 0.8;
      if (a > segStart) segments.push([segStart, a]);
      segStart = b;
    }
    segments.push([segStart, 40]);
    for (const [a, b] of segments) {
      ground.box((a + b) / 2, 0, g.road.zMin - 0.02, b - a, 0.13, 0.2, theme.curb);
      ground.box((a + b) / 2, 0, g.road.zMax + 0.02, b - a, 0.13, 0.2, theme.curb);
    }

    // Разметка: прерывистая осевая, краевые линии, переходы.
    const mark = theme.marking;
    for (let x = -38; x < 38; x += 3.8) {
      const xc = x + 1.5;
      if (cross.some((c) => Math.abs(xc - c.x) < c.w / 2 + 1.2)) continue;
      ground.box(xc, 0.004, 0, 2.1, 0.014, 0.17, shade(mark, 0.7 + hash2(x, 1, 9) * 0.25));
    }
    for (let x = -38; x < 38; x += 2.4) {
      if (cross.some((c) => Math.abs(x + 1.2 - c.x) < c.w / 2 + 1.0)) continue;
      ground.box(x + 1.2, 0.004, -4.72, 2.2, 0.014, 0.1, shade(mark, 0.5 + hash2(x, 2, 4) * 0.18));
      ground.box(x + 1.2, 0.004, 4.72, 2.2, 0.014, 0.1, shade(mark, 0.5 + hash2(x, 3, 4) * 0.18));
    }
    for (const cw of cross) {
      for (let z = -4.55; z <= 4.4; z += 0.95) {
        if (hash2(cw.x, z, 7) < 0.1) continue;
        ground.box(cw.x, 0.005, z + 0.28, cw.w, 0.016, 0.48, shade(mark, 0.58 + hash2(cw.x, z, 8) * 0.22));
      }
    }
  } else {
    // Двор больницы: плиточная арена, асфальт и бордюр по периметру.
    const c = g.courtyard;
    for (let xi = x0; xi < x1; xi += 1) {
      for (let zi = z0; zi < z1; zi += 1) {
        const xc = xi + 0.5;
        const zc = zi + 0.5;
        const inCourt = xc >= c.minX && xc <= c.maxX && zc >= c.minZ && zc <= c.maxZ;
        const nearCourt =
          !inCourt &&
          xc >= c.minX - 1.6 &&
          xc <= c.maxX + 1.6 &&
          zc >= c.minZ - 1.4 &&
          zc <= c.maxZ + 1.6;
        if (inCourt) {
          ground.box(xc, -0.3, zc, 1.002, 0.32, 1.002, '#121b1e');
          const tileColor = (xi + zi) % 2 === 0 ? '#2f3c40' : '#283539';
          const v = 0.92 + hash2(xi, zi, 5) * 0.16;
          ground.box(xc, 0, zc, 0.94, 0.076 + hash2(xi, zi, 6) * 0.008, 0.94, shade(tileColor, v), { tint: false });
        } else if (nearCourt) {
          const v = 0.94 + hash2(xi, zi, 3) * 0.12;
          ground.box(xc, -0.3, zc, 1.002, 0.355, 1.002, shade(theme.sidewalk, v));
        } else {
          const v = 0.92 + hash2(Math.floor(xc / 3), Math.floor(zc / 3), 2) * 0.12;
          ground.box(xc, -0.3, zc, 1.002, 0.31, 1.002, shade(theme.road, v));
        }
      }
    }
    // Бордюр вокруг двора.
    ground.box((c.minX + c.maxX) / 2, 0.0, c.minZ - 0.08, c.maxX - c.minX + 2.6, 0.11, 0.2, theme.curb);
    ground.box((c.minX + c.maxX) / 2, 0.0, c.maxZ + 0.08, c.maxX - c.minX + 2.6, 0.11, 0.2, theme.curb);
    ground.box(c.minX - 0.08, 0.0, (c.minZ + c.maxZ) / 2, 0.2, 0.11, c.maxZ - c.minZ, theme.curb);
    ground.box(c.maxX + 0.08, 0.0, (c.minZ + c.maxZ) / 2, 0.2, 0.11, c.maxZ - c.minZ, theme.curb);

    // Переход у приёмного отделения.
    const mark = theme.marking;
    for (const cw of g.crosswalks || []) {
      const zStart = cw.zMin ?? -10.4;
      const zEnd = cw.zMax ?? -6.6;
      for (let z = zStart; z < zEnd; z += 0.86) {
        ground.box(cw.x, 0.086, z + 0.26, cw.w, 0.018, 0.44, shade(mark, 0.74 + hash2(cw.x, z, 2) * 0.18));
      }
    }
    // Красная линия приёмного покоя.
    ground.box(0, 0.086, -6.2, 4.0, 0.016, 0.14, '#a84538');
    // Стрелки-указатели на асфальте.
    for (const [ax, az] of [
      [-15.2, 1.2],
      [15.2, 1.2],
    ]) {
      ground.box(ax, 0.01, az, 0.2, 0.014, 1.4, '#a7b0a8');
      ground.box(ax - 0.28, 0.01, az - 0.72, 0.22, 0.014, 0.9, '#a7b0a8');
      ground.box(ax + 0.28, 0.01, az - 0.72, 0.22, 0.014, 0.9, '#a7b0a8');
    }
  }

  // Аварийные зоны (жёлто-чёрная разметка).
  for (const hz of g.hazardZones || []) {
    const y = g.style === 'avenue' ? 0.074 : 0.086;
    const n = Math.max(2, Math.round(hz.w / 0.62));
    const sw = hz.w / n;
    for (let i = 0; i < n; i += 1) {
      const px = hz.x - hz.w / 2 + sw * (i + 0.5);
      ground.box(px, y, hz.z, sw * 0.94, 0.018, hz.d, i % 2 === 0 ? theme.hazard : '#171b1c');
    }
  }

  // Люки и трещины.
  for (const m of g.manholes || []) {
    const y = surfaceY(level, m.x, m.z);
    ground.box(m.x, y, m.z, 0.95, 0.016, 0.95, '#141b1e');
    ground.box(m.x, y + 0.008, m.z, 0.72, 0.014, 0.72, '#2a3336');
    ground.box(m.x, y + 0.015, m.z, 0.46, 0.012, 0.1, '#141b1e');
    ground.box(m.x, y + 0.015, m.z, 0.1, 0.012, 0.46, '#141b1e');
  }
  for (let i = 0; i < 40; i += 1) {
    const rx = -28 + hash2(i, 1, 12) * 56;
    const rz = -20 + hash2(i, 2, 12) * 36;
    const len = 0.5 + hash2(i, 3, 12) * 1.2;
    const y = surfaceY(level, rx, rz) + 0.002;
    const horiz = hash2(i, 4, 12) > 0.5;
    ground.box(rx, y, rz, horiz ? len : 0.055, 0.011, horiz ? 0.055 : len, '#12181a');
  }

  // Лужи.
  for (const p of g.puddles || []) {
    puddles.push({ x: p.x, z: p.z, r: p.r, toxic: !!p.toxic, y: 0.1 });
    if (p.toxic) {
      ctx.groundGlow(p.x, p.z, '#9cff67', p.r * 3.6, 0.3);
      ctx.glow(p.x, 0.5, p.z, '#9cff67', p.r * 1.8, 0.28, { flicker: true });
    }
  }
}

// ── Дома ─────────────────────────────────────────────────────────────────────

function addBuilding(spec, ctx) {
  const { solid, emis, theme } = ctx;
  const pal = BUILDING_PALETTES[spec.variant] || BUILDING_PALETTES.apartment;
  const cfg = buildingCfg(spec.variant);
  const rng = mulberry32((spec.seed || 1) * 911 + 7);
  const { x, z, w, d, h } = spec;
  const front = z + d / 2;
  const left = x - w / 2;
  const right = x + w / 2;
  const isHospital = spec.variant === 'hospital';
  const isClinic = spec.variant === 'clinic';
  const isShop = spec.variant === 'shop';
  const isPharm = spec.variant === 'pharmacy';
  const isApt = spec.variant === 'apartment';
  const coolBuilding = isHospital || isClinic;

  // Корпус, цоколь, парапет, кровля.
  solid.box(x, 0.85, z, w, h - 0.85, d, pal.wall);
  solid.box(x, 0, z, w + 0.14, 0.88, d + 0.14, pal.plinth);
  solid.box(x, h, z, w + 0.26, 0.56, d + 0.26, pal.trim);
  solid.box(x, h + 0.44, z, w - 0.36, 0.22, d - 0.36, pal.roof);
  // Угловые пилястры и межэтажные пояса.
  for (const px of [left + 0.34, right - 0.34]) {
    solid.box(px, 0.88, front + 0.035, 0.56, h - 0.9, 0.14, pal.trim);
  }
  // Цокольная грязь/полоса.
  solid.box(x, 0.82, front + 0.05, w - 0.1, 0.14, 0.12, shade(pal.trim, 0.72));

  const litPalette = coolBuilding
    ? ['#b8f1ee', '#8fe4ff', '#d6fbf6', '#ffe2b0']
    : isPharm
      ? ['#9ffbe6', '#c7fff3', '#ffe2a8']
      : ['#ffd18a', '#ffc36e', '#ffe3b0', '#f7b25c'];

  function pickLit() {
    return litPalette[Math.floor(rng() * litPalette.length)];
  }

  function windowState() {
    const r = rng();
    if (r < cfg.litChance) return { state: 'lit', color: pickLit() };
    if (r < cfg.litChance + cfg.boarded) return { state: 'boarded' };
    return { state: 'dark' };
  }

  function addWindow(xc, yBase, ww, hh, ws, zFace = front, face = 'front') {
    if (face === 'front') {
      solid.box(xc, yBase - 0.12, zFace + 0.035, ww + 0.24, hh + 0.24, 0.1, pal.frame);
      if (ws.state === 'lit') {
        emis.box(xc, yBase, zFace + 0.1, ww, hh, 0.04, ws.color);
        solid.box(xc, yBase + hh * 0.47, zFace + 0.13, ww, 0.07, 0.05, pal.frame);
        solid.box(xc, yBase, zFace + 0.13, 0.07, hh, 0.05, pal.frame);
        if (rng() < 0.3) solid.box(xc + ww * 0.22, yBase, zFace + 0.15, 0.42, hh * 0.92, 0.02, '#1b2328');
      } else if (ws.state === 'boarded') {
        solid.box(xc, yBase, zFace + 0.09, ww, hh, 0.04, '#0c1418');
        solid.box(xc, yBase + hh * 0.2, zFace + 0.12, ww * 0.95, 0.19, 0.05, pal.wood);
        solid.box(xc + ww * 0.05, yBase + hh * 0.58, zFace + 0.12, ww * 0.9, 0.19, 0.05, shade(pal.wood, 0.86));
        solid.box(xc - ww * 0.12, yBase + hh * 0.84, zFace + 0.12, ww * 0.6, 0.16, 0.05, shade(pal.wood, 0.76));
      } else {
        solid.box(xc, yBase, zFace + 0.09, ww, hh, 0.04, '#0b1319');
        solid.box(xc, yBase + hh * 0.48, zFace + 0.11, ww, 0.07, 0.05, '#1d2a31');
        solid.box(xc, yBase, zFace + 0.11, 0.07, hh, 0.05, '#1d2a31');
      }
      solid.box(xc, yBase - 0.22, zFace + 0.12, ww + 0.36, 0.12, 0.22, pal.trim);
    } else {
      // Боковое окно (грань вдоль X).
      const sideX = face === 'left' ? left - 0.02 : right + 0.02;
      solid.box(sideX, yBase - 0.1, xc, 0.1, hh + 0.2, ww + 0.2, pal.frame);
      if (ws.state === 'lit') {
        emis.box(sideX + (face === 'left' ? -0.05 : 0.05), yBase, xc, 0.04, hh, ww, ws.color);
      } else {
        solid.box(sideX + (face === 'left' ? -0.05 : 0.05), yBase, xc, 0.04, hh, ww, '#0b1319');
      }
    }
  }

  // Верхние этажи.
  const cols = Math.max(2, Math.round((w - 2.0) / 2.0));
  const usable = w - 2.2;
  const colStep = usable / cols;
  const winW = Math.min(1.24, colStep * 0.58);
  const winH = 1.55;
  let row = 0;
  for (let yBase = cfg.rowsStart; yBase + winH <= h - 0.7; yBase += cfg.rowStep) {
    solid.box(x, yBase - 0.46, front + 0.05, w - 0.5, 0.13, 0.12, pal.trim);
    for (let i = 0; i < cols; i += 1) {
      const xc = left + 1.1 + colStep * (i + 0.5);
      // На главном корпусе больницы оставляем центр под красный крест.
      if (isHospital && yBase > 6.4 && Math.abs(xc - x) < 2.9) continue;
      const ws = windowState();
      addWindow(xc, yBase, winW, winH, ws);
      // Балконы у жилых домов.
      if (isApt && rng() < 0.22) {
        solid.box(xc, yBase - 0.36, front + 0.36, winW + 0.65, 0.13, 0.72, shade(pal.trim, 0.88));
        for (const bx of [xc - (winW + 0.5) / 2, xc + (winW + 0.5) / 2]) {
          solid.box(bx, yBase - 0.25, front + 0.68, 0.08, 0.78, 0.08, pal.trim);
        }
        solid.box(xc, yBase + 0.5, front + 0.68, winW + 0.55, 0.09, 0.08, pal.trim);
        if (rng() < 0.4) solid.box(xc + 0.2, yBase - 0.22, front + 0.55, 0.7, 0.42, 0.12, rng() < 0.5 ? '#7d4c3b' : '#4e6b78');
      }
    }
    // Боковые окна.
    const sideCols = Math.max(1, Math.floor((d - 2.0) / 2.6));
    for (let i = 0; i < sideCols; i += 1) {
      const zc = z - d / 2 + 1.4 + i * ((d - 2.8) / Math.max(1, sideCols - 1 || 1));
      if (rng() < 0.7) addWindow(zc, yBase, 1.0, 1.4, windowState(), 0, 'left');
      if (rng() < 0.7) addWindow(zc, yBase, 1.0, 1.4, windowState(), 0, 'right');
    }
    row += 1;
  }

  // ── Первый этаж ──
  if (isApt) {
    // Подъезд.
    solid.box(x, 0.12, front + 0.06, 2.0, 2.7, 0.18, pal.trim);
    solid.box(x, 0.24, front + 0.14, 1.35, 2.25, 0.1, '#1a2227');
    solid.box(x + 0.36, 2.0, front + 0.18, 0.7, 0.9, 0.06, '#182126');
    solid.box(x - 0.02, 2.75, front + 0.45, 2.5, 0.16, 1.05, pal.trim);
    solid.box(x, 2.56, front + 0.82, 1.9, 0.07, 0.14, '#ffe3ad');
    emis.box(x, 0.1, front + 0.2, 1.35, 0.06, 0.04, '#ffd18a');
    solid.box(x, 0, front + 0.42, 2.0, 0.15, 0.72, shade(pal.trim, 0.8));
    // Окна первого этажа.
    const gCols = Math.max(2, Math.floor((w - 2.2) / 2.9));
    for (let i = 0; i < gCols; i += 1) {
      const xc = left + 1.2 + i * ((w - 2.4) / Math.max(1, gCols - 1));
      if (Math.abs(xc - x) < 1.65) continue;
      addWindow(xc, 1.25, 1.15, 1.45, windowState());
    }
    for (const bx of [x - 0.96, x + 0.96]) {
      emis.box(bx, 2.35, front + 0.16, 0.18, 0.12, 0.08, '#ffd9a0');
    }
    const signW = Math.min(3.0, w * 0.52);
    ctx.sign({
      text: spec.sign || spec.label,
      x,
      y: 3.35,
      z: front + 0.16,
      w: signW,
      h: 0.66,
      color: spec.signColor || '#ffcf7a',
      border: '#5b4b2e',
      bg: '#0c1215',
      heightRatio: 0.22,
    });
    ctx.glow(x, 2.5, front + 0.7, '#ffc077', 2.6, 0.35);
    ctx.groundGlow(x, front + 1.3, '#ffb45c', 4.6, 0.2);
  } else if (isShop || isPharm) {
    const glass = isPharm ? '#8ff6df' : '#ffd58f';
    const glassDark = isPharm ? '#5bd9c2' : '#f0a64c';
    const gx0 = left + 0.9;
    const gx1 = right - 0.9;
    const doorW = 1.25;
    const doorX = x + (isPharm ? w * 0.22 : -w * 0.2);
    // Витрина.
    solid.box(x, 0.92, front + 0.07, w - 1.3, 2.1, 0.16, pal.frame);
    let px = gx0;
    const stepX = (gx1 - gx0) / 4;
    for (let i = 0; i < 4; i += 1) {
      const bx = gx0 + stepX * (i + 0.5);
      if (Math.abs(bx - doorX) < doorW * 0.75) continue;
      emis.box(bx, 1.15, front + 0.17, stepX - 0.16, 1.7, 0.05, i % 2 === 0 ? glass : glassDark);
      solid.box(bx - stepX * 0.28, 1.1, front + 0.22, 0.08, 1.85, 0.08, pal.frame);
      solid.box(bx + stepX * 0.28, 1.1, front + 0.22, 0.08, 1.85, 0.08, pal.frame);
      solid.box(bx, 1.3, front + 0.24, stepX - 0.3, 0.07, 0.06, pal.frame);
    }
    // Дверь.
    solid.box(doorX, 0.16, front + 0.09, doorW + 0.28, 2.6, 0.16, pal.frame);
    solid.box(doorX, 0.2, front + 0.18, doorW, 2.35, 0.08, '#10191d');
    emis.box(doorX, 1.7, front + 0.22, doorW - 0.32, 0.72, 0.04, glass);
    solid.box(doorX, 1.72, front + 0.27, 0.08, 0.78, 0.06, pal.frame);
    // Навес.
    const awColorA = isPharm ? '#2f7b70' : '#a84f2e';
    const awColorB = isPharm ? '#bfe9df' : '#e2b96c';
    const awW = w - 1.0;
    const nStripe = Math.max(4, Math.round(awW / 0.62));
    for (let i = 0; i < nStripe; i += 1) {
      solid.box(left + 0.5 + (awW / nStripe) * (i + 0.5), 3.14, front + 0.52, awW / nStripe + 0.01, 0.14, 1.1, i % 2 === 0 ? awColorA : awColorB);
    }
    solid.box(x, 2.98, front + 1.02, awW, 0.24, 0.12, awColorA);
    // Вывеска.
    ctx.sign({
      text: spec.sign || spec.label,
      x,
      y: 4.28,
      z: front + 0.16,
      w: Math.min(w - 1.5, 6.0),
      h: 1.12,
      color: spec.signColor || '#ffcf7a',
      border: isPharm ? '#2f6f66' : '#6b5334',
      bg: '#0b1114',
      cross: isPharm,
      heightRatio: 0.22,
    });
    ctx.glow(x, 2.2, front + 1.0, glass, isPharm ? 4.2 : 4.6, 0.36);
    ctx.groundGlow(x, front + 1.5, glass, 6.2, 0.22);
    if (isPharm) {
      // Зелёный крест у входа.
      solid.box(left + 0.9, 2.3, front + 0.16, 0.95, 0.95, 0.08, pal.frame);
      emis.box(left + 0.9, 2.48, front + 0.22, 0.22, 0.6, 0.06, '#8dffd9');
      emis.box(left + 0.9, 2.68, front + 0.22, 0.6, 0.22, 0.06, '#8dffd9');
      ctx.glow(left + 0.9, 2.75, front + 0.6, '#8dffd9', 1.8, 0.4, { flicker: true });
    }
  } else if (isHospital) {
    // Приёмное отделение: тамбур, стеклянные двери, навес, крест.
    solid.box(x, 0, front + 0.42, 8.4, 0.14, 1.6, shade(pal.trim, 0.9));
    solid.box(x, 0.14, front + 0.55, 7.6, 0.12, 1.2, '#2a353a');
    // Стеклянный тамбур.
    solid.box(x, 0.2, front + 0.14, 6.2, 2.85, 0.28, pal.frame);
    for (const gx of [-2.1, 0, 2.1]) {
      emis.box(x + gx, 0.65, front + 0.31, 1.72, 1.95, 0.06, gx === 0 ? '#b7f4f0' : '#8adbe6');
      solid.box(x + gx, 2.25, front + 0.36, 0.09, 0.4, 0.06, pal.frame);
    }
    solid.box(x, 2.1, front + 0.36, 0.11, 1.9, 0.08, pal.frame);
    // Навес.
    solid.box(x, 3.0, front + 1.0, 7.0, 0.34, 2.2, pal.trim);
    solid.box(x, 2.94, front + 1.05, 6.2, 0.08, 1.7, '#bbeaf2');
    for (const cx of [x - 3.25, x + 3.25]) {
      solid.box(cx, 0, front + 1.85, 0.4, 3.05, 0.4, pal.trim);
      emis.box(cx, 2.86, front + 1.88, 0.28, 0.14, 0.3, '#ff6a54');
    }
    // Вывеска над навесом.
    ctx.sign({
      text: 'ПРИЁМНОЕ ОТДЕЛЕНИЕ',
      x,
      y: 3.82,
      z: front + 2.14,
      w: 6.6,
      h: 0.82,
      color: '#ffd9c9',
      border: '#6d3a32',
      bg: '#0f1518',
      heightRatio: 0.125,
    });
    // Красный крест на фасаде.
    solid.box(x, 7.85, front + 0.07, 3.8, 3.8, 0.12, pal.frame);
    emis.box(x, 8.45, front + 0.17, 1.25, 3.0, 0.06, '#ff5745');
    emis.box(x, 9.3, front + 0.17, 3.0, 1.25, 0.06, '#ff5745');
    ctx.glow(x, 9.9, front + 1.1, '#ff5a45', 5.2, 0.34, { flicker: true });
    ctx.glow(x, 2.1, front + 2.2, '#b8f1ee', 5.4, 0.34);
    ctx.groundGlow(x, front + 2.6, '#b8f1ee', 8.0, 0.26);
    ctx.groundGlow(x, front + 2.6, '#ff5a45', 3.6, 0.18);
    // Боковые окна первого этажа.
    for (const gx of [-8.2, -6.0, 6.0, 8.2]) {
      addWindow(x + gx, 1.35, 1.35, 1.7, windowState());
    }
    for (const gx of [-9.4, 9.4]) {
      // Аварийные двери.
      solid.box(x + gx, 0.16, front + 0.12, 1.5, 2.5, 0.16, pal.frame);
      solid.box(x + gx, 0.24, front + 0.2, 1.16, 2.25, 0.08, '#132025');
      emis.box(x + gx, 1.9, front + 0.23, 0.7, 0.42, 0.04, '#9edee8');
      solid.box(x + gx, 2.9, front + 0.14, 1.9, 0.14, 0.4, pal.trim);
    }
    // Крупная вывеска на крыше.
    for (const px of [x - 3.7, x + 3.7]) {
      solid.box(px, h + 0.55, front - 0.5, 0.24, 0.95, 0.24, pal.frame);
    }
    ctx.sign({
      text: 'БОЛЬНИЦА № 4',
      x,
      y: h + 1.72,
      z: front - 0.32,
      w: 9.8,
      h: 1.55,
      color: spec.signColor || '#ff6a5a',
      border: '#6b302b',
      bg: '#0c1215',
      cross: true,
      heightRatio: 0.155,
    });
    ctx.glow(x, h + 1.8, front + 0.4, '#ff6a5a', 6.0, 0.22);
  } else if (isClinic) {
    // Корпус с отдельным входом.
    const doorX = x + (spec.x < 0 ? 1.8 : -1.8);
    solid.box(doorX, 0.14, front + 0.09, 2.2, 2.75, 0.16, pal.frame);
    solid.box(doorX, 0.22, front + 0.18, 1.5, 2.35, 0.08, '#132025');
    emis.box(doorX, 1.85, front + 0.23, 0.95, 0.5, 0.04, '#c8f4f1');
    solid.box(doorX, 2.92, front + 0.45, 2.8, 0.14, 0.9, pal.trim);
    solid.box(doorX, 2.82, front + 0.7, 2.0, 0.06, 0.12, '#e6fbf8');
    for (const gx of [-w * 0.3, w * 0.3]) {
      if (Math.abs(x + gx - doorX) < 1.8) continue;
      addWindow(x + gx, 1.3, 1.3, 1.6, windowState());
    }
    ctx.sign({
      text: spec.sign || spec.label,
      x,
      y: 4.55,
      z: front + 0.16,
      w: Math.min(w - 1.4, 6.8),
      h: 0.94,
      color: spec.signColor || '#8fe4ff',
      border: '#35535e',
      bg: '#0b1114',
      heightRatio: 0.17,
    });
    ctx.glow(doorX, 2.4, front + 0.8, '#b8f1ee', 3.0, 0.32);
    ctx.groundGlow(doorX, front + 1.4, '#b8f1ee', 4.4, 0.2);
  }

  // Кровельные надстройки.
  addRoof(spec, pal, rng, ctx, { isHospital, isApt, isShop, isPharm });

  // Билборд на крыше жилого корпуса на проспекте.
  if (spec.seed === 37) {
    const bbZ = front - 0.28;
    for (const px of [spec.x - 2.7, spec.x + 2.7]) {
      solid.box(px, spec.h + 0.55, bbZ - 0.16, 0.24, 1.05, 0.24, pal.frame);
    }
    ctx.sign({
      text: 'НЕ ВЫХОДИТЬ ИЗ ДОМА',
      x: spec.x,
      y: spec.h + 1.82,
      z: bbZ,
      w: 6.5,
      h: 1.32,
      color: '#ffd27a',
      border: '#6d3a32',
      bg: '#0b1014',
      heightRatio: 0.17,
    });
    ctx.glow(spec.x, spec.h + 1.9, bbZ + 0.5, '#ffb05a', 5.4, 0.24, { flicker: true });
  }
}

function addRoof(spec, pal, rng, ctx, flags) {
  const { solid, emis } = ctx;
  const topY = spec.h + 0.66;
  const front = spec.z + spec.d / 2;
  const count = 1 + Math.floor(rng() * 2);
  for (let i = 0; i < count; i += 1) {
    const ax = spec.x + (rng() - 0.5) * Math.max(1.6, spec.w - 4.2);
    const az = spec.z + (rng() - 0.5) * Math.max(1.0, spec.d - 3.6);
    const aw = 1.0 + rng() * 0.6;
    solid.box(ax, topY, az, aw, 0.72, aw * 0.82, pal.trim);
    solid.box(ax, topY + 0.16, az + aw * 0.42, aw * 0.72, 0.38, 0.06, '#161d20');
    solid.box(ax, topY + 0.74, az, aw * 0.84, 0.1, aw * 0.66, shade(pal.trim, 0.8));
  }
  // Вентиляционные трубы.
  for (let i = 0; i < 2; i += 1) {
    const vx = spec.x + (rng() - 0.5) * (spec.w - 2.6);
    const vz = spec.z + (rng() - 0.5) * (spec.d - 2.4);
    solid.box(vx, topY, vz, 0.3, 0.9 + rng() * 0.6, 0.3, '#3b464b');
    solid.box(vx, topY + 0.95, vz, 0.46, 0.12, 0.46, '#273034');
  }
  // Антенна и мигающий огонёк.
  if (spec.variant === 'apartment' || spec.variant === 'hospital') {
    const ax = spec.x + (spec.w > 12 ? 0 : spec.w * 0.32);
    const az = spec.z - spec.d * 0.22;
    solid.box(ax, topY, az, 0.1, 3.2, 0.1, '#5a6468');
    solid.box(ax - 0.5, topY + 2.1, az, 1.1, 0.07, 0.07, '#5a6468');
    solid.box(ax - 0.32, topY + 2.6, az, 0.75, 0.07, 0.07, '#5a6468');
    emis.box(ax, topY + 3.2, az, 0.18, 0.18, 0.18, '#ff5a45');
    ctx.glow(ax, topY + 3.3, az, '#ff5a45', 1.5, 0.55, { flicker: true });
  }
  // Водонапорный бак у первого жилого дома.
  if (flags.isApt && spec.seed === 11) {
    const bx = spec.x - spec.w * 0.28;
    const bz = spec.z - 0.4;
    for (const [dx, dz] of [
      [-0.55, -0.55],
      [0.55, -0.55],
      [-0.55, 0.55],
      [0.55, 0.55],
    ]) {
      solid.box(bx + dx, topY, bz + dz, 0.12, 0.7, 0.12, '#3b4448');
    }
    solid.box(bx, topY + 0.7, bz, 1.7, 1.7, 1.7, '#5a5a50');
    solid.box(bx, topY + 1.1, bz, 1.8, 0.14, 1.8, '#3e3e37');
    solid.box(bx, topY + 1.9, bz, 1.8, 0.14, 1.8, '#3e3e37');
    solid.box(bx, topY + 2.4, bz, 1.3, 0.26, 1.3, '#4a4a42');
    solid.box(bx, topY + 2.66, bz, 0.7, 0.22, 0.7, '#3a3a34');
  }
}

// ── Транспорт ────────────────────────────────────────────────────────────────

function localBox(batch, prop, u, y, v, lu, h, lv, color) {
  const x = prop.axis === 'x' ? prop.x + u : prop.x + v;
  const z = prop.axis === 'x' ? prop.z + v : prop.z + u;
  const w = prop.axis === 'x' ? lu : lv;
  const d = prop.axis === 'x' ? lv : lu;
  batch.box(x, y, z, w, h, d, color);
}

function addCar(prop, ctx) {
  const { solid, emis, theme } = ctx;
  const variant = prop.variant || 'sedan';
  const L = prop.axis === 'x' ? prop.w : prop.d;
  const W = prop.axis === 'x' ? prop.d : prop.w;
  const body = prop.color || '#59636b';
  const glass = '#122029';
  const dark = '#1a2024';
  const tire = '#0c0f11';
  const B = (u, y, v, lu, h, lv, c) => localBox(solid, prop, u, y, v, lu, h, lv, c);
  const E = (u, y, v, lu, h, lv, c) => localBox(emis, prop, u, y, v, lu, h, lv, c);

  if (variant === 'ambulance') {
    B(0, 0.38, 0, L - 0.14, 0.88, W - 0.1, '#e9e4d7');
    B(-0.35, 1.22, 0, L - 0.62, 1.02, W - 0.18, '#e9e4d7');
    B(-0.35, 2.18, 0, L - 0.66, 0.14, W - 0.22, '#d5d0c2');
    B(L / 2 - 0.62, 1.2, 0, 1.02, 0.94, W - 0.2, '#e9e4d7');
    B(L / 2 - 0.62, 2.1, 0, 0.98, 0.14, W - 0.24, '#d5d0c2');
    // Стёкла кабины.
    B(L / 2 - 0.24, 1.34, 0, 0.07, 0.56, W - 0.46, glass);
    for (const s of [-1, 1]) {
      B(L / 2 - 0.72, 1.34, s * (W / 2 - 0.13), 0.76, 0.54, 0.05, glass);
      // Красная полоса и крест на борту.
      B(-0.26, 0.96, s * (W / 2 - 0.04), L - 0.92, 0.24, 0.06, '#d43a2c');
      B(-0.42, 1.4, s * (W / 2 - 0.03), 0.36, 0.86, 0.06, '#d43a2c');
      B(-0.74, 1.66, s * (W / 2 - 0.03), 1.0, 0.34, 0.06, '#d43a2c');
    }
    // Задние двери и окна.
    B(-L / 2 + 0.02, 0.52, 0, 0.08, 1.75, W - 0.24, '#d9d4c7');
    B(-L / 2 + 0.0, 1.6, 0, 0.07, 0.5, 0.7, glass);
    B(-L / 2 + 0.0, 0.4, 0, 0.14, 0.26, W - 0.02, dark);
    B(L / 2 - 0.08, 0.44, 0, 0.16, 0.28, W - 0.06, dark);
    // Колёса.
    for (const su of [-1.5, 1.45]) {
      for (const sv of [-1, 1]) {
        B(su, 0, sv * (W / 2 - 0.02), 0.72, 0.68, 0.24, tire);
        B(su, 0.17, sv * (W / 2 + 0.07), 0.32, 0.34, 0.08, '#4e585e');
      }
    }
    // Фары и мигалки.
    for (const sv of [-1, 1]) {
      E(L / 2 - 0.01, 0.82, sv * (W / 2 - 0.36), 0.07, 0.22, 0.32, '#fff3cc');
      E(-L / 2 + 0.0, 0.86, sv * (W / 2 - 0.34), 0.06, 0.22, 0.28, '#e24936');
    }
    B(-0.42, 2.32, 0, 1.4, 0.16, 0.42, '#2a3136');
    E(-0.75, 2.38, 0, 0.46, 0.14, 0.34, '#ff4a3a');
    E(-0.2, 2.38, 0, 0.46, 0.14, 0.34, '#5ab8ff');
    ctx.glow(prop.x - 0.5, 2.55, prop.z, '#ff6a54', 2.2, 0.36, { flicker: true });
    ctx.glow(prop.x, 1.5, prop.z + W / 2 + 0.4, '#ffd8b0', 2.4, 0.2);
    const signZ = prop.axis === 'x' ? prop.z + W / 2 + 0.05 : prop.z + L / 2 + 0.05;
    const signX = prop.axis === 'x' ? prop.x + 0.9 : prop.x;
    ctx.sign({
      text: 'СКОРАЯ 03',
      x: signX,
      y: 1.82,
      z: signZ,
      w: 1.9,
      h: 0.46,
      color: '#c53527',
      bg: '#e9e4d7',
      border: '#b7ad9b',
      backing: false,
      heightRatio: 0.24,
    });
    return;
  }

  if (variant === 'van') {
    B(0, 0.4, 0, L - 0.12, 0.95, W - 0.12, body);
    B(-0.35, 1.25, 0, L - 0.45, 0.98, W - 0.2, body);
    B(-0.35, 2.18, 0, L - 0.5, 0.14, W - 0.24, shade(body, 0.76));
    B(L / 2 - 0.55, 1.15, 0, 0.95, 1.02, W - 0.2, body);
    B(L / 2 - 0.55, 2.12, 0, 0.9, 0.14, W - 0.24, shade(body, 0.78));
    B(L / 2 - 0.16, 1.38, 0, 0.07, 0.6, W - 0.46, glass);
    for (const s of [-1, 1]) {
      B(L / 2 - 0.68, 1.38, s * (W / 2 - 0.13), 0.72, 0.56, 0.05, glass);
      B(-0.3, 1.05, s * (W / 2 - 0.04), L - 0.86, 0.32, 0.06, '#e3e7ea');
      B(-0.3, 1.38, s * (W / 2 - 0.04), L - 0.86, 0.1, 0.05, '#2f6fa8');
      B(-0.3, 1.86, s * (W / 2 - 0.13), L - 1.2, 0.45, 0.05, glass);
    }
    B(-L / 2 + 0.06, 0.48, 0, 0.14, 0.35, W - 0.04, '#20272b');
    B(L / 2 - 0.08, 0.44, 0, 0.16, 0.3, W - 0.06, '#20272b');
    B(L / 2 - 0.01, 0.62, 0, 0.08, 0.4, W - 0.6, '#11181c');
    for (const su of [-1.55, 1.45]) {
      for (const sv of [-1, 1]) {
        B(su, 0, sv * (W / 2 - 0.02), 0.76, 0.72, 0.26, tire);
        B(su, 0.18, sv * (W / 2 + 0.08), 0.34, 0.36, 0.08, '#49545a');
      }
    }
    for (const sv of [-1, 1]) {
      E(L / 2 - 0.01, 0.86, sv * (W / 2 - 0.38), 0.07, 0.24, 0.34, '#ffecc2');
      E(-L / 2 + 0.0, 0.9, sv * (W / 2 - 0.36), 0.06, 0.22, 0.3, '#e04a38');
    }
    B(-0.4, 2.31, 0, 1.5, 0.16, 0.46, '#262d32');
    E(-0.78, 2.37, 0, 0.5, 0.14, 0.36, '#ff4a3a');
    E(-0.2, 2.37, 0, 0.5, 0.14, 0.36, '#5ab8ff');
    ctx.glow(prop.x, 2.55, prop.z, '#ff6a54', 2.2, 0.34, { flicker: true });
    const signZ = prop.axis === 'x' ? prop.z + W / 2 + 0.05 : prop.z + L / 2 + 0.05;
    const signX = prop.axis === 'x' ? prop.x : prop.x;
    ctx.sign({
      text: 'ПОЛИЦИЯ',
      x: signX,
      y: 1.42,
      z: signZ,
      w: 2.2,
      h: 0.5,
      color: '#cfe5ff',
      bg: '#17283f',
      border: '#547aa3',
      backing: false,
      heightRatio: 0.24,
    });
    return;
  }

  // Легковой автомобиль (sedan / hatch).
  const cabinLen = variant === 'hatch' ? L * 0.56 : L * 0.46;
  const cabinU = variant === 'hatch' ? -L * 0.1 : -0.12;
  B(0, 0.36, 0, L - 0.16, 0.56, W - 0.12, body);
  B(L / 2 - 0.62, 0.72, 0, 1.06, 0.22, W - 0.2, shade(body, 1.06));
  if (variant !== 'hatch') B(-L / 2 + 0.56, 0.72, 0, 0.94, 0.2, W - 0.2, shade(body, 0.9));
  B(cabinU, 0.92, 0, cabinLen, 0.6, W - 0.3, shade(body, 0.86));
  B(cabinU, 1.5, 0, cabinLen * 0.92, 0.11, W - 0.36, shade(body, 0.68));
  for (const s of [-1, 1]) {
    B(cabinU, 1.02, s * (W / 2 - 0.17), cabinLen * 0.84, 0.4, 0.05, glass);
  }
  B(cabinU + cabinLen * 0.49, 1.02, 0, 0.06, 0.4, W - 0.56, glass);
  B(cabinU - cabinLen * 0.49, 1.02, 0, 0.06, 0.4, W - 0.56, glass);
  B(L / 2 - 0.07, 0.42, 0, 0.16, 0.28, W - 0.04, '#252c30');
  B(-L / 2 + 0.07, 0.42, 0, 0.16, 0.28, W - 0.04, '#252c30');
  for (const su of [-(L / 2 - 1.0), L / 2 - 1.0]) {
    for (const sv of [-1, 1]) {
      B(su, 0, sv * (W / 2 - 0.02), 0.66, 0.6, 0.22, tire);
      B(su, 0.16, sv * (W / 2 + 0.06), 0.28, 0.28, 0.08, '#4b555a');
    }
  }
  const broken = hash2(prop.x, prop.z, 4) > 0.55;
  for (const sv of [-1, 1]) {
    E(L / 2 - 0.01, 0.76, sv * (W / 2 - 0.34), 0.07, 0.19, 0.28, broken && sv > 0 ? '#6b5b40' : '#ffe9b8');
    E(-L / 2 + 0.0, 0.78, sv * (W / 2 - 0.34), 0.06, 0.18, 0.26, '#d6422f');
  }
  B(-L / 2 + 0.0, 0.58, 0, 0.05, 0.2, 0.48, '#c6c0ae');
  B(L / 2 - 0.0, 0.58, 0, 0.05, 0.2, 0.48, '#c6c0ae');
  // Пыль/блик на крыше.
  B(cabinU, 1.61, 0, cabinLen * 0.5, 0.03, W - 0.62, shade(body, 1.15));
}

function addBus(prop, ctx) {
  const { solid, emis, theme } = ctx;
  const L = prop.w;
  const W = prop.d;
  const body = prop.color || '#a9873c';
  const glass = '#111c22';
  const dark = '#181e22';
  const B = (u, y, v, lu, h, lv, c) => localBox(solid, prop, u, y, v, lu, h, lv, c);
  const E = (u, y, v, lu, h, lv, c) => localBox(emis, prop, u, y, v, lu, h, lv, c);
  B(0, 0.38, 0, L - 0.16, 0.86, W - 0.12, body);
  B(0, 1.24, 0, L - 0.24, 1.06, W - 0.16, shade(body, 0.82));
  B(0, 1.42, 0, L - 0.32, 0.78, W - 0.1, glass);
  for (let i = 0; i < 6; i += 1) {
    const pu = -L / 2 + 0.7 + i * ((L - 1.4) / 5);
    for (const s of [-1, 1]) B(pu, 1.38, s * (W / 2 - 0.05), 0.14, 0.86, 0.09, shade(body, 0.86));
  }
  B(0, 2.36, 0, L - 0.2, 0.62, W - 0.22, shade(body, 0.72));
  B(0.6, 2.98, 0, 1.8, 0.16, W - 0.8, '#3b4549');
  B(-1.8, 2.98, 0, 1.2, 0.14, W - 0.9, '#3b4549');
  B(L / 2 - 0.02, 1.28, 0, 0.08, 0.9, W - 0.44, glass);
  B(-L / 2 + 0.02, 1.36, 0, 0.08, 0.7, W - 0.5, glass);
  for (const s of [-1, 1]) {
    B(0, 0.99, s * (W / 2 - 0.035), L - 0.3, 0.16, 0.07, '#e3d39a');
    B(0, 1.18, s * (W / 2 - 0.035), L - 0.3, 0.1, 0.07, '#4c3b1d');
  }
  B(L / 2 - 0.08, 0.42, 0, 0.18, 0.32, W - 0.06, dark);
  B(-L / 2 + 0.08, 0.42, 0, 0.18, 0.32, W - 0.06, dark);
  for (const su of [-2.2, 2.0]) {
    for (const sv of [-1, 1]) {
      B(su, 0, sv * (W / 2 - 0.02), 0.86, 0.72, 0.26, '#0c0f11');
      B(su, 0.18, sv * (W / 2 + 0.08), 0.36, 0.36, 0.08, '#4b555a');
    }
  }
  for (const sv of [-1, 1]) {
    E(L / 2 - 0.01, 0.72, sv * (W / 2 - 0.4), 0.07, 0.26, 0.36, '#ffedc4');
    E(-L / 2 + 0.0, 0.8, sv * (W / 2 - 0.38), 0.06, 0.24, 0.32, '#e04532');
  }
  // Погасшее табло и номер.
  E(L / 2 - 0.02, 2.0, 0, 0.06, 0.36, 1.2, '#3b3020');
  ctx.sign({
    text: '№ 17',
    x: prop.x - 2.4,
    y: 1.78,
    z: prop.z + W / 2 + 0.05,
    w: 1.6,
    h: 0.52,
    color: '#ffe1a0',
    bg: '#2c2415',
    border: '#6f5a2d',
    backing: false,
    heightRatio: 0.32,
  });
  ctx.glow(prop.x - 2.4, 1.9, prop.z + W / 2 + 0.5, '#ffd58f', 1.8, 0.2);
}

// ── Укрытия и декор ──────────────────────────────────────────────────────────

function addProp(prop, ctx) {
  switch (prop.kind) {
    case 'barricade':
      addBarricade(prop, ctx);
      break;
    case 'crates':
      addCrates(prop, ctx);
      break;
    case 'dumpster':
      addDumpster(prop, ctx);
      break;
    case 'tree':
      addTree(prop, ctx);
      break;
    case 'kiosk':
      addKiosk(prop, ctx);
      break;
    case 'tent':
      addTent(prop, ctx);
      break;
    case 'fence':
      addFence(prop, ctx);
      break;
    case 'lamp':
      addLamp(prop, ctx);
      break;
    case 'tanks':
      addTanks(prop, ctx);
      break;
    case 'barrel':
      addBarrel(prop, ctx);
      break;
    case 'stretcher':
      addStretcher(prop, ctx);
      break;
    case 'rubble':
      addRubble(prop, ctx);
      break;
    case 'cones':
      addCones(prop, ctx);
      break;
    case 'trash':
      addTrash(prop, ctx);
      break;
    case 'tires':
      addTires(prop, ctx);
      break;
    default:
      break;
  }
}

function addBarricade(prop, ctx) {
  const { solid, emis, theme } = ctx;
  const { x, z, w, d } = prop;
  if (prop.variant === 'sandbag') {
    const rows = 3;
    for (let r = 0; r < rows; r += 1) {
      const n = Math.max(2, Math.round(w / 0.72));
      for (let i = 0; i < n; i += 1) {
        const bx = x - w / 2 + (w / n) * (i + 0.5) + (r % 2 ? 0.14 : -0.08);
        const by = 0.05 + r * 0.3;
        solid.box(bx, by, z + (i % 2 ? 0.04 : -0.04), (w / n) * 0.95, 0.32, d * 0.9, mixColor('#8b7a5c', '#6e6048', hash2(i, r, 3)));
        solid.box(bx, by + 0.22, z, (w / n) * 0.6, 0.08, d * 0.88, '#a3916f');
      }
    }
    solid.box(x - w * 0.48, 0, z + d * 0.36, 0.14, 0.9, 0.14, '#5f543f');
    solid.box(x + w * 0.48, 0, z - d * 0.36, 0.14, 0.9, 0.14, '#5f543f');
    return;
  }
  // Бетонный блок-барьер с аварийными полосами.
  const c = '#5b6467';
  solid.box(x, 0, z, w, 0.28, d + 0.16, shade(c, 0.82));
  solid.box(x, 0.28, z, w, 0.46, d, c);
  solid.box(x, 0.74, z, w, 0.36, d * 0.72, shade(c, 1.08));
  solid.box(x, 0.98, z, w * 0.94, 0.12, d * 0.55, shade(c, 0.9));
  const n = Math.max(2, Math.round(w / 0.58));
  for (let i = 0; i < n; i += 1) {
    const bx = x - w / 2 + (w / n) * (i + 0.5);
    solid.box(bx, 0.76, z + d * 0.36 + 0.005, (w / n) * 0.55, 0.24, 0.035, i % 2 === 0 ? theme.hazard : '#191d1e');
  }
  for (const s of [-1, 1]) {
    emis.box(x + s * (w / 2 - 0.36), 0.8, z + d * 0.37, 0.2, 0.16, 0.04, '#ffb23d');
  }
}

function addCrates(prop, ctx) {
  const { solid } = ctx;
  const { x, z, w, d } = prop;
  const med = prop.variant === 'med';
  const boxColor = med ? '#c9d6d2' : '#7a6244';
  // Паллета.
  solid.box(x, 0, z, w + 0.16, 0.12, d + 0.16, '#3d3428');
  solid.box(x - w * 0.28, 0.12, z, 0.18, 0.1, d + 0.1, '#514332');
  solid.box(x + w * 0.28, 0.12, z, 0.18, 0.1, d + 0.1, '#514332');
  const sizes =
    w > 1.5
      ? [
          [-w * 0.23, 0.2, 0, w * 0.46, 0.72, d * 0.9],
          [w * 0.24, 0.2, -0.03, w * 0.44, 0.62, d * 0.82],
          [w * 0.08, 0.86, 0.06, w * 0.5, 0.58, d * 0.72],
        ]
      : [
          [0, 0.2, 0, w * 0.82, 0.78, d * 0.9],
          [0.05, 0.98, 0.02, w * 0.62, 0.52, d * 0.66],
        ];
  for (const [ox, oy, oz, cw, ch, cd] of sizes) {
    solid.box(x + ox, oy, z + oz, cw, ch, cd, shade(boxColor, 0.9 + hash2(ox, oy, 5) * 0.2));
    solid.box(x + ox, oy + ch * 0.42, z + oz + cd / 2 + 0.012, cw * 0.98, 0.08, 0.035, '#4d3e2a');
    solid.box(x + ox, oy + ch * 0.78, z + oz + cd / 2 + 0.012, cw * 0.98, 0.08, 0.035, '#4d3e2a');
    if (med) {
      solid.box(x + ox, oy + ch * 0.36, z + oz + cd / 2 + 0.025, 0.1, 0.3, 0.03, '#d84535');
      solid.box(x + ox - 0.13, oy + ch * 0.46, z + oz + cd / 2 + 0.025, 0.36, 0.1, 0.03, '#d84535');
    }
  }
  if (med) {
    solid.box(x - w * 0.3, 0.88, z + d * 0.08, 0.5, 0.44, 0.34, '#3f6f6a');
    solid.box(x - w * 0.3, 1.0, z + d * 0.26, 0.3, 0.18, 0.04, '#e9f3ef');
    ctx.glow(x, 1.2, z + 0.4, '#7dffd8', 1.8, 0.22);
  }
}

function addDumpster(prop, ctx) {
  const { solid } = ctx;
  const { x, z, w, d } = prop;
  const c = prop.variant === 'blue' ? '#2e4d63' : '#355044';
  solid.box(x, 0.14, z, w, 0.78, d, c);
  solid.box(x, 0.92, z - 0.05, w + 0.06, 0.18, d * 0.98, shade(c, 0.76));
  solid.box(x, 1.08, z - 0.16, w * 0.96, 0.12, d * 0.74, shade(c, 1.12));
  for (let i = -1; i <= 1; i += 1) {
    solid.box(x + i * w * 0.28, 0.15, z + d / 2 + 0.02, 0.13, 0.76, 0.08, shade(c, 0.78));
  }
  solid.box(x - w * 0.4, 1.12, z + d * 0.14, 0.26, 0.08, 0.32, '#20272b');
  solid.box(x + w * 0.4, 1.12, z + d * 0.14, 0.26, 0.08, 0.32, '#20272b');
  solid.box(x, 0.1, z, w * 0.86, 0.14, d * 0.82, '#1b2023');
  for (const sx of [-1, 1]) {
    solid.box(x + sx * (w / 2 - 0.34), 0, z + d * 0.3, 0.22, 0.18, 0.22, '#0c0f11');
    solid.box(x + sx * (w / 2 - 0.34), 0, z - d * 0.3, 0.22, 0.18, 0.22, '#0c0f11');
  }
  solid.box(x, 0.56, z + d / 2 + 0.02, 0.62, 0.34, 0.04, '#d9b13f');
  solid.box(x, 0.62, z + d / 2 + 0.04, 0.38, 0.07, 0.03, '#1d2225');
  solid.box(x, 0.76, z + d / 2 + 0.04, 0.38, 0.07, 0.03, '#1d2225');
}

function addTree(prop, ctx) {
  const { solid } = ctx;
  const { x, z } = prop;
  const h = hash2(x, z, 11);
  const planter = '#4a4c47';
  solid.box(x, 0, z, 1.2, 0.5, 1.2, planter);
  solid.box(x, 0.48, z, 1.04, 0.1, 1.04, '#2e2a22');
  solid.box(x, 0.55, z, 0.3, 2.1, 0.3, '#443529');
  solid.box(x + 0.1, 1.4, z, 0.22, 1.1, 0.22, '#3b2e23');
  const leafA = '#31462e';
  const leafB = '#3d5536';
  const leafC = '#4b633c';
  const leaf = (ox, oy, oz, w, hh, d, c) => solid.box(x + ox, oy, z + oz, w, hh, d, c);
  leaf(0, 2.2, 0, 1.9, 1.0, 1.8, leafA);
  leaf(-0.55, 2.75, 0.15, 1.2, 0.9, 1.3, leafB);
  leaf(0.6, 2.85, -0.1, 1.15, 0.9, 1.25, leafB);
  leaf(0.05, 3.35, 0.1, 1.45, 0.85, 1.35, leafC);
  leaf(-0.25, 3.95, -0.05, 0.95, 0.55, 0.95, leafB);
  if (h > 0.5) {
    leaf(0.85, 2.5, 0.5, 0.7, 0.65, 0.7, leafC);
    leaf(-0.9, 3.2, -0.45, 0.7, 0.6, 0.7, leafA);
  }
}

function addKiosk(prop, ctx) {
  const { solid, emis, theme } = ctx;
  const { x, z, w, d, h } = prop;
  const guard = prop.variant === 'guard';
  const body = guard ? '#334853' : '#4a4438';
  const trim = guard ? '#22343d' : '#2b2720';
  solid.box(x, 0, z, w + 0.14, 0.2, d + 0.14, tint('#4c4e48'));
  solid.box(x, 0.2, z, w, h - 0.6, d, body);
  solid.box(x, h - 0.4, z, w + 0.36, 0.16, d + 0.36, trim);
  solid.box(x, h - 0.24, z, w + 0.24, 0.24, d + 0.24, shade(body, 0.72));
  // Окно-витрина.
  solid.box(x, 1.0, z + d / 2 + 0.03, w - 0.5, 1.35, 0.1, trim);
  emis.box(x, 1.14, z + d / 2 + 0.1, w - 0.82, 1.04, 0.05, guard ? '#a8e4ff' : '#ffd28a');
  solid.box(x, 1.58, z + d / 2 + 0.14, w - 0.82, 0.07, 0.06, trim);
  solid.box(x, 1.14, z + d / 2 + 0.14, 0.07, 1.04, 0.06, trim);
  solid.box(x, 0.86, z + d / 2 + 0.16, w - 0.2, 0.1, 0.34, shade(trim, 1.1));
  // Дверь сбоку/сзади.
  solid.box(x - w * 0.25, 0.2, z - d / 2 - 0.03, 0.72, 1.9, 0.07, shade(body, 0.7));
  ctx.sign({
    text: prop.label || (guard ? 'ОХРАНА' : 'ПРЕССА'),
    x,
    y: h - 0.4,
    z: z + d / 2 + 0.24,
    w: Math.min(w - 0.4, 2.2),
    h: 0.5,
    color: guard ? '#bfe9ff' : '#ffd38a',
    bg: '#0b1114',
    border: guard ? '#3f5a66' : '#5c4c30',
    heightRatio: 0.24,
    backing: false,
  });
  ctx.glow(x, 1.8, z + d / 2 + 0.5, guard ? '#a8e4ff' : '#ffc77a', 2.4, 0.32, { flicker: guard });
  ctx.groundGlow(x, z + d / 2 + 0.9, guard ? '#a8e4ff' : '#ffb45c', 3.4, 0.18);
  if (guard) {
    solid.box(x + w * 0.36, h - 0.2, z - 0.2, 0.08, 1.2, 0.08, '#6a767c');
    emis.box(x + w * 0.36, h + 0.96, z - 0.2, 0.14, 0.14, 0.14, '#ff5a45');
  }
}

function addTent(prop, ctx) {
  const { solid, emis } = ctx;
  const { x, z, w, d, h } = prop;
  const triage = prop.variant === 'triage';
  const canvasA = triage ? '#c9d2c8' : '#7a7c58';
  const canvasB = triage ? '#9fb5b0' : '#5f6344';
  const frame = '#4a5357';
  // Каркас.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      solid.box(x + sx * (w / 2 - 0.1), 0, z + sz * (d / 2 - 0.1), 0.11, h * 0.82, 0.11, frame);
    }
  }
  // Стены (с приоткрытым входом спереди).
  solid.box(x, 0, z - d / 2, w, 1.15, 0.1, canvasA);
  solid.box(x - w / 2 + 0.05, 0, z, 0.1, 1.25, d, canvasA);
  solid.box(x + w / 2 - 0.05, 0, z, 0.1, 1.25, d, canvasA);
  solid.box(x, 1.0, z - d / 2 + 0.03, w, 0.22, 0.12, canvasB);
  for (const s of [-1, 1]) {
    solid.box(x + s * (w / 2 - 0.16), 0, z + d / 2 - 0.06, 0.38, 1.15, 0.09, canvasA);
    solid.box(x + s * (w / 2 - 0.16), 1.0, z + d / 2 - 0.06, 0.38, 0.18, 0.1, canvasB);
  }
  // Вход: тёмный проём и приподнятый полог.
  solid.box(x, 0.05, z + d / 2 - 0.07, w - 1.1, 1.1, 0.06, '#0e1518');
  solid.box(x, 1.16, z + d / 2 - 0.02, w - 0.8, 0.26, 0.14, shade(canvasB, 1.08));
  emis.box(x, 1.3, z + d / 2 - 0.14, 1.2, 0.1, 0.08, triage ? '#e8fff8' : '#ffd9a0');
  // Ступенчатая воксельная крыша.
  solid.box(x, 1.22, z, w + 0.16, 0.78, d + 0.12, canvasA);
  solid.box(x, 2.0, z, w - 0.5, 0.38, d - 0.45, shade(canvasA, 0.92));
  solid.box(x, 2.38, z, w - 1.4, 0.28, d - 1.2, canvasB);
  solid.box(x, 2.66, z, w - 2.4, 0.14, d - 2.1, shade(canvasB, 0.86));
  // Скаты-полосы и крест.
  solid.box(x, 1.98, z, 0.38, 0.42, d - 0.4, canvasB);
  solid.box(x, 1.24, z + d / 2 + 0.08, w + 0.1, 0.16, 0.12, canvasB);
  if (triage) {
    solid.box(x, 1.55, z + d / 2 + 0.02, 1.0, 1.0, 0.08, '#f1efe6');
    emis.box(x, 1.68, z + d / 2 + 0.08, 0.2, 0.74, 0.05, '#d84535');
    emis.box(x, 1.95, z + d / 2 + 0.08, 0.74, 0.2, 0.05, '#d84535');
    ctx.glow(x, 1.7, z + d / 2 + 0.6, '#c8fff6', 2.6, 0.28);
    ctx.groundGlow(x, z + d / 2 + 0.9, '#a8e4ff', 4.2, 0.2);
  } else {
    for (let i = 0; i < 3; i += 1) {
      solid.box(x - 0.62 + i * 0.62, 1.34, z + d / 2 + 0.02, 0.22, 0.8, 0.06, i % 2 ? '#e0b23c' : '#222526');
    }
    ctx.glow(x, 1.4, z + d / 2 + 0.6, '#ffcf86', 2.6, 0.3);
    ctx.groundGlow(x, z + d / 2 + 0.9, '#ffb45c', 4.0, 0.18);
  }
}

function addFence(prop, ctx) {
  const { solid, emis, theme } = ctx;
  const { x, z } = prop;
  const closed = prop.variant === 'closed';
  const axis = prop.axis || (prop.w >= prop.d ? 'x' : 'z');
  const length = axis === 'x' ? prop.w : prop.d;
  const h = prop.h || 1.9;
  const c = closed ? '#36474d' : '#3a464b';
  const post = closed ? '#5a686d' : '#566267';
  const n = Math.max(1, Math.round(length / 1.4));
  const step = length / n;
  for (let i = 0; i <= n; i += 1) {
    const u = -length / 2 + step * i;
    const px = axis === 'x' ? x + u : x;
    const pz = axis === 'x' ? z : z + u;
    solid.box(px, 0, pz, 0.16, h + 0.1, 0.16, post);
    solid.box(px, h + 0.08, pz, 0.24, 0.08, 0.24, shade(post, 0.8));
  }
  for (let i = 0; i < n; i += 1) {
    const u = -length / 2 + step * (i + 0.5);
    const px = axis === 'x' ? x + u : x;
    const pz = axis === 'x' ? z : z + u;
    const segLen = step - 0.16;
    if (closed) {
      solid.box(px, 0.18, pz, axis === 'x' ? segLen : 0.08, h - 0.25, axis === 'x' ? 0.08 : segLen, c);
      for (let k = 0; k < 3; k += 1) {
        const off = -segLen * 0.28 + k * segLen * 0.28;
        const bx = axis === 'x' ? px + off : px;
        const bz = axis === 'x' ? pz : pz + off;
        solid.box(bx, 0.24, bz + (axis === 'x' ? 0.045 : 0), axis === 'x' ? 0.07 : 0.09, h - 0.44, axis === 'x' ? 0.09 : 0.07, shade(c, 1.16));
      }
      solid.box(px, 0.3, pz + (axis === 'x' ? 0.048 : 0), axis === 'x' ? segLen * 0.9 : 0.1, 0.22, axis === 'x' ? 0.1 : segLen * 0.9, i % 2 ? '#d9b13f' : '#1b2022');
    } else {
      solid.box(px, 0.2, pz, axis === 'x' ? segLen : 0.06, 1.05, axis === 'x' ? 0.06 : segLen, c);
      solid.box(px, 1.32, pz, axis === 'x' ? segLen : 0.08, 0.1, axis === 'x' ? 0.08 : segLen, post);
      solid.box(px, 0.62, pz, axis === 'x' ? segLen : 0.07, 0.07, axis === 'x' ? 0.07 : segLen, shade(post, 0.82));
      // Решётка: вертикальные прутья.
      const bars = Math.max(1, Math.round(segLen / 0.42));
      for (let b = 0; b < bars; b += 1) {
        const off = -segLen / 2 + (segLen / bars) * (b + 0.5);
        const bx = axis === 'x' ? px + off : px;
        const bz = axis === 'x' ? pz : pz + off;
        solid.box(bx, 0.72, bz, axis === 'x' ? 0.045 : 0.06, 0.6, axis === 'x' ? 0.06 : 0.045, shade(post, 0.82));
      }
    }
  }
  if (closed) {
    for (let i = 0; i < 2; i += 1) {
      const u = -length * 0.3 + i * length * 0.6;
      const px = axis === 'x' ? x + u : x;
      const pz = axis === 'x' ? z : z + u;
      emis.box(px, 0.56, pz + (axis === 'x' ? 0.07 : 0), 0.28, 0.2, 0.05, '#ffb23d');
    }
  }
}

function addLamp(prop, ctx) {
  const { solid, emis, theme } = ctx;
  const { x, z } = prop;
  const variant = prop.variant || 'warm';
  const dir = z < 0 ? 1 : -1;
  const pole = '#394347';
  solid.box(x, 0, z, 0.34, 0.36, 0.34, '#2a3134');
  solid.box(x, 0.36, z, 0.18, 4.8, 0.18, pole);
  solid.box(x, 4.9, z + dir * 0.58, 0.16, 0.14, 1.3, pole);
  const hx = x;
  const hz = z + dir * 1.16;
  solid.box(hx, 5.0, hz, 0.56, 0.14, 0.34, '#2c3437');
  const color = variant === 'red' ? theme.emergency : variant === 'broken' ? '#6b5a40' : variant === 'cold' ? theme.lamp : theme.glowWarm;
  if (variant !== 'broken') {
    emis.box(hx, 4.96, hz, 0.42, 0.08, 0.24, color);
    ctx.glow(hx, 4.9, hz, color, variant === 'red' ? 3.2 : 4.0, variant === 'red' ? 0.62 : 0.52, { flicker: variant === 'red' });
    ctx.groundGlow(hx, hz + dir * 0.6, color, variant === 'red' ? 7.0 : 10.5, variant === 'red' ? 0.3 : 0.2);
  } else {
    emis.box(hx, 4.96, hz, 0.3, 0.07, 0.16, '#3a3226');
    ctx.glow(hx, 4.9, hz, '#ffb45c', 1.6, 0.14, { flicker: true });
  }
}

function addTanks(prop, ctx) {
  const { solid, emis } = ctx;
  const { x, z, w, d } = prop;
  const base = '#3c4a4d';
  solid.box(x, 0, z, w, 0.16, d, base);
  const n = w > 1.4 ? 3 : 2;
  for (let i = 0; i < n; i += 1) {
    const tx = x - w / 2 + (w / n) * (i + 0.5);
    const tz = z + (i % 2 ? 0.1 : -0.08);
    const tall = 1.3 + (i === 0 ? 0.28 : 0) + (i === 1 ? 0.1 : 0);
    solid.box(tx, 0.16, tz, 0.36, tall, 0.36, '#d8ded9');
    solid.box(tx, 0.16, tz, 0.4, 0.18, 0.4, '#59666a');
    solid.box(tx, 0.16 + tall * 0.52, tz, 0.38, 0.16, 0.38, '#2f8c83');
    solid.box(tx, 0.16 + tall, tz, 0.28, 0.16, 0.28, '#aeb9b5');
    solid.box(tx, 0.16 + tall + 0.16, tz, 0.14, 0.14, 0.14, '#4c585c');
    emis.box(tx, 0.16 + tall - 0.18, tz + 0.2, 0.1, 0.1, 0.04, '#7dffd8');
  }
  ctx.glow(x, 1.4, z + 0.5, '#7dffd8', 1.8, 0.18);
}

function addBarrel(prop, ctx) {
  const { solid, emis } = ctx;
  const { x, z } = prop;
  if (prop.variant === 'toxic') {
    solid.box(x, 0, z, 0.9, 0.14, 0.9, '#2a3233');
    solid.box(x, 0.14, z, 0.78, 0.95, 0.78, '#3c5a3c');
    solid.box(x, 0.14, z, 0.86, 0.16, 0.86, '#253a28');
    solid.box(x, 0.52, z, 0.84, 0.14, 0.84, '#253a28');
    solid.box(x, 0.86, z, 0.84, 0.18, 0.84, '#2c4630');
    emis.box(x, 0.62, z + 0.42, 0.34, 0.12, 0.04, '#b7ff5c');
    emis.box(x, 0.62, z - 0.42, 0.34, 0.12, 0.04, '#b7ff5c');
    solid.box(x, 1.04, z, 0.7, 0.1, 0.7, '#5a6a4a');
    solid.box(x, 1.14, z, 0.22, 0.1, 0.22, '#2c3234');
    ctx.glow(x, 0.8, z, '#b7ff5c', 2.4, 0.36, { flicker: true });
    ctx.groundGlow(x, z, '#9cff67', 3.8, 0.3);
    return;
  }
  // Горящая бочка.
  solid.box(x, 0, z, 0.8, 0.14, 0.8, '#23292b');
  solid.box(x, 0.14, z, 0.72, 0.92, 0.72, '#4c3a2e');
  solid.box(x, 0.14, z, 0.8, 0.16, 0.8, '#30261f');
  solid.box(x, 0.52, z, 0.78, 0.14, 0.78, '#30261f');
  solid.box(x, 0.9, z, 0.78, 0.18, 0.78, '#3c2d23');
  emis.box(x, 1.08, z, 0.56, 0.12, 0.56, '#ff7a2e');
  ctx.glow(x, 1.55, z, '#ff8a3a', 3.8, 0.66, { flicker: true });
  ctx.groundGlow(x, z, '#ff8a3a', 5.4, 0.3, { flicker: true });
  ctx.firePoints.push({ x, z, y: 1.25 });
}

function addStretcher(prop, ctx) {
  const { solid } = ctx;
  const { x, z } = prop;
  solid.box(x, 0.36, z, 1.7, 0.12, 0.74, '#69767a');
  solid.box(x, 0.48, z, 1.56, 0.14, 0.64, '#b9c7c3');
  solid.box(x + 0.28, 0.62, z + 0.02, 0.9, 0.12, 0.56, '#8c3d36');
  solid.box(x - 0.45, 0.62, z, 0.36, 0.1, 0.54, '#e7e3d7');
  solid.box(x - 0.86, 0.58, z, 0.08, 0.08, 0.74, '#aeb9b5');
  solid.box(x + 0.86, 0.58, z, 0.08, 0.08, 0.74, '#aeb9b5');
  for (const sx of [-0.68, 0.68]) {
    for (const sz of [-0.3, 0.3]) {
      solid.box(x + sx, 0, z + sz, 0.16, 0.36, 0.16, '#2a3134');
      solid.box(x + sx, 0.02, z + sz, 0.22, 0.1, 0.22, '#0d1012');
    }
  }
  solid.box(x - 0.92, 0.42, z, 0.16, 0.2, 0.7, '#69767a');
}

function addRubble(prop, ctx) {
  const { solid } = ctx;
  const { x, z, w, d } = prop;
  const n = 8 + Math.floor(hash2(x, z, 2) * 5);
  for (let i = 0; i < n; i += 1) {
    const ox = (hash2(i, 1, x) - 0.5) * w;
    const oz = (hash2(i, 2, z) - 0.5) * d;
    const s = 0.2 + hash2(i, 3, x + z) * 0.42;
    const c = mixColor('#4e5352', '#76766c', hash2(i, 4, x));
    solid.box(x + ox, 0.02, z + oz, s, 0.1 + hash2(i, 5, z) * 0.32, s, c);
  }
  solid.box(x, 0.01, z, w * 0.7, 0.06, d * 0.6, '#333937');
}

function addCones(prop, ctx) {
  const { solid, emis } = ctx;
  const { x, z, w } = prop;
  const n = Math.max(1, Math.round(w / 0.6));
  for (let i = 0; i < n; i += 1) {
    const cx = x - w / 2 + (w / n) * (i + 0.5);
    const cz = z + (i % 2 ? 0.06 : -0.05);
    solid.box(cx, 0, cz, 0.42, 0.08, 0.42, '#23292b');
    solid.box(cx, 0.08, cz, 0.28, 0.42, 0.28, '#e8792e');
    solid.box(cx, 0.3, cz, 0.22, 0.1, 0.22, '#f5e6c8');
    solid.box(cx, 0.5, cz, 0.16, 0.18, 0.16, '#e8792e');
  }
}

function addTrash(prop, ctx) {
  const { solid } = ctx;
  const { x, z } = prop;
  solid.box(x - 0.18, 0, z, 0.5, 0.48, 0.5, '#1d2426');
  solid.box(x + 0.24, 0, z + 0.12, 0.44, 0.4, 0.44, '#232b2d');
  solid.box(x + 0.05, 0.42, z - 0.06, 0.34, 0.2, 0.34, '#2b3335');
  solid.box(x + 0.66, 0.01, z - 0.28, 0.42, 0.28, 0.34, '#6a5a3e');
  solid.box(x - 0.72, 0.02, z + 0.24, 0.3, 0.16, 0.24, '#5b4c35');
}

function addTires(prop, ctx) {
  const { solid } = ctx;
  const { x, z } = prop;
  for (let i = 0; i < 3; i += 1) {
    const y = i * 0.26;
    solid.box(x, y, z, 1.0 - i * 0.02, 0.24, 0.62, '#14181a');
    solid.box(x, y + 0.07, z, 0.52, 0.1, 0.4, '#262d30');
    solid.box(x + 0.18, y + 0.05, z + 0.12, 0.98, 0.24, 0.56, '#191e20');
  }
  solid.box(x + 0.72, 0.02, z - 0.12, 0.82, 0.44, 0.56, '#14181a');
  solid.box(x + 0.72, 0.08, z - 0.12, 0.44, 0.32, 0.36, '#252c2f');
}

// ── Фон и вывеска КПП ────────────────────────────────────────────────────────

function addBackdrop(ctx) {
  const { level, theme, solid, emis } = ctx;
  const isHospital = level.id === 'hospital';
  const isDay = !!theme.daylight;
  const rng = mulberry32(isHospital ? 90210 : level.id === 'market' ? 31415 : level.id === 'depot' ? 27182 : level.id === 'park' ? 16180 : 17017);
  const walls = isDay
    ? level.id === 'depot'
      ? ['#47342e', '#523b33', '#3e2d29', '#5a4238']
      : ['#546672', '#5f707b', '#4b5d69', '#677781']
    : isHospital
      ? ['#162126', '#1a272c', '#132025', '#1d2b31']
      : ['#192329', '#1c282f', '#162127', '#202b31'];
  const blocks = [];
  const spanMinX = Math.min(-33, level.bounds.minX - 12);
  const spanMaxX = Math.max(33, level.bounds.maxX + 12);
  const countNorth = Math.max(8, Math.ceil((spanMaxX - spanMinX) / 9.2));
  // Дальний северный ряд.
  for (let i = 0; i < countNorth; i += 1) {
    const bw = 7 + rng() * 5;
    const bx = spanMinX + i * 9.2 + rng() * 2;
    const bh = 14 + rng() * 9;
    blocks.push({ x: bx, z: -27.5 - rng() * 2.5, w: bw, d: 7 + rng() * 3, h: bh + (isHospital && i >= 3 && i <= 4 ? 4 : 0) });
  }
  const sideL = Math.min(-34, level.bounds.minX - 13);
  const sideR = Math.max(34, level.bounds.maxX + 13);
  // Боковые кварталы.
  blocks.push({ x: sideL, z: -11, w: 10, d: 16, h: 17 });
  blocks.push({ x: sideL - 1, z: 7, w: 9, d: 12, h: 12 });
  blocks.push({ x: sideR, z: -10, w: 10, d: 17, h: 19 });
  blocks.push({ x: sideR + 1, z: 7, w: 9, d: 12, h: 13 });
  blocks.push({ x: sideL + 6, z: 15, w: 11, d: 7, h: 9 });
  blocks.push({ x: sideR - 6, z: 15, w: 11, d: 7, h: 10 });

  for (let bi = 0; bi < blocks.length; bi += 1) {
    const b = blocks[bi];
    const wall = walls[Math.floor(rng() * walls.length)];
    solid.box(b.x, 0, b.z, b.w, b.h, b.d, wall);
    solid.box(b.x, b.h, b.z, b.w + 0.4, 0.5, b.d + 0.4, shade(wall, 0.72));
    // Редкие окна: тёплые/холодные.
    const cols = Math.max(2, Math.floor(b.w / 2.2));
    const rows = Math.max(2, Math.floor((b.h - 2) / 2.8));
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        if (rng() > 0.17) continue;
        const wx = b.x - b.w / 2 + 1.2 + (b.w - 2.4) * (c / Math.max(1, cols - 1));
        const wy = 2.4 + r * 2.8;
        const wc = isHospital ? (rng() < 0.7 ? '#b8f1ee' : '#ffd18a') : rng() < 0.75 ? '#ffcf86' : '#bfe8ff';
        emis.box(wx, wy, b.z + b.d / 2 + 0.02, 1.1, 1.45, 0.06, shade(wc, 0.72 + rng() * 0.26));
      }
    }
    // Аварийная подсветка крыши на паре зданий.
    if (bi === 2 || bi === 5) {
      emis.box(b.x, b.h + 0.5, b.z + b.d / 2 - 0.3, 0.18, 0.18, 0.18, '#ff5a45');
      ctx.glow(b.x, b.h + 0.6, b.z + b.d / 2 - 0.2, '#ff5a45', 2.2, 0.5, { flicker: true });
    }
  }
  // Радиомачта на дальнем фоне.
  const mx = isHospital ? -26 : 26;
  const mz = isHospital ? -23.5 : -24;
  solid.box(mx, 0, mz, 0.5, 24, 0.5, '#2d383d');
  solid.box(mx, 12, mz, 2.0, 0.16, 0.16, '#3a464b');
  solid.box(mx, 17, mz, 1.4, 0.14, 0.14, '#3a464b');
  solid.box(mx, 21, mz, 0.9, 0.12, 0.12, '#3a464b');
  emis.box(mx, 24, mz, 0.24, 0.24, 0.24, '#ff5a45');
  ctx.glow(mx, 24.2, mz, '#ff5a45', 2.6, 0.55, { flicker: true });
}

function addCheckpointSign(ctx) {
  const { level, solid } = ctx;
  if (level.id === 'avenue') {
    const x = -3.45;
    // Табличка крепится с внешней стороны южного забора, чтобы её не перекрывали
    // столбы ограждения и нижняя кромка кадра.
    const z = 11.94;
    solid.box(x - 2.3, 0, z - 0.16, 0.16, 1.55, 0.16, '#4c565a');
    solid.box(x + 2.3, 0, z - 0.16, 0.16, 1.55, 0.16, '#4c565a');
    ctx.sign({
      text: 'БЛОКПОСТ-17 • КАРАНТИН',
      x,
      y: 1.66,
      z,
      w: 5.5,
      h: 1.02,
      color: '#ffd27a',
      border: '#6a532d',
      bg: '#0c1215',
      heightRatio: 0.19,
    });
    ctx.glow(x, 1.7, z + 0.35, '#ffb84a', 3.4, 0.22, { flicker: true });
  } else {
    const x = 5.7;
    const z = 11.44;
    solid.box(x - 2.1, 0, z - 0.16, 0.14, 1.5, 0.14, '#4c565a');
    solid.box(x + 2.1, 0, z - 0.16, 0.14, 1.5, 0.14, '#4c565a');
    ctx.sign({
      text: 'ПРОХОД ЗАКРЫТ',
      x,
      y: 1.66,
      z,
      w: 4.8,
      h: 1.0,
      color: '#ff8a66',
      border: '#6d3a32',
      bg: '#0c1215',
      sub: 'БЛОКПОСТ-17 • КАРАНТИН',
      heightRatio: 0.21,
    });
    ctx.glow(x, 1.7, z + 0.35, '#ff6a4a', 3.2, 0.22, { flicker: true });
  }
}

function tint(hex) {
  return hex;
}
