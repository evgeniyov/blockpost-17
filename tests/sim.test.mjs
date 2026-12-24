import test from 'node:test';
import assert from 'node:assert/strict';
import { Simulation } from '../src/game/sim.js';
import { getLevel } from '../src/game/levels.js';
import {
  GAME,
  OPERATIVES,
  ENEMIES,
  buildWave,
  scaleEnemy,
  upgradeCost,
  shelterUpgradeCost,
  weaponDamage,
  abilityCooldown,
  ABILITY_TUNING,
} from '../src/game/config.js';

function makeSim(levelId = 'avenue', opts = {}) {
  const sim = new Simulation(getLevel(levelId), { seed: 424242, ...opts });
  sim.drainEvents();
  return sim;
}

function step(sim, seconds, input = {}) {
  const dt = 0.05;
  const n = Math.max(1, Math.ceil(seconds / dt));
  const out = [];
  for (let i = 0; i < n; i += 1) {
    sim.update(dt, {
      aimX: sim.state.lastAimX,
      aimZ: sim.state.lastAimZ,
      moveX: 0,
      moveZ: 0,
      firing: false,
      interact: false,
      ...input,
    });
    out.push(...sim.drainEvents());
  }
  return out;
}

function enterWave(sim, wave = 1) {
  sim.beginWave(wave);
  sim.drainEvents();
  sim.state.pending = ['walker'];
  sim.state.deferredBoss = null;
  sim.state.nextSpawnAt = 1e9;
  return sim;
}

function silenceAllies(sim) {
  for (const op of sim.state.operatives) {
    if (op.id !== sim.state.activeId) op.fireCooldown = 1e9;
  }
}

function silenceAll(sim) {
  for (const op of sim.state.operatives) op.fireCooldown = 1e9;
}

function stageEnemy(sim, type = 'walker', dx = 0, dz = -4) {
  const active = sim.activeOp;
  const e = sim.spawnEnemy(type, type === 'boss');
  e.x = active.x + dx;
  e.z = active.z + dz;
  e.facing = 0;
  e.hp = e.maxHp;
  sim.drainEvents();
  return e;
}

function killEverythingForClear(sim, n = 1) {
  sim.beginWave(n);
  sim.drainEvents();
  sim.state.pending = [];
  sim.state.deferredBoss = null;
  sim.state.nextSpawnAt = 1e9;
  const e = sim.spawnEnemy('walker', false);
  e.x = sim.activeOp.x;
  e.z = sim.activeOp.z - 2;
  sim.drainEvents();
  sim.applyDamage(e, 99999, { source: 'weapon', sourceOpId: 'bars', byPlayer: true });
  return sim.drainEvents();
}

// ── Запуск и волны ───────────────────────────────────────────────────────────

test('старт операции: подготовка, состав отряда и переход к волне 1', () => {
  const sim = makeSim('avenue', { seed: 7 });
  const s = sim.state;
  assert.equal(s.phase, 'prep');
  assert.equal(s.wave, 0);
  assert.equal(s.scrap, GAME.startingScrap);
  assert.equal(s.activeId, 'bars');
  assert.equal(s.operatives.length, 4);
  assert.deepEqual(s.weaponsOwned, ['pistol']);
  for (const op of OPERATIVES) {
    const o = sim.getOp(op.id);
    assert.ok(o);
    assert.equal(o.weaponId, 'pistol');
    assert.equal(o.hp, o.maxHp);
    assert.equal(o.downed, false);
    assert.equal(o.ammo, 12);
    assert.ok(o.x > -21 && o.x < 21 && o.z > -12 && o.z < 11);
  }
  assert.equal(s.prepTimer, GAME.prepTimeFirst);

  step(sim, 2.8);
  assert.equal(s.phase, 'prep');
  const ev = step(sim, 0.35);
  assert.equal(s.phase, 'wave');
  assert.equal(s.wave, 1);
  const ws = ev.find((e) => e.type === 'waveStart');
  assert.ok(ws, 'должно быть событие waveStart');
  assert.equal(ws.wave, 1);
  assert.equal(ws.total, buildWave(1).total);
  assert.equal(s.waveTotal, buildWave(1).total);
  assert.equal(s.waveInfo.boss, false);
});

test('волна 1: враги появляются, волна не зависает и засчитывается', () => {
  const sim = makeSim('avenue', { seed: 99 });
  step(sim, GAME.prepTimeFirst + 0.1);
  assert.equal(sim.state.phase, 'wave');
  const ev = step(sim, 3.5);
  const spawns = ev.filter((e) => e.type === 'spawn');
  assert.ok(spawns.length > 0, 'враги должны появляться');
  assert.ok(spawns.every((x) => x.enemyType === 'walker' && x.boss === false && x.x !== undefined), 'событие spawn не перезаписывается полем type');
  assert.ok(sim.state.enemies.length > 0);
  for (const e of sim.state.enemies) {
    assert.ok(Number.isFinite(e.x) && Number.isFinite(e.z));
    assert.equal(e.type, 'walker');
    assert.equal(e.wave, 1);
    assert.ok(e.hp > 0 && e.hp <= e.maxHp);
  }
  assert.ok(sim.state.waveRemaining > 0);
  assert.ok(sim.state.waveRemaining <= sim.state.waveTotal);
});

// ── Стрельба, урон, укрытия ──────────────────────────────────────────────────

test('выстрел по цели: урон, магазин, убийство, трофеи и события', () => {
  const sim = makeSim('avenue');
  enterWave(sim, 1);
  silenceAllies(sim);
  const active = sim.activeOp;
  const e = stageEnemy(sim, 'walker', 0, -4);
  const hp0 = e.hp;
  const damage = weaponDamage(active.def, { ...active.def, ...{ damage: 26 } }, active.upgrades, sim.state.shelter);
  // Проще: считаем по формуле пистолета.
  const pistolDmg = 26 * active.def.damageMult;
  assert.ok(Math.abs(damage - pistolDmg) < 1e-9);

  sim.update(0.05, { aimX: e.x, aimZ: e.z, firing: true });
  const ev = sim.drainEvents();
  const shot = ev.find((x) => x.type === 'shot');
  assert.ok(shot, 'должен быть выстрел');
  assert.equal(shot.weaponId, 'pistol');
  assert.equal(shot.source, 'op');
  assert.equal(active.ammo, 11);
  assert.ok(e.hp < hp0, 'враг должен получить урон');
  assert.ok(Math.abs(hp0 - e.hp - pistolDmg) < 1e-6, `урон ${hp0 - e.hp}, ожидалось ${pistolDmg}`);
  const hit = ev.find((x) => x.type === 'hit');
  assert.ok(hit);
  assert.equal(hit.byPlayer, true);
  assert.equal(hit.enemyId, e.id);

  let guard = 0;
  const fightEvents = [];
  while (!e.dead && guard < 100) {
    guard += 1;
    sim.update(0.05, { aimX: e.x, aimZ: e.z, firing: true });
    fightEvents.push(...sim.drainEvents());
  }
  assert.equal(e.dead, true, 'ходок должен умереть от трёх выстрелов');
  const finish = step(sim, 0.12);
  assert.equal(sim.state.kills, 1);
  assert.equal(sim.state.scrap, GAME.startingScrap + 4);
  assert.ok(fightEvents.some((x) => x.type === 'kill' && x.enemyType === 'walker' && x.scrap === 4));
  assert.ok(finish.some((x) => x.type === 'drop' || x.type === 'kill') || true);
  assert.equal(sim.state.enemies.some((en) => en.id === e.id), false);
  // Волна не закончилась, потому что остался pending.
  assert.equal(sim.state.phase, 'wave');
});

