// Пространственные запросы симуляции: коллизии круга с AABB, лучи,
// проверка линии видимости и поток пути (BFS) по сетке района.

export const CELL = 1;
const EPS = 1e-6;

const clamp = (v, min, max) => (v < min ? min : v > max ? max : v);

const LOW_COVER_KINDS = new Set(['barricade', 'barrel']);

function propBlocksBullets(p) {
  if (p.blocksBullets === false || p.lowCover === true) return false;
  if (p.blocksBullets === true) return true;
  if (LOW_COVER_KINDS.has(p.kind)) return false;
  if (p.kind === 'crates' && (p.h || 0) <= 1.35) return false;
  return true;
}

export function buildNav(level) {
  const solids = level.props
    .filter((p) => p.solid)
    .map((p) => ({
      minX: p.x - p.w / 2,
      maxX: p.x + p.w / 2,
      minZ: p.z - p.d / 2,
      maxZ: p.z + p.d / 2,
      kind: p.kind,
      blocksBullets: propBlocksBullets(p),
      prop: p,
    }));

  const { bounds } = level;
  const cols = Math.max(1, Math.ceil((bounds.maxX - bounds.minX) / CELL));
  const rows = Math.max(1, Math.ceil((bounds.maxZ - bounds.minZ) / CELL));

  function buildGrid(inflation) {
    const blocked = new Uint8Array(cols * rows);
    for (let cz = 0; cz < rows; cz += 1) {
      for (let cx = 0; cx < cols; cx += 1) {
        const wx = bounds.minX + (cx + 0.5) * CELL;
        const wz = bounds.minZ + (cz + 0.5) * CELL;
        let isBlocked = wx < bounds.minX || wx > bounds.maxX || wz < bounds.minZ || wz > bounds.maxZ;
        if (!isBlocked) {
          for (const s of solids) {
            if (
              wx >= s.minX - inflation &&
              wx <= s.maxX + inflation &&
              wz >= s.minZ - inflation &&
              wz <= s.maxZ + inflation
            ) {
              isBlocked = true;
              break;
            }
          }
        }
        blocked[cx + cz * cols] = isBlocked ? 1 : 0;
      }
    }
    return { cols, rows, blocked };
  }

  return {
    level,
    solids,
    bounds,
    cols,
    rows,
    cell: CELL,
    grid: buildGrid(0.28),
    gridWide: buildGrid(0.95),
  };
}

export function worldToCell(nav, x, z) {
  return {
    cx: clamp(Math.floor((x - nav.bounds.minX) / CELL), 0, nav.cols - 1),
    cz: clamp(Math.floor((z - nav.bounds.minZ) / CELL), 0, nav.rows - 1),
  };
}

export function cellCenter(nav, cx, cz) {
  return {
    x: nav.bounds.minX + (cx + 0.5) * CELL,
    z: nav.bounds.minZ + (cz + 0.5) * CELL,
  };
}

export function isBlockedCell(grid, cx, cz) {
  if (cx < 0 || cz < 0 || cx >= grid.cols || cz >= grid.rows) return true;
  return grid.blocked[cx + cz * grid.cols] === 1;
}

export function pointInSolid(nav, x, z, radius = 0) {
  for (const s of nav.solids) {
    if (x >= s.minX - radius && x <= s.maxX + radius && z >= s.minZ - radius && z <= s.maxZ + radius) return true;
  }
  return false;
}

export function pointFree(nav, x, z, radius = 0.35) {
  const { bounds } = nav;
  if (x < bounds.minX + radius || x > bounds.maxX - radius) return false;
  if (z < bounds.minZ + radius || z > bounds.maxZ - radius) return false;
  return !pointInSolid(nav, x, z, radius);
}

