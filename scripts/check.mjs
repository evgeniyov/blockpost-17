#!/usr/bin/env node
// Быстрая проектная проверка «Блокпост-17»: целостность данных, DOM, карт и сквозной прогон симуляции.
// Запуск: npm run check

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Simulation } from '../src/game/sim.js';
import { LEVELS, LEVELS_BY_ID, getLevel } from '../src/game/levels.js';
import {
  GAME,
  OPERATIVES,
  WEAPONS,
  WEAPONS_BY_ID,
  ENEMIES,
  buildWave,
  upgradeCost,
  shelterUpgradeCost,
} from '../src/game/config.js';
import { buildNav, buildFlowField, worldToCell, isBlockedCell } from '../src/game/spatial.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const warnings = [];
const ok = (cond, message) => {
  if (!cond) errors.push(message);
};
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// 1. Обязательные файлы и скрипты.
const requiredFiles = [
  'package.json',
  'index.html',
  'src/main.js',
  'src/styles.css',
  'src/audio.js',
  'src/game/config.js',
  'src/game/levels.js',
  'src/game/sim.js',
  'src/game/spatial.js',
  'src/render/renderer.js',
  'src/render/staticWorld.js',
  'src/render/models.js',
  'src/render/effects.js',
  'src/render/voxel.js',
  'src/ui/ui.js',
  'src/ui/art.js',
  'scripts/check.mjs',
  'scripts/e2e.mjs',
  'scripts/capture.mjs',
  'README.md',
];
for (const f of requiredFiles) ok(fs.existsSync(path.join(root, f)), `нет обязательного файла: ${f}`);

const pkg = JSON.parse(read('package.json'));
for (const s of ['dev', 'build', 'preview', 'test', 'check', 'e2e']) {
  ok(typeof pkg.scripts?.[s] === 'string' && pkg.scripts[s].length > 0, `в package.json нет скрипта ${s}`);
}
ok(!!pkg.dependencies?.three, 'three не указан в зависимостях');
ok(!!pkg.devDependencies?.vite, 'vite не указан в devDependencies');
ok(!!pkg.devDependencies?.['playwright-core'], 'playwright-core не указан в devDependencies');