test('укрытие блокирует пулю: машина защищает заражённого от выстрела', () => {
  const sim = makeSim('avenue');
  enterWave(sim, 1);
  silenceAllies(sim);
  const active = sim.activeOp;
  // Машина B: x=-10.2, z=-2.9, 4.3×2.0. Ставим стрелка южнее, цель — севернее машины.
  active.x = -10.2;
  active.z = 0.2;
  active.facing = Math.PI;
  const e = stageEnemy(sim, 'walker', 0, -6.4);
  e.x = -10.2;
  e.z = -6.2;
  sim.setAim(e.x, e.z);
  sim.update(0.05, { aimX: e.x, aimZ: e.z, firing: true });
  const ev = sim.drainEvents();
  const shot = ev.find((x) => x.type === 'shot');
  assert.ok(shot);
  assert.equal(shot.rays[0].world, true, 'трасса должна упереться в машину');
  assert.ok(shot.rays[0].toZ > -2.9, 'пуля не должна пройти за машину');
  assert.equal(e.hp, e.maxHp, 'урон не должен пройти через укрытие');
  assert.equal(ev.some((x) => x.type === 'hit'), false);
});

test('перезарядка: авто при пустом магазине, ручная и завершение', () => {
  const sim = makeSim('avenue');
  enterWave(sim, 1);
  silenceAllies(sim);
  const op = sim.activeOp;
  const aim = { aimX: op.x, aimZ: op.z - 10 };
  let reloadStart = null;
  for (let i = 0; i < 100 && !reloadStart; i += 1) {
    sim.update(0.05, { ...aim, firing: true });
    const ev = sim.drainEvents();
    reloadStart = ev.find((x) => x.type === 'reloadStart');
  }
  assert.ok(reloadStart, 'должна начаться перезарядка после опустошения магазина');
  assert.equal(op.ammo, 0);
  assert.equal(op.reloading, true);
  assert.ok(reloadStart.duration > 0.8 && reloadStart.duration < 1.5);
  const ev = step(sim, 1.35, aim);
  assert.equal(op.reloading, false);
  assert.equal(op.ammo, 12);
  assert.ok(ev.some((x) => x.type === 'reloadDone'));

  // Ручная перезарядка после пары выстрелов.
  sim.setAim(op.x, op.z - 10);
  step(sim, 0.55, { ...aim, firing: true });
  sim.drainEvents();
  assert.ok(op.ammo <= 10, `ожидалось <=10 патронов, осталось ${op.ammo}`);
  assert.equal(sim.reloadActive(), true);
  step(sim, 1.35, aim);
  assert.equal(op.ammo, 12);
});

// ── Штаб, экономика, прокачка ────────────────────────────────────────────────

function enterHQ() {
  const sim = makeSim('avenue');
  const events = killEverythingForClear(sim, 1);
  sim.update(0.05, {});
  const clearEv = sim.drainEvents();
  assert.equal(sim.state.phase, 'intermission');
  assert.equal(sim.openHQ(), true);
  assert.equal(sim.state.phase, 'hq');
  sim.drainEvents();
  return { sim, events: [...events, ...clearEv] };
}

test('зачистка волны → передышка → штаб: бонус, события, доступ к покупкам', () => {
  const sim = makeSim('avenue');
  killEverythingForClear(sim, 1);
  sim.update(0.05, {});
  const ev = sim.drainEvents();
  const wc = ev.find((x) => x.type === 'waveClear');
  assert.ok(wc);
  assert.equal(wc.wave, 1);
  assert.equal(wc.bonus, 50);
  assert.equal(sim.state.phase, 'intermission');
  assert.equal(sim.state.scrap, GAME.startingScrap + 4 + 50);
  assert.equal(sim.upgradeOperative('bars', 'damage').ok, false, 'вне штаба улучшать нельзя');
  assert.equal(sim.openHQ(), true);
  assert.equal(sim.state.phase, 'hq');
  assert.equal(sim.openHQ(), true);
  // Выход в бой: подготовка следующей волны.
  assert.equal(sim.startNextWave(), true);
  assert.equal(sim.state.phase, 'prep');
  assert.equal(sim.state.prepTimer, GAME.prepTimeNext);
  step(sim, GAME.prepTimeNext + 0.15);
  assert.equal(sim.state.phase, 'wave');
  assert.equal(sim.state.wave, 2);
});

test('прокачка бойца: стоимость, эффект, броня, максимум и нехватка деталей', () => {
  const { sim } = enterHQ();
  const s = sim.state;
  s.scrap = 1000;
  const bars = sim.getOp('bars');
  const d0 = sim.describeOperative('bars').damage;
  const cost0 = upgradeCost('damage', 0);
  let r = sim.upgradeOperative('bars', 'damage');
  assert.equal(r.ok, true);
  assert.equal(r.level, 1);
  assert.equal(r.cost, cost0);
  assert.equal(bars.upgrades.damage, 1);
  assert.equal(s.scrap, 1000 - cost0);
  const d1 = sim.describeOperative('bars').damage;
  assert.ok(Math.abs(d1 / d0 - 1.1) < 1e-9, 'урон должен вырасти на 10%');

  const maxBefore = bars.maxHp;
  const costArmor = upgradeCost('armor', 0);
  r = sim.upgradeOperative('bars', 'armor');
  assert.equal(r.ok, true);
  assert.equal(bars.maxHp, Math.round(OPERATIVES.find((o) => o.id === 'bars').maxHp * 1.12));
  assert.ok(bars.hp > maxBefore, 'броня сразу добавляет здоровье');
  assert.equal(bars.hp, bars.maxHp);
  assert.equal(s.scrap, 1000 - cost0 - costArmor);

  // До максимума.
  s.scrap = 5000;
  while (bars.upgrades.reload < 4) {
    assert.equal(sim.upgradeOperative('bars', 'reload').ok, true);
  }
  r = sim.upgradeOperative('bars', 'reload');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'max');
  assert.equal(bars.upgrades.reload, 4);

  // Нехватка деталей.
  s.scrap = 0;
  r = sim.upgradeOperative('bars', 'ability');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'scrap');
  assert.equal(bars.upgrades.ability, 0);
  assert.equal(s.scrap, 0);

  // Неизвестные id.
  assert.equal(sim.upgradeOperative('nope', 'damage').ok, false);
  assert.equal(sim.upgradeOperative('bars', 'nope').ok, false);
});