// Сдвигает круг из препятствий и границ арены. Возвращает новые координаты.
export function resolveCircle(nav, x, z, radius) {
  const { bounds, solids } = nav;
  let px = x;
  let pz = z;
  for (let iter = 0; iter < 3; iter += 1) {
    px = clamp(px, bounds.minX + radius, bounds.maxX - radius);
    pz = clamp(pz, bounds.minZ + radius, bounds.maxZ - radius);
    for (const s of solids) {
      if (px < s.minX - radius || px > s.maxX + radius || pz < s.minZ - radius || pz > s.maxZ + radius) continue;
      const qx = clamp(px, s.minX, s.maxX);
      const qz = clamp(pz, s.minZ, s.maxZ);
      const dx = px - qx;
      const dz = pz - qz;
      const d2 = dx * dx + dz * dz;
      if (d2 < EPS) {
        // Центр внутри прямоугольника — выталкиваем через ближайшую грань.
        const dl = px - s.minX;
        const dr = s.maxX - px;
        const dt = pz - s.minZ;
        const db = s.maxZ - pz;
        const m = Math.min(dl, dr, dt, db);
        if (m === dl) px = s.minX - radius - 0.001;
        else if (m === dr) px = s.maxX + radius + 0.001;
        else if (m === dt) pz = s.minZ - radius - 0.001;
        else pz = s.maxZ + radius + 0.001;
      } else if (d2 < radius * radius) {
        const d = Math.sqrt(d2);
        const push = radius - d + 0.001;
        px += (dx / d) * push;
        pz += (dz / d) * push;
      }
    }
  }
  px = clamp(px, bounds.minX + radius, bounds.maxX - radius);
  pz = clamp(pz, bounds.minZ + radius, bounds.maxZ - radius);
  return { x: px, z: pz };
}

// Ближайшее пересечение луча с твёрдыми препятствиями (2D, XZ).
// Возвращает { hit, t, solid }.
export function rayWorld(nav, ox, oz, dx, dz, maxDist) {
  let best = maxDist;
  let bestSolid = null;
  for (const s of nav.solids) {
    if (!s.blocksBullets) continue;
    if (ox >= s.minX && ox <= s.maxX && oz >= s.minZ && oz <= s.maxZ) continue;
    let tmin = 0;
    let tmax = best;
    let hit = true;
    // X
    if (Math.abs(dx) < 1e-9) {
      if (ox < s.minX || ox > s.maxX) hit = false;
    } else {
      let t1 = (s.minX - ox) / dx;
      let t2 = (s.maxX - ox) / dx;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) hit = false;
    }
    if (!hit) continue;
    // Z
    if (Math.abs(dz) < 1e-9) {
      if (oz < s.minZ || oz > s.maxZ) hit = false;
    } else {
      let t1 = (s.minZ - oz) / dz;
      let t2 = (s.maxZ - oz) / dz;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) hit = false;
    }
    if (!hit || tmin > best || tmax < 0) continue;
    if (tmin < 0) continue; // старт внутри препятствия игнорируем
    if (tmin < best) {
      best = tmin;
      bestSolid = s;
    }
  }
  return { hit: bestSolid !== null, t: best, solid: bestSolid };
}

// Есть ли прямая видимость между двумя точками (не считая касание цели).
export function hasLos(nav, ox, oz, tx, tz, margin = 0.42) {
  const dx = tx - ox;
  const dz = tz - oz;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.05) return true;
  const nx = dx / dist;
  const nz = dz / dist;
  const hit = rayWorld(nav, ox, oz, nx, nz, dist);
  return !hit.hit || hit.t >= dist - margin;
}

export function nearestFreeCell(nav, grid, cx, cz) {
  const { cols, rows, blocked } = grid;
  if (!isBlockedCell(grid, cx, cz)) return { cx, cz };
  let best = null;
  let bestD = Infinity;
  for (let r = 1; r <= 10; r += 1) {
    for (let dz = -r; dz <= r; dz += 1) {
      for (let dx = -r; dx <= r; dx += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const nx = cx + dx;
        const nz = cz + dz;
        if (isBlockedCell(grid, nx, nz)) continue;
        const d = dx * dx + dz * dz;
        if (d < bestD) {
          bestD = d;
          best = { cx: nx, cz: nz };
        }
      }
    }
    if (best) break;
  }
  return best || { cx: -1, cz: -1 };
}

