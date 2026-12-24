// «Блокпост-17» — игровые данные и формулы.
// Модуль не зависит от браузера и Three.js: его используют симуляция, интерфейс и тесты.

export const GAME = Object.freeze({
  title: 'БЛОКПОСТ-17',
  subtitle: 'ПРОТОКОЛ ВЫЖИВАНИЯ',
  startingScrap: 140,
  prepTimeFirst: 3.0,
  prepTimeNext: 1.8,
  hqOpenDelay: 1.15,
  waveClearBase: 40,
  waveClearPerWave: 10,
  bossEvery: 5,
  maxAliveBase: 16,
  maxAlivePerWave: 2,
  maxAliveCap: 36,
  reviveTime: 1.6,
  reviveRadius: 2.6,
  reviveHpFrac: 0.45,
  downedHealFrac: 0.4,
  waveHealBase: 0.1,
  pickupHealFrac: 0.25,
  pickupRadius: 1.35,
  pickupTtl: 28,
  upgradeMaxLevel: 4,
  shelterMaxLevel: 3,
  turretMaxActive: 1,
});

// ── Отряд ────────────────────────────────────────────────────────────────────

export const OPERATIVES = Object.freeze([
  {
    id: 'bars',
    callsign: 'БАРС',
    fullName: 'Илья Воронин',
    role: 'Командир отряда',
    classTag: 'ШТУРМОВИК',
    color: '#ffb84a',
    colorSoft: '#ffe0a8',
    colorDark: '#4a3215',
    skin: '#d7a074',
    hair: '#33251f',
    maxHp: 155,
    damageMult: 1.12,
    reloadMult: 1.0,
    rangeMult: 1.0,
    turretMult: 1.0,
    passive: '+12% к урону оружия',
    bio: 'Бывший командир штурмовой группы. Держит отряд вместе, когда всё горит.',
    ability: {
      id: 'grenade',
      name: 'Осколочная',
      short: 'Граната',
      desc: 'Бросок гранаты по прицелу: 150 урона в радиусе 4,6 м и отбрасывание толпы.',
      cooldown: 16,
    },
  },
  {
    id: 'pill',
    callsign: 'ПИЛЮЛЯ',
    fullName: 'Вера Соколова',
    role: 'Полевой медик',
    classTag: 'МЕДИК',
    color: '#5fe0c0',
    colorSoft: '#c5fff1',
    colorDark: '#123d37',
    skin: '#e0b18a',
    hair: '#2b2622',
    maxHp: 125,
    damageMult: 0.95,
    reloadMult: 0.8,
    rangeMult: 1.0,
    turretMult: 1.0,
    passive: '−20% ко времени перезарядки',
    bio: 'Прошла Донбасс и три карантина. Верит в стерильность и быструю перевязку.',
    ability: {
      id: 'medkit',
      name: 'Медпакет',
      short: 'Медпакет',
      desc: 'Лечит весь отряд на 45% здоровья и поднимает раненых бойцов.',
      cooldown: 22,
    },
  },
  {
    id: 'shtyr',
    callsign: 'ШТЫРЬ',
    fullName: 'Григорий Лапин',
    role: 'Инженер-сапёр',
    classTag: 'ИНЖЕНЕР',
    color: '#ff8a3d',
    colorSoft: '#ffd0ad',
    colorDark: '#4a2610',
    skin: '#c99469',
    hair: '#3a2a20',
    maxHp: 140,
    damageMult: 1.0,
    reloadMult: 1.0,
    rangeMult: 1.0,
    turretMult: 1.25,
    passive: '+25% к урону турели',
    bio: 'Собирает турели из мусора и аптечек. Считает, что любая дверь — это будущая баррикада.',
    ability: {
      id: 'turret',
      name: 'Турель «Клещ»',
      short: 'Турель',
      desc: 'Ставит автоматическую турель на 18 секунд. Она сама выбирает цели.',
      cooldown: 24,
    },
  },
  {
    id: 'osa',
    callsign: 'ОСА',
    fullName: 'Марина Ким',
    role: 'Снайпер отряда',
    classTag: 'СНАЙПЕР',
    color: '#b49bff',
    colorSoft: '#e4dcff',
    colorDark: '#2f2555',
    skin: '#e2b591',
    hair: '#211b20',
    maxHp: 115,
    damageMult: 1.08,
    reloadMult: 1.0,
    rangeMult: 1.2,
    turretMult: 1.0,
    passive: '+20% к дальности, +8% к урону',
    bio: 'Стрелок с холодной головой. Видит линию огня там, где остальные видят толпу.',
    ability: {
      id: 'rail',
      name: 'Прицельный залп',
      short: 'Залп',
      desc: 'Пробивающий выстрел по линии прицела: 220 урона всем на пути.',
      cooldown: 15,
    },
  },
]);