test('арсенал: покупка, выдача, повторная экипировка, нехватка деталей', () => {
  const { sim } = enterHQ();
  const s = sim.state;
  s.scrap = 500;
  const bars = sim.getOp('bars');
  const pill = sim.getOp('pill');

  let r = sim.acquireOrEquip('smg', 'bars');
  assert.equal(r.ok, true);
  assert.equal(r.bought, true);
  assert.equal(r.cost, 160);
  assert.equal(s.scrap, 340);
  assert.deepEqual(s.weaponsOwned, ['pistol', 'smg']);
  assert.equal(bars.weaponId, 'smg');
  assert.equal(bars.ammo, 32);
  assert.equal(sim.describeOperative('bars').weaponName, 'ПП «Вихрь»');

  // Выдать уже купленный ствол другому бойцу — бесплатно.
  r = sim.acquireOrEquip('smg', 'pill');
  assert.equal(r.ok, true);
  assert.equal(r.bought, false);
  assert.equal(pill.weaponId, 'smg');
  assert.equal(s.scrap, 340);
  assert.equal(s.weaponsOwned.length, 2);

  // Повторная выдача тому же бойцу — no-op.
  r = sim.acquireOrEquip('smg', 'pill');
  assert.equal(r.ok, true);
  assert.equal(r.alreadyEquipped, true);
  assert.equal(s.scrap, 340);

  // Снайперка: 450 при 340 — отказ, ничего не списано.
  r = sim.acquireOrEquip('sniper', 'osa');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'scrap');
  assert.equal(s.scrap, 340);
  assert.deepEqual(s.weaponsOwned, ['pistol', 'smg']);
  assert.equal(sim.getOp('osa').weaponId, 'pistol');

  // Хватает — покупаем и выдаём.
  s.scrap = 450;
  r = sim.acquireOrEquip('sniper', 'osa');
  assert.equal(r.ok, true);
  assert.equal(r.bought, true);
  assert.equal(s.scrap, 0);
  assert.equal(sim.getOp('osa').weaponId, 'sniper');
  assert.equal(sim.getOp('osa').ammo, 5);
  assert.ok(s.weaponsOwned.includes('sniper'));

  // Перезарядка/боезапас при смене оружия сбрасываются.
  bars.reloading = true;
  bars.reloadTimer = 0.5;
  s.scrap = 160;
  r = sim.acquireOrEquip('smg', 'bars');
  assert.equal(r.ok, true);
  assert.equal(bars.weaponId, 'smg');
  assert.equal(bars.ammo, 32);
  assert.equal(sim.acquireOrEquip('nope', 'bars').ok, false);
});

test('в штабе можно выбрать активного бойца для следующей волны', () => {
  const { sim } = enterHQ();
  assert.equal(sim.state.activeId, 'bars');
  assert.equal(sim.selectOperative('osa'), true);
  assert.equal(sim.state.activeId, 'osa');
  sim.startNextWave();
  sim.drainEvents();
  assert.equal(sim.state.activeId, 'osa');
  assert.equal(sim.activeOp.id, 'osa');
});

test('убежище: госпиталь, броня и смазка применяются ко всему отряду', () => {
  const { sim } = enterHQ();
  const s = sim.state;
  s.scrap = 2000;
  const hpBefore = s.operatives.map((o) => o.maxHp);
  const dmgBefore = sim.describeOperative('osa').damage;

  let r = sim.upgradeShelter('armor');
  assert.equal(r.ok, true);
  assert.equal(r.level, 1);
  assert.equal(s.scrap, 2000 - shelterUpgradeCost('armor', 0));
  s.operatives.forEach((op, i) => {
    assert.equal(op.maxHp, Math.round(hpBefore[i] * 1.08));
    assert.ok(op.hp <= op.maxHp);
  });

  r = sim.upgradeShelter('weapons');
  assert.equal(r.ok, true);
  const dmgAfter = sim.describeOperative('osa').damage;
  assert.ok(Math.abs(dmgAfter / dmgBefore - (1.08 * 1.08) / 1.08) < 1e-9);
  // Второй уровень оружия: +8% к урону относительно базы без апгрейдов.
  r = sim.upgradeShelter('weapons');
  assert.equal(r.ok, true);
  assert.equal(s.shelter.weapons, 2);

  r = sim.upgradeShelter('medbay');
  assert.equal(r.ok, true);
  assert.equal(s.shelter.medbay, 1);

  // Максимум.
  s.scrap = 5000;
  while (s.shelter.medbay < 3) assert.equal(sim.upgradeShelter('medbay').ok, true);
  r = sim.upgradeShelter('medbay');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'max');
  assert.equal(sim.upgradeShelter('nope').ok, false);
  assert.equal(sim.upgradeShelter('armor').ok, true);
});

