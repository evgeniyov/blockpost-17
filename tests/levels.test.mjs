import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, LEVELS_BY_ID, getLevel, getVisualBounds } from '../src/game/levels.js';
import {
  buildNav,
  buildFlowField,
  pointFree,
  resolveCircle,
  rayWorld,
  hasLos,
  worldToCell,
  isBlockedCell,
} from '../src/game/spatial.js';

test('семь районов с разными планировкой, темой и модификаторами', () => {
  assert.equal(LEVELS.length, 7);
  assert.deepEqual(LEVELS.map((l) => l.id).sort(), ['avenue', 'bridge', 'depot', 'hospital', 'market', 'park', 'station']);
  const [a, h] = [LEVELS_BY_ID.avenue, LEVELS_BY_ID.hospital];
  assert.equal(new Set(LEVELS.map((l) => l.name)).size, 7);
  assert.equal(new Set(LEVELS.map((l) => l.theme.id)).size, 7);
  for (const lv of LEVELS) {
    assert.ok(lv.spawns.length >= 5, `${lv.id}: мало спавнов`);
    assert.ok(lv.props.filter((p) => p.kind === 'building').length >= 3, `${lv.id}: мало зданий`);
    assert.ok(lv.briefing.length >= 2, `${lv.id}: короткий брифинг`);
    assert.ok(lv.camera.minX < lv.camera.maxX && lv.camera.minZ < lv.camera.maxZ);
  }
  assert.ok(LEVELS.filter((l) => l.theme.daylight).length >= 5, 'должно быть минимум 5 светлых/закатных локаций');
  assert.ok(LEVELS_BY_ID.bridge.bounds.maxX - LEVELS_BY_ID.bridge.bounds.minX >= 60, 'эстакада должна быть >= 60 м в ширину');
  assert.equal(h.modifiers.scrapMult, 1.15);
  assert.ok(h.modifiers.enemyHpMult > 1);
  assert.ok(h.difficultyLevel > a.difficultyLevel);
});

test('геометрия районов: арена, старт, точки прорыва и достижимость', () => {
  for (const level of LEVELS) {
    const nav = buildNav(level);
    const b = level.bounds;
    assert.ok(b.minX < 0 && b.maxX > 0 && b.minZ < 0 && b.maxZ > 0);
    assert.ok(nav.solids.length > 10, `${level.id}: мало препятствий`);
    // Стартовая позиция отряда свободна.
    assert.ok(pointFree(nav, 0, 2.2, 0.45), `${level.id}: старт занят`);
    // Все точки спавна внутри арены, не в препятствиях и достижимы от центра.
    const flow = buildFlowField(nav, nav.grid, 0, 2.2);
    for (const sp of level.spawns) {
      assert.ok(sp.x >= b.minX + 0.5 && sp.x <= b.maxX - 0.5, `${level.id}: spawn x ${sp.x}`);
      assert.ok(sp.z >= b.minZ + 0.5 && sp.z <= b.maxZ - 0.5, `${level.id}: spawn z ${sp.z}`);
      assert.ok(pointFree(nav, sp.x, sp.z, 0.35), `${level.id}: spawn ${sp.label} в препятствии`);
      const { cx, cz } = worldToCell(nav, sp.x, sp.z);
      assert.equal(isBlockedCell(nav.grid, cx, cz), false, `${level.id}: клетка спавна ${sp.label} заблокирована`);
      assert.ok(flow.dist[cx + cz * nav.cols] >= 0, `${level.id}: ${sp.label} недостижим от центра`);
      assert.ok(flow.dist[cx + cz * nav.cols] < 80, `${level.id}: ${sp.label} слишком далеко`);
    }
    // Обходной поток для широкой сетки (босс) тоже находит путь к большинству спавнов.
    const flowWide = buildFlowField(nav, nav.gridWide, 0, 2.2);
    for (const sp of level.spawns) {
      const { cx, cz } = worldToCell(nav, sp.x, sp.z);
      assert.ok(flowWide.dist[cx + cz * nav.cols] >= 0, `${level.id}: босс не дойдёт до ${sp.label}`);
    }
    // Визуальные границы шире арены.
    const vb = getVisualBounds(level);
    assert.ok(vb.minX < b.minX && vb.maxX > b.maxX && vb.minZ < b.minZ && vb.maxZ > b.maxZ);
  }
});