export const OPERATIVES_BY_ID = Object.fromEntries(OPERATIVES.map((op) => [op.id, op]));

// ── Оружие ───────────────────────────────────────────────────────────────────

export const WEAPONS = Object.freeze([
  {
    id: 'pistol',
    name: 'ПМ-В «Сторож»',
    short: 'Пистолет',
    tag: 'ПМ',
    kind: 'bullet',
    price: 0,
    starter: true,
    damage: 26,
    pellets: 1,
    fireRate: 4.0,
    mag: 12,
    reload: 1.15,
    spread: 0.035,
    range: 24,
    pierce: 0,
    knockback: 0.9,
    burn: 0,
    desc: 'Служебный пистолет, с которого начинают все. Точен и не подводит.',
    role: 'База',
  },
  {
    id: 'smg',
    name: 'ПП «Вихрь»',
    short: 'ПП',
    tag: 'ПП',
    kind: 'bullet',
    price: 160,
    damage: 12,
    pellets: 1,
    fireRate: 9.5,
    mag: 32,
    reload: 1.5,
    spread: 0.065,
    range: 19,
    pierce: 0,
    knockback: 0.45,
    burn: 0,
    desc: 'Высокий темп и большой магазин. Хорош против бегунов и толпы.',
    role: 'Темп',
  },
  {
    id: 'shotgun',
    name: 'Дробовик «Секач»',
    short: 'Дробовик',
    tag: 'ДР',
    kind: 'bullet',
    price: 230,
    damage: 13,
    pellets: 7,
    fireRate: 1.25,
    mag: 6,
    reload: 1.9,
    spread: 0.17,
    range: 11.5,
    pierce: 0,
    knockback: 2.5,
    burn: 0,
    desc: 'Семь дробин в упор. Отбрасывает и останавливает толпу на подходе.',
    role: 'Ближний бой',
  },
  {
    id: 'rifle',
    name: 'Автомат «Гроза»',
    short: 'Автомат',
    tag: 'АВ',
    kind: 'bullet',
    price: 340,
    damage: 22,
    pellets: 1,
    fireRate: 7.2,
    mag: 30,
    reload: 1.85,
    spread: 0.032,
    range: 27,
    pierce: 0,
    knockback: 0.75,
    burn: 0,
    desc: 'Универсальный штурмовой автомат: урон, темп и уверенная дальность.',
    role: 'Универсал',
  },
  {
    id: 'sniper',
    name: 'Винтовка «СВД-В»',
    short: 'Снайперка',
    tag: 'СН',
    kind: 'bullet',
    price: 450,
    damage: 115,
    pellets: 1,
    fireRate: 1.05,
    mag: 5,
    reload: 2.4,
    spread: 0.006,
    range: 38,
    pierce: 2,
    knockback: 1.8,
    burn: 0,
    desc: 'Тяжёлый калибр. Пробивает до трёх заражённых на линии огня.',
    role: 'Дальний бой',
  },
  {
    id: 'flamer',
    name: 'Огнемёт «Жар»',
    short: 'Огнемёт',
    tag: 'ОГ',
    kind: 'flame',
    price: 520,
    damage: 9,
    pellets: 1,
    fireRate: 10,
    mag: 80,
    reload: 2.3,
    spread: 0.38,
    range: 8,
    pierce: 0,
    knockback: 0.25,
    burn: 6,
    desc: 'Поток пламени по конусу. Поджигает и выжигает толпу, но греет только вблизи.',
    role: 'Контроль толпы',
  },
]);

export const WEAPONS_BY_ID = Object.fromEntries(WEAPONS.map((w) => [w.id, w]));