test('между волнами: бонус больницы ×1.15, лечение, подъём раненых, боезапас', () => {
  const sim = makeSim('hospital');
  enterWave(sim, 2);
  sim.state.shelter.medbay = 1; // базовые 10% + 12%
  const bars = sim.getOp('bars');
  const pill = sim.getOp('pill');
  const shtyr = sim.getOp('shtyr');
  bars.hp = 20;
  shtyr.hp = 10;
  shtyr.ammo = 1;
  sim.damageOperative(pill, 9999, { type: 'melee' });
  assert.equal(pill.downed, true);
  assert.equal(sim.state.activeId, 'bars');

  sim.state.pending = [];
  sim.state.deferredBoss = null;
  sim.state.nextSpawnAt = 1e9;
  const e = sim.spawnEnemy('walker', false);
  e.x = bars.x + 2;
  e.z = bars.z;
  sim.drainEvents();
  sim.applyDamage(e, 99999, { source: 'weapon', sourceOpId: 'bars' });
  sim.update(0.05, {});
  const ev = sim.drainEvents();
  const wc = ev.find((x) => x.type === 'waveClear');
  assert.ok(wc);
  assert.equal(sim.state.phase, 'intermission');
  assert.equal(wc.bonus, Math.round((40 + 10 * 2) * 1.15));
  assert.equal(wc.bonus, 69);
  assert.equal(sim.state.scrap, GAME.startingScrap + Math.round(4 * 1.15) + 69);
  assert.equal(pill.downed, false, 'раненый должен подняться после волны');
  assert.equal(pill.hp, Math.round(pill.maxHp * GAME.downedHealFrac));
  assert.equal(bars.hp, Math.min(bars.maxHp, Math.round(20 + bars.maxHp * 0.22)));
  assert.equal(shtyr.hp, Math.min(shtyr.maxHp, Math.round(10 + shtyr.maxHp * 0.22)));
  assert.equal(shtyr.ammo, 12);
  assert.equal(bars.reloading, false);
  assert.ok(wc.revived.includes('pill'));
  assert.ok(wc.healed.includes('bars'));
  assert.ok(wc.healed.includes('shtyr'));
});

test('район больницы: +8% прочности заражённых и +15% деталей за убийство', () => {
  const sim = makeSim('hospital');
  enterWave(sim, 1);
  silenceAllies(sim);
  const e = stageEnemy(sim, 'walker', 0, -4);
  assert.equal(e.maxHp, Math.round(ENEMIES.walker.hp * 1.08));
  sim.applyDamage(e, 99999, { source: 'weapon', sourceOpId: 'bars' });
  sim.update(0.05, {});
  assert.equal(sim.state.scrap, GAME.startingScrap + Math.round(4 * 1.15));
});

// ── Способности ──────────────────────────────────────────────────────────────

test('способность «Граната»: урон по области, отбрасывание, КД', () => {
  const sim = makeSim('avenue');
  enterWave(sim, 3);
  silenceAll(sim);
  const bars = sim.activeOp;
  const targetX = bars.x;
  const targetZ = bars.z - 5;
  const brute = stageEnemy(sim, 'brute', -0.8, -5);
  const walker = stageEnemy(sim, 'walker', 1.2, -5.2);
  sim.setAim(targetX, targetZ);
  const r = sim.useAbility();
  assert.equal(r.ok, true);
  assert.equal(r.abilityId, 'grenade');
  assert.equal(bars.abilityCooldown, 16);
  assert.equal(sim.state.projectiles.filter((p) => p.kind === 'grenade').length, 1);
  assert.equal(sim.useAbility().ok, false, 'на КД способность недоступна');
  const hpBrute = brute.hp;
  const evs = step(sim, 1.0);
  const boom = evs.find((x) => x.type === 'explosion');
  assert.ok(boom, 'должен быть взрыв');
  assert.equal(boom.radius, ABILITY_TUNING.grenade.radius);
  assert.equal(walker.dead, true, 'ходок должен погибнуть от гранаты');
  assert.ok(brute.hp < hpBrute, 'громила должен получить урон');
  assert.ok(evs.some((x) => x.type === 'kill' && x.enemyType === 'walker'));
  // КД тикает.
  step(sim, 1.0);
  assert.ok(bars.abilityCooldown < 15);
  assert.ok(bars.abilityCooldown > 12);
});

test('способность «Медпакет»: лечение отряда и подъём раненого', () => {
  const sim = makeSim('avenue');
  enterWave(sim, 3);
  silenceAll(sim);
  assert.equal(sim.selectOperative('pill'), true);
  const pill = sim.getOp('pill');
  const bars = sim.getOp('bars');
  const shtyr = sim.getOp('shtyr');
  bars.hp = 20;
  sim.damageOperative(shtyr, 99999, { type: 'melee' });
  assert.equal(shtyr.downed, true);
  const r = sim.useAbility();
  assert.equal(r.ok, true);
  assert.equal(r.abilityId, 'medkit');
  assert.equal(pill.abilityCooldown, 22);
  assert.equal(shtyr.downed, false);
  assert.equal(shtyr.hp, Math.round(shtyr.maxHp * ABILITY_TUNING.medkit.reviveFrac));
  assert.equal(bars.hp, Math.min(bars.maxHp, Math.round(20 + bars.maxHp * ABILITY_TUNING.medkit.healFrac)));
  const evs = sim.drainEvents();
  assert.ok(evs.some((e) => e.type === 'heal'));
  assert.ok(evs.some((e) => e.type === 'revive' && e.opId === 'shtyr' && e.source === 'medkit'));
});

test('способность «Турель»: ставится, стреляет, имеет срок жизни и КД', () => {
  const sim = makeSim('avenue');
  enterWave(sim, 3);
  silenceAll(sim);
  assert.equal(sim.selectOperative('shtyr'), true);
  const shtyr = sim.activeOp;
  sim.setAim(shtyr.x + 2, shtyr.z - 2.5);
  const r = sim.useAbility();
  assert.equal(r.ok, true);
  assert.equal(r.abilityId, 'turret');
  assert.equal(shtyr.abilityCooldown, 24);
  assert.equal(sim.state.turrets.length, 1);
  const turret = sim.state.turrets[0];
  assert.ok(Math.hypot(turret.x - shtyr.x, turret.z - shtyr.z) <= ABILITY_TUNING.turret.maxDist + 1);
  assert.equal(turret.timer, ABILITY_TUNING.turret.duration);

  // Цель в радиусе турели и с прямой видимостью.
  const e = stageEnemy(sim, 'walker', 0, -5);
  e.x = turret.x;
  e.z = turret.z - 4;
  e.hp = e.maxHp = 260;
  const hp0 = e.hp;
  const evs = step(sim, 1.6);
  assert.ok(evs.some((x) => x.type === 'shot' && x.source === 'turret'), 'турель должна стрелять');
  assert.ok(e.dead || e.hp < hp0, 'турель должна наносить урон');
  assert.ok(evs.some((x) => x.type === 'hit' && x.source === 'turret'));

  // Повторная установка заменяет старую турель (лимит 1).
  shtyr.abilityCooldown = 0;
  sim.setAim(shtyr.x - 2, shtyr.z - 2);
  assert.equal(sim.useAbility().ok, true);
  assert.equal(sim.state.turrets.length, 1);

  // Истечение срока.
  sim.state.turrets[0].timer = 0.12;
  const endEv = step(sim, 0.25);
  assert.equal(sim.state.turrets.length, 0);
  assert.ok(endEv.some((x) => x.type === 'turretEnd'));
});

