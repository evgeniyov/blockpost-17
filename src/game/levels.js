// «Блокпост-17» — два района операции.
// Все препятствия описаны AABB-габаритами (w по X, d по Z). Эти же данные
// используют симуляция (коллизии, поток пути), рендер (воксельная геометрия) и меню (схема).

function car(x, z, axis, color, variant = 'sedan') {
  const along = variant === 'van' ? 5.2 : 4.3;
  const across = variant === 'van' ? 2.4 : 2.0;
  return {
    kind: 'car',
    x,
    z,
    axis,
    w: axis === 'x' ? along : across,
    d: axis === 'x' ? across : along,
    h: variant === 'van' ? 2.2 : 1.5,
    solid: true,
    variant,
    color,
  };
}

function bus(x, z, color = '#b8892f') {
  return { kind: 'bus', x, z, axis: 'x', w: 7.2, d: 2.6, h: 3.2, solid: true, color };
}

function fence(x, z, axis, length) {
  return {
    kind: 'fence',
    x,
    z,
    axis,
    w: axis === 'x' ? length : 0.35,
    d: axis === 'x' ? 0.35 : length,
    h: 1.9,
    solid: true,
  };
}

function lamp(x, z, variant = 'warm') {
  return { kind: 'lamp', x, z, w: 0.3, d: 0.3, h: 5.6, solid: false, variant };
}

function tree(x, z, size = 1.2) {
  return { kind: 'tree', x, z, w: size, d: size, h: 4.4, solid: true };
}

function spawn(x, z, label) {
  return { x, z, label };
}

// ── Район 1: Проспект Строителей ─────────────────────────────────────────────