export function weaponDps(weapon) {
  return weapon.damage * weapon.pellets * weapon.fireRate;
}

export function weaponRangeLabel(weapon) {
  return `${weapon.kind === 'flame' ? 'конус' : 'дистанция'} ${weapon.range} м`;
}

// ── Заражённые ───────────────────────────────────────────────────────────────

export const ENEMIES = Object.freeze({
  walker: {
    id: 'walker',
    name: 'Ходок',
    plural: 'Ходоки',
    hp: 62,
    speed: 2.15,
    damage: 10,
    attackRate: 1.0,
    radius: 0.46,
    reach: 0.72,
    scrap: 4,
    card: 'Основная масса заражённых. Медленный, но берёт числом.',
    palette: { skin: '#8fae62', cloth: '#3d4a3b', pants: '#2c3439', accent: '#b7d06a', eye: '#ffd84a' },
  },
  runner: {
    id: 'runner',
    name: 'Бегун',
    plural: 'Бегуны',
    hp: 40,
    speed: 4.15,
    damage: 8,
    attackRate: 0.85,
    radius: 0.38,
    reach: 0.66,
    scrap: 5,
    card: 'Быстрый и хрупкий. Появляется со второй волны, любит заходить с флангов.',
    palette: { skin: '#a9b86a', cloth: '#8a3e2d', pants: '#2f3238', accent: '#ff7a45', eye: '#ffef8a' },
  },
  brute: {
    id: 'brute',
    name: 'Громила',
    plural: 'Громилы',
    hp: 260,
    speed: 1.5,
    damage: 24,
    attackRate: 1.3,
    radius: 0.82,
    reach: 1.02,
    scrap: 14,
    card: 'Огромный мутант в броне из строительных обломков. Держит удар и ломает строй.',
    palette: { skin: '#748a5a', cloth: '#2f3c4a', pants: '#242b33', accent: '#f0b23c', eye: '#ff9b3d' },
  },
  spitter: {
    id: 'spitter',
    name: 'Плевун',
    plural: 'Плевуны',
    hp: 82,
    speed: 1.8,
    damage: 11,
    attackRate: 2.3,
    radius: 0.5,
    reach: 0,
    scrap: 7,
    ranged: true,
    preferRange: 10,
    minRange: 5.5,
    projectileSpeed: 8.5,
    projectileDamage: 12,
    projectileRadius: 0.42,
    card: 'Держит дистанцию и плюётся кислотой. Приоритетная цель для снайпера.',
    palette: { skin: '#8b7ab8', cloth: '#3f3a5a', pants: '#2b2b3a', accent: '#b8ff56', eye: '#d8ff6a' },
  },
  boss: {
    id: 'boss',
    name: 'Мясник',
    plural: 'Мясники',
    hp: 3200,
    speed: 1.9,
    damage: 30,
    attackRate: 1.2,
    radius: 1.35,
    reach: 1.55,
    scrap: 90,
    boss: true,
    slam: { radius: 3.7, damage: 28, windup: 0.85, cooldown: 4.2, triggerRange: 4.5 },
    card: 'Босс каждые пять волн. Сокрушительный удар по площади — не стой в красном круге.',
    palette: { skin: '#6e8154', cloth: '#2a2f38', pants: '#1e2329', accent: '#ff4c3d', eye: '#ff3b2f' },
  },
});

export const ENEMY_ORDER = ['walker', 'runner', 'spitter', 'brute', 'boss'];

export function scaleEnemy(typeId, wave, hpMult = 1) {
  const base = ENEMIES[typeId];
  if (!base) throw new Error(`Неизвестный тип заражённого: ${typeId}`);
  const w = Math.max(1, wave);
  const hpGrowth = 1 + 0.15 * (w - 1);
  const dmgGrowth = 1 + 0.06 * (w - 1);
  const speedGrowth = 1 + Math.min(0.18, 0.012 * (w - 1));
  let bossMult = 1;
  if (typeId === 'boss') {
    const tier = Math.max(1, Math.ceil(w / GAME.bossEvery));
    bossMult = 1 + 0.5 * (tier - 1);
  }
  const hp = Math.max(1, Math.round(base.hp * hpGrowth * bossMult * hpMult));
  return {
    ...base,
    hp,
    maxHp: hp,
    damage: base.damage * dmgGrowth,
    slamDamage: base.slam ? base.slam.damage * dmgGrowth : 0,
    projectileDamage: base.projectileDamage ? base.projectileDamage * dmgGrowth : 0,
    speed: base.speed * speedGrowth,
    scrap: Math.round(base.scrap * (typeId === 'boss' ? bossMult : 1)),
    wave,
  };
}