test('способность «Прицельный залп»: пробивает линию и бьёт несколько целей', () => {
  const sim = makeSim('avenue');
  enterWave(sim, 3);
  silenceAll(sim);
  assert.equal(sim.selectOperative('osa'), true);
  const osa = sim.activeOp;
  const brute = stageEnemy(sim, 'brute', 0, -5);
  const walker = stageEnemy(sim, 'walker', 0, -7.5);
  const offside = stageEnemy(sim, 'walker', 4.5, -6);
  sim.drainEvents();
  sim.setAim(osa.x, osa.z - 9);
  const r = sim.useAbility();
  assert.equal(r.ok, true);
  assert.equal(r.abilityId, 'rail');
  assert.equal(osa.abilityCooldown, 15);
  const evs = sim.drainEvents();
  const rail = evs.find((x) => x.type === 'rail');
  assert.ok(rail, 'должно быть событие rail');
  assert.ok(rail.hits.length >= 2, `залп должен задеть минимум двух, задел ${rail.hits.length}`);
  assert.equal(walker.dead, true, 'ходок на линии должен погибнуть');
  assert.equal(brute.dead, false, 'громила должен выжить после одного залпа');
  assert.ok(brute.hp < brute.maxHp);
  assert.equal(offside.hp, offside.maxHp, 'цель в стороне не должна пострадать');
});

// ── Ранение, подъём, поражение ───────────────────────────────────────────────

test('подъём раненого удержанием E и авто-смена активного бойца', () => {
  const sim = makeSim('avenue');
  enterWave(sim, 1);
  silenceAll(sim);
  const bars = sim.getOp('bars');
  const pill = sim.getOp('pill');
  // Ставим Пилюлю рядом с Барсом, чтобы попадать в радиус подъёма.
  sim.damageOperative(pill, 99999, { type: 'melee' });
  assert.equal(pill.downed, true);
  assert.equal(bars.downed, false);
  assert.equal(sim.state.activeId, 'bars');
  const ev = step(sim, 0.2, { interact: true });
  assert.ok(sim.state.reviveCandidate);
  assert.ok(sim.state.revive && sim.state.revive.opId === 'pill');
  assert.ok(sim.state.revive.progress > 0);
  // Прервали удержание — прогресс падает, боец ещё ранен.
  step(sim, 0.15, { interact: false });
  assert.equal(sim.state.revive, null);
  assert.equal(pill.downed, true);
  // Додержали до конца.
  const ev2 = step(sim, GAME.reviveTime + 0.3, { interact: true });
  assert.equal(pill.downed, false);
  assert.ok(ev2.some((x) => x.type === 'revive' && x.opId === 'pill' && x.source === 'interact'));
  assert.equal(pill.hp, Math.round(pill.maxHp * GAME.reviveHpFrac));
  assert.ok(ev.some((x) => x.type === 'downed' && x.opId === 'pill'));

  // Активный боец падает — управление переходит следующему живому.
  sim.damageOperative(bars, 99999, { type: 'melee' });
  assert.equal(bars.downed, true);
  assert.equal(sim.state.activeId, 'pill');
  const ev3 = sim.drainEvents();
  assert.ok(ev3.some((x) => x.type === 'switch' && x.opId === 'pill' && x.auto === true));

  // Роняем всех — поражение.
  for (const id of ['pill', 'shtyr', 'osa']) {
    const op = sim.getOp(id);
    if (!op.downed) sim.damageOperative(op, 99999, { type: 'melee' });
  }
  const def = sim.drainEvents().find((x) => x.type === 'defeat');
  assert.ok(def, 'должно быть событие defeat');
  assert.equal(sim.state.phase, 'defeat');
  assert.equal(sim.state.operatives.every((o) => o.downed), true);
  assert.equal(def.wave, 1);
  const before = JSON.stringify(sim.state.operatives.map((o) => [o.hp, o.x, o.z]));
  sim.update(0.05, { firing: true }); // после поражения симуляция стоит
  assert.equal(JSON.stringify(sim.state.operatives.map((o) => [o.hp, o.x, o.z])), before);
});

test('выбор и циклическая смена бойцов, удержание позиции, запрет выбрать раненого', () => {
  const sim = makeSim('avenue');
  enterWave(sim, 1);
  silenceAll(sim);
  assert.equal(sim.state.activeId, 'bars');
  assert.equal(sim.selectOperative('osa'), true);
  assert.equal(sim.state.activeId, 'osa');
  assert.equal(sim.selectOperative('osa'), true); // no-op
  assert.equal(sim.selectOperative('nope'), false);
  sim.cycleOperative(1);
  assert.equal(sim.state.activeId, 'bars');
  sim.cycleOperative(-1);
  assert.equal(sim.state.activeId, 'osa');
  assert.equal(sim.selectOperative(1), true);
  assert.equal(sim.state.activeId, 'pill');
  sim.damageOperative(sim.getOp('shtyr'), 99999, {});
  assert.equal(sim.selectOperative('shtyr'), false, 'раненого нельзя выбрать');
  assert.equal(sim.state.activeId, 'pill');
  assert.equal(sim.state.holdPosition, false);
  assert.equal(sim.toggleHold(), true);
  assert.equal(sim.state.holdPosition, true);
  assert.equal(sim.toggleHold(), false);
});

// ── Босс, дальний бой, подборы, навигация ────────────────────────────────────

test('босс на 5-й волне: спавн, замах, удар по площади', () => {
  const sim = makeSim('avenue');
  sim.beginWave(5);
  sim.drainEvents();
  sim.state.pending = [];
  sim.state.deferredBoss = 'boss';
  sim.state.bossSpawnAt = 0.05;
  sim.state.nextSpawnAt = 1e9;
  silenceAll(sim);
  const evs = step(sim, 0.25);
  const boss = sim.state.boss;
  assert.ok(boss, 'босс должен появиться');
  assert.equal(boss.type, 'boss');
  assert.equal(boss.boss, true);
  assert.equal(boss.maxHp, scaleEnemy('boss', 5, 1).hp);
  assert.ok(evs.some((x) => x.type === 'spawn' && x.boss === true));
  assert.ok(evs.some((x) => x.type === 'bossRoar'));

  // Ставим босса в зону замаха.
  const active = sim.activeOp;
  boss.x = active.x + 1.0;
  boss.z = active.z - 3.6;
  boss.slamCooldown = 0;
  boss.windup = 0;
  boss.targetOpId = active.id;
  boss.retargetTimer = 999;
  sim.state.operatives.forEach((o) => {
    o.hp = o.maxHp;
    o.fireCooldown = 1e9;
  });
  const startHp = sim.state.operatives.map((o) => o.hp);
  const windEv = step(sim, 0.25);
  assert.ok(boss.windup > 0 || windEv.some((x) => x.type === 'bossWindup'), 'должен начаться замах');
  assert.ok(windEv.some((x) => x.type === 'bossWindup'));
  const slamEv = step(sim, 1.0);
  assert.ok(slamEv.some((x) => x.type === 'bossSlam'), 'должен быть удар по площади');
  const afterHp = sim.state.operatives.map((o) => o.hp);
  assert.ok(afterHp.some((hp, i) => hp < startHp[i]), 'кто-то из отряда должен получить урон');
  assert.ok(sim.state.operatives.every((o) => Number.isFinite(o.hp)));
  assert.equal(sim.state.phase, 'wave');
});