test('коллизии: круг выталкивается из машины и не выходит за арену', () => {
  const level = getLevel('avenue');
  const nav = buildNav(level);
  const car = level.props.find((p) => p.kind === 'car' && p.variant === 'sedan');
  assert.ok(car);
  const inside = resolveCircle(nav, car.x, car.z, 0.42);
  const qx = Math.max(car.x - car.w / 2, Math.min(inside.x, car.x + car.w / 2));
  const qz = Math.max(car.z - car.d / 2, Math.min(inside.z, car.z + car.d / 2));
  assert.ok(Math.hypot(inside.x - qx, inside.z - qz) >= 0.41, 'центр круга должен быть снаружи машины');
  const edge = resolveCircle(nav, -999, 999, 0.42);
  assert.ok(edge.x >= level.bounds.minX + 0.41 && edge.x <= level.bounds.maxX - 0.41);
  assert.ok(edge.z >= level.bounds.minZ + 0.41 && edge.z <= level.bounds.maxZ - 0.41);
});

test('лучи и укрытия: машина блокирует линию огня и пулю', () => {
  const level = getLevel('avenue');
  const nav = buildNav(level);
  // Машина B стоит на x≈-10.2, z≈-2.9, габарит 4.3×2.0.
  const ox = -10.2;
  const oz = 0.2;
  const tx = -10.2;
  const tz = -6.2;
  assert.equal(hasLos(nav, ox, oz, tx, tz), false, 'машина должна перекрывать видимость');
  const hit = rayWorld(nav, ox, oz, 0, -1, 20);
  assert.equal(hit.hit, true);
  assert.ok(hit.t < 3, `ожидалось попадание в машину на ~2.1 м, получено ${hit.t}`);
  assert.equal(hit.solid.kind, 'car');
  // Вдоль улицы, где машин нет, видимость есть.
  assert.equal(hasLos(nav, 0, 3.2, 0, -5.5), true);
  // Точка в машине не свободна.
  const car = level.props.find((p) => p.kind === 'car' && p.variant === 'sedan');
  assert.equal(pointFree(nav, car.x, car.z, 0.3), false);
  // Луч, начинающийся внутри препятствия, игнорирует это препятствие.
  const insideHit = rayWorld(nav, car.x, car.z, 0, -1, 20);
  assert.ok(!insideHit.hit || insideHit.solid !== car, 'rayWorld должен игнорировать solid, содержащий начало луча');
  assert.ok(!insideHit.hit || insideHit.t > 0, 'rayWorld не должен самоблокироваться при t = 0');
  // Низкое укрытие (мешки с песком) блокирует движение, но простреливается.
  const sandbag = level.props.find((p) => p.kind === 'barricade' && p.variant === 'sandbag');
  assert.ok(sandbag);
  assert.equal(pointFree(nav, sandbag.x, sandbag.z, 0.3), false, 'мешки должны блокировать проход');
  assert.equal(hasLos(nav, sandbag.x, sandbag.z - 2.0, sandbag.x, sandbag.z + 2.0), true, 'мешки должны простреливаться');
});

test('все типы препятствий имеют известные рендереру kind/variant (дым-проверка данных)', () => {
  const known = new Set([
    'building',
    'car',
    'bus',
    'barricade',
    'crates',
    'dumpster',
    'tree',
    'kiosk',
    'tent',
    'fence',
    'lamp',
    'tanks',
    'barrel',
    'stretcher',
    'rubble',
    'cones',
    'trash',
    'tires',
  ]);
  for (const level of LEVELS) {
    for (const p of level.props) {
      assert.ok(known.has(p.kind), `${level.id}: неизвестный вид препятствия ${p.kind}`);
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z) && p.w > 0 && p.d > 0);
      if (p.solid) assert.ok(p.h > 0, `${level.id}: ${p.kind} без высоты`);
      assert.ok(p.x > -50 && p.x < 50 && p.z > -35 && p.z < 25, `${level.id}: ${p.kind} вне карты`);
    }
    // Все спавны имеют подписи.
    for (const s of level.spawns) assert.ok(s.label && s.label.length > 2);
  }
});