// ── Состав волны ─────────────────────────────────────────────────────────────
// Детерминированный состав: одна и та же волна всегда содержит одинаковый набор.
// Точки появления и тайминги рандомизируются в симуляции.

const WAVE_COSTS = { walker: 1, runner: 1.15, spitter: 1.8, brute: 4.2 };

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildWave(wave) {
  const w = Math.max(1, Math.floor(wave));
  const boss = w % GAME.bossEvery === 0;
  const budget = 12 + w * 3.4;
  const counts = { walker: 0, runner: 0, spitter: 0, brute: 0, boss: boss ? 1 : 0 };
  const bossTier = boss ? Math.ceil(w / GAME.bossEvery) : 0;

  // Гарантированные роли с мягкими потолками, затем добор бюджета ходоками.
  const bruteCount = w >= 4 ? Math.min(12, 1 + Math.floor((w - 4) / 2.2)) : 0;
  const spitterCount = w >= 3 ? Math.min(10, 1 + Math.floor((w - 3) / 1.8)) : 0;
  const runnerCount = w >= 2 ? Math.min(24, 1 + Math.floor((w - 1) * 0.75)) : 0;

  counts.brute = bruteCount;
  counts.spitter = spitterCount;
  counts.runner = runnerCount;

  let spent = counts.brute * WAVE_COSTS.brute + counts.spitter * WAVE_COSTS.spitter + counts.runner * WAVE_COSTS.runner;
  let walkers = Math.ceil((budget - spent) / WAVE_COSTS.walker);
  if (walkers < 4) walkers = 4;
  counts.walker = walkers;

  // Небольшая вариативность: иногда меняем пару ходоков на бегуна или плевуна.
  const rng = mulberry32(0xb10c17 + w * 7919);
  if (w >= 3 && counts.walker > 5 && rng() < 0.55) {
    counts.walker -= 1;
    if (rng() < 0.5) counts.runner += 1;
    else counts.spitter += 1;
  }
  if (w >= 6 && counts.walker > 6 && rng() < 0.4) {
    counts.walker -= 1;
    counts.runner += 1;
  }
  if (w >= 8 && counts.walker > 6 && rng() < 0.35) {
    counts.walker -= 2;
    counts.brute += 1;
  }

  const list = [];
  for (const type of ['walker', 'runner', 'spitter', 'brute']) {
    for (let i = 0; i < counts[type]; i += 1) list.push(type);
  }
  // Детерминированное перемешивание обычных врагов (Фишер—Йетс).
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  if (boss) list.unshift('boss');

  return {
    wave: w,
    boss,
    bossTier,
    counts,
    list,
    total: list.length,
    budget: Math.round(budget * 10) / 10,
  };
}

export function isBossWave(wave) {
  return wave > 0 && wave % GAME.bossEvery === 0;
}

// ── Улучшения бойцов ─────────────────────────────────────────────────────────

export const OP_UPGRADES = Object.freeze([
  {
    id: 'damage',
    name: 'Урон',
    short: 'УРОН',
    desc: '+10% к урону оружия за уровень.',
    max: 4,
    costs: [55, 85, 125, 175],
    icon: 'damage',
  },
  {
    id: 'armor',
    name: 'Броня',
    short: 'БРОНЯ',
    desc: '+12% к максимальному здоровью за уровень.',
    max: 4,
    costs: [50, 80, 115, 160],
    icon: 'armor',
  },
  {
    id: 'reload',
    name: 'Перезарядка',
    short: 'ПЕРЕЗАРЯДКА',
    desc: '−8% ко времени перезарядки за уровень.',
    max: 4,
    costs: [45, 70, 105, 150],
    icon: 'reload',
  },
  {
    id: 'ability',
    name: 'Способность',
    short: 'СПОСОБНОСТЬ',
    desc: '+10% к силе и −7% к перезарядке способности за уровень.',
    max: 4,
    costs: [65, 95, 140, 195],
    icon: 'ability',
  },
]);