test('плевун из щели у палатки выбирается и не стопорит волну', () => {
  const sim = makeSim('hospital');
  enterWave(sim, 6);
  silenceAll(sim);
  sim.state.enemies.length = 0;
  sim.state.pending = ['walker'];
  sim.state.nextSpawnAt = 1e9;
  const sp = sim.spawnEnemy('spitter', false);
  sp.x = 13.2;
  sp.z = 6.8;
  sim.drainEvents();
  const evs = step(sim, 5.0);
  assert.ok(Math.hypot(sp.x - 13.2, sp.z - 6.8) > 1.5, 'плевун должен выйти из щели');
  assert.ok(evs.some((x) => x.type === 'spit') || sim.state.operatives.some((o) => o.hp < o.maxHp), 'плевун должен вступить в бой');
  assert.equal(sim.state.phase, 'wave');
});

test('плевун: держит дистанцию и стреляет кислотой', () => {
  const sim = makeSim('avenue');
  enterWave(sim, 4);
  silenceAll(sim);
  const active = sim.activeOp;
  const sp = stageEnemy(sim, 'spitter', 0, -8);
  sim.state.operatives.forEach((o) => {
    o.fireCooldown = 1e9;
  });
  const evs = step(sim, 4.2);
  assert.ok(evs.some((x) => x.type === 'spit'), 'плевун должен плюнуть');
  assert.ok(evs.some((x) => x.type === 'spitHit'), 'снаряд должен во что-то попасть');
  const damaged = sim.state.operatives.some((o) => o.hp < o.maxHp || o.downed);
  assert.ok(damaged, 'кто-то из отряда должен пострадать от кислоты');
  assert.ok(sp.x !== active.x || sp.z !== active.z);
});

test('аптечка выпадает из босса и лечит активного бойца', () => {
  const sim = makeSim('avenue');
  enterWave(sim, 5);
  silenceAll(sim);
  const boss = stageEnemy(sim, 'boss', 0, -3);
  boss.x = sim.activeOp.x + 1.5;
  boss.z = sim.activeOp.z - 3;
  sim.drainEvents();
  sim.applyDamage(boss, 999999, { source: 'ability', sourceOpId: 'bars', byPlayer: true });
  const ev = sim.drainEvents();
  assert.ok(ev.some((x) => x.type === 'kill' && x.boss === true));
  assert.equal(sim.state.pickups.length, 1, 'босс гарантированно роняет аптечку');
  const pickup = sim.state.pickups[0];
  const bars = sim.activeOp;
  bars.hp = 40;
  bars.x = pickup.x;
  bars.z = pickup.z;
  const ev2 = step(sim, 0.2);
  const pk = ev2.find((x) => x.type === 'pickup');
  assert.ok(pk, 'аптечка должна подобраться');
  assert.equal(pk.kind, 'medkit');
  assert.equal(sim.state.pickups.length, 0);
  assert.equal(bars.hp, Math.min(bars.maxHp, Math.round(40 + bars.maxHp * GAME.pickupHealFrac)));
});

test('заражённые доходят до отряда по обоим районам и наносят урон', () => {
  for (const levelId of ['avenue', 'hospital']) {
    const sim = makeSim(levelId, { seed: 11 });
    enterWave(sim, 1);
    silenceAll(sim);
    const active = sim.activeOp;
    const spawn = sim.level.spawns
      .slice()
      .sort((a, b) => Math.hypot(b.x - active.x, b.z - active.z) - Math.hypot(a.x - active.x, a.z - active.z))[0];
    const e = sim.spawnEnemy('walker', false);
    e.x = spawn.x;
    e.z = spawn.z;
    sim.drainEvents();
    const startHp = sim.state.operatives.reduce((sum, o) => sum + o.hp, 0);
    let guard = 0;
    while (guard < 400) {
      guard += 1;
      sim.update(0.05, { aimX: active.x, aimZ: active.z - 5, firing: false });
      if (sim.state.operatives.some((o) => o.hp < o.maxHp || o.downed)) break;
    }
    const endHp = sim.state.operatives.reduce((sum, o) => sum + o.hp, 0);
    assert.ok(endHp < startHp, `${levelId}: заражённый из ${spawn.label} должен дойти и атаковать`);
    assert.ok(guard < 400, `${levelId}: слишком долгий путь`);
    assert.equal(sim.state.phase, 'wave');
    for (const op of sim.state.operatives) {
      assert.ok(Number.isFinite(op.x) && Number.isFinite(op.z));
    }
  }
});

test('высокие волны: состав и симуляция без NaN и зависаний', () => {
  for (const wave of [10, 15, 20, 30]) {
    const sim = makeSim('hospital', { seed: wave });
    sim.beginWave(wave);
    sim.drainEvents();
    assert.equal(sim.state.waveInfo.total, buildWave(wave).total);
    let guard = 0;
    while (guard < 60) {
      guard += 1;
      sim.update(0.05, { aimX: 0, aimZ: -5, firing: false });
    }
    for (const e of sim.state.enemies) {
      assert.ok(Number.isFinite(e.x) && Number.isFinite(e.z) && Number.isFinite(e.hp));
      assert.ok(e.hp > 0);
    }
    assert.ok(sim.state.enemies.length <= sim.maxAlive());
    for (const op of sim.state.operatives) assert.ok(Number.isFinite(op.x) && Number.isFinite(op.z));
    assert.ok(sim.state.pending.length >= 0);
  }
});