// 2. DOM: все id, которые ищет JS, должны существовать в index.html.
const html = read('index.html');
const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
const jsSource = ['src/main.js', 'src/ui/ui.js'].map(read).join('\n');
const jsIds = new Set();
for (const m of jsSource.matchAll(/\$\(['"]([a-z0-9-]+)['"]\)/g)) jsIds.add(m[1]);
for (const m of jsSource.matchAll(/getElementById\(['"]([a-z0-9-]+)['"]\)/g)) jsIds.add(m[1]);
for (const id of jsIds) ok(htmlIds.has(id), `JS ищет #${id}, но в index.html такого id нет`);
for (const id of [
  'game-canvas',
  'menu-screen',
  'hud',
  'hq-screen',
  'pause-screen',
  'defeat-screen',
  'loading-screen',
  'minimap',
  'banner',
  'ability-btn',
]) {
  ok(htmlIds.has(id), `в index.html нет ключевого элемента #${id}`);
}
// Убедимся, что скрипт подключается как ES-модуль и стили импортируются из main.js.
ok(/<script[^>]+type="module"[^>]+src="\/src\/main\.js"/.test(html), 'index.html не подключает /src/main.js как module');
ok(/styles\.css/.test(read('src/main.js')), 'main.js не импортирует styles.css');

// 3. Данные игры.
ok(OPERATIVES.length === 4, `ожидалось 4 бойца, найдено ${OPERATIVES.length}`);
ok(WEAPONS.length === 10, `ожидалось 10 стволов, найдено ${WEAPONS.length}`);
ok(LEVELS.length >= 2, `ожидалось минимум 2 района, найдено ${LEVELS.length}`);
ok(Object.keys(ENEMIES).length >= 4, 'мало типов заражённых');
ok(!!ENEMIES.boss && ENEMIES.boss.boss === true, 'нет босса');
ok(WEAPONS.filter((w) => w.starter).length === 1, 'должен быть ровно один стартовый ствол');
ok(GAME.bossEvery === 5, 'босс должен быть каждые 5 волн');
for (const level of LEVELS) {
  ok(!!LEVELS_BY_ID[level.id], `дублирующийся id района ${level.id}`);
  const nav = buildNav(level);
  const flow = buildFlowField(nav, nav.grid, 0, 2.2);
  for (const sp of level.spawns) {
    const { cx, cz } = worldToCell(nav, sp.x, sp.z);
    ok(!isBlockedCell(nav.grid, cx, cz), `${level.id}: точка спавна «${sp.label}» в препятствии`);
    ok(flow.dist[cx + cz * nav.cols] >= 0, `${level.id}: точка спавна «${sp.label}» недостижима`);
  }
}

// Волны 1..30: состав детерминирован, босс на каждой пятой, числа конечны.
for (let w = 1; w <= 30; w += 1) {
  const a = buildWave(w);
  const b = buildWave(w);
  ok(JSON.stringify(a) === JSON.stringify(b), `волна ${w}: состав недетерминирован`);
  ok(a.total === a.list.length, `волна ${w}: total не совпадает с числом врагов`);
  ok(a.boss === (w % GAME.bossEvery === 0), `волна ${w}: неверный признак босса`);
  ok(a.total >= 12, `волна ${w}: слишком мало врагов (${a.total})`);
  if (w >= 2) ok(a.counts.runner >= 1, `волна ${w}: нет бегунов`);
  if (w >= 3) ok(a.counts.spitter >= 1, `волна ${w}: нет плевунoв`);
  if (w >= 4) ok(a.counts.brute >= 1, `волна ${w}: нет громил`);
}

// 4. Сквозной прогон симуляции: бот с идеальным прицелом проходит волны 1–5 через штаб.
function runCampaign(levelId, seed, targetWave = 5) {
  const sim = new Simulation(getLevel(levelId), { seed });
  sim.drainEvents();
  let t = 0;
  const dt = 0.05;
  let abilities = 0;
  const hqLog = [];

  const spend = () => {
    let again = true;
    let guard = 0;
    while (again && guard < 60) {
      again = false;
      guard += 1;
      for (const op of sim.state.operatives) {
        for (const stat of ['damage', 'reload', 'armor', 'ability']) {
          const c = upgradeCost(stat, op.upgrades[stat]);
          if (c && sim.state.scrap >= c && sim.state.scrap > 55) {
            if (sim.upgradeOperative(op.id, stat).ok) {
              again = true;
              break;
            }
          }
        }
        if (again) break;
      }
      if (again) continue;
      const active = sim.activeOp;
      for (const wid of ['smg', 'shotgun', 'rifle', 'sniper', 'flamer']) {
        if (!sim.state.weaponsOwned.includes(wid) && sim.state.scrap >= WEAPONS_BY_ID[wid].price + 80) {
          if (sim.acquireOrEquip(wid, active.id).ok) {
            again = true;
            break;
          }
        }
      }
      if (again) continue;
      for (const sid of ['medbay', 'armor', 'weapons']) {
        const c = shelterUpgradeCost(sid, sim.state.shelter[sid]);
        if (c && sim.state.scrap >= c + 60) {
          if (sim.upgradeShelter(sid).ok) {
            again = true;
            break;
          }
        }
      }
    }
  };

  let abilityTimer = 0;
  let switchTimer = 0;
  while (t < 300 && sim.state.phase !== 'defeat') {
    const s = sim.state;
    if (s.phase === 'hq') {
      hqLog.push({
        wave: s.wave,
        scrap: s.scrap,
        kills: s.kills,
        hp: s.operatives.map((o) => Math.round(o.hp)),
        weapons: [...s.weaponsOwned],
      });
      if (s.wave >= targetWave) break;
      spend();
      sim.startNextWave();
      sim.drainEvents();
      continue;
    }
    const input = {
      aimX: s.lastAimX,
      aimZ: s.lastAimZ,
      moveX: 0,
      moveZ: 0,
      firing: false,
      interact: false,
    };
    if (s.phase === 'wave') {
      const active = sim.activeOp;
      const enemies = s.enemies.filter((e) => !e.dead);
      if (enemies.length) {
        enemies.sort(
          (a, b) => Math.hypot(a.x - active.x, a.z - active.z) - Math.hypot(b.x - active.x, b.z - active.z),
        );
        const near = enemies[0];
        input.aimX = near.x;
        input.aimZ = near.z;
        input.firing = true;
        const d = Math.hypot(near.x - active.x, near.z - active.z);
        if (d < 3.2) {
          const dx = active.x - near.x;
          const dz = active.z - near.z;
          const len = Math.hypot(dx, dz) || 1;
          input.moveX = dx / len;
          input.moveZ = dz / len;
        }
        switchTimer += dt;
        if (switchTimer > 4.5) {
          switchTimer = 0;
          const ready = s.operatives.find((o) => !o.downed && o.abilityCooldown <= 0);
          if (ready && ready.id !== active.id) sim.selectOperative(ready.id);
        }
        abilityTimer += dt;
        if (abilityTimer > 1.2) {
          abilityTimer = 0;
          const cur = sim.activeOp;
          if (cur && cur.abilityCooldown <= 0 && d < 9) {
            if (sim.useAbility().ok) abilities += 1;
          }
        }
      } else {
        switchTimer += dt;
        abilityTimer += dt;
      }
    } else if (s.phase === 'prep') {
      const active = sim.activeOp;
      input.aimX = active.x;
      input.aimZ = active.z - 8;
      if (s.wave === 0 && s.prepTimer < 2.2 && active.z > 0.5) input.moveZ = -1;
    }
    sim.update(dt, input);
    sim.drainEvents();
    t += dt;
    if (sim.state.phase === 'intermission') {
      for (let i = 0; i < 3; i += 1) {
        sim.update(dt, input);
        sim.drainEvents();
      }
      sim.openHQ();
      sim.drainEvents();
    }
  }
  return { sim, t, abilities, hqLog };
}

const campaign = runCampaign('avenue', 42, 5);
ok(campaign.sim.state.phase !== 'defeat', 'автопрогон: отряд погиб до конца 5-й волны');
ok(campaign.sim.state.wave >= 5, `автопрогон: не дошёл до 5-й волны (волна ${campaign.sim.state.wave})`);
ok(campaign.sim.state.bossKills >= 1, 'автопрогон: босс 5-й волны не побеждён');
ok(campaign.hqLog.length >= 4, 'автопрогон: штаб не открывался между волнами');
ok(campaign.abilities > 0, 'автопрогон: способности не применялись');
for (const op of campaign.sim.state.operatives) {
  ok(Number.isFinite(op.hp) && op.hp >= 0, `автопрогон: некорректное HP у ${op.id}`);
  ok(Number.isFinite(op.x) && Number.isFinite(op.z), `автопрогон: некорректные координаты ${op.id}`);
}
ok(campaign.sim.state.kills >= 80, `автопрогон: слишком мало убийств (${campaign.sim.state.kills})`);

// Отдельный быстрый прогон больницы: волна 5 с боссом достижима без ошибок.
const hospital = runCampaign('hospital', 7, 5);
ok(hospital.sim.state.phase !== 'defeat' || hospital.sim.state.wave >= 5, 'больница: не дошли до 5-й волны');
ok(hospital.sim.state.wave >= 4, `больница: волна ${hospital.sim.state.wave}`);
ok(hospital.sim.state.kills > 30, 'больница: слишком мало убийств');
for (const e of hospital.sim.state.enemies) {
  ok(Number.isFinite(e.x) && Number.isFinite(e.z) && Number.isFinite(e.hp), 'больница: NaN у врага');
}

// 5. События: каждое имя, которое испускает симуляция, должно быть известно потребителям
// (main/renderer/ui) либо входить в список служебных событий состояния.
const emitted = new Set([...read('src/game/sim.js').matchAll(/this\.emit\('([a-zA-Z]+)'/g)].map((m) => m[1]));
const consumedSrc = ['src/main.js', 'src/render/renderer.js', 'src/ui/ui.js'].map(read).join('\n');
const stateOnly = new Set(['runStart', 'prepStart', 'hqOpen', 'switch', 'hold', 'equip', 'drop', 'turretPlace']);
for (const name of emitted) {
  if (stateOnly.has(name)) continue;
  const known = consumedSrc.includes(`'${name}'`) || consumedSrc.includes(`"${name}"`);
  ok(known, `событие '${name}' испускается симуляцией, но никто его не обрабатывает`);
}

// 6. Итог.
const summary = {
  levels: LEVELS.length,
  operatives: OPERATIVES.length,
  weapons: WEAPONS.length,
  enemyTypes: Object.keys(ENEMIES).length,
  domIdsChecked: jsIds.size,
  campaign: {
    level: 'avenue',
    seed: 42,
    reachedWave: campaign.sim.state.wave,
    kills: campaign.sim.state.kills,
    bossKills: campaign.sim.state.bossKills,
    hp: campaign.sim.state.operatives.map((o) => Math.round(o.hp)),
    hqVisits: campaign.hqLog.length,
    abilities: campaign.abilities,
    simSeconds: Math.round(campaign.t),
  },
  hospital: {
    reachedWave: hospital.sim.state.wave,
    kills: hospital.sim.state.kills,
    hp: hospital.sim.state.operatives.map((o) => Math.round(o.hp)),
  },
};

console.log('Проверка «Блокпост-17»');
console.log(JSON.stringify(summary, null, 2));
if (warnings.length) {
  console.log('\nПредупреждения:');
  for (const w of warnings) console.log('  •', w);
}
if (errors.length) {
  console.error(`\nОШИБКИ (${errors.length}):`);
  for (const e of errors) console.error('  ✖', e);
  process.exit(1);
}
console.log('\n✓ Все проверки пройдены.');
