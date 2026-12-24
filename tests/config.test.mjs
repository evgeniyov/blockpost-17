import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GAME,
  OPERATIVES,
  WEAPONS,
  ENEMIES,
  OP_UPGRADES,
  SHELTER_UPGRADES,
  ABILITY_TUNING,
  buildWave,
  scaleEnemy,
  operativeMaxHp,
  weaponDamage,
  weaponReloadTime,
  abilityCooldown,
  abilityPower,
  upgradeCost,
  shelterUpgradeCost,
  baseUpgrades,
  baseShelter,
  postWaveHealFrac,
  waveClearBonus,
  mulberry32,
} from '../src/game/config.js';

test('конфиг: 4 бойца, 10 стволов, 4 характеристики, 3 улучшения убежища', () => {
  assert.equal(OPERATIVES.length, 4);
  assert.equal(WEAPONS.length, 10);
  assert.equal(OP_UPGRADES.length, 4);
  assert.equal(SHELTER_UPGRADES.length, 3);
  assert.equal(new Set(OPERATIVES.map((o) => o.id)).size, 4);
  assert.equal(new Set(WEAPONS.map((w) => w.id)).size, 10);
  for (const op of OPERATIVES) {
    assert.ok(op.callsign && op.fullName && op.role && op.classTag);
    assert.ok(ABILITY_TUNING[op.ability.id], `нет тюнинга способности ${op.ability.id}`);
    assert.ok(op.maxHp > 0 && op.damageMult > 0);
  }
  for (const w of WEAPONS) {
    assert.ok(w.name && w.damage > 0 && w.fireRate > 0 && w.mag > 0 && w.range > 0);
    assert.ok(w.price >= 0);
  }
  assert.equal(WEAPONS.filter((w) => w.starter).length, 1);
  assert.equal(WEAPONS[0].price, 0);
});

test('конфиг: у каждого заражённого есть роль и палитра, босс — отдельный тип', () => {
  for (const [id, e] of Object.entries(ENEMIES)) {
    assert.equal(e.id, id);
    assert.ok(e.hp > 0 && e.speed > 0 && e.radius > 0 && e.scrap > 0);
    assert.ok(e.palette && e.palette.skin && e.palette.cloth);
  }
  assert.ok(ENEMIES.boss.boss);
  assert.ok(ENEMIES.boss.slam.radius > 2);
  assert.ok(ENEMIES.spitter.ranged);
  assert.equal(ENEMIES.walker.ranged, undefined);
});

test('формулы: улучшения меняют здоровье, урон, перезарядку и способность', () => {
  const bars = OPERATIVES.find((o) => o.id === 'bars');
  const pistol = WEAPONS.find((w) => w.id === 'pistol');
  const up = baseUpgrades();
  const sh = baseShelter();
  const baseHp = operativeMaxHp(bars, up, sh);
  assert.equal(baseHp, bars.maxHp);
  up.armor = 2;
  assert.equal(operativeMaxHp(bars, up, sh), Math.round(bars.maxHp * 1.24));
  sh.armor = 3;
  assert.equal(operativeMaxHp(bars, up, sh), Math.round(bars.maxHp * 1.24 * 1.24));

  const up2 = baseUpgrades();
  const sh2 = baseShelter();
  const d0 = weaponDamage(bars, pistol, up2, sh2);
  up2.damage = 2;
  assert.ok(Math.abs(weaponDamage(bars, pistol, up2, sh2) - d0 * 1.2) < 1e-9);
  sh2.weapons = 2;
  assert.ok(Math.abs(weaponDamage(bars, pistol, up2, sh2) - d0 * 1.2 * 1.16) < 1e-9);

  const r0 = weaponReloadTime(pistol, bars, baseUpgrades());
  const up3 = baseUpgrades();
  up3.reload = 4;
  assert.ok(Math.abs(weaponReloadTime(pistol, bars, up3) - r0 * 0.68) < 1e-9);

  const pill = OPERATIVES.find((o) => o.id === 'pill');
  const cd0 = abilityCooldown(pill, baseUpgrades());
  const up4 = baseUpgrades();
  up4.ability = 4;
  assert.ok(Math.abs(abilityCooldown(pill, up4) - cd0 * 0.72) < 1e-9);
  assert.ok(Math.abs(abilityPower(pill, up4) - 1.4) < 1e-9);
});