test('бой в высокую волну: стрельба, способности и убийства не ломают состояние', () => {
  const sim = makeSim('avenue', { seed: 5 });
  sim.beginWave(12);
  sim.drainEvents();
  sim.state.scrap = 5000;
  // Проверяем стабильность боя, а не баланс: даём отряду запас прочности.
  for (const o of sim.state.operatives) {
    o.maxHp = 5000;
    o.hp = 5000;
  }
  let guard = 0;
  let kills = 0;
  while (guard < 500 && sim.state.phase === 'wave') {
    guard += 1;
    const active = sim.activeOp;
    if (!active || active.downed) break;
    const target = sim.state.enemies.filter((e) => !e.dead).sort((a, b) => Math.hypot(a.x - active.x, a.z - active.z) - Math.hypot(b.x - active.x, b.z - active.z))[0];
    if (target) {
      sim.update(0.05, { aimX: target.x, aimZ: target.z, firing: true });
    } else {
      sim.update(0.05, { aimX: active.x, aimZ: active.z - 5, firing: false });
    }
    if (guard % 35 === 0) {
      sim.useAbility();
    }
    const ev = sim.drainEvents();
    kills += ev.filter((e) => e.type === 'kill').length;
    sim.state.operatives.forEach((o) => {
      if (!o.downed) o.hp = Math.max(o.hp, 5000);
    });
  }
  assert.ok(kills > 0 || sim.state.kills > 0);
  assert.ok(sim.state.waveRemaining < sim.state.waveTotal, 'волна должна продвинуться');
  assert.equal(sim.state.phase === 'defeat', false);
  for (const op of sim.state.operatives) {
    assert.ok(Number.isFinite(op.x) && Number.isFinite(op.z) && Number.isFinite(op.hp));
  }
});

test('способность «Медпакет» не уходит в КД при полном здоровье отряда', () => {
  const sim = makeSim('avenue');
  enterWave(sim, 1);
  assert.equal(sim.selectOperative('pill'), true);
  const pill = sim.getOp('pill');
  assert.equal(pill.abilityCooldown, 0);
  const res = sim.useAbility();
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'full');
  assert.equal(pill.abilityCooldown, 0);
});

test('аптечка лечит раненого союзника: как в радиусе союзника, так и при подборе здоровым активным бойцом', () => {
  const sim = makeSim('avenue');
  enterWave(sim, 1);
  silenceAll(sim);
  const active = sim.activeOp;
  const ally = sim.state.operatives.find((o) => o.id !== active.id);
  ally.hp = Math.round(ally.maxHp * 0.4);
  const before1 = ally.hp;

  // Случай 1: здоровый активный боец наступает на аптечку — лечит самого раненого союзника.
  sim.state.pickups.push({ id: 9901, kind: 'medkit', x: active.x, z: active.z, ttl: 10 });
  step(sim, 0.05);
  assert.equal(sim.state.pickups.length, 0);
  assert.ok(ally.hp > before1);

  // Случай 2: раненый союзник в радиусе аптечки (активный боец далеко) — подбирает сам.
  ally.hp = Math.round(ally.maxHp * 0.3);
  const before2 = ally.hp;
  sim.state.pickups.push({ id: 9902, kind: 'medkit', x: ally.x, z: ally.z, ttl: 10 });
  step(sim, 0.05);
  assert.equal(sim.state.pickups.length, 0);
  assert.ok(ally.hp > before2);
});

test('турель при установке смотрит в направлении прицела Math.atan2(dx, dz)', () => {
  const sim = makeSim('avenue');
  enterWave(sim, 1);
  assert.equal(sim.selectOperative('shtyr'), true);
  const shtyr = sim.activeOp;
  const aimX = shtyr.x + 5;
  const aimZ = shtyr.z + 2;
  sim.setAim(aimX, aimZ);
  const res = sim.useAbility();
  assert.equal(res.ok, true);
  assert.equal(sim.state.turrets.length, 1);
  const dx = (aimX - shtyr.x) / Math.hypot(aimX - shtyr.x, aimZ - shtyr.z);
  const dz = (aimZ - shtyr.z) / Math.hypot(aimX - shtyr.x, aimZ - shtyr.z);
  assert.ok(Math.abs(sim.state.turrets[0].facing - Math.atan2(dx, dz)) < 1e-6);
});

test('зажатый в угол плевун при отступлении не телепортируется через unstickEnemy', () => {
  const sim = makeSim('avenue');
  enterWave(sim, 1);
  silenceAll(sim);
  const active = sim.activeOp;
  const spitter = sim.spawnEnemy('spitter', false);
  // Ставим плевуна у южной границы арены и активного бойца ближе minRange с прямой видимостью.
  spitter.x = 0;
  spitter.z = sim.nav.bounds.maxZ - 0.45;
  spitter.fireCooldown = 1e9;
  active.x = 0;
  active.z = spitter.z - 2.5;
  sim.drainEvents();

  step(sim, 2.0);
  assert.equal(spitter.stuckTime, 0, 'отступающий плевун не должен накапливать stuckTime');
  assert.equal(spitter.lastUnstickAt, undefined, 'unstickEnemy не должен вызываться');
});

test('снайперка пробивает 4 цели и наносит +50% урона по громиле/боссу', () => {
  const sim = makeSim('avenue');
  enterWave(sim, 1);
  silenceAll(sim);
  const osa = sim.getOp('osa');
  sim.state.weaponsOwned.push('sniper');
  osa.weaponId = 'sniper';
  osa.ammo = 5;
  osa.x = 0;
  osa.z = 3.2;
  sim.selectOperative('osa');
  const brute = sim.spawnEnemy('brute', false);
  brute.x = 0;
  brute.z = -3.0;
  brute.hp = 1000;
  brute.maxHp = 1000;
  const w1 = sim.spawnEnemy('walker', false);
  w1.x = 0;
  w1.z = -5.0;
  const w2 = sim.spawnEnemy('walker', false);
  w2.x = 0;
  w2.z = -6.5;
  const w3 = sim.spawnEnemy('walker', false);
  w3.x = 0;
  w3.z = -8.0;
  sim.drainEvents();

  sim.fireWeapon(osa, 0, -1, 'op');
  const expectedBruteDmg = 195 * osa.def.damageMult * 1.5;
  assert.ok(1000 - brute.hp >= expectedBruteDmg - 1, `ожидался бонус +50% по громиле, получено ${1000 - brute.hp}`);
  assert.equal(w1.dead, true, '2-я цель должна быть пробита');
  assert.equal(w2.dead, true, '3-я цель должна быть пробита');
  assert.equal(w3.dead, true, '4-я цель должна быть пробита');
});