export const OP_UPGRADES_BY_ID = Object.fromEntries(OP_UPGRADES.map((u) => [u.id, u]));

export function upgradeCost(statId, currentLevel) {
  const def = OP_UPGRADES_BY_ID[statId];
  if (!def || currentLevel < 0 || currentLevel >= def.max) return null;
  return def.costs[currentLevel];
}

export function baseUpgrades() {
  return { damage: 0, armor: 0, reload: 0, ability: 0 };
}

export function baseShelter() {
  return { medbay: 0, armor: 0, weapons: 0 };
}

export function operativeMaxHp(op, upgrades, shelter) {
  return Math.round(op.maxHp * (1 + 0.12 * upgrades.armor) * (1 + 0.08 * shelter.armor));
}

export function operativeDamageMult(op, upgrades, shelter) {
  return op.damageMult * (1 + 0.1 * upgrades.damage) * (1 + 0.08 * shelter.weapons);
}

export function weaponDamage(op, weapon, upgrades, shelter) {
  return weapon.damage * operativeDamageMult(op, upgrades, shelter);
}

export function weaponReloadTime(weapon, op, upgrades) {
  return Math.max(0.35, weapon.reload * op.reloadMult * (1 - 0.08 * upgrades.reload));
}

export function abilityCooldown(op, upgrades) {
  return Math.max(4, op.ability.cooldown * (1 - 0.07 * upgrades.ability));
}

export function abilityPower(op, upgrades) {
  return 1 + 0.1 * upgrades.ability;
}

export function effectiveRange(op, weapon) {
  return weapon.range * op.rangeMult;
}

export function postWaveHealFrac(shelter) {
  return GAME.waveHealBase + 0.12 * shelter.medbay;
}

export function waveClearBonus(wave) {
  return GAME.waveClearBase + GAME.waveClearPerWave * wave;
}

// ── Убежище ──────────────────────────────────────────────────────────────────

export const SHELTER_UPGRADES = Object.freeze([
  {
    id: 'medbay',
    name: 'Полевой госпиталь',
    short: 'ГОСПИТАЛЬ',
    desc: '+12% здоровья отряду после каждой волны за уровень (сверх базовых 10%).',
    max: 3,
    costs: [120, 180, 250],
    icon: 'medbay',
  },
  {
    id: 'armor',
    name: 'Броня отряда',
    short: 'БРОНЯ ОТРЯДА',
    desc: '+8% к максимальному здоровью всех бойцов за уровень.',
    max: 3,
    costs: [140, 200, 280],
    icon: 'armor',
  },
  {
    id: 'weapons',
    name: 'Оружейная смазка',
    short: 'ОРУЖЕЙНАЯ',
    desc: '+8% к урону всех бойцов за уровень.',
    max: 3,
    costs: [150, 220, 300],
    icon: 'weapons',
  },
]);

export const SHELTER_UPGRADES_BY_ID = Object.fromEntries(SHELTER_UPGRADES.map((u) => [u.id, u]));

export function shelterUpgradeCost(id, currentLevel) {
  const def = SHELTER_UPGRADES_BY_ID[id];
  if (!def || currentLevel < 0 || currentLevel >= def.max) return null;
  return def.costs[currentLevel];
}

// ── Способности ──────────────────────────────────────────────────────────────

export const ABILITY_TUNING = Object.freeze({
  grenade: { maxRange: 9, radius: 4.6, damage: 150, flightTime: 0.72, knockback: 2.2 },
  medkit: { healFrac: 0.45, reviveFrac: 0.35 },
  turret: { duration: 18, range: 15, damage: 20, fireInterval: 0.22, maxDist: 5.2 },
  rail: { range: 42, damage: 220, halfWidth: 0.9, knockback: 3.2 },
});

export const ABILITY_BY_ID = Object.fromEntries(OPERATIVES.map((op) => [op.ability.id, { ...op.ability, opId: op.id }]));