const avenue = {
  id: 'avenue',
  code: 'ПР-01',
  name: 'Проспект Строителей',
  shortName: 'Проспект',
  subtitle: 'Открытая улица. Машины, автобус и КПП дают укрытия, но заражённые лезут из всех переулков.',
  difficulty: 'СРЕДНЯЯ',
  difficultyLevel: 2,
  tags: ['Открытая улица', '7 точек прорыва', 'Укрытия из машин'],
  modifiers: { scrapMult: 1.0, enemyHpMult: 1.0, label: 'Стандартная операция' },
  briefing: [
    'Сектор 17. Проспект Строителей перекрыт с третьей недели карантина.',
    'Отряд «Сокол» держит дорогу к эвакуационному коридору. Держитесь до рассвета — подкрепление не придёт.',
  ],
  bounds: { minX: -21, maxX: 21, minZ: -11.6, maxZ: 11.0 },
  camera: { minX: -18.4, maxX: 18.4, minZ: -9.2, maxZ: 8.6 },
  ground: {
    style: 'avenue',
    road: { zMin: -5.4, zMax: 5.4 },
    sidewalk: { northMin: -12.4, southMax: 11.9 },
    crosswalks: [
      { x: -7.6, w: 3.2 },
      { x: 10.6, w: 3.2 },
    ],
    hazardZones: [
      { x: -10.2, z: 7.0, w: 7.2, d: 1.5 },
      { x: 16.6, z: 7.0, w: 4.2, d: 1.5 },
    ],
    puddles: [
      { x: -5.6, z: -1.4, r: 2.1 },
      { x: 11.8, z: 1.2, r: 1.7 },
      { x: -16.8, z: 4.2, r: 1.5 },
      { x: 3.4, z: -4.2, r: 1.2 },
    ],
    manholes: [
      { x: -2.0, z: 2.2 },
      { x: 13.6, z: -1.8 },
    ],
  },
  spawns: [
    spawn(-20.2, 0.0, 'Западный въезд'),
    spawn(20.2, 0.0, 'Восточный въезд'),
    spawn(-10.0, -10.2, 'Двор дома 17'),
    spawn(13.0, -10.2, 'Аптечный проезд'),
    spawn(-10.8, 9.9, 'Южный КПП · лево'),
    spawn(3.4, 9.9, 'Южный КПП · центр'),
    spawn(14.0, 9.9, 'Южный КПП · право'),
  ],
  props: [
    // Северный ряд домов; между домами — тёмные проезды.
    {
      kind: 'building',
      variant: 'apartment',
      x: -17,
      z: -16.0,
      w: 10,
      d: 7.6,
      h: 11.5,
      solid: true,
      seed: 11,
      label: 'ДОМ 17',
      sign: 'ДОМ 17',
      signColor: '#ffcf7a',
    },
    {
      kind: 'building',
      variant: 'shop',
      x: -4.5,
      z: -16.0,
      w: 7,
      d: 7.6,
      h: 8.6,
      solid: true,
      seed: 23,
      label: 'ГАСТРОНОМ 24',
      sign: 'ГАСТРОНОМ 24',
      signColor: '#ffb84a',
    },
    {
      kind: 'building',
      variant: 'apartment',
      x: 6.5,
      z: -16.0,
      w: 9,
      d: 7.6,
      h: 10.2,
      solid: true,
      seed: 37,
      label: 'ЖИЛОЙ КОРПУС',
      sign: 'ЖИЛОЙ КОРПУС',
      signColor: '#ffe1a6',
    },
    {
      kind: 'building',
      variant: 'pharmacy',
      x: 18.5,
      z: -16.0,
      w: 7,
      d: 7.6,
      h: 9.2,
      solid: true,
      seed: 41,
      label: 'АПТЕКА',
      sign: 'АПТЕКА • 24',
      signColor: '#7dffd8',
    },
    // Закрытый проезд между домами.
    { kind: 'fence', x: 0.5, z: -12.2, axis: 'x', w: 3.0, d: 0.35, h: 2.0, solid: true, variant: 'closed' },

    // Крупные укрытия на улице.
    bus(-17.4, -9.0, '#a9873c'),
    car(8.8, 3.1, 'x', '#7a3b32', 'sedan'),
    car(-10.2, -2.9, 'x', '#3d566e', 'sedan'),
    car(-5.2, 8.8, 'x', '#8a7a4f', 'hatch'),
    car(17.0, 4.8, 'z', '#2f3d55', 'van'),
    { kind: 'barricade', variant: 'concrete', x: -12.2, z: 7.6, w: 3.4, d: 0.8, h: 1.05, solid: true },
    { kind: 'barricade', variant: 'sandbag', x: -8.2, z: 7.6, w: 2.8, d: 0.9, h: 0.95, solid: true },
    { kind: 'barricade', variant: 'concrete', x: 12.2, z: 7.4, w: 3.2, d: 0.8, h: 1.05, solid: true },
    { kind: 'crates', x: 15.5, z: -9.6, w: 1.7, d: 1.6, h: 1.7, solid: true },
    { kind: 'crates', x: 16.9, z: -9.8, w: 1.3, d: 1.3, h: 1.2, solid: true },
    { kind: 'dumpster', x: -6.8, z: -10.0, w: 2.2, d: 1.4, h: 1.5, solid: true },
    { kind: 'dumpster', x: 11.4, z: -9.9, w: 2.0, d: 1.3, h: 1.45, solid: true, variant: 'blue' },
    tree(-14.6, 6.2),
    tree(-2.0, -6.4),
    tree(6.6, 9.0),
    { kind: 'kiosk', x: -19.0, z: 9.2, w: 2.4, d: 2.2, h: 2.7, solid: true, label: 'ПРЕССА' },
    { kind: 'tent', x: 19.0, z: 9.3, w: 3.0, d: 2.8, h: 2.6, solid: true, variant: 'checkpoint' },

    // Фонари (без коллизии, чтобы не цеплять бегуном).
    lamp(-15.0, -5.8, 'warm'),
    lamp(-3.0, -5.8, 'warm'),
    lamp(9.0, -5.8, 'warm'),
    lamp(18.4, -5.8, 'broken'),
    lamp(-12.2, 5.8, 'warm'),
    lamp(-3.8, 5.8, 'warm'),
    lamp(10.8, 5.8, 'warm'),

    // Ограждение периметра с проёмами под точки прорыва.
    fence(-21.9, -9.5, 'z', 4.2),
    fence(-21.9, 9.2, 'z', 4.2),
    fence(21.9, -9.5, 'z', 4.2),
    fence(21.9, 9.2, 'z', 4.2),
    fence(-17.5, 11.7, 'x', 8.0),
    fence(-3.45, 11.7, 'x', 9.3),
    fence(9.4, 11.7, 'x', 4.4),
    fence(18.95, 11.7, 'x', 5.1),

    // Мелкий декор без коллизии.
    { kind: 'rubble', x: -13.4, z: 10.2, w: 2.4, d: 1.1, solid: false },
    { kind: 'rubble', x: 10.4, z: 9.9, w: 1.8, d: 1.3, solid: false },
    { kind: 'cones', x: -14.8, z: 6.7, w: 1.5, d: 0.8, solid: false },
    { kind: 'trash', x: -9.4, z: -9.4, w: 1.0, d: 0.8, solid: false },
    { kind: 'trash', x: 18.2, z: 8.2, w: 0.9, d: 0.8, solid: false },
    { kind: 'tires', x: 16.0, z: -7.8, w: 1.2, d: 1.2, solid: false },
    { kind: 'barrel', x: 14.6, z: 8.9, w: 0.8, d: 0.8, solid: false, variant: 'fire' },
  ],
  theme: {
    id: 'avenue',
    sky: '#060c11',
    fog: '#0b141a',
    fogDensity: 0.0165,
    hemiSky: '#9bb7d4',
    hemiGround: '#2a2118',
    hemiIntensity: 0.78,
    sun: '#ffc58a',
    sunIntensity: 2.1,
    sunPos: [-14, 23, 11],
    fill: '#3c6b86',
    fillIntensity: 0.45,
    fillPos: [16, 12, -12],
    exposure: 1.08,
    window: '#ffd18a',
    windowDim: '#252c32',
    windowCool: '#bfe8ff',
    lamp: '#ffb45c',
    emergency: '#ff4b36',
    ground: '#242a2d',
    road: '#20262a',
    sidewalk: '#30363a',
    curb: '#42494b',
    marking: '#c8c2a8',
    hazard: '#e0b23c',
    glowWarm: '#ffb05a',
    glowRed: '#ff5a3c',
    particle: 'ash',
    particleColor: '#ffcf9a',
    accent: '#ffb84a',
  },
};