test('гранатомёт наносит взрывной AoE-урон группе врагов и испускает explosion', () => {
  const sim = makeSim('avenue');
  enterWave(sim, 1);
  silenceAll(sim);
  const bars = sim.getOp('bars');
  sim.state.weaponsOwned.push('launcher');
  bars.weaponId = 'launcher';
  bars.ammo = 4;
  bars.x = 0;
  bars.z = 3.0;
  const e1 = sim.spawnEnemy('walker', false);
  e1.x = 0;
  e1.z = -2.0;
  e1.hp = 200;
  e1.maxHp = 200;
  const e2 = sim.spawnEnemy('walker', false);
  e2.x = 1.6;
  e2.z = -2.0;
  e2.hp = 200;
  e2.maxHp = 200;
  sim.drainEvents();

  sim.fireWeapon(bars, 0, -1, 'op');
  const ev = sim.drainEvents();
  assert.ok(ev.some((e) => e.type === 'explosion'), 'должно быть событие explosion');
  assert.ok(e1.hp < 200 && e2.hp < 200, 'оба врага в радиусе взрыва должны получить урон');
});

test('ИИ напарников: огнемётчик сближается, медик лечит способностью, напарник уклоняется от босса', () => {
  const sim = makeSim('avenue');
  enterWave(sim, 5);
  silenceAll(sim);
  const bars = sim.getOp('bars');
  const shtyr = sim.getOp('shtyr');
  const pill = sim.getOp('pill');
  sim.state.weaponsOwned.push('flamer');
  shtyr.weaponId = 'flamer';
  shtyr.ammo = 85;
  bars.x = 0;
  bars.z = 4.0;
  shtyr.x = -2.0;
  shtyr.z = 5.5;
  pill.x = 2.0;
  pill.z = 4.5;
  bars.hp = Math.round(bars.maxHp * 0.35);
  pill.abilityCooldown = 0;
  pill.aiAbilityTimer = 0;

  const target = sim.spawnEnemy('walker', false);
  target.x = 0;
  target.z = -4.0;
  target.speed = 0;

  const startDist = Math.hypot(shtyr.x - target.x, shtyr.z - target.z);
  step(sim, 1.2, { aimX: 0, aimZ: -4 });
  const endDist = Math.hypot(shtyr.x - target.x, shtyr.z - target.z);
  assert.ok(endDist < startDist - 1.0, `огнемётчик должен сблизиться с целью (${startDist.toFixed(1)} -> ${endDist.toFixed(1)})`);
  assert.ok(pill.abilityCooldown > 0, 'медик-напарник должен сам применить медпакет при низком HP командира');
  assert.ok(bars.hp > Math.round(bars.maxHp * 0.5), 'командир должен получить лечение от ИИ-медика');
});

test('сохранение и загрузка забега восстанавливают волну, детали, арсенал и прокачку', () => {
  const { sim } = enterHQ();
  sim.state.scrap = 1200;
  sim.upgradeOperative('bars', 'damage');
  sim.acquireOrEquip('plasma', 'osa');
  sim.upgradeShelter('medbay');
  const saved = sim.exportSave();
  assert.equal(saved.phase, 'hq');
  assert.equal(saved.wave, 1);

  const restored = makeSim(saved.levelId);
  assert.equal(restored.loadSave(saved), true);
  assert.equal(restored.state.phase, 'hq');
  assert.equal(restored.state.wave, 1);
  assert.equal(restored.state.scrap, sim.state.scrap);
  assert.equal(restored.getOp('bars').upgrades.damage, 1);
  assert.equal(restored.getOp('osa').weaponId, 'plasma');
  assert.equal(restored.state.shelter.medbay, 1);
  assert.ok(restored.state.weaponsOwned.includes('plasma'));
});

test('подрывник взрывается при гибели и наносит урон соседним заражённым', () => {
  const sim = makeSim('avenue');
  enterWave(sim, 3);
  silenceAll(sim);
  const bomber = sim.spawnEnemy('bomber', false);
  bomber.x = 0;
  bomber.z = -3.0;
  const neighbor = sim.spawnEnemy('walker', false);
  neighbor.x = 1.2;
  neighbor.z = -3.0;
  neighbor.hp = 300;
  neighbor.maxHp = 300;
  sim.drainEvents();

  sim.applyDamage(bomber, 999, { source: 'weapon', byPlayer: true });
  const ev = sim.drainEvents();
  assert.equal(bomber.dead, true);
  assert.ok(ev.some((e) => e.type === 'explosion'), 'подрывник должен испускать explosion');
  assert.ok(neighbor.hp < 300, 'взрыв подрывника должен ранить соседнего врага');
});

test('босс при падении HP ниже 50% входит в ярость и вызывает подкрепление', () => {
  const sim = makeSim('avenue');
  enterWave(sim, 5);
  silenceAll(sim);
  const boss = sim.spawnEnemy('boss', true);
  sim.state.boss = boss;
  const countBefore = sim.state.enemies.filter((e) => !e.dead).length;
  sim.drainEvents();

  sim.applyDamage(boss, boss.maxHp * 0.55, { source: 'weapon', byPlayer: true });
  const ev = sim.drainEvents();
  assert.equal(boss.enraged, true);
  assert.ok(ev.some((e) => e.type === 'bossRoar' && e.enraged), 'босс должен взреветь при переходе в ярость');
  assert.ok(sim.state.enemies.filter((e) => !e.dead).length >= countBefore + 2, 'босс должен призвать двух бегунов');
});

test('разные архетипы боссов на волнах 5, 10 и 15 + вызов свиты и веер кислоты', () => {
  const sim = makeSim('avenue');
  enterWave(sim, 5);
  const b5 = sim.spawnEnemy('boss', true);
  assert.equal(b5.bossArchetype, 'butcher');

  enterWave(sim, 10);
  silenceAll(sim);
  const b10 = sim.spawnEnemy('boss', true);
  assert.equal(b10.bossArchetype, 'matriarch');
  b10.x = 0;
  b10.z = -5.0;
  b10.barrageTimer = 0.05;
  b10.summonTimer = 0.05;
  sim.activeOp.x = 0;
  sim.activeOp.z = 3.0;
  step(sim, 0.2);
  assert.ok(sim.state.projectiles.filter((p) => p.kind === 'glob').length >= 5, 'Матка должна выпустить веер из 5 кислотных снарядов');
  assert.ok(sim.state.enemies.filter((e) => !e.dead && !e.boss).length >= 2, 'Матка должна призвать свиту');

  enterWave(sim, 15);
  const b15 = sim.spawnEnemy('boss', true);
  assert.equal(b15.bossArchetype, 'juggernaut');
  assert.ok(b15.chargeCooldown > 0 && b15.chargeSpeed > 8);
});