test('стоимости улучшений растут, максимумы соблюдаются', () => {
  for (const up of OP_UPGRADES) {
    assert.equal(up.costs.length, up.max);
    for (let i = 0; i < up.max; i += 1) {
      const c = upgradeCost(up.id, i);
      assert.equal(c, up.costs[i]);
      assert.ok(c > 0);
      if (i > 0) assert.ok(c > up.costs[i - 1]);
    }
    assert.equal(upgradeCost(up.id, up.max), null);
  }
  for (const up of SHELTER_UPGRADES) {
    assert.equal(up.costs.length, up.max);
    for (let i = 0; i < up.max; i += 1) {
      assert.equal(shelterUpgradeCost(up.id, i), up.costs[i]);
    }
    assert.equal(shelterUpgradeCost(up.id, up.max), null);
  }
  assert.equal(postWaveHealFrac(baseShelter()), GAME.waveHealBase);
  assert.equal(postWaveHealFrac({ medbay: 2, armor: 0, weapons: 0 }), GAME.waveHealBase + 0.24);
  assert.equal(waveClearBonus(1), 50);
  assert.equal(waveClearBonus(5), 90);
});

test('состав волн: детерминирован, растёт, босс каждые 5 волн', () => {
  const a = buildWave(7);
  const b = buildWave(7);
  assert.deepEqual(a, b);
  assert.equal(a.wave, 7);
  assert.equal(a.boss, false);
  assert.equal(a.counts.boss, 0);
  assert.equal(a.list.length, a.total);
  assert.equal(
    a.total,
    a.counts.walker + a.counts.runner + a.counts.spitter + a.counts.bomber + a.counts.stalker + a.counts.brute,
  );
  assert.equal(buildWave(1).counts.runner, 0);
  assert.equal(buildWave(1).counts.spitter, 0);
  assert.equal(buildWave(1).counts.brute, 0);
  assert.ok(buildWave(2).counts.runner >= 1);
  assert.ok(buildWave(3).counts.spitter >= 1);
  assert.ok(buildWave(4).counts.brute >= 1);
  for (let w = 1; w <= 30; w += 1) {
    const comp = buildWave(w);
    const shouldBoss = w % GAME.bossEvery === 0;
    assert.equal(comp.boss, shouldBoss, `босс на волне ${w}`);
    assert.equal(comp.list.filter((t) => t === 'boss').length, shouldBoss ? 1 : 0);
    assert.equal(comp.total, comp.list.length);
    assert.ok(comp.total >= 12, `волна ${w} слишком мала`);
    for (const t of comp.list) assert.ok(ENEMIES[t], `неизвестный тип ${t}`);
    if (w >= 2) assert.ok(comp.counts.runner >= 1);
    if (w >= 3) assert.ok(comp.counts.spitter >= 1);
    if (w >= 4) assert.ok(comp.counts.brute >= 1);
  }
  assert.ok(buildWave(10).total > buildWave(5).total);
  assert.ok(buildWave(20).total > buildWave(10).total);
  assert.equal(buildWave(10).boss, true);
  assert.equal(buildWave(10).bossTier, 2);
  assert.equal(buildWave(5).bossTier, 1);
});

test('масштабирование врагов: рост HP/урона и босс-тиры', () => {
  const w1 = scaleEnemy('walker', 1);
  const w5 = scaleEnemy('walker', 5);
  const w10 = scaleEnemy('walker', 10);
  assert.equal(w1.hp, ENEMIES.walker.hp);
  assert.ok(w5.hp > w1.hp);
  assert.ok(w10.hp > w5.hp);
  assert.ok(w5.damage > w1.damage);
  assert.ok(w5.speed >= w1.speed);
  assert.ok(w5.speed <= w1.speed * 1.2);
  const b5 = scaleEnemy('boss', 5);
  const b10 = scaleEnemy('boss', 10);
  assert.ok(b5.hp >= 5000, `босс волны 5 слишком хрупкий: ${b5.hp}`);
  assert.ok(b10.hp > b5.hp * 1.4, 'босс волны 10 должен быть заметно крепче');
  assert.ok(b10.boss);
  assert.ok(b5.slamDamage > ENEMIES.boss.slam.damage - 1);
  assert.ok(b5.scrap > ENEMIES.walker.scrap);
  const hosp = scaleEnemy('walker', 1, 1.08);
  assert.equal(hosp.hp, Math.round(ENEMIES.walker.hp * 1.08));
  assert.throws(() => scaleEnemy('nope', 1));
});

test('mulberry32 детерминирован и даёт значения [0,1)', () => {
  const a = mulberry32(123);
  const b = mulberry32(123);
  for (let i = 0; i < 50; i += 1) {
    const v = a();
    assert.equal(v, b());
    assert.ok(v >= 0 && v < 1);
  }
});
