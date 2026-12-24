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
    spread: 0.032,
    range: 24,
    pierce: 0,
    heavyMult: 1.0,
    splashRadius: 0,
    knockback: 0.9,
    burn: 0,
    trait: 'Надёжный стартовый ствол',
    desc: 'Служебный пистолет, с которого начинают все. Точен и быстро перезаряжается.',
    role: 'База',
  },
  {
    id: 'smg',
    name: 'ПП «Вихрь»',
    short: 'ПП',
    tag: 'ПП',
    kind: 'bullet',
    price: 160,
    damage: 14,
    pellets: 1,
    fireRate: 10.5,
    mag: 32,
    reload: 1.35,
    spread: 0.06,
    range: 18.5,
    pierce: 0,
    heavyMult: 1.0,
    splashRadius: 0,
    knockback: 0.45,
    burn: 0,
    trait: 'Высокий темп · быстрая перезарядка',
    desc: 'Шквал коротких очередей. Легко срезает бегунов и мягкую толпу на средней дистанции.',
    role: 'Темп',
  },
  {
    id: 'shotgun',
    name: 'Дробовик «Секач»',
    short: 'Дробовик',
    tag: 'ДР',
    kind: 'bullet',
    price: 230,
    damage: 15,
    pellets: 8,
    fireRate: 1.3,
    mag: 6,
    reload: 1.85,
    spread: 0.17,
    range: 11.5,
    pierce: 0,
    heavyMult: 1.1,
    splashRadius: 0,
    knockback: 2.8,
    burn: 0,
    trait: '8 дробин · сильный отброс вблизи',
    desc: 'Восемь дробин в упор. Останавливает прорыв и отбрасывает толпу от отряда.',
    role: 'Ближний бой',
  },
  {
    id: 'carbine',
    name: 'Карабин «Кедр-М»',
    short: 'Карабин',
    tag: 'КР',
    kind: 'bullet',
    price: 290,
    damage: 44,
    pellets: 1,
    fireRate: 3.6,
    mag: 18,
    reload: 1.6,
    spread: 0.015,
    range: 30,
    pierce: 1,
    heavyMult: 1.25,
    splashRadius: 0,
    knockback: 1.2,
    burn: 0,
    trait: 'Пробивает 2 цели · +25% по броне',
    desc: 'Полуавтоматический марксманский карабин. Точно снимает плевунов и пробивает строй.',
    role: 'Точность',
  },
  {
    id: 'rifle',
    name: 'Автомат «Гроза»',
    short: 'Автомат',
    tag: 'АВ',
    kind: 'bullet',
    price: 360,
    damage: 25,
    pellets: 1,
    fireRate: 7.4,
    mag: 30,
    reload: 1.8,
    spread: 0.03,
    range: 27,
    pierce: 0,
    heavyMult: 1.0,
    splashRadius: 0,
    knockback: 0.8,
    burn: 0,
    trait: 'Сбалансированный урон и дальность',
    desc: 'Универсальный штурмовой автомат: уверенный урон, темп и дальность без слабых мест.',
    role: 'Универсал',
  },
  {
    id: 'sniper',
    name: 'Винтовка «СВД-В»',
    short: 'Снайперка',
    tag: 'СН',
    kind: 'bullet',
    price: 450,
    damage: 195,
    pellets: 1,
    fireRate: 1.05,
    mag: 5,
    reload: 2.3,
    spread: 0.004,
    range: 40,
    pierce: 3,
    heavyMult: 1.5,
    splashRadius: 0,
    knockback: 2.4,
    burn: 0,
    trait: 'Пробивает 4 цели · +50% по громилам и боссу',
    desc: 'Бронебойный калибр. Прошивает колонну из четырёх врагов и рвёт броню Мясника.',
    role: 'Бронебой',
  },
  {
    id: 'lmg',
    name: 'Пулемёт «Молот»',
    short: 'Пулемёт',
    tag: 'ПЛ',
    kind: 'bullet',
    price: 500,
    damage: 21,
    pellets: 1,
    fireRate: 11.0,
    mag: 65,
    reload: 2.85,
    spread: 0.068,
    range: 25,
    pierce: 0,
    heavyMult: 1.1,
    splashRadius: 0,
    knockback: 0.65,
    burn: 0,
    trait: 'Лента 65 патронов · шквальный огонь',
    desc: 'Ручной пулемёт с огромной лентой. Долго поливает сектор свинцом без перезарядки.',
    role: 'Подавление',
  },
  {
    id: 'flamer',
    name: 'Огнемёт «Жар»',
    short: 'Огнемёт',
    tag: 'ОГ',
    kind: 'flame',
    price: 540,
    damage: 12,
    pellets: 1,
    fireRate: 10,
    mag: 85,
    reload: 2.25,
    spread: 0.4,
    range: 8.5,
    pierce: 0,
    heavyMult: 1.0,
    splashRadius: 0,
    knockback: 0.3,
    burn: 14,
    trait: 'Конус по всем целям · сильный ожог',
    desc: 'Струя напалма бьёт всех в конусе и поджигает толпу. Требует сближения.',
    role: 'Контроль толпы',
  },
  {
    id: 'launcher',
    name: 'Гранатомёт «Шмель»',
    short: 'Гранатомёт',
    tag: 'ГР',
    kind: 'explosive',
    price: 640,
    damage: 115,
    pellets: 1,
    fireRate: 0.9,
    mag: 4,
    reload: 2.5,
    spread: 0.02,
    range: 22,
    pierce: 0,
    heavyMult: 1.2,
    splashRadius: 3.1,
    knockback: 3.2,
    burn: 0,
    trait: 'Взрыв по области 3,1 м · +20% по броне',
    desc: 'Барабанный гранатомёт. Снаряд детонирует при ударе и накрывает плотные группы врагов.',
    role: 'Взрывной AoE',
  },
  {
    id: 'plasma',
    name: 'Импульсник «Искра»',
    short: 'Импульсник',
    tag: 'ИМ',
    kind: 'bullet',
    price: 760,
    damage: 76,
    pellets: 1,
    fireRate: 3.4,
    mag: 20,
    reload: 1.95,
    spread: 0.002,
    range: 34,
    pierce: 2,
    heavyMult: 1.35,
    splashRadius: 0,
    knockback: 1.6,
    burn: 0,
    trait: 'Пробивает 3 цели · нулевой разброс · +35% по броне',
    desc: 'Опытный карантинный рельсовый карабин. Мгновенный пробивающий импульс для поздних волн.',
    role: 'Прототип',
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
  bomber: {
    id: 'bomber',
    name: 'Подрывник',
    plural: 'Подрывники',
    hp: 76,
    speed: 3.15,
    damage: 24,
    attackRate: 0.9,
    radius: 0.48,
    reach: 0.85,
    scrap: 9,
    explodeRadius: 3.0,
    explodeDamage: 32,
    explodeFriendlyDamage: 95,
    card: 'Несёт канистру с реагентом и взрывается при гибели. Подрывай его в толпе врагов.',
    palette: { skin: '#9a7e56', cloth: '#543124', pants: '#2c2422', accent: '#ff7a2f', eye: '#ffe066' },
  },
  stalker: {
    id: 'stalker',
    name: 'Ловкач',
    plural: 'Ловкачи',
    hp: 118,
    speed: 3.65,
    damage: 15,
    attackRate: 0.72,
    radius: 0.42,
    reach: 0.72,
    scrap: 11,
    targetsBackline: true,
    card: 'Быстрый фланговый охотник. Прорывается к медику и снайперу в тылу отряда.',
    palette: { skin: '#6b5575', cloth: '#251a2e', pants: '#191421', accent: '#ff4778', eye: '#ff5e8a' },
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

export const ENEMY_ORDER = ['walker', 'runner', 'spitter', 'bomber', 'stalker', 'brute', 'boss'];

export const BOSS_ARCHETYPES = Object.freeze([
  {
    id: 'butcher',
    name: 'Мясник',
    subtitle: 'УДАР ПО ПЛОЩАДИ • ВЫЗЫВАЕТ БЕГУНОВ',
    speedMult: 1.0,
    hpMult: 1.0,
    summonInterval: 11.5,
    summons: ['runner', 'runner', 'walker'],
    palette: { skin: '#6e8154', cloth: '#2a2f38', pants: '#1e2329', accent: '#ff4c3d', eye: '#ff3b2f' },
  },
  {
    id: 'matriarch',
    name: 'Чумная Матка',
    subtitle: 'ВЕЕР КИСЛОТЫ • ВЫВОДОК ПОДРЫВНИКОВ',
    speedMult: 1.08,
    hpMult: 0.95,
    barrageCooldown: 4.0,
    barrageCount: 5,
    summonInterval: 9.0,
    summons: ['bomber', 'spitter', 'runner'],
    palette: { skin: '#7d629c', cloth: '#2c1f3d', pants: '#1c1528', accent: '#c2ff56', eye: '#e2ff75' },
  },
  {
    id: 'juggernaut',
    name: 'Таран',
    subtitle: 'БРОНЕБОЙНЫЙ РЫВОК • ОХОТНИКИ В ТЫЛ',
    speedMult: 0.96,
    hpMult: 1.15,
    chargeCooldown: 5.2,
    chargeSpeed: 10.5,
    chargeDuration: 0.65,
    summonInterval: 10.5,
    summons: ['stalker', 'runner', 'runner'],
    palette: { skin: '#5f686e', cloth: '#3b1f1e', pants: '#221818', accent: '#ff7a2f', eye: '#ff3b2f' },
  },
]);

export function bossArchetypeForWave(wave) {
  const tier = Math.max(1, Math.ceil(Math.max(1, wave) / GAME.bossEvery));
  return BOSS_ARCHETYPES[(tier - 1) % BOSS_ARCHETYPES.length];
}

export function scaleEnemy(typeId, wave, hpMult = 1) {
  const base = ENEMIES[typeId];
  if (!base) throw new Error(`Неизвестный тип заражённого: ${typeId}`);
  const w = Math.max(1, wave);
  const hpGrowth = 1 + 0.18 * (w - 1);
  const dmgGrowth = 1 + 0.08 * (w - 1);
  const speedGrowth = 1 + Math.min(0.24, 0.015 * (w - 1));
  let bossMult = 1;
  let arch = null;
  if (typeId === 'boss') {
    const tier = Math.max(1, Math.ceil(w / GAME.bossEvery));
    arch = bossArchetypeForWave(w);
    bossMult = (1 + 0.55 * (tier - 1)) * arch.hpMult;
  }
  const hp = Math.max(1, Math.round(base.hp * hpGrowth * bossMult * hpMult));
  return {
    ...base,
    ...(arch
      ? {
          bossArchetype: arch.id,
          bossName: arch.name,
          bossSubtitle: arch.subtitle,
          palette: arch.palette,
          summonInterval: arch.summonInterval,
          summons: arch.summons,
          barrageCooldown: arch.barrageCooldown || 0,
          barrageCount: arch.barrageCount || 0,
          chargeCooldown: arch.chargeCooldown || 0,
          chargeSpeed: arch.chargeSpeed || 0,
          chargeDuration: arch.chargeDuration || 0,
        }
      : {}),
    hp,
    maxHp: hp,
    damage: base.damage * dmgGrowth,
    slamDamage: base.slam ? base.slam.damage * dmgGrowth : 0,
    projectileDamage: (base.projectileDamage || (arch?.barrageCount ? 13 : 0)) * dmgGrowth,
    explodeDamage: base.explodeDamage ? base.explodeDamage * dmgGrowth : 0,
    explodeFriendlyDamage: base.explodeFriendlyDamage ? base.explodeFriendlyDamage * hpGrowth : 0,
    speed: base.speed * speedGrowth * (arch ? arch.speedMult : 1),
    scrap: Math.round(base.scrap * (typeId === 'boss' ? Math.max(1, Math.ceil(w / GAME.bossEvery)) : 1)),
    wave,
  };
}

// ── Состав волны ─────────────────────────────────────────────────────────────
// Детерминированный состав: одна и та же волна всегда содержит одинаковый набор.
// Точки появления и тайминги рандомизируются в симуляции.

const WAVE_COSTS = { walker: 1, runner: 1.15, spitter: 1.8, bomber: 2.2, stalker: 2.6, brute: 4.2 };

export const WAVE_MODIFIERS = Object.freeze([
  { id: 'rush', name: 'НАПЛЫВ БЕГУНОВ', desc: 'Усиленный темп бегунов и ускоренный спавн', scrapBonus: 1.15, spawnMult: 1.25 },
  { id: 'hazard', name: 'ОПАСНЫЙ ГРУЗ', desc: 'Больше подрывников и плевунов — держите дистанцию', scrapBonus: 1.2, spawnMult: 1.1 },
  { id: 'hunt', name: 'ФЛАНГОВАЯ ОХОТА', desc: 'Ловкачи рвутся в тыл к медику и снайперу', scrapBonus: 1.2, spawnMult: 1.15 },
  { id: 'siege', name: 'ТЯЖЁЛЫЙ ПРОРЫВ', desc: 'Усиленные громилы и плотный штурм периметра', scrapBonus: 1.25, spawnMult: 1.2 },
]);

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
  const budget = 12 + w * 3.6;
  const counts = { walker: 0, runner: 0, spitter: 0, bomber: 0, stalker: 0, brute: 0, boss: boss ? 1 : 0 };
  const bossTier = boss ? Math.ceil(w / GAME.bossEvery) : 0;
  const modifier = !boss && w >= 3 ? WAVE_MODIFIERS[(w - 3) % WAVE_MODIFIERS.length] : null;

  // Гарантированные роли с мягкими потолками, затем добор бюджета ходоками.
  const bruteCount = w >= 4 ? Math.min(12, 1 + Math.floor((w - 4) / 2.1)) : 0;
  const spitterCount = w >= 3 ? Math.min(10, 1 + Math.floor((w - 3) / 1.8)) : 0;
  const bomberCount = w >= 3 ? Math.min(8, 1 + Math.floor((w - 3) / 2.4)) : 0;
  const stalkerCount = w >= 4 ? Math.min(8, 1 + Math.floor((w - 4) / 2.5)) : 0;
  const runnerCount = w >= 2 ? Math.min(26, 1 + Math.floor((w - 1) * 0.8)) : 0;

  counts.brute = bruteCount + (modifier?.id === 'siege' ? 1 : 0);
  counts.spitter = spitterCount + (modifier?.id === 'hazard' ? 1 : 0);
  counts.bomber = bomberCount + (modifier?.id === 'hazard' ? 2 : 0);
  counts.stalker = stalkerCount + (modifier?.id === 'hunt' ? 2 : 0);
  counts.runner = runnerCount + (modifier?.id === 'rush' ? 3 : 0);

  const spent =
    counts.brute * WAVE_COSTS.brute +
    counts.spitter * WAVE_COSTS.spitter +
    counts.bomber * WAVE_COSTS.bomber +
    counts.stalker * WAVE_COSTS.stalker +
    counts.runner * WAVE_COSTS.runner;
  let walkers = Math.ceil((budget - spent) / WAVE_COSTS.walker);
  if (walkers < 4) walkers = 4;
  if (w === 1) walkers = 16;
  counts.walker = walkers;

  const rng = mulberry32(0xb10c17 + w * 7919);
  if (w >= 3 && counts.walker > 5 && rng() < 0.55) {
    counts.walker -= 1;
    if (rng() < 0.5) counts.runner += 1;
    else counts.spitter += 1;
  }
  if (w >= 6 && counts.walker > 6 && rng() < 0.4) {
    counts.walker -= 1;
    counts.bomber += 1;
  }
  if (w >= 8 && counts.walker > 6 && rng() < 0.35) {
    counts.walker -= 2;
    counts.brute += 1;
  }

  const list = [];
  for (const type of ['walker', 'runner', 'spitter', 'bomber', 'stalker', 'brute']) {
    for (let i = 0; i < counts[type]; i += 1) list.push(type);
  }
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  if (boss) list.unshift('boss');

  return {
    wave: w,
    boss,
    bossTier,
    modifier,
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