// ── Район 2: Городская больница № 4 ─────────────────────────────────────────

const hospital = {
  id: 'hospital',
  code: 'ГЦ-02',
  name: 'Городская больница № 4',
  shortName: 'Госпиталь',
  subtitle: 'Тесный двор у приёмного отделения. Меньше пространства для манёвра — больше деталей за риск.',
  difficulty: 'ПОВЫШЕННАЯ',
  difficultyLevel: 3,
  tags: ['Тесный двор', '+15% деталей', '+8% прочности заражённых'],
  modifiers: { scrapMult: 1.15, enemyHpMult: 1.08, label: '+15% деталей • +8% прочности врагов' },
  briefing: [
    'Городская больница № 4 стала эпицентром вспышки в восточном секторе.',
    'Приёмное отделение не эвакуировали. Теперь оттуда выходят не пациенты. Зачищайте двор и собирайте детали для отряда.',
  ],
  bounds: { minX: -17.5, maxX: 17.5, minZ: -11.2, maxZ: 10.6 },
  camera: { minX: -15.2, maxX: 15.2, minZ: -9.0, maxZ: 8.3 },
  ground: {
    style: 'hospital',
    courtyard: { minX: -12.2, maxX: 12.2, minZ: -10.8, maxZ: 8.2 },
    crosswalks: [{ x: 0, w: 3.2, zMin: -10.4, zMax: -6.6 }],
    hazardZones: [
      { x: -15.0, z: 6.5, w: 3.8, d: 2.9 },
      { x: 15.0, z: 6.5, w: 3.8, d: 2.9 },
    ],
    puddles: [
      { x: -15.4, z: -7.4, r: 1.8, toxic: true },
      { x: 15.2, z: -7.6, r: 1.7, toxic: true },
      { x: -1.6, z: 2.2, r: 1.9 },
      { x: 8.2, z: -2.6, r: 1.4 },
      { x: -7.2, z: 8.8, r: 1.2 },
    ],
    manholes: [
      { x: 4.0, z: 1.6 },
      { x: -8.0, z: -5.8 },
    ],
  },
  spawns: [
    spawn(-16.7, 0.5, 'Западные ворота'),
    spawn(16.7, 0.5, 'Восточные ворота'),
    spawn(-13.6, -10.1, 'Приёмное отделение · лево'),
    spawn(13.6, -10.1, 'Приёмное отделение · право'),
    spawn(-12.0, 9.7, 'Южный забор · лево'),
    spawn(0.2, 9.8, 'Южный забор · центр'),
    spawn(11.2, 9.8, 'Южный забор · право'),
  ],
  props: [
    {
      kind: 'building',
      variant: 'hospital',
      x: 0,
      z: -16.3,
      w: 22,
      d: 8.4,
      h: 12.8,
      solid: true,
      seed: 71,
      label: 'ГОРОДСКАЯ БОЛЬНИЦА № 4',
      sign: 'БОЛЬНИЦА № 4',
      signColor: '#ff6a5a',
      cross: true,
    },
    {
      kind: 'building',
      variant: 'clinic',
      x: -17.2,
      z: -17.0,
      w: 10.4,
      d: 9.0,
      h: 8.6,
      solid: true,
      seed: 73,
      label: 'ИНФЕКЦИОННЫЙ КОРПУС',
      sign: 'ИНФЕКЦИОННЫЙ КОРПУС',
      signColor: '#8fe4ff',
    },
    {
      kind: 'building',
      variant: 'clinic',
      x: 17.2,
      z: -17.0,
      w: 10.4,
      d: 9.0,
      h: 8.6,
      solid: true,
      seed: 79,
      label: 'ПРИЁМНОЕ ОТДЕЛЕНИЕ',
      sign: 'ПРИЁМНОЕ ОТДЕЛЕНИЕ',
      signColor: '#ffb07a',
    },

    // Машины скорой помощи и брошенный транспорт.
    {
      kind: 'car',
      x: -8.4,
      z: 5.5,
      axis: 'x',
      w: 4.8,
      d: 2.2,
      h: 2.25,
      solid: true,
      variant: 'ambulance',
      color: '#e8e3d6',
    },
    {
      kind: 'car',
      x: 10.8,
      z: 4.2,
      axis: 'z',
      w: 2.2,
      d: 4.8,
      h: 2.25,
      solid: true,
      variant: 'ambulance',
      color: '#e8e3d6',
    },
    car(4.4, 8.2, 'x', '#4d5a43', 'sedan'),

    // КПП у западных ворот.
    { kind: 'barricade', variant: 'concrete', x: -13.8, z: 3.8, w: 0.8, d: 3.2, h: 1.05, solid: true },
    { kind: 'barricade', variant: 'concrete', x: -13.8, z: -3.8, w: 0.8, d: 3.2, h: 1.05, solid: true },
    { kind: 'barricade', variant: 'sandbag', x: -15.6, z: 3.6, w: 1.6, d: 1.0, h: 0.9, solid: true },

    // Сортировочные палатки.
    { kind: 'tent', x: -15.0, z: 8.7, w: 3.2, d: 2.8, h: 2.7, solid: true, variant: 'triage' },
    { kind: 'tent', x: 15.9, z: 8.7, w: 3.2, d: 2.8, h: 2.7, solid: true, variant: 'triage' },

    // Кислородные баллоны, ящики, мусорные контейнеры.
    { kind: 'tanks', x: 5.8, z: -9.8, w: 1.8, d: 1.5, h: 1.7, solid: true },
    { kind: 'tanks', x: 7.4, z: -9.9, w: 1.2, d: 1.2, h: 1.5, solid: true },
    { kind: 'crates', x: -4.8, z: -9.7, w: 1.8, d: 1.5, h: 1.6, solid: true },
    { kind: 'crates', x: -6.3, z: -9.8, w: 1.3, d: 1.3, h: 1.25, solid: true, variant: 'med' },
    { kind: 'dumpster', x: -8.4, z: -9.5, w: 2.2, d: 1.4, h: 1.5, solid: true, variant: 'blue' },
    { kind: 'barrel', x: -16.2, z: -8.8, w: 1.1, d: 1.1, h: 1.25, solid: true, variant: 'toxic' },
    { kind: 'barrel', x: 16.0, z: -8.8, w: 1.1, d: 1.1, h: 1.25, solid: true, variant: 'toxic' },
    { kind: 'stretcher', x: 0.6, z: -8.7, w: 1.8, d: 0.9, solid: false },

    // Сторожка у западных ворот, деревья, фонари.
    { kind: 'kiosk', x: -17.0, z: -6.6, w: 2.2, d: 2.2, h: 2.8, solid: true, variant: 'guard', label: 'ОХРАНА' },
    tree(-16.6, 6.0, 1.2),
    tree(-6.4, 9.4, 1.2),
    lamp(-12.6, -5.8, 'cold'),
    lamp(-2.4, -5.8, 'cold'),
    lamp(8.2, -5.8, 'cold'),
    lamp(-10.2, 4.0, 'red'),
    lamp(4.9, 6.1, 'cold'),
    lamp(15.2, -3.2, 'cold'),

    // Ограждение с проёмами.
    fence(-18.3, -8.2, 'z', 5.2),
    fence(-18.3, 8.1, 'z', 5.4),
    fence(18.3, -8.2, 'z', 5.2),
    fence(18.3, 8.1, 'z', 5.4),
    fence(-16.0, 11.2, 'x', 3.0),
    fence(-6.15, 11.2, 'x', 6.7),
    fence(5.7, 11.2, 'x', 5.4),
    fence(15.65, 11.2, 'x', 3.7),

    // Декор.
    { kind: 'rubble', x: -11.2, z: 7.4, w: 1.8, d: 1.0, solid: false },
    { kind: 'rubble', x: 7.4, z: 8.4, w: 1.2, d: 0.9, solid: false },
    { kind: 'cones', x: -12.8, z: 6.8, w: 1.4, d: 0.8, solid: false },
    { kind: 'trash', x: -9.8, z: -9.0, w: 0.9, d: 0.8, solid: false },
    { kind: 'trash', x: 13.9, z: -8.6, w: 0.9, d: 0.8, solid: false },
    { kind: 'tires', x: 14.0, z: 7.4, w: 1.0, d: 1.0, solid: false },
  ],
  theme: {
    id: 'hospital',
    sky: '#050d11',
    fog: '#0a181d',
    fogDensity: 0.0185,
    hemiSky: '#8fb8c9',
    hemiGround: '#14201e',
    hemiIntensity: 0.72,
    sun: '#b9d9ff',
    sunIntensity: 1.65,
    sunPos: [-10, 22, 8],
    fill: '#ff5a4a',
    fillIntensity: 0.28,
    fillPos: [0, 9, -11],
    exposure: 1.06,
    window: '#b8f1ee',
    windowDim: '#1b2a2d',
    windowCool: '#8fe4ff',
    lamp: '#c9edff',
    emergency: '#ff4b36',
    ground: '#1f292c',
    road: '#1a2326',
    sidewalk: '#273336',
    curb: '#364347',
    marking: '#b9c4be',
    hazard: '#e0b23c',
    glowWarm: '#bfe9ff',
    glowRed: '#ff5a3c',
    particle: 'motes',
    particleColor: '#a9e7e1',
    accent: '#5fe0c0',
  },
};

export const LEVELS = Object.freeze([avenue, hospital]);
export const LEVELS_BY_ID = Object.fromEntries(LEVELS.map((l) => [l.id, l]));

export function getLevel(id) {
  return LEVELS_BY_ID[id] || LEVELS[0];
}

// Габариты района для рендера (с запасом под здания и фоновые кварталы).
export function getVisualBounds(level) {
  return {
    minX: level.bounds.minX - 9,
    maxX: level.bounds.maxX + 9,
    minZ: level.bounds.minZ - 12,
    maxZ: level.bounds.maxZ + 7,
  };
}

export function getSpawnLabel(level, index) {
  return level.spawns[index]?.label || 'Точка прорыва';
}