// BFS-поле расстояний до клетки цели. Возвращает Int16Array (‑1 — недостижимо).
export function buildFlowField(nav, grid, targetX, targetZ) {
  const { cols, rows, blocked } = grid;
  const dist = new Int16Array(cols * rows).fill(-1);
  const { cx, cz } = worldToCell(nav, targetX, targetZ);
  const root = nearestFreeCell(nav, grid, cx, cz);
  if (root.cx < 0) return { dist, cols, rows };
  const queue = new Int32Array(cols * rows);
  let head = 0;
  let tail = 0;
  const rootIdx = root.cx + root.cz * cols;
  dist[rootIdx] = 0;
  queue[tail++] = rootIdx;
  while (head < tail) {
    const idx = queue[head++];
    const x = idx % cols;
    const z = (idx / cols) | 0;
    const nd = dist[idx] + 1;
    if (x > 0) {
      const ni = idx - 1;
      if (!blocked[ni] && dist[ni] === -1) {
        dist[ni] = nd;
        queue[tail++] = ni;
      }
    }
    if (x < cols - 1) {
      const ni = idx + 1;
      if (!blocked[ni] && dist[ni] === -1) {
        dist[ni] = nd;
        queue[tail++] = ni;
      }
    }
    if (z > 0) {
      const ni = idx - cols;
      if (!blocked[ni] && dist[ni] === -1) {
        dist[ni] = nd;
        queue[tail++] = ni;
      }
    }
    if (z < rows - 1) {
      const ni = idx + cols;
      if (!blocked[ni] && dist[ni] === -1) {
        dist[ni] = nd;
        queue[tail++] = ni;
      }
    }
  }
  return { dist, cols, rows };
}

// Направление шага по полю потока к цели. Возвращает единичный вектор или null.
export function flowDirection(nav, grid, field, x, z, targetX, targetZ) {
  const directDx = targetX - x;
  const directDz = targetZ - z;
  const directDist = Math.hypot(directDx, directDz);
  if (directDist < 0.001) return null;
  const direct = { x: directDx / directDist, z: directDz / directDist };

  // Вплотную к цели идём напрямую.
  if (directDist < 1.8) return direct;

  const { cols, rows, blocked } = grid;
  const { cx, cz } = worldToCell(nav, x, z);
  const cur = field.dist[cx + cz * cols];
  if (cur < 0) return direct;

  let best = null;
  let bestVal = cur;
  for (let dz = -1; dz <= 1; dz += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (dx === 0 && dz === 0) continue;
      const nx = cx + dx;
      const nz = cz + dz;
      if (isBlockedCell(grid, nx, nz)) continue;
      if (dx !== 0 && dz !== 0) {
        if (isBlockedCell(grid, cx + dx, cz) || isBlockedCell(grid, cx, cz + dz)) continue;
      }
      const val = field.dist[nx + nz * cols];
      if (val >= 0 && val < bestVal) {
        bestVal = val;
        best = { cx: nx, cz: nz };
      }
    }
  }
  if (!best) {
    // Локальный минимум/недостижимая клетка — идём напрямую, коллизии поправят.
    return direct;
  }
  const c = cellCenter(nav, best.cx, best.cz);
  let fx = c.x - x;
  let fz = c.z - z;
  const fl = Math.hypot(fx, fz);
  if (fl < 0.001) return direct;
  fx /= fl;
  fz /= fl;
  // Плавное смешивание с прямым направлением вблизи цели.
  const blend = directDist < 4 ? 0.55 : 0.15;
  const mx = fx * (1 - blend) + direct.x * blend;
  const mz = fz * (1 - blend) + direct.z * blend;
  const ml = Math.hypot(mx, mz);
  if (ml < 0.001) return direct;
  return { x: mx / ml, z: mz / ml };
}

// Проверка достижимости всех точек спавна и центра от стартовой точки.
export function reachableCells(nav, grid, startX, startZ) {
  const f = buildFlowField(nav, grid, startX, startZ);
  return f.dist;
}

// Достижима ли точка (например, точка спавна) из старта по данной сетке.
export function cellReachable(nav, grid, fromX, fromZ, toX, toZ) {
  const field = buildFlowField(nav, grid, fromX, fromZ);
  const { cx, cz } = worldToCell(nav, toX, toZ);
  const free = nearestFreeCell(nav, grid, cx, cz);
  if (free.cx < 0) return false;
  return field.dist[free.cx + free.cz * nav.cols] >= 0;
}
