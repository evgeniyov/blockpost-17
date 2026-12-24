/**
 * «Блокпост-17» — процедурный звуковой движок на Web Audio API.
 *
 * Никаких аудиофайлов и внешних библиотек: выстрелы, голоса заражённых,
 * UI-щелчки, способности и фоновая атмосфера синтезируются на лету
 * (осцилляторы, шумовые буферы, фильтры, огибающие, лёгкая сатурация
 * и короткий свёрточный реверб).
 *
 * Контракт:
 *   const audio = createAudioManager({ muted?, storageKey? });
 *   await audio.unlock();                 // из пользовательского жеста (клик/клавиша)
 *   audio.setTheme('menu' | 'avenue' | 'hospital' | null);
 *   audio.setIntensity(0..1);             // плавно усиливает пульс/бас и тревожность
 *   audio.play('shoot_pistol', { volume, pitch, pan });
 *   audio.setMuted(true); audio.toggleMuted(); audio.isMuted();
 *   audio.stopAll(); audio.dispose();
 *
 * До unlock() AudioContext не создаётся, play() — безопасный no-op.
 * Модуль без исключений импортируется в Node (там unlock() вернёт false).
 */

const STORAGE_KEY_DEFAULT = 'blockpost17.sound';
const MAX_VOICES = 22; // одновременных голосов SFX; лишние вытесняются по приоритету
const EPS = 0.0001; // «почти ноль» для экспоненциальных огибающих (в Web Audio нельзя 0)
const THEME_NAMES = new Set(['menu', 'avenue', 'hospital']);
const NO_OPTS = Object.freeze({});

// ---------------------------------------------------------------------------
// Мелкие утилиты
// ---------------------------------------------------------------------------

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function finiteOr(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function rand(min, max) {
  return min + Math.random() * (max - min);
}

// localStorage — браузерный API: в Node его экспериментальный геттер печатает
// предупреждение при обращении, поэтому сначала убеждаемся, что есть window.
// Доступ может бросать (приватный режим, sandbox) — молча игнорируем.
function browserStorage() {
  try {
    if (typeof globalThis.window === 'undefined') return null;
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

function readStoredMuted(key) {
  try {
    const store = browserStorage();
    const raw = store ? store.getItem(key) : null;
    if (raw === '1' || raw === 'true') return true;
    if (raw === '0' || raw === 'false') return false;
  } catch {
    /* хранилище недоступно */
  }
  return null;
}

function writeStoredMuted(key, muted) {
  try {
    const store = browserStorage();
    if (store) store.setItem(key, muted ? '1' : '0');
  } catch {
    /* хранилище недоступно */
  }
}

/**
 * Перкуссионная огибающая: короткий линейный подъём → экспоненциальный спад.
 * Возвращает момент полного затухания.
 */
function perc(param, t0, peak, attack, decay) {
  const a = Math.max(attack, 0.0008);
  const d = Math.max(decay, 0.008);
  const top = Math.max(peak, 0.0002);
  param.setValueAtTime(EPS, t0);
  param.linearRampToValueAtTime(top, t0 + a);
  param.exponentialRampToValueAtTime(EPS, t0 + a + d);
  param.setValueAtTime(0, t0 + a + d + 0.002);
  return t0 + a + d;
}

/**
 * Плавная огибающая «подушки»: attack → hold → экспоненциальный release.
 * Возвращает момент полного затухания.
 */
function swell(param, t0, peak, attack, hold, release) {
  const a = Math.max(attack, 0.001);
  const h = Math.max(hold, 0);
  const r = Math.max(release, 0.01);
  const top = Math.max(peak, 0.0002);
  param.setValueAtTime(EPS, t0);
  param.linearRampToValueAtTime(top, t0 + a);
  if (h > 0.004) param.setValueAtTime(top, t0 + a + h);
  param.exponentialRampToValueAtTime(EPS, t0 + a + h + r);
  param.setValueAtTime(0, t0 + a + h + r + 0.002);
  return t0 + a + h + r;
}

// ---------------------------------------------------------------------------
// Звуковые билдеры SFX
//
// Каждый билдер получает объект голоса `v` (см. newVoice ниже) и строит
// граф нод, привязанный к `v.root`. Время `t` — относительно начала голоса,
// частота/скорость шума автоматически масштабируются на `v.pitch`.
// ---------------------------------------------------------------------------

/**
 * Низкое гортанное рычание: две расстроенные пилы через формантный фильтр,
 * низкое тело, шумное «дыхание», субтон и амплитудная пульсация (AM).
 * AM вынесена на отдельный гейн, чтобы не уводить огибающую в минус.
 */
function voiceGrowl(
  v,
  {
    t = 0,
    dur = 0.6,
    base = 64,
    sweep = 0.85,
    formant = 420,
    peak = 0.38,
    am = 9,
    noise = 0.2,
    attack = 0.07,
    release = 0.22,
    sub = 0.4,
    dest = null,
  } = {},
) {
  const target = dest || v.root;
  const at = v.t0 + t;
  const env = v.gain(0, target);
  const a = Math.min(Math.max(attack, 0.01), dur * 0.45);
  const r = Math.min(Math.max(release, 0.03), Math.max(0.03, dur - a - 0.02));
  const hold = Math.max(0, dur - a - r);
  swell(env.gain, at, peak, a, hold, r);

  // «Гортань»: полоса, которая медленно сползает вниз.
  const amNode = v.gain(0.72, env);
  const form = v.filter('bandpass', formant, 1.7, amNode);
  form.frequency.setValueAtTime(Math.max(20, formant * v.pitch), at);
  form.frequency.linearRampToValueAtTime(Math.max(20, formant * 0.72 * v.pitch), at + dur);
  const body = v.filter('lowpass', 230, 0.8, amNode);

  const f0 = base * v.pitch;
  const glide = dur * 0.82;
  v.osc({ type: 'sawtooth', freq: f0, to: f0 * sweep, t, dur: dur + 0.04, dest: form, glide });
  v.osc({ type: 'sawtooth', freq: f0 * 1.012, to: f0 * 1.012 * sweep, t, dur: dur + 0.04, dest: form, glide, detune: 9 });
  v.osc({ type: 'sawtooth', freq: f0 * 0.5, to: f0 * 0.5 * sweep, t, dur: dur + 0.04, dest: body, glide });

  // Хриплое дыхание.
  if (noise > 0) {
    const breath = v.filter('bandpass', formant * 1.7, 0.9, amNode);
    v.noise({ color: 'pink', t, dur: dur + 0.04, dest: breath, rate: 0.9 });
  }
  // Горловая пульсация: база 0.72 ± 0.28, в минус не уходит.
  if (am > 0) v.mod(amNode.gain, { freq: am, depth: 0.28, t, dur: dur + 0.04 });

  // Субтон — отдельной огибающей, чтобы не «съедался» формантой.
  if (sub > 0) {
    v.tone({
      type: 'sine',
      freq: f0 * 0.5,
      to: f0 * 0.5 * sweep,
      t,
      dur: dur * 0.85,
      peak: peak * sub,
      attack: a,
      glide: dur * 0.7,
      dest: target,
    });
  }
}

// ----------------------------- UI -----------------------------------------

function sUiClick(v) {
  // Короткий тихий щелчок терминала.
  v.tone({ type: 'triangle', freq: 760, to: 540, t: 0, dur: 0.04, peak: 0.3, attack: 0.0015, glide: 0.03 });
  v.tone({ type: 'sine', freq: 1480, to: 1180, t: 0, dur: 0.016, peak: 0.1, attack: 0.001 });
  v.noiseHit({ color: 'white', t: 0, dur: 0.016, peak: 0.11, attack: 0.001, filter: 'highpass', freq: 2600, q: 0.6 });
}

function sUiHover(v) {
  // Едва слышный «тик» при наведении.
  v.tone({ type: 'sine', freq: 1180, to: 980, t: 0, dur: 0.026, peak: 0.13, attack: 0.004 });
  v.noiseHit({ color: 'white', t: 0, dur: 0.012, peak: 0.04, attack: 0.001, filter: 'highpass', freq: 3200, q: 0.5 });
}

function sUiPurchase(v) {
  // Тёплый восходящий аккорд C5–E5–G5 и мягкий «звон» покупки.
  for (const [f, t] of [[523.25, 0], [659.25, 0.075], [783.99, 0.15]]) {
    v.tone({ type: 'triangle', freq: f, t, dur: 0.24, peak: 0.19, attack: 0.008 });
    v.tone({ type: 'sine', freq: f * 2, t: t + 0.005, dur: 0.15, peak: 0.06, attack: 0.006 });
  }
  v.tone({ type: 'sine', freq: 1567.98, t: 0.17, dur: 0.38, peak: 0.085, attack: 0.012 });
  v.tone({ type: 'sine', freq: 2093, t: 0.19, dur: 0.3, peak: 0.042, attack: 0.012 });
  v.noiseHit({ color: 'white', t: 0.16, dur: 0.07, peak: 0.028, attack: 0.01, filter: 'highpass', freq: 4200, q: 0.5 });
}

function sUiDeny(v) {
  // Два низких «бум-бум»: мягкий отказ без резкости.
  for (const [t, f] of [[0, 156], [0.1, 132]]) {
    const env = v.gain(0);
    const lp = v.filter('lowpass', 540, 1.1, env);
    v.osc({ type: 'square', freq: f, to: f * 0.86, t, dur: 0.085, dest: lp, glide: 0.075 });
    v.osc({ type: 'sine', freq: f * 0.5, to: f * 0.44, t, dur: 0.085, dest: lp, glide: 0.075 });
    perc(env.gain, v.t0 + t, 0.2, 0.006, 0.075);
  }
}

// --------------------------- Оружие ----------------------------------------

function sShootPistol(v) {
  // Сухой короткий хлопок: низкое тело, воздушный треск, лёгкий щелчок затвора.
  v.tone({ type: 'triangle', freq: 185 + rand(-8, 8), to: 64, t: 0, dur: 0.085, peak: 0.58, attack: 0.002, glide: 0.06 });
  v.noiseHit({ color: 'white', t: 0, dur: 0.062, peak: 0.52, attack: 0.001, filter: 'bandpass', freq: 1500, freqEnd: 520, q: 0.7, glide: 0.055 });
  v.noiseHit({ color: 'white', t: 0, dur: 0.02, peak: 0.26, attack: 0.001, filter: 'highpass', freq: 2700, q: 0.5 });
  v.tone({ type: 'square', freq: 1450, to: 720, t: 0.028, dur: 0.018, peak: 0.06, attack: 0.001 });
}

function sShootSmg(v) {
  // Быстрый лёгкий щелчок; при частых вызовах складывается в дробь.
  v.tone({ type: 'square', freq: 245 + rand(-10, 10), to: 112, t: 0, dur: 0.042, peak: 0.3, attack: 0.0015, glide: 0.032 });
  v.noiseHit({ color: 'white', t: 0, dur: 0.04, peak: 0.46, attack: 0.001, filter: 'bandpass', freq: 2100, freqEnd: 900, q: 0.85, glide: 0.038 });
  v.noiseHit({ color: 'white', t: 0, dur: 0.012, peak: 0.18, attack: 0.001, filter: 'highpass', freq: 3600, q: 0.5 });
  v.tone({ type: 'square', freq: 1900, to: 1000, t: 0.02, dur: 0.013, peak: 0.045, attack: 0.001 });
}

function sShootShotgun(v) {
  // Тяжёлый бум: сатурированное НЧ-тело + широкий шум + сухой треск.
  const out = v.shaper();
  v.tone({ type: 'sine', freq: 118 + rand(-6, 6), to: 38, t: 0, dur: 0.28, peak: 0.95, attack: 0.003, glide: 0.2, dest: out });
  v.tone({ type: 'triangle', freq: 72, to: 30, t: 0, dur: 0.24, peak: 0.55, attack: 0.004, glide: 0.18, dest: out });
  v.noiseHit({ color: 'brown', t: 0, dur: 0.27, peak: 0.78, attack: 0.002, filter: 'lowpass', freq: 1400, freqEnd: 240, q: 0.7, glide: 0.2, dest: out });
  v.noiseHit({ color: 'pink', t: 0.05, dur: 0.2, peak: 0.24, attack: 0.004, filter: 'bandpass', freq: 600, freqEnd: 250, q: 0.7, glide: 0.16, dest: out });
  // Сухой ВЧ-треск поверх сатурации — чтобы бум оставался «читаемым».
  v.noiseHit({ color: 'white', t: 0, dur: 0.032, peak: 0.42, attack: 0.001, filter: 'highpass', freq: 2300, q: 0.5 });
}

function sShootRifle(v) {
  // Плотный «автоматный» выстрел: крепкое тело, шум, лязг затвора.
  // Один вызов — один патрон; частые вызовы подряд дают плотную очередь.
  const out = v.shaper();
  v.tone({ type: 'triangle', freq: 165 + rand(-8, 8), to: 58, t: 0, dur: 0.092, peak: 0.62, attack: 0.002, glide: 0.068, dest: out });
  v.noiseHit({ color: 'white', t: 0, dur: 0.072, peak: 0.56, attack: 0.001, filter: 'bandpass', freq: 1300, freqEnd: 440, q: 0.7, glide: 0.06, dest: out });
  v.noiseHit({ color: 'white', t: 0, dur: 0.015, peak: 0.28, attack: 0.001, filter: 'highpass', freq: 2900, q: 0.5 });
  v.noiseHit({ color: 'white', t: 0.032, dur: 0.03, peak: 0.13, attack: 0.002, filter: 'bandpass', freq: 2400, q: 2.2 });
  v.tone({ type: 'square', freq: 920, to: 600, t: 0.032, dur: 0.02, peak: 0.05, attack: 0.001 });
}

function sShootSniper(v) {
  // Резкий мощный выстрел с эхом в застройке: треск → удар → три затухающих отражения.
  const out = v.shaper();
  v.noiseHit({ color: 'white', t: 0, dur: 0.032, peak: 0.72, attack: 0.0008, filter: 'highpass', freq: 2700, q: 0.5 });
  v.tone({ type: 'sine', freq: 150 + rand(-5, 5), to: 34, t: 0, dur: 0.42, peak: 1.0, attack: 0.002, glide: 0.26, dest: out });
  v.tone({ type: 'sawtooth', freq: 96, to: 40, t: 0, dur: 0.16, peak: 0.24, attack: 0.002, glide: 0.1, dest: out });
  v.noiseHit({ color: 'brown', t: 0, dur: 0.36, peak: 0.82, attack: 0.002, filter: 'lowpass', freq: 2400, freqEnd: 160, q: 0.6, glide: 0.3, dest: out });
  // Эхо: с каждым отражением тише и глуше.
  v.noiseHit({ color: 'pink', t: 0.15, dur: 0.22, peak: 0.16, attack: 0.012, filter: 'lowpass', freq: 1100, freqEnd: 350, q: 0.6, glide: 0.2 });
  v.noiseHit({ color: 'pink', t: 0.34, dur: 0.28, peak: 0.085, attack: 0.02, filter: 'lowpass', freq: 750, freqEnd: 260, q: 0.6, glide: 0.25 });
  v.noiseHit({ color: 'pink', t: 0.58, dur: 0.34, peak: 0.045, attack: 0.03, filter: 'lowpass', freq: 520, freqEnd: 200, q: 0.6, glide: 0.3 });
  // Гулкий «хвост» выстрела.
  v.tone({ type: 'sine', freq: 58, to: 44, t: 0.06, dur: 0.5, peak: 0.16, attack: 0.03, glide: 0.4 });
}

function sShootFlamer(v) {
  // Шипящее пламя: полосовой «ш-ш-ш», низкий рокот и редкие потрескивания.
  const hissEnv = v.gain(0);
  const hissF = v.filter('bandpass', 1400, 0.55, hissEnv);
  hissF.frequency.setValueAtTime(1400 * v.pitch, v.t0);
  hissF.frequency.exponentialRampToValueAtTime(750 * v.pitch, v.t0 + 0.52);
  v.noise({ color: 'white', t: 0, dur: 0.58, dest: hissF, rate: 1 });
  swell(hissEnv.gain, v.t0, 0.44, 0.045, 0.2, 0.31);

  const roarEnv = v.gain(0);
  const roarF = v.filter('lowpass', 320, 0.8, roarEnv);
  v.noise({ color: 'pink', t: 0, dur: 0.54, dest: roarF, rate: 0.8 });
  swell(roarEnv.gain, v.t0, 0.32, 0.05, 0.16, 0.29);

  for (let i = 0; i < 5; i++) {
    v.noiseHit({
      color: 'white',
      t: 0.04 + Math.random() * 0.34,
      dur: 0.018,
      peak: 0.09 + Math.random() * 0.08,
      attack: 0.001,
      filter: 'bandpass',
      freq: 2200 + Math.random() * 1800,
      q: 1.4,
    });
  }
}

function sShootTurret(v) {
  // «Механический поп»: квадратный тон с падением, металлический призвук, пневмо-щелчок.
  const env = v.gain(0);
  const bp = v.filter('bandpass', 700, 1.5, env);
  v.osc({ type: 'square', freq: 360 + rand(-10, 10), to: 150, t: 0, dur: 0.07, dest: bp, glide: 0.055 });
  v.osc({ type: 'sine', freq: 92, to: 60, t: 0, dur: 0.085, dest: env, glide: 0.06 });
  perc(env.gain, v.t0, 0.62, 0.002, 0.075);

  v.tone({ type: 'triangle', freq: 1850, to: 1620, t: 0.004, dur: 0.06, peak: 0.09, attack: 0.002 });
  v.tone({ type: 'sine', freq: 2450, t: 0.004, dur: 0.045, peak: 0.045, attack: 0.002 });
  v.noiseHit({ color: 'white', t: 0, dur: 0.05, peak: 0.38, attack: 0.001, filter: 'bandpass', freq: 1900, freqEnd: 700, q: 0.9, glide: 0.05 });
  v.noiseHit({ color: 'white', t: 0, dur: 0.012, peak: 0.18, attack: 0.001, filter: 'highpass', freq: 3000, q: 0.5 });
}

function sReloadStart(v) {
  // Магазин выщёлкивается: сухие металлические щелчки и низкий стук.
  v.noiseHit({ color: 'white', t: 0, dur: 0.028, peak: 0.34, attack: 0.001, filter: 'bandpass', freq: 2300, q: 2.4 });
  v.tone({ type: 'square', freq: 620, to: 380, t: 0, dur: 0.03, peak: 0.08, attack: 0.001 });
  v.noiseHit({ color: 'white', t: 0.085, dur: 0.05, peak: 0.28, attack: 0.002, filter: 'bandpass', freq: 1450, q: 1.8 });
  v.noiseHit({ color: 'pink', t: 0.085, dur: 0.11, peak: 0.26, attack: 0.003, filter: 'lowpass', freq: 420, q: 0.7 });
  v.tone({ type: 'sine', freq: 130, to: 82, t: 0.085, dur: 0.1, peak: 0.22, attack: 0.004 });
  v.noiseHit({ color: 'white', t: 0.17, dur: 0.025, peak: 0.16, filter: 'bandpass', freq: 3000, q: 2.2 });
}

function sReloadDone(v) {
  // Затвор досылает патрон: клик — лязг — металлический звон и тяжёлый «вставили магазин».
  v.noiseHit({ color: 'white', t: 0.02, dur: 0.03, peak: 0.32, attack: 0.001, filter: 'bandpass', freq: 1900, q: 2.0 });
  v.noiseHit({ color: 'white', t: 0.095, dur: 0.045, peak: 0.42, attack: 0.0015, filter: 'bandpass', freq: 2700, q: 1.6 });
  v.tone({ type: 'square', freq: 480, to: 260, t: 0.095, dur: 0.035, peak: 0.09, attack: 0.001 });
  v.tone({ type: 'triangle', freq: 2150, to: 1900, t: 0.1, dur: 0.14, peak: 0.1, attack: 0.002 });
  v.tone({ type: 'sine', freq: 3200, t: 0.1, dur: 0.08, peak: 0.05, attack: 0.002 });
  v.tone({ type: 'sine', freq: 120, to: 72, t: 0.18, dur: 0.11, peak: 0.24, attack: 0.003 });
  v.noiseHit({ color: 'pink', t: 0.18, dur: 0.09, peak: 0.18, filter: 'lowpass', freq: 360, q: 0.7 });
}

function sEmpty(v) {
  // Сухой щелчок бойка вхолостую.
  v.tone({ type: 'square', freq: 420, to: 220, t: 0, dur: 0.03, peak: 0.16, attack: 0.001 });
  v.noiseHit({ color: 'white', t: 0, dur: 0.02, peak: 0.26, attack: 0.001, filter: 'bandpass', freq: 1800, q: 2.2 });
  v.tone({ type: 'sine', freq: 160, to: 110, t: 0, dur: 0.045, peak: 0.12, attack: 0.002 });
}

// ----------------------------- Бой -----------------------------------------

function sHit(v) {
  // Короткий влажный шлепок попадания.
  const p = rand(0.94, 1.06);
  v.tone({ type: 'sine', freq: 128 * p, to: 62 * p, t: 0, dur: 0.07, peak: 0.4, attack: 0.002, glide: 0.05 });
  v.noiseHit({ color: 'pink', t: 0, dur: 0.055, peak: 0.36, attack: 0.0015, filter: 'bandpass', freq: 720, freqEnd: 380, q: 1.1, glide: 0.05 });
  v.noiseHit({ color: 'white', t: 0, dur: 0.014, peak: 0.12, attack: 0.001, filter: 'highpass', freq: 2500, q: 0.6 });
}

function sKill(v) {
  // Тяжёлый удар + хруст и глухой «осевший» хвост.
  const p = rand(0.94, 1.06);
  v.tone({ type: 'sine', freq: 96 * p, to: 40 * p, t: 0, dur: 0.18, peak: 0.62, attack: 0.003, glide: 0.13 });
  v.noiseHit({ color: 'pink', t: 0, dur: 0.13, peak: 0.42, attack: 0.002, filter: 'bandpass', freq: 520, freqEnd: 220, q: 0.9, glide: 0.1 });
  v.noiseHit({ color: 'white', t: 0.01, dur: 0.03, peak: 0.16, attack: 0.001, filter: 'bandpass', freq: 1500, freqEnd: 800, q: 1.2 });
  v.noiseHit({ color: 'brown', t: 0.12, dur: 0.16, peak: 0.22, attack: 0.01, filter: 'lowpass', freq: 300, q: 0.7 });
}

function sZombieBite(v) {
  // Влажный щёлк челюстей + низкое рычание и второй «прикус».
  const p = rand(0.9, 1.08);
  v.noiseHit({ color: 'pink', t: 0, dur: 0.045, peak: 0.5, attack: 0.001, filter: 'bandpass', freq: 950 * p, freqEnd: 500 * p, q: 1.4, glide: 0.04 });
  v.noiseHit({ color: 'white', t: 0.012, dur: 0.02, peak: 0.22, attack: 0.001, filter: 'highpass', freq: 2600, q: 0.7 });
  v.noiseHit({ color: 'pink', t: 0.08, dur: 0.055, peak: 0.36, attack: 0.002, filter: 'bandpass', freq: 700 * p, freqEnd: 380 * p, q: 1.2, glide: 0.05 });
  voiceGrowl(v, { t: 0.01, dur: 0.26, base: 74 * p, sweep: 0.86, formant: 430, peak: 0.3, am: 11, noise: 0.5, attack: 0.03, release: 0.1, sub: 0.4 });
}

function sZombieGrowl(v) {
  // Низкое гортанное рычание: долгая неровная форма + суб-бас.
  const p = rand(0.86, 1.12);
  voiceGrowl(v, {
    t: 0,
    dur: rand(0.55, 0.8),
    base: 62 * p,
    sweep: rand(0.78, 0.92),
    formant: rand(380, 520),
    peak: 0.5,
    am: rand(7.5, 11),
    noise: 0.55,
    attack: 0.09,
    release: 0.24,
    sub: 0.4,
  });
  v.tone({ type: 'sine', freq: 48 * p, to: 36 * p, t: 0.04, dur: 0.4, peak: 0.16, attack: 0.1, glide: 0.3 });
}

function sZombieDeath(v) {
  // Падающее рычание, переходящее в хрип, и глухой удар тела.
  const p = rand(0.88, 1.1);
  voiceGrowl(v, {
    t: 0,
    dur: rand(0.55, 0.7),
    base: 88 * p,
    sweep: 0.55,
    formant: rand(480, 600),
    peak: 0.52,
    am: rand(10, 14),
    noise: 0.62,
    attack: 0.03,
    release: 0.28,
    sub: 0.36,
  });
  v.noiseHit({ color: 'pink', t: 0.08, dur: 0.4, peak: 0.24, attack: 0.05, filter: 'bandpass', freq: 620, freqEnd: 220, q: 0.9, glide: 0.4 });
  v.tone({ type: 'sine', freq: 84 * p, to: 42, t: 0.36, dur: 0.2, peak: 0.34, attack: 0.006, glide: 0.14 });
  v.noiseHit({ color: 'brown', t: 0.36, dur: 0.16, peak: 0.28, attack: 0.005, filter: 'lowpass', freq: 280, q: 0.7 });
}

function sBossRoar(v) {
  // Многослойный рёв: два гортанных «голоса», инфра-удар, дыхание и хвост-эхо.
  const p = rand(0.95, 1.05);
  const out = v.shaper();
  voiceGrowl(v, {
    dest: out,
    t: 0,
    dur: 1.5,
    base: 52 * p,
    sweep: 0.72,
    formant: 300,
    peak: 0.72,
    am: 6.5,
    noise: 0.55,
    attack: 0.14,
    release: 0.55,
    sub: 0.55,
  });
  voiceGrowl(v, {
    dest: out,
    t: 0.06,
    dur: 1.35,
    base: 78 * p,
    sweep: 0.65,
    formant: 560,
    peak: 0.42,
    am: 9.5,
    noise: 0.6,
    attack: 0.12,
    release: 0.5,
    sub: 0.2,
  });
  v.tone({ type: 'sine', freq: 46, to: 30, t: 0, dur: 1.1, peak: 0.6, attack: 0.08, glide: 0.8, dest: out });
  v.noiseHit({ color: 'pink', t: 0.05, dur: 0.9, peak: 0.32, attack: 0.15, filter: 'bandpass', freq: 460, freqEnd: 260, q: 0.8, glide: 0.8, dest: out });
  v.noiseHit({ color: 'white', t: 0.02, dur: 0.25, peak: 0.12, attack: 0.06, filter: 'bandpass', freq: 1800, freqEnd: 900, q: 0.9, glide: 0.25 });
  v.tone({ type: 'sine', freq: 58, to: 36, t: 0.55, dur: 0.9, peak: 0.22, attack: 0.1, glide: 0.7 });
}

function sBossWindup(v) {
  // Нарастающий гул перед ударом: тон ползёт вверх, тремоло учащается.
  const dur = 1.05;
  const at = v.t0;
  const env = v.gain(0);
  swell(env.gain, at, 0.55, 0.35, 0.45, 0.18);
  const am = v.gain(0.78, env);

  const f = v.filter('lowpass', 420, 1.2, am);
  f.frequency.setValueAtTime(260 * v.pitch, at);
  f.frequency.exponentialRampToValueAtTime(1400 * v.pitch, at + dur);
  v.osc({ type: 'sawtooth', freq: 42, to: 96, t: 0, dur: dur + 0.05, dest: f, glide: dur });
  v.osc({ type: 'sawtooth', freq: 63, to: 144, t: 0, dur: dur + 0.05, dest: f, glide: dur, detune: 7 });
  v.osc({ type: 'square', freq: 84, to: 192, t: 0, dur: dur + 0.05, dest: f, glide: dur });

  // Тремоло ускоряется: 6 → 15 Гц.
  v.mod(am.gain, { freq: 6, to: 15, depth: 0.22, t: 0, dur: dur + 0.04 });

  // Шумовой «вдох».
  const nf = v.filter('bandpass', 500, 1.0, am);
  nf.frequency.setValueAtTime(400 * v.pitch, at);
  nf.frequency.exponentialRampToValueAtTime(1800 * v.pitch, at + dur);
  v.noise({ color: 'pink', t: 0, dur: dur + 0.02, dest: nf, rate: 1 });

  // Суб-бас.
  v.tone({ type: 'sine', freq: 46, to: 62, t: 0, dur: dur * 0.9, peak: 0.4, attack: 0.3, glide: dur * 0.8 });
}

function sBossSlam(v) {
  // Сокрушительный удар: низкий «бум», обвал грунта и гулкий отголосок.
  const out = v.shaper();
  v.tone({ type: 'sine', freq: 82 + rand(-4, 4), to: 27, t: 0, dur: 0.75, peak: 1.0, attack: 0.003, glide: 0.45, dest: out });
  v.tone({ type: 'triangle', freq: 54, to: 22, t: 0, dur: 0.65, peak: 0.65, attack: 0.005, glide: 0.4, dest: out });
  v.noiseHit({ color: 'brown', t: 0, dur: 0.85, peak: 0.85, attack: 0.004, filter: 'lowpass', freq: 900, freqEnd: 90, q: 0.7, glide: 0.7, dest: out });
  v.noiseHit({ color: 'pink', t: 0, dur: 0.2, peak: 0.42, attack: 0.002, filter: 'bandpass', freq: 700, freqEnd: 200, q: 0.8, glide: 0.18 });
  v.tone({ type: 'sine', freq: 42, to: 30, t: 0.22, dur: 0.8, peak: 0.3, attack: 0.08, glide: 0.6 });
  v.noiseHit({ color: 'brown', t: 0.26, dur: 0.65, peak: 0.2, attack: 0.08, filter: 'lowpass', freq: 220, q: 0.6 });
}

function sSpit(v) {
  // Кислотный плевок: «тхвип» вниз и короткое шипение.
  const p = rand(0.92, 1.08);
  v.noiseHit({ color: 'white', t: 0, dur: 0.16, peak: 0.42, attack: 0.01, filter: 'bandpass', freq: 1900 * p, freqEnd: 420 * p, q: 1.4, glide: 0.15 });
  v.tone({ type: 'triangle', freq: 360 * p, to: 130 * p, t: 0.01, dur: 0.15, peak: 0.26, attack: 0.012, glide: 0.13 });
  v.noiseHit({ color: 'white', t: 0.12, dur: 0.22, peak: 0.12, attack: 0.03, filter: 'highpass', freq: 2600, q: 0.6 });
}

function sExplosion(v) {
  // Низкий удар + широкий шум + затухающий рокот.
  const out = v.shaper();
  v.tone({ type: 'sine', freq: 88 + rand(-5, 5), to: 25, t: 0, dur: 0.9, peak: 1.0, attack: 0.004, glide: 0.5, dest: out });
  v.tone({ type: 'triangle', freq: 56, to: 20, t: 0, dur: 0.75, peak: 0.6, attack: 0.006, glide: 0.45, dest: out });
  v.noiseHit({ color: 'brown', t: 0, dur: 1.0, peak: 0.9, attack: 0.004, filter: 'lowpass', freq: 1600, freqEnd: 110, q: 0.6, glide: 0.8, dest: out });
  v.noiseHit({ color: 'white', t: 0, dur: 0.05, peak: 0.5, attack: 0.001, filter: 'highpass', freq: 1800, q: 0.5 });
  v.noiseHit({ color: 'pink', t: 0.02, dur: 0.3, peak: 0.45, attack: 0.004, filter: 'bandpass', freq: 900, freqEnd: 260, q: 0.7, glide: 0.28 });
  v.noiseHit({ color: 'brown', t: 0.22, dur: 0.9, peak: 0.28, attack: 0.08, filter: 'lowpass', freq: 240, q: 0.6 });
  v.tone({ type: 'sine', freq: 44, to: 28, t: 0.18, dur: 0.8, peak: 0.28, attack: 0.1, glide: 0.7 });
}

function sGrenadeThrow(v) {
  // Короткий замах-свист и щелчок чеки.
  v.noiseHit({ color: 'white', t: 0, dur: 0.22, peak: 0.24, attack: 0.05, filter: 'bandpass', freq: 500, freqEnd: 1400, q: 1.6, glide: 0.2 });
  v.noisePad({ color: 'pink', t: 0.02, dur: 0.32, peak: 0.16, attack: 0.1, release: 0.18, filter: 'bandpass', freq: 900, freqEnd: 2200, q: 1.2 });
  v.tone({ type: 'triangle', freq: 2600, t: 0, dur: 0.04, peak: 0.08, attack: 0.001 });
  v.tone({ type: 'sine', freq: 150, to: 110, t: 0, dur: 0.06, peak: 0.14, attack: 0.002 });
}

// --------------------- Способности и отряд ---------------------------------

function sAbilityHeal(v) {
  // Мягкий восходящий тон: «струя тепла» из четырёх нот и сияния сверху.
  const notes = [[392, 0], [523.25, 0.1], [659.25, 0.2], [783.99, 0.3]];
  notes.forEach(([f, t], i) => {
    v.pad({ type: 'sine', freq: f, t, dur: 0.55 - i * 0.04, peak: 0.2 - i * 0.02, attack: 0.07, release: 0.3 });
    v.pad({ type: 'triangle', freq: f * 2, t: t + 0.01, dur: 0.4, peak: 0.05, attack: 0.08, release: 0.22 });
  });
  v.noisePad({ color: 'pink', t: 0, dur: 0.85, peak: 0.1, attack: 0.25, release: 0.45, filter: 'bandpass', freq: 800, freqEnd: 2200, q: 0.8 });
  v.pad({ type: 'sine', freq: 1318.51, t: 0.28, dur: 0.65, peak: 0.07, attack: 0.15, release: 0.4 });
  v.pad({ type: 'sine', freq: 1567.98, t: 0.34, dur: 0.6, peak: 0.05, attack: 0.15, release: 0.38 });
}

function sAbilityRail(v) {
  // Заряд (0–0.42 с): восходящий вой и электро-треск; затем разряд-удар.
  const at = v.t0;
  const charge = v.gain(0);
  charge.gain.setValueAtTime(EPS, at);
  charge.gain.exponentialRampToValueAtTime(0.5, at + 0.4);
  charge.gain.exponentialRampToValueAtTime(EPS, at + 0.46);
  charge.gain.setValueAtTime(0, at + 0.47);

  const am = v.gain(0.72, charge);
  const cf = v.filter('bandpass', 400, 2.2, am);
  cf.frequency.setValueAtTime(260 * v.pitch, at);
  cf.frequency.exponentialRampToValueAtTime(2400 * v.pitch, at + 0.42);
  v.osc({ type: 'sawtooth', freq: 110, to: 880, t: 0, dur: 0.46, dest: cf, glide: 0.42 });
  v.osc({ type: 'square', freq: 220, to: 1760, t: 0, dur: 0.46, dest: cf, glide: 0.42, detune: 5 });
  v.mod(am.gain, { freq: 12, to: 38, depth: 0.26, t: 0, dur: 0.45 });

  // Электро-треск нарастает к разряду.
  for (let i = 0; i < 6; i++) {
    v.noiseHit({
      color: 'white',
      t: 0.05 + i * 0.06 + rand(0, 0.015),
      dur: 0.014,
      peak: 0.07 + i * 0.018,
      attack: 0.001,
      filter: 'highpass',
      freq: 3000,
      q: 0.7,
    });
  }

  // Разряд.
  const th = 0.42;
  const out = v.shaper();
  v.tone({ type: 'sawtooth', freq: 1600, to: 90, t: th, dur: 0.28, peak: 0.7, attack: 0.002, glide: 0.22, dest: out });
  v.tone({ type: 'square', freq: 700, to: 60, t: th, dur: 0.22, peak: 0.3, attack: 0.002, glide: 0.18, dest: out });
  v.noiseHit({ color: 'white', t: th, dur: 0.18, peak: 0.62, attack: 0.001, filter: 'bandpass', freq: 2600, freqEnd: 500, q: 0.8, glide: 0.16, dest: out });
  v.tone({ type: 'sine', freq: 110, to: 34, t: th, dur: 0.38, peak: 0.78, attack: 0.002, glide: 0.26 });
  // Эхо разряда.
  v.noiseHit({ color: 'pink', t: th + 0.12, dur: 0.3, peak: 0.14, attack: 0.02, filter: 'bandpass', freq: 900, freqEnd: 300, q: 0.8, glide: 0.25 });
  v.tone({ type: 'sine', freq: 1320, to: 660, t: th + 0.02, dur: 0.35, peak: 0.09, attack: 0.005, glide: 0.3 });
}

function sAbilityTurret(v) {
  // Развёртывание турели: тяжёлый клик-замок, сервопривод, второй замок и «пип» готовности.
  v.tone({ type: 'sine', freq: 150, to: 72, t: 0, dur: 0.1, peak: 0.42, attack: 0.002, glide: 0.07 });
  v.noiseHit({ color: 'pink', t: 0, dur: 0.08, peak: 0.3, attack: 0.002, filter: 'bandpass', freq: 600, q: 1.0 });
  v.noiseHit({ color: 'white', t: 0, dur: 0.02, peak: 0.16, filter: 'bandpass', freq: 2400, q: 2.0 });

  // Сервопривод.
  const sEnv = v.gain(0);
  const sf = v.filter('bandpass', 700, 2.4, sEnv);
  sf.frequency.setValueAtTime(520 * v.pitch, v.t0 + 0.08);
  sf.frequency.exponentialRampToValueAtTime(1500 * v.pitch, v.t0 + 0.34);
  v.osc({ type: 'sawtooth', freq: 170, to: 430, t: 0.08, dur: 0.26, dest: sf, glide: 0.24 });
  swell(sEnv.gain, v.t0 + 0.08, 0.2, 0.04, 0.16, 0.08);

  // Второй замок.
  v.tone({ type: 'sine', freq: 130, to: 64, t: 0.36, dur: 0.12, peak: 0.4, attack: 0.002, glide: 0.08 });
  v.noiseHit({ color: 'pink', t: 0.36, dur: 0.08, peak: 0.28, attack: 0.002, filter: 'bandpass', freq: 520, q: 1.0 });
  v.noiseHit({ color: 'white', t: 0.36, dur: 0.022, peak: 0.16, filter: 'bandpass', freq: 1900, q: 2.0 });

  // Подтверждение готовности.
  v.tone({ type: 'sine', freq: 1046.5, t: 0.46, dur: 0.1, peak: 0.14, attack: 0.006 });
  v.tone({ type: 'sine', freq: 1568, t: 0.52, dur: 0.13, peak: 0.1, attack: 0.006 });
}

function sRevive(v) {
  // Тёплый подъём + двойной удар сердца: «я снова в строю».
  v.tone({ type: 'sine', freq: 78, to: 48, t: 0, dur: 0.22, peak: 0.46, attack: 0.006, glide: 0.16 });
  v.tone({ type: 'sine', freq: 72, to: 46, t: 0.2, dur: 0.26, peak: 0.36, attack: 0.006, glide: 0.18 });
  const notes = [[392, 0.02], [523.25, 0.14], [659.25, 0.26], [783.99, 0.38]];
  notes.forEach(([f, t]) => {
    v.tone({ type: 'triangle', freq: f, t, dur: 0.34, peak: 0.18, attack: 0.012 });
    v.tone({ type: 'sine', freq: f * 2, t: t + 0.01, dur: 0.22, peak: 0.06, attack: 0.012 });
  });
  v.tone({ type: 'sine', freq: 1046.5, t: 0.42, dur: 0.5, peak: 0.1, attack: 0.03 });
  v.noisePad({ color: 'pink', t: 0, dur: 0.8, peak: 0.07, attack: 0.3, release: 0.4, filter: 'bandpass', freq: 900, freqEnd: 1800, q: 0.8 });
}

function sPickup(v) {
  // Лёгкий «блип» подбора деталей.
  v.tone({ type: 'triangle', freq: 880, to: 1318.5, t: 0, dur: 0.1, peak: 0.2, attack: 0.004, glide: 0.06 });
  v.tone({ type: 'sine', freq: 1760, t: 0.07, dur: 0.14, peak: 0.1, attack: 0.005 });
  v.noiseHit({ color: 'white', t: 0, dur: 0.014, peak: 0.07, filter: 'highpass', freq: 3500, q: 0.5 });
}

function sDowned(v) {
  // Тревожный нисходящий сигнал: боец выведен из строя.
  const env = v.gain(0);
  const lp = v.filter('lowpass', 1200, 1.2, env);
  lp.frequency.setValueAtTime(1400 * v.pitch, v.t0);
  lp.frequency.exponentialRampToValueAtTime(420 * v.pitch, v.t0 + 0.5);
  v.osc({ type: 'sawtooth', freq: 330, to: 146, t: 0, dur: 0.5, dest: lp, glide: 0.45 });
  v.osc({ type: 'triangle', freq: 311, to: 138, t: 0, dur: 0.5, dest: lp, glide: 0.45, detune: -12 });
  swell(env.gain, v.t0, 0.34, 0.03, 0.16, 0.3);

  v.tone({ type: 'sine', freq: 92, to: 50, t: 0, dur: 0.2, peak: 0.44, attack: 0.004, glide: 0.14 });
  v.tone({ type: 'sine', freq: 82, to: 44, t: 0.22, dur: 0.26, peak: 0.34, attack: 0.004, glide: 0.18 });
  v.tone({ type: 'sine', freq: 932, to: 830, t: 0.02, dur: 0.34, peak: 0.08, attack: 0.03, glide: 0.3 });
}

// ------------------------ Волны и итоги ------------------------------------

function sWaveStart(v) {
  // Низкий тревожный «браам» + далёкий колокол-предвестник и ветер.
  const out = v.shaper();
  const at = v.t0;
  const env = v.gain(0, out);
  swell(env.gain, at, 0.6, 0.22, 0.75, 0.55);
  const am = v.gain(0.82, env);

  const lp = v.filter('lowpass', 380, 1.4, am);
  lp.frequency.setValueAtTime(220 * v.pitch, at);
  lp.frequency.exponentialRampToValueAtTime(700 * v.pitch, at + 0.5);
  lp.frequency.exponentialRampToValueAtTime(240 * v.pitch, at + 1.5);
  [1, 1.5, 2, 2.005].forEach((m, i) => {
    v.osc({ type: 'sawtooth', freq: 55 * m, t: 0, dur: 1.55, dest: lp, detune: i === 3 ? 9 : 0 });
  });

  // Суб-бас и шумовой «вдох».
  v.tone({ type: 'sine', freq: 41, to: 38, t: 0, dur: 1.3, peak: 0.5, attack: 0.18, glide: 1.0, dest: out });
  v.noisePad({ color: 'pink', t: 0, dur: 1.6, peak: 0.14, attack: 0.5, release: 0.7, filter: 'bandpass', freq: 500, freqEnd: 1300, q: 1.0 });

  // Далёкий колокол (три ноты с малым запаздыванием).
  v.tone({ type: 'sine', freq: 220, t: 0.12, dur: 1.2, peak: 0.14, attack: 0.02 });
  v.tone({ type: 'sine', freq: 329.63, t: 0.12, dur: 1.0, peak: 0.08, attack: 0.02 });
  v.tone({ type: 'sine', freq: 466.16, t: 0.14, dur: 0.9, peak: 0.05, attack: 0.02 });
}

function sWaveClear(v) {
  // Светлый восходящий перезвон: передышка между волнами.
  const notes = [[261.63, 0], [329.63, 0.11], [392, 0.22], [523.25, 0.34]];
  notes.forEach(([f, t]) => {
    v.tone({ type: 'triangle', freq: f, t, dur: 0.55, peak: 0.18, attack: 0.02 });
    v.tone({ type: 'sine', freq: f * 2, t: t + 0.01, dur: 0.38, peak: 0.07, attack: 0.02 });
    v.tone({ type: 'sine', freq: f * 3, t: t + 0.02, dur: 0.25, peak: 0.025, attack: 0.02 });
  });
  // Тёплая подложка.
  v.pad({ type: 'sine', freq: 130.81, t: 0, dur: 1.1, peak: 0.14, attack: 0.25, release: 0.5 });
  v.pad({ type: 'sine', freq: 196, t: 0, dur: 1.1, peak: 0.1, attack: 0.28, release: 0.5 });
  v.noisePad({ color: 'pink', t: 0, dur: 1.1, peak: 0.06, attack: 0.35, release: 0.55, filter: 'bandpass', freq: 1200, freqEnd: 2600, q: 0.8 });
  // Финальный колокольчик.
  v.tone({ type: 'sine', freq: 1046.5, t: 0.42, dur: 0.7, peak: 0.11, attack: 0.01 });
}

function sDefeat(v) {
  // Тяжёлый нисходящий стинг: отряд потерян.
  const out = v.shaper();
  const at = v.t0;
  const env = v.gain(0, out);
  swell(env.gain, at, 0.62, 0.12, 0.9, 0.9);
  const am = v.gain(0.82, env);

  const lp = v.filter('lowpass', 520, 1.2, am);
  lp.frequency.setValueAtTime(700 * v.pitch, at);
  lp.frequency.exponentialRampToValueAtTime(140 * v.pitch, at + 1.8);
  [110, 110.6, 155.56, 164.81].forEach((f, i) => {
    v.osc({ type: 'sawtooth', freq: f, to: f * 0.5, t: 0, dur: 1.85, dest: lp, glide: 1.7, detune: i % 2 ? 6 : -5 });
  });

  // Суб-бас, погребальный колокол и ветер.
  v.tone({ type: 'sine', freq: 55, to: 27.5, t: 0, dur: 1.9, peak: 0.6, attack: 0.06, glide: 1.6, dest: out });
  v.tone({ type: 'sine', freq: 196, to: 146.83, t: 0, dur: 1.6, peak: 0.18, attack: 0.01, glide: 1.4 });
  v.tone({ type: 'sine', freq: 293.66, t: 0.05, dur: 1.2, peak: 0.08, attack: 0.02 });
  v.noisePad({ color: 'pink', t: 0, dur: 2.0, peak: 0.14, attack: 0.3, release: 1.0, filter: 'lowpass', freq: 600, freqEnd: 200, q: 0.8 });
}

// ---------------------------------------------------------------------------
// Таблица звуков: билдер, громкость, приоритет (0 UI / 1 обычный / 2 важный),
// минимальный интервал между вызовами (мс) и посыл в реверб.
// ---------------------------------------------------------------------------

const SOUNDS = {
  // UI
  uiClick: { build: sUiClick, gain: 0.75, priority: 0, throttle: 24, reverb: 0.04 },
  uiHover: { build: sUiHover, gain: 0.6, priority: 0, throttle: 36, reverb: 0 },
  uiPurchase: { build: sUiPurchase, gain: 0.95, priority: 0, throttle: 120, reverb: 0.18 },
  uiDeny: { build: sUiDeny, gain: 0.8, priority: 0, throttle: 120, reverb: 0.05 },

  // Оружие
  shoot_pistol: { build: sShootPistol, gain: 1.05, priority: 1, throttle: 32, reverb: 0.14 },
  shoot_smg: { build: sShootSmg, gain: 0.88, priority: 1, throttle: 28, reverb: 0.1 },
  shoot_shotgun: { build: sShootShotgun, gain: 1.05, priority: 2, throttle: 42, reverb: 0.28 },
  shoot_rifle: { build: sShootRifle, gain: 0.98, priority: 1, throttle: 28, reverb: 0.16 },
  shoot_sniper: { build: sShootSniper, gain: 1.18, priority: 2, throttle: 65, reverb: 0.48 },
  shoot_flamer: { build: sShootFlamer, gain: 0.7, priority: 1, throttle: 95, reverb: 0.12 },
  shoot_turret: { build: sShootTurret, gain: 0.82, priority: 1, throttle: 30, reverb: 0.14 },
  reload_start: { build: sReloadStart, gain: 0.95, priority: 1, throttle: 90, reverb: 0.08 },
  reload_done: { build: sReloadDone, gain: 0.95, priority: 1, throttle: 90, reverb: 0.1 },
  empty: { build: sEmpty, gain: 0.85, priority: 1, throttle: 100, reverb: 0.05 },

  // Бой
  hit: { build: sHit, gain: 0.9, priority: 1, throttle: 28, reverb: 0.08 },
  kill: { build: sKill, gain: 1.0, priority: 1, throttle: 34, reverb: 0.12 },
  zombie_bite: { build: sZombieBite, gain: 1.0, priority: 1, throttle: 60, reverb: 0.12 },
  zombie_growl: { build: sZombieGrowl, gain: 0.9, priority: 1, throttle: 180, reverb: 0.2 },
  zombie_death: { build: sZombieDeath, gain: 0.9, priority: 1, throttle: 45, reverb: 0.16 },
  boss_roar: { build: sBossRoar, gain: 1.1, priority: 2, throttle: 260, reverb: 0.42 },
  boss_windup: { build: sBossWindup, gain: 0.95, priority: 2, throttle: 180, reverb: 0.28 },
  boss_slam: { build: sBossSlam, gain: 1.1, priority: 2, throttle: 110, reverb: 0.38 },
  spit: { build: sSpit, gain: 1.05, priority: 1, throttle: 65, reverb: 0.16 },
  explosion: { build: sExplosion, gain: 1.1, priority: 2, throttle: 55, reverb: 0.45 },
  grenade_throw: { build: sGrenadeThrow, gain: 1.0, priority: 1, throttle: 60, reverb: 0.1 },

  // Способности и отряд
  ability_heal: { build: sAbilityHeal, gain: 0.85, priority: 1, throttle: 140, reverb: 0.28 },
  ability_rail: { build: sAbilityRail, gain: 0.95, priority: 2, throttle: 140, reverb: 0.36 },
  ability_turret: { build: sAbilityTurret, gain: 0.92, priority: 1, throttle: 140, reverb: 0.15 },
  revive: { build: sRevive, gain: 1.0, priority: 2, throttle: 180, reverb: 0.24 },
  pickup: { build: sPickup, gain: 0.95, priority: 1, throttle: 40, reverb: 0.08 },
  downed: { build: sDowned, gain: 0.92, priority: 2, throttle: 220, reverb: 0.18 },

  // Волны и итоги
  wave_start: { build: sWaveStart, gain: 0.95, priority: 2, throttle: 600, reverb: 0.38 },
  wave_clear: { build: sWaveClear, gain: 1.0, priority: 2, throttle: 600, reverb: 0.32 },
  defeat: { build: sDefeat, gain: 1.1, priority: 2, throttle: 900, reverb: 0.48 },
};

// ---------------------------------------------------------------------------
// Фоновая атмосфера: параметры микса и кривые интенсивности.
// ---------------------------------------------------------------------------

// Тревожность появляется только после ~0.3 и растёт плавно (smoothstep).
function tensionCurve(i) {
  const x = clamp((i - 0.3) / 0.7, 0, 1);
  return x * x * (3 - 2 * x) * 0.9;
}

const THEME_MIX = {
  menu: {
    level: 0.92,
    fadeIn: 1.8,
    pulse: (i) => 0.85 * i * i,
    tension: tensionCurve,
    bass: (i) => 0.55 + 0.45 * i,
  },
  avenue: {
    level: 0.95,
    fadeIn: 1.8,
    pulse: (i) => 0.26 + 0.74 * i,
    tension: tensionCurve,
    bass: (i) => 0.5 + 0.5 * i,
  },
  hospital: {
    level: 0.82,
    fadeIn: 2.0,
    pulse: (i) => 0.14 + 0.86 * i,
    tension: tensionCurve,
    bass: (i) => 0.45 + 0.55 * i,
  },
};

function themeBusGain(name, bus, intensity) {
  const mix = THEME_MIX[name];
  const fn = mix && mix[bus];
  return typeof fn === 'function' ? fn(clamp(intensity, 0, 1)) : 0;
}

// ===========================================================================
// Менеджер
// ===========================================================================

export function createAudioManager(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const storageKey = typeof opts.storageKey === 'string' && opts.storageKey ? opts.storageKey : STORAGE_KEY_DEFAULT;

  // --- Состояние (до unlock() аудио-нод нет) ---
  let ctx = null;
  let masterIn = null;
  let compressor = null;
  let limiterDrive = null;
  let clipper = null;
  let muteGain = null;
  let masterOut = null;
  let sfxBus = null;
  let ambienceBus = null;
  let convolver = null;
  let reverbReturn = null;
  let noiseBuffers = null;
  let satCurve = null;
  const graphNodes = [];

  let muted = typeof opts.muted === 'boolean' ? opts.muted : readStoredMuted(storageKey) === true;
  let tabHidden = false;
  let disposed = false;
  let unlockPromise = null;

  let desiredTheme = null; // какую тему просили (может быть до unlock)
  let activeTheme = null; // рантайм звучащей темы
  let intensity = 0;

  const voices = new Set(); // активные голоса SFX
  const timers = new Set(); // все setTimeout движка (голоса, кроссфейды)
  const dyingThemes = new Map(); // timer -> тема, которая уже затухает
  const lastPlayed = new Map(); // имя звука -> ctx.currentTime последнего запуска

  // -------------------------------------------------------------------------
  // Таймеры
  // -------------------------------------------------------------------------

  function later(fn, ms) {
    const id = setTimeout(() => {
      timers.delete(id);
      try {
        fn();
      } catch {
        /* фоновый колбэк не должен ломать игру */
      }
    }, Math.max(0, ms));
    timers.add(id);
    if (typeof id.unref === 'function') id.unref();
    return id;
  }

  function clearTimer(id) {
    if (id == null) return;
    clearTimeout(id);
    timers.delete(id);
  }

  // -------------------------------------------------------------------------
  // Граф: голоса → sfxBus → mix → компрессор → mute → master → destination
  // -------------------------------------------------------------------------

  function makeNoiseBuffer(kind, seconds) {
    const sr = ctx.sampleRate || 48000;
    const length = Math.max(1, Math.floor(sr * seconds));
    const buffer = ctx.createBuffer(1, length, sr);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let brown = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      let sample;
      if (kind === 'pink') {
        // Приближение розового шума (Paul Kellet).
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.963 * b1 + white * 0.2965164;
        b2 = 0.57 * b2 + white * 1.0526913;
        sample = (b0 + b1 + b2 + white * 0.1848) * 0.22;
      } else if (kind === 'brown') {
        brown = (brown + 0.02 * white) / 1.02;
        sample = brown * 3.2;
      } else {
        sample = white * 0.6;
      }
      data[i] = sample > 1 ? 1 : sample < -1 ? -1 : sample;
    }
    return buffer;
  }

  function makeNoiseBuffers() {
    noiseBuffers = {};
    try {
      noiseBuffers.white = makeNoiseBuffer('white', 2);
      noiseBuffers.pink = makeNoiseBuffer('pink', 2);
      noiseBuffers.brown = makeNoiseBuffer('brown', 2);
    } catch {
      /* шумовые буферы необязательны: голоса без шума всё равно сыграют */
    }
  }

  // Короткий «городской» импульс для свёрточного реверба: затухающий шум с мягкой атакой.
  function makeImpulse(seconds, decay) {
    const sr = ctx.sampleRate || 48000;
    const length = Math.max(1, Math.floor(sr * seconds));
    const buffer = ctx.createBuffer(2, length, sr);
    const attackSamples = Math.max(1, Math.floor(sr * 0.014));
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, decay) * (1 - Math.exp(-i / attackSamples));
        const white = Math.random() * 2 - 1;
        lp = lp * 0.7 + white * 0.3; // приглушаем верх — «каменный» хвост
        data[i] = lp * env;
      }
    }
    return buffer;
  }

  // Мягкая сатурация (tanh) для тяжёлых выстрелов и взрывов.
  function makeSatCurve() {
    const n = 1025;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * 2.2) * 0.85;
    }
    return curve;
  }

  // Финальный мягкий лимитер: tanh-кривая, вход ±1 → максимум ~0.94.
  // Перед кривой стоит gain 0.62, поэтому штатные сигналы почти линейны,
  // а перегрузка в плотном бою мягко упирается в потолок и не клиппит.
  function makeLimiterCurve() {
    const n = 2049;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * 1.9) * 0.98;
    }
    return curve;
  }

  function buildGraph() {
    masterOut = ctx.createGain();
    masterOut.gain.value = 0.85;
    masterOut.connect(ctx.destination);
    graphNodes.push(masterOut);

    muteGain = ctx.createGain();
    muteGain.gain.value = muted ? 0 : 1;
    muteGain.connect(masterOut);
    graphNodes.push(muteGain);

    // Лимитер-компрессор: не даёт перегрузу при плотном бое и «склеивает» микс.
    compressor = ctx.createDynamicsCompressor();
    try {
      compressor.threshold.value = -12;
      compressor.knee.value = 18;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.2;
    } catch {
      /* дефолты компрессора тоже подходят */
    }
    graphNodes.push(compressor);

    // Финальная страховка от клиппинга: drive → tanh-клиппер → mute → masterOut.
    // Даже 30+ одновременных выстрелов не превысят ~0.8 на выходе.
    try {
      if (typeof ctx.createWaveShaper === 'function') {
        limiterDrive = ctx.createGain();
        limiterDrive.gain.value = 0.62;
        clipper = ctx.createWaveShaper();
        clipper.curve = makeLimiterCurve();
        clipper.oversample = '2x';
        limiterDrive.connect(clipper);
        clipper.connect(muteGain);
        graphNodes.push(limiterDrive, clipper);
      }
    } catch {
      limiterDrive = null;
      clipper = null;
    }
    if (limiterDrive) {
      compressor.connect(limiterDrive);
    } else {
      // Без WaveShaper остаётся только компрессор: тише, чтобы не клиппить.
      masterOut.gain.value = 0.62;
      compressor.connect(muteGain);
    }

    masterIn = ctx.createGain();
    masterIn.gain.value = 0.95;
    masterIn.connect(compressor);
    graphNodes.push(masterIn);

    sfxBus = ctx.createGain();
    sfxBus.gain.value = 0.92;
    sfxBus.connect(masterIn);
    graphNodes.push(sfxBus);

    // Фон намеренно тихий: ~-28…-24 dBFS, чтобы не спорить с выстрелами.
    ambienceBus = ctx.createGain();
    ambienceBus.gain.value = 0.25;
    ambienceBus.connect(masterIn);
    graphNodes.push(ambienceBus);

    // Реверб необязателен: если ConvolverNode недоступен, голоса идут напрямую.
    try {
      if (typeof ctx.createConvolver === 'function') {
        convolver = ctx.createConvolver();
        convolver.buffer = makeImpulse(1.5, 2.7);
        reverbReturn = ctx.createGain();
        reverbReturn.gain.value = 0.34;
        convolver.connect(reverbReturn);
        reverbReturn.connect(masterIn);
        graphNodes.push(convolver, reverbReturn);
      }
    } catch {
      convolver = null;
      reverbReturn = null;
    }

    makeNoiseBuffers();
    satCurve = makeSatCurve();
  }

  function initAudio() {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (typeof AC !== 'function') return false;
    let created = null;
    try {
      try {
        created = new AC({ latencyHint: 'interactive' });
      } catch {
        created = new AC();
      }
      ctx = created;
      buildGraph();
      return true;
    } catch {
      // Не удалось поднять граф — тихо откатываемся, игра продолжится без звука.
      try {
        if (created && typeof created.close === 'function') {
          const p = created.close();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
      } catch {
        /* ignore */
      }
      ctx = null;
      for (const n of graphNodes) {
        try {
          n.disconnect();
        } catch {
          /* ignore */
        }
      }
      graphNodes.length = 0;
      masterIn = compressor = limiterDrive = clipper = muteGain = masterOut = sfxBus = ambienceBus = convolver = reverbReturn = null;
      noiseBuffers = null;
      satCurve = null;
      return false;
    }
  }

  // -------------------------------------------------------------------------
  // Голоса SFX
  // -------------------------------------------------------------------------

  function trackSource(v, source, stopAt) {
    v.sources.push(source);
    v.pending += 1;
    if (stopAt > v.endAt) v.endAt = stopAt;
    try {
      source.onended = () => {
        v.pending -= 1;
        // onended срабатывает не во всех мок-окружениях; страховка — таймер голоса.
        if (v.pending <= 0) finalizeVoice(v);
      };
    } catch {
      /* onended необязателен */
    }
  }

  function newVoice(def, volume, pitch, pan) {
    const now = ctx.currentTime;
    const root = ctx.createGain();
    root.gain.value = (def.gain ?? 0.9) * volume;
    const nodes = [root];

    let panned = false;
    if (Math.abs(pan) > 0.002 && typeof ctx.createStereoPanner === 'function') {
      try {
        const p = ctx.createStereoPanner();
        p.pan.value = pan;
        root.connect(p);
        p.connect(sfxBus);
        nodes.push(p);
        panned = true;
      } catch {
        panned = false;
      }
    }
    if (!panned) root.connect(sfxBus);

    // Посыл в реверб (параллельно сухому сигналу).
    const rev = def.reverb ?? 0.12;
    if (rev > 0 && convolver) {
      try {
        const send = ctx.createGain();
        send.gain.value = rev;
        root.connect(send);
        send.connect(convolver);
        nodes.push(send);
      } catch {
        /* без реверба */
      }
    }

    const v = {
      root,
      nodes,
      sources: [],
      pending: 0,
      endAt: now,
      t0: now,
      pitch,
      priority: def.priority ?? 1,
      startedAt: now,
      done: false,
      stopped: false,
      timer: null,
    };

    const hz = (value) => Math.max(20, value * pitch);

    v.hz = hz;

    v.gain = (value = 1, dest = root) => {
      const g = ctx.createGain();
      g.gain.value = value;
      g.connect(dest);
      nodes.push(g);
      return g;
    };

    v.filter = (type, freq, q = 0.7, dest = root) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = hz(freq);
      if (q != null) f.Q.value = q;
      f.connect(dest);
      nodes.push(f);
      return f;
    };

    // Низкоуровневый осциллятор: старт/стоп по расписанию, опциональный глид частоты.
    v.osc = ({ type = 'sine', freq, to = null, t = 0, dur = 0.2, dest = root, detune = 0, glide = null }) => {
      const at = v.t0 + t;
      const run = Math.max(dur, 0.01);
      const stopAt = at + run + 0.04;
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(hz(freq), at);
      if (to != null) {
        const g = glide != null ? Math.max(glide, 0.005) : run;
        o.frequency.exponentialRampToValueAtTime(hz(to), at + g);
      }
      if (detune) o.detune.value = detune;
      o.connect(dest);
      o.start(at);
      o.stop(stopAt);
      nodes.push(o);
      trackSource(v, o, stopAt);
      return o;
    };

    // Низкоуровневый шум: всегда зациклен, но обязательно останавливается по расписанию.
    v.noise = ({ color = 'white', t = 0, dur = 0.2, dest = root, rate = 1 }) => {
      const buf = noiseBuffers && (noiseBuffers[color] || noiseBuffers.white);
      if (!buf) return null; // нет буфера — голос сыграет без шумовой составляющей
      const at = v.t0 + t;
      const stopAt = at + Math.max(dur, 0.01) + 0.04;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.playbackRate.value = Math.max(0.1, rate * pitch);
      src.connect(dest);
      let offset = 0;
      try {
        const d = buf.duration || 0;
        if (d > 0.05) offset = Math.random() * (d - 0.05);
      } catch {
        /* offset 0 */
      }
      src.start(at, offset);
      src.stop(stopAt);
      nodes.push(src);
      trackSource(v, src, stopAt);
      return src;
    };

    // Тон с перкуссионной огибающей: attack → decay(dur).
    v.tone = ({ type = 'sine', freq, to = null, t = 0, dur = 0.12, peak = 0.3, attack = 0.004, dest = root, detune = 0, glide = null }) => {
      const at = v.t0 + t;
      const env = v.gain(0, dest);
      const a = Math.max(attack, 0.0008);
      const d = Math.max(dur, 0.008);
      perc(env.gain, at, peak, a, d);
      v.osc({
        type,
        freq,
        to,
        t,
        dur: a + d + 0.03,
        dest: env,
        detune,
        glide: glide != null ? glide : to != null ? d : null,
      });
      return env;
    };

    // Тон с плавной огибающей: attack → hold → release; dur — полная длительность.
    v.pad = ({ type = 'sine', freq, to = null, t = 0, dur = 0.5, peak = 0.2, attack = 0.08, release = 0.2, dest = root, detune = 0, glide = null }) => {
      const at = v.t0 + t;
      const a = Math.min(Math.max(attack, 0.002), dur * 0.8);
      const r = Math.min(Math.max(release, 0.02), Math.max(0.02, dur - a));
      const hold = Math.max(0, dur - a - r);
      const env = v.gain(0, dest);
      swell(env.gain, at, peak, a, hold, r);
      v.osc({
        type,
        freq,
        to,
        t,
        dur: dur + 0.03,
        dest: env,
        detune,
        glide: glide != null ? glide : to != null ? dur : null,
      });
      return env;
    };

    // Шумовой удар: шум → фильтр → перкуссионная огибающая.
    v.noiseHit = ({
      color = 'white',
      t = 0,
      dur = 0.12,
      peak = 0.4,
      attack = 0.002,
      filter = 'bandpass',
      freq = 1200,
      freqEnd = null,
      q = 0.8,
      glide = null,
      dest = root,
      rate = 1,
    }) => {
      const at = v.t0 + t;
      const a = Math.max(attack, 0.0008);
      const d = Math.max(dur, 0.008);
      const env = v.gain(0, dest);
      const f = v.filter(filter, freq, q, env);
      if (freqEnd != null) {
        f.frequency.setValueAtTime(hz(freq), at);
        f.frequency.exponentialRampToValueAtTime(hz(freqEnd), at + Math.max(glide != null ? glide : a + d, 0.008));
      }
      v.noise({ color, t, dur: a + d + 0.05, dest: f, rate });
      perc(env.gain, at, peak, a, d);
      return env;
    };

    // Шумовая «подушка»: шум → фильтр → плавная огибающая.
    v.noisePad = ({
      color = 'pink',
      t = 0,
      dur = 2,
      peak = 0.2,
      attack = 0.6,
      release = 0.8,
      filter = 'bandpass',
      freq = 600,
      freqEnd = null,
      q = 0.7,
      dest = root,
      rate = 1,
    }) => {
      const at = v.t0 + t;
      const a = Math.min(Math.max(attack, 0.002), dur * 0.8);
      const r = Math.min(Math.max(release, 0.02), Math.max(0.02, dur - a));
      const hold = Math.max(0, dur - a - r);
      const env = v.gain(0, dest);
      const f = v.filter(filter, freq, q, env);
      if (freqEnd != null) {
        f.frequency.setValueAtTime(hz(freq), at);
        f.frequency.exponentialRampToValueAtTime(hz(freqEnd), at + Math.max(dur, 0.01));
      }
      v.noise({ color, t, dur: dur + 0.04, dest: f, rate });
      swell(env.gain, at, peak, a, hold, r);
      return env;
    };

    // LFO на AudioParam: частота может плавно меняться (freq → to).
    v.mod = (param, { freq = 8, to = null, depth = 0.2, t = 0, dur = 0.5, type = 'sine' } = {}) => {
      const at = v.t0 + t;
      const stopAt = at + Math.max(dur, 0.02) + 0.04;
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(Math.max(0.02, freq * pitch), at);
      if (to != null) {
        o.frequency.exponentialRampToValueAtTime(Math.max(0.02, to * pitch), at + Math.max(dur, 0.02));
      }
      const g = ctx.createGain();
      g.gain.value = depth;
      o.connect(g);
      g.connect(param);
      o.start(at);
      o.stop(stopAt);
      nodes.push(o, g);
      trackSource(v, o, stopAt);
      return o;
    };

    // Сатурация: tanh-кривая; если WaveShaper недоступен — прозрачный гейн.
    v.shaper = (dest = root) => {
      if (satCurve && typeof ctx.createWaveShaper === 'function') {
        try {
          const ws = ctx.createWaveShaper();
          ws.curve = satCurve;
          ws.oversample = '2x';
          ws.connect(dest);
          nodes.push(ws);
          return ws;
        } catch {
          /* fallthrough */
        }
      }
      const g = ctx.createGain();
      g.gain.value = 1;
      g.connect(dest);
      nodes.push(g);
      return g;
    };

    return v;
  }

  function scheduleVoiceEnd(v) {
    const delay = Math.max(0, (v.endAt - ctx.currentTime) * 1000) + 180;
    v.timer = later(() => finalizeVoice(v), delay);
  }

  function finalizeVoice(v) {
    if (!v || v.done) return;
    v.done = true;
    if (v.timer != null) {
      const id = v.timer;
      v.timer = null;
      clearTimer(id);
    }
    voices.delete(v);
    for (const s of v.sources) {
      try {
        s.onended = null;
      } catch {
        /* ignore */
      }
    }
    for (const n of v.nodes) {
      try {
        n.disconnect();
      } catch {
        /* ignore */
      }
    }
    v.sources.length = 0;
    v.nodes.length = 0;
  }

  // Мягкая остановка голоса (вытеснение / mute / stopAll): гейн в ноль, источники стоп.
  function stopVoice(v, fade = 0.025) {
    if (!v || v.done || v.stopped) return;
    v.stopped = true;
    const now = ctx.currentTime;
    try {
      const g = v.root.gain;
      g.cancelScheduledValues(now);
      g.setTargetAtTime(0, now, Math.max(fade / 3, 0.003));
    } catch {
      /* ignore */
    }
    for (const s of v.sources) {
      try {
        s.stop(now + fade);
      } catch {
        /* источник уже остановлен */
      }
    }
  }

  // Остановить голос и освободить слот немедленно; ноды отключатся следом.
  function killVoice(v, fade = 0.025) {
    if (!v || v.done) return;
    stopVoice(v, fade);
    voices.delete(v);
    if (v.timer != null) clearTimer(v.timer);
    v.timer = later(() => finalizeVoice(v), Math.ceil((fade + 0.14) * 1000));
  }

  // -------------------------------------------------------------------------
  // Публичный play()
  // -------------------------------------------------------------------------

  function play(name, options) {
    if (disposed || muted || tabHidden || !ctx || ctx.state !== 'running') return;
    // Только собственные ключи таблицы: имена вроде «constructor»/«toString» не должны
    // приниматься за звук. Неизвестные имена молча игнорируем.
    const def = typeof name === 'string' && Object.prototype.hasOwnProperty.call(SOUNDS, name) ? SOUNDS[name] : null;
    if (!def || typeof def.build !== 'function') return;

    const o = options && typeof options === 'object' ? options : NO_OPTS;
    const now = ctx.currentTime;
    const gap = def.throttle || 0;

    if (gap > 0) {
      const last = lastPlayed.get(name);
      if (last != null && now - last < gap / 1000) return;
    }

    // Лимит голосов: важный звук может вытеснить менее важный, но не наоборот.
    if (voices.size >= MAX_VOICES) {
      let victim = null;
      for (const v of voices) {
        if (v.priority < def.priority) {
          if (!victim || v.priority < victim.priority || (v.priority === victim.priority && v.startedAt < victim.startedAt)) victim = v;
        }
      }
      if (!victim) return;
      killVoice(victim, 0.02);
    }

    const volume = clamp(finiteOr(o.volume, 1), 0, 2);
    const pitch = clamp(finiteOr(o.pitch, 1), 0.5, 2.5);
    const pan = clamp(finiteOr(o.pan, 0), -1, 1);
    if (volume <= 0.0005) return;

    let voice = null;
    try {
      voice = newVoice(def, volume, pitch, pan);
      voices.add(voice);
      def.build(voice);
      if (voice.sources.length === 0) {
        finalizeVoice(voice);
        return;
      }
      if (gap > 0) lastPlayed.set(name, now);
      scheduleVoiceEnd(voice);
    } catch {
      // Звук никогда не должен ломать игру: тихо убираем недособранный голос.
      if (voice) {
        try {
          stopVoice(voice, 0.01);
        } catch {
          /* ignore */
        }
        finalizeVoice(voice);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Фон: слои темы (конечные по времени, авто-очистка)
  // -------------------------------------------------------------------------

  function openLayer(t) {
    const l = { t, nodes: [], sources: [], endAt: ctx.currentTime, timer: null, dead: false };
    t.layers.add(l);
    return l;
  }

  function closeLayer(l) {
    if (l.dead) return;
    // Слой живёт до конца последнего источника + запас; затем ноды отключаются.
    const delay = Math.max(40, (l.endAt - ctx.currentTime) * 1000 + 320);
    l.timer = tTimer(l.t, () => disposeLayer(l), delay);
  }

  function disposeLayer(l) {
    if (!l || l.dead) return;
    l.dead = true;
    if (l.timer != null) {
      clearTimeout(l.timer);
      l.t.timers.delete(l.timer);
      l.timer = null;
    }
    l.t.layers.delete(l);
    const now = ctx ? ctx.currentTime : 0;
    for (const s of l.sources) {
      try {
        s.onended = null;
        s.stop(now + 0.02);
      } catch {
        /* уже остановлен */
      }
    }
    for (const n of l.nodes) {
      try {
        n.disconnect();
      } catch {
        /* ignore */
      }
    }
    l.sources.length = 0;
    l.nodes.length = 0;
  }

  function layerGain(l, value = 1, dest = null) {
    const g = ctx.createGain();
    g.gain.value = value;
    g.connect(dest || l.t.root);
    l.nodes.push(g);
    return g;
  }

  function layerFilter(l, type, freq, q, dest) {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    f.connect(dest);
    l.nodes.push(f);
    return f;
  }

  // Осциллятор слоя: абсолютное время `at`, конечная длительность, опциональный путь частоты.
  function layerOsc(l, { type = 'sine', freq, to = null, at, dur, dest = null, detune = 0, glide = null, path = null }) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(0.5, freq), at);
    if (path && path.length) {
      for (const [dt, value] of path) {
        o.frequency.exponentialRampToValueAtTime(Math.max(0.5, value), at + Math.max(dt, 0.01));
      }
    } else if (to != null) {
      o.frequency.exponentialRampToValueAtTime(Math.max(0.5, to), at + Math.max(glide != null ? glide : dur, 0.01));
    }
    if (detune) o.detune.value = detune;
    o.connect(dest || l.t.root);
    o.start(at);
    const stopAt = at + Math.max(dur, 0.02) + 0.05;
    o.stop(stopAt);
    l.nodes.push(o);
    l.sources.push(o);
    if (stopAt > l.endAt) l.endAt = stopAt;
    return o;
  }

  function layerNoise(l, { color = 'pink', at, dur, dest = null, rate = 1 }) {
    const buf = noiseBuffers && (noiseBuffers[color] || noiseBuffers.white);
    if (!buf) return null;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.playbackRate.value = rate;
    src.connect(dest || l.t.root);
    let offset = 0;
    try {
      const d = buf.duration || 0;
      if (d > 0.05) offset = Math.random() * (d - 0.05);
    } catch {
      /* offset 0 */
    }
    src.start(at, offset);
    const stopAt = at + Math.max(dur, 0.02) + 0.05;
    src.stop(stopAt);
    l.nodes.push(src);
    l.sources.push(src);
    if (stopAt > l.endAt) l.endAt = stopAt;
    return src;
  }

  // LFO слоя на AudioParam (частота может плавно меняться freq → to).
  function layerMod(l, param, { freq, to = null, depth, at, dur, type = 'sine' }) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(0.01, freq), at);
    if (to != null) o.frequency.exponentialRampToValueAtTime(Math.max(0.01, to), at + Math.max(dur, 0.02));
    const g = ctx.createGain();
    g.gain.value = depth;
    o.connect(g);
    g.connect(param);
    o.start(at);
    const stopAt = at + Math.max(dur, 0.02) + 0.05;
    o.stop(stopAt);
    l.nodes.push(o, g);
    l.sources.push(o);
    if (stopAt > l.endAt) l.endAt = stopAt;
    return o;
  }

  // Плавный слой-«подушка»: env 0 → peak за attack, держится, гаснет за release.
  function layerSwell(l, dest, at, dur, peak, attack = 3, release = 5) {
    const env = layerGain(l, 0, dest);
    const a = Math.min(attack, dur * 0.4);
    const r = Math.min(release, dur * 0.4);
    const hold = Math.max(0, dur - a - r);
    swell(env.gain, at, peak, a, hold, r);
    return env;
  }

  // Короткий низкий толчок (для пульса): синус с падением + тихая 2-я гармоника.
  function layerThump(t, { at, freq = 58, to = 40, dur = 0.2, peak = 0.35, dest = null, attack = 0.012 }) {
    const l = openLayer(t);
    const env = layerGain(l, 0, dest || t.root);
    const total = attack + dur + 0.02;
    layerOsc(l, { type: 'sine', freq, to, at, dur: total, dest: env, glide: dur });
    const h = layerGain(l, 0.28, env);
    layerOsc(l, { type: 'triangle', freq: freq * 2, to: to * 2, at, dur: attack + dur * 0.55, dest: h, glide: dur * 0.5 });
    perc(env.gain, at, peak, attack, dur);
    closeLayer(l);
  }

  // -------------------------------------------------------------------------
  // Планировщики фоновых событий
  // -------------------------------------------------------------------------

  function tTimer(t, fn, ms) {
    const id = setTimeout(() => {
      t.timers.delete(id);
      if (t.dead || !t.alive) return;
      try {
        fn();
      } catch {
        /* фоновый планировщик не должен ломать игру */
      }
    }, Math.max(0, ms));
    t.timers.add(id);
    if (typeof id.unref === 'function') id.unref();
    return id;
  }

  function clearThemeTimers(t) {
    for (const id of t.timers) clearTimeout(id);
    t.timers.clear();
  }

  // «Подушки» из конечных слоёв: новый слой стартует до конца предыдущего — шва не слышно.
  function armBeds(t, spawn, { dur = 30, renew = 25 } = {}) {
    spawn(ctx.currentTime + 0.04, dur);
    const next = () => {
      if (!t.alive || t.dead) return;
      spawn(ctx.currentTime + 0.04, dur);
      tTimer(t, next, renew * 1000);
    };
    tTimer(t, next, renew * 1000);
  }

  // Сердцебиение: два удара «лаб-даб»; темп зависит от intensity, громкость — от шины pulse.
  function armPulse(t, { peak = 0.38, slow = 1.9, fast = 1.1, freq = 58 } = {}) {
    const beat = () => {
      if (!t.alive || t.dead) return;
      const now = ctx.currentTime + 0.06;
      const i = clamp(intensity, 0, 1);
      const gap = 0.17 + 0.035 * (1 - i);
      layerThump(t, { at: now, freq: freq * 1.08, to: freq * 0.78, dur: 0.15 + 0.03 * i, peak, dest: t.buses.pulse, attack: 0.016 });
      layerThump(t, { at: now + gap, freq, to: freq * 0.72, dur: 0.2 + 0.04 * i, peak: peak * 0.7, dest: t.buses.pulse, attack: 0.02 });
      const interval = slow + (fast - slow) * i;
      tTimer(t, beat, interval * 1000);
    };
    beat();
  }

  // ------------------------------ menu -------------------------------------

  function buildMenuTheme(t) {
    const root = t.root;

    // Индустриальный дрон: две расстроенные пилы + суб + медленное дыхание фильтра.
    const spawnDrone = (at, dur) => {
      const l = openLayer(t);
      const env = layerSwell(l, t.buses.bass, at, dur, 0.3, 3.4, 5.2);
      const am = layerGain(l, 0.76, env);
      const lp = layerFilter(l, 'lowpass', 200, 1.6, am);
      lp.frequency.setValueAtTime(180, at);
      lp.frequency.linearRampToValueAtTime(300, at + dur * 0.42);
      lp.frequency.linearRampToValueAtTime(170, at + dur * 0.86);
      layerOsc(l, { type: 'sawtooth', freq: 49, at, dur, dest: lp, detune: -6 });
      layerOsc(l, { type: 'sawtooth', freq: 49.35, at, dur, dest: lp, detune: 5 });
      layerOsc(l, { type: 'triangle', freq: 73.42, at, dur, dest: lp });
      layerOsc(l, { type: 'sine', freq: 36.7, at, dur, dest: am });
      layerMod(l, am.gain, { freq: 0.07, depth: 0.24, at, dur });
      closeLayer(l);
    };

    // Далёкий ветер: полосовой шум с «гуляющей» полосой и свистом в проводах.
    const spawnWind = (at, dur) => {
      const l = openLayer(t);
      const env = layerSwell(l, root, at, dur, 0.3, 4.2, 6);
      const am = layerGain(l, 0.72, env);
      const bp = layerFilter(l, 'bandpass', 380, 0.7, am);
      bp.frequency.setValueAtTime(300, at);
      bp.frequency.linearRampToValueAtTime(640, at + dur * 0.42);
      bp.frequency.linearRampToValueAtTime(360, at + dur);
      layerNoise(l, { color: 'pink', at, dur, dest: bp, rate: 0.7 });
      layerMod(l, am.gain, { freq: 0.09, depth: 0.22, at, dur });
      const wg = layerGain(l, 0.26, am);
      const wh = layerFilter(l, 'bandpass', 1500, 2.4, wg);
      wh.frequency.setValueAtTime(1300, at);
      wh.frequency.linearRampToValueAtTime(1900, at + dur * 0.5);
      wh.frequency.linearRampToValueAtTime(1400, at + dur);
      layerNoise(l, { color: 'white', at, dur, dest: wh, rate: 0.42 });
      closeLayer(l);
    };

    // Далёкая сирена: раз в 19–34 с, приглушённая, с плавным «воем» вверх-вниз.
    const spawnSiren = () => {
      if (!t.alive || t.dead) return;
      const l = openLayer(t);
      const at = ctx.currentTime + 0.06;
      const dur = 5.6 + Math.random() * 2.2;
      const env = layerSwell(l, root, at, dur, 0.16, 1.5, 2.4);
      const am = layerGain(l, 0.75, env);
      const lp = layerFilter(l, 'lowpass', 880, 1.3, am);
      const f = 320 + Math.random() * 70;
      const path = [[dur * 0.32, f * 1.2], [dur * 0.72, f * 0.84], [dur * 0.95, f]];
      layerOsc(l, { type: 'triangle', freq: f, at, dur, dest: lp, path });
      layerOsc(l, { type: 'sine', freq: f * 2, at, dur, dest: lp, path: path.map(([dt, hz]) => [dt + 0.02, hz * 2]) });
      layerMod(l, lp.frequency, { freq: 4.3, depth: 16, at, dur });
      closeLayer(l);
      tTimer(t, spawnSiren, 19000 + Math.random() * 15000);
    };
    tTimer(t, spawnSiren, 7000 + Math.random() * 6000);

    // Редкий далёкий металлический стук/лязг.
    const spawnClank = () => {
      if (!t.alive || t.dead) return;
      const l = openLayer(t);
      const at = ctx.currentTime + 0.05;
      const env = layerGain(l, 0, root);
      const bp = layerFilter(l, 'bandpass', 260 + Math.random() * 120, 2.4, env);
      layerNoise(l, { color: 'pink', at, dur: 0.18, dest: bp });
      const f = 170 + Math.random() * 90;
      layerOsc(l, { type: 'sine', freq: f, at, dur: 0.9, dest: env });
      layerOsc(l, { type: 'sine', freq: f * 1.51, at, dur: 0.55, dest: env });
      layerOsc(l, { type: 'sine', freq: f * 2.03, at, dur: 0.35, dest: env });
      perc(env.gain, at, 0.2, 0.006, 0.8);
      closeLayer(l);
      tTimer(t, spawnClank, 9000 + Math.random() * 11000);
    };
    tTimer(t, spawnClank, 5000 + Math.random() * 6000);

    armBeds(t, (at, dur) => {
      spawnDrone(at, dur);
      spawnWind(at, dur);
    }, { dur: 30, renew: 25 });
    armPulse(t, { peak: 0.4, slow: 2.7, fast: 1.75, freq: 54 });
  }

  // ----------------------------- avenue ------------------------------------

  function buildAvenueTheme(t) {
    const root = t.root;

    // Ночной ветер: широкий шум + свист в проводах.
    const spawnWind = (at, dur) => {
      const l = openLayer(t);
      const env = layerSwell(l, root, at, dur, 0.36, 3.2, 5.6);
      const am = layerGain(l, 0.72, env);
      const bp = layerFilter(l, 'bandpass', 460, 0.65, am);
      bp.frequency.setValueAtTime(380, at);
      bp.frequency.linearRampToValueAtTime(780, at + dur * 0.34);
      bp.frequency.linearRampToValueAtTime(420, at + dur * 0.68);
      bp.frequency.linearRampToValueAtTime(560, at + dur);
      layerNoise(l, { color: 'pink', at, dur, dest: bp, rate: 0.85 });
      layerMod(l, am.gain, { freq: 0.11, depth: 0.2, at, dur });
      const wg = layerGain(l, 0.3, am);
      const wh = layerFilter(l, 'bandpass', 1500, 2.6, wg);
      wh.frequency.setValueAtTime(1300, at);
      wh.frequency.linearRampToValueAtTime(2100, at + dur * 0.5);
      wh.frequency.linearRampToValueAtTime(1500, at + dur);
      layerNoise(l, { color: 'white', at, dur, dest: wh, rate: 0.5 });
      layerMod(l, wh.frequency, { freq: 0.06, depth: 170, at, dur });
      closeLayer(l);
    };

    // Редкий далёкий гул (мотор/трансформатор): наплывает и уходит.
    const spawnHum = (at, dur) => {
      const l = openLayer(t);
      const env = layerSwell(l, t.buses.bass, at, dur, 0.32, 3.8, 4.6);
      const am = layerGain(l, 0.74, env);
      const lp = layerFilter(l, 'lowpass', 190, 1.4, am);
      layerOsc(l, { type: 'sawtooth', freq: 55, at, dur, dest: lp, detune: -4 });
      layerOsc(l, { type: 'sawtooth', freq: 55.4, at, dur, dest: lp });
      layerOsc(l, { type: 'sine', freq: 41.2, at, dur, dest: lp });
      layerOsc(l, { type: 'triangle', freq: 110.5, at, dur, dest: lp });
      layerMod(l, am.gain, { freq: 0.16, depth: 0.2, at, dur });
      closeLayer(l);
    };

    // Тревожность: высокий диссонанс (малая секунда) — слышен на высоких значениях intensity.
    const spawnTension = (at, dur) => {
      const l = openLayer(t);
      const env = layerSwell(l, t.buses.tension, at, dur, 0.22, 4, 6);
      const am = layerGain(l, 0.72, env);
      const lp = layerFilter(l, 'lowpass', 1700, 1.1, am);
      layerOsc(l, { type: 'triangle', freq: 466.16, at, dur, dest: lp, detune: -6 });
      layerOsc(l, { type: 'triangle', freq: 493.88, at, dur, dest: lp, detune: 5 });
      layerOsc(l, { type: 'sine', freq: 932.33, at, dur, dest: lp });
      layerOsc(l, { type: 'sine', freq: 987.77, at, dur, dest: lp });
      layerMod(l, am.gain, { freq: 0.23, depth: 0.22, at, dur });
      layerMod(l, lp.frequency, { freq: 0.13, depth: 420, at, dur });
      closeLayer(l);
    };

    // Редкий далёкий звук: приглушённый металлический стук.
    const spawnDistant = () => {
      if (!t.alive || t.dead) return;
      const l = openLayer(t);
      const at = ctx.currentTime + 0.05;
      const env = layerGain(l, 0, root);
      const f = 140 + Math.random() * 90;
      const bp = layerFilter(l, 'bandpass', 280 + Math.random() * 260, 2.0, env);
      layerNoise(l, { color: 'pink', at, dur: 0.24, dest: bp });
      layerOsc(l, { type: 'sine', freq: f, at, dur: 1.1, dest: env });
      layerOsc(l, { type: 'sine', freq: f * 1.48, at, dur: 0.7, dest: env });
      perc(env.gain, at, 0.17, 0.008, 0.95);
      closeLayer(l);
      tTimer(t, spawnDistant, 9000 + Math.random() * 14000);
    };
    tTimer(t, spawnDistant, 7000 + Math.random() * 8000);

    armBeds(t, (at, dur) => {
      spawnWind(at, dur);
      spawnHum(at, dur);
      spawnTension(at, dur);
    }, { dur: 30, renew: 25 });
    armPulse(t, { peak: 0.44, slow: 1.85, fast: 1.05, freq: 58 });
  }

  // ---------------------------- hospital -----------------------------------

  function buildHospitalTheme(t) {
    const root = t.root;

    // Электрический гул: сеть 50 Гц + гармоники, приглушённые фильтром.
    const spawnHum = (at, dur) => {
      const l = openLayer(t);
      const env = layerSwell(l, t.buses.bass, at, dur, 0.3, 3.6, 5.2);
      const am = layerGain(l, 0.78, env);
      const lp = layerFilter(l, 'lowpass', 340, 1.8, am);
      layerOsc(l, { type: 'sawtooth', freq: 50, at, dur, dest: lp, detune: -3 });
      layerOsc(l, { type: 'sawtooth', freq: 50.25, at, dur, dest: lp, detune: 4 });
      layerOsc(l, { type: 'sine', freq: 100, at, dur, dest: lp });
      layerOsc(l, { type: 'sine', freq: 150.4, at, dur, dest: lp });
      layerOsc(l, { type: 'sine', freq: 200, at, dur, dest: lp });
      layerMod(l, am.gain, { freq: 0.31, depth: 0.12, at, dur });
      closeLayer(l);
    };

    // Холодная «подушка» + вентиляция.
    const spawnPad = (at, dur) => {
      const l = openLayer(t);
      const env = layerSwell(l, root, at, dur, 0.18, 4.5, 6);
      const am = layerGain(l, 0.72, env);
      const lp = layerFilter(l, 'lowpass', 900, 0.7, am);
      layerOsc(l, { type: 'sine', freq: 110, at, dur, dest: lp });
      layerOsc(l, { type: 'sine', freq: 164.81, at, dur, dest: lp, detune: 7 });
      layerOsc(l, { type: 'triangle', freq: 220, at, dur, dest: lp, detune: -5 });
      layerOsc(l, { type: 'sine', freq: 329.63, at, dur, dest: lp });
      layerMod(l, am.gain, { freq: 0.07, depth: 0.2, at, dur });
      layerMod(l, lp.frequency, { freq: 0.05, depth: 220, at, dur });
      const air = layerGain(l, 0.34, env);
      const bp = layerFilter(l, 'bandpass', 1300, 0.6, air);
      layerNoise(l, { color: 'pink', at, dur, dest: bp, rate: 1 });
      closeLayer(l);
    };

    // Тревожность: холодный высокий диссонанс (малая секунда).
    const spawnTension = (at, dur) => {
      const l = openLayer(t);
      const env = layerSwell(l, t.buses.tension, at, dur, 0.22, 4, 6);
      const am = layerGain(l, 0.72, env);
      const lp = layerFilter(l, 'lowpass', 1600, 1.2, am);
      layerOsc(l, { type: 'triangle', freq: 622.25, at, dur, dest: lp, detune: -6 });
      layerOsc(l, { type: 'triangle', freq: 659.25, at, dur, dest: lp, detune: 5 });
      layerOsc(l, { type: 'sine', freq: 1244.5, at, dur, dest: lp });
      layerMod(l, am.gain, { freq: 0.21, depth: 0.2, at, dur });
      closeLayer(l);
    };

    // Капли: редкие, тихие, иногда парой.
    const spawnDrip = () => {
      if (!t.alive || t.dead) return;
      const plays = Math.random() < 0.35 ? 2 : 1;
      for (let k = 0; k < plays; k++) {
        const l = openLayer(t);
        const at = ctx.currentTime + 0.05 + k * (0.16 + Math.random() * 0.14);
        const env = layerGain(l, 0, root);
        const f = 760 + Math.random() * 520;
        layerOsc(l, { type: 'sine', freq: f, to: f * 1.45, at, dur: 0.15, dest: env, glide: 0.045 });
        layerOsc(l, { type: 'sine', freq: f * 2.1, at, dur: 0.07, dest: env });
        perc(env.gain, at, 0.11 + Math.random() * 0.04, 0.002, 0.12);
        closeLayer(l);
      }
      tTimer(t, spawnDrip, 2400 + Math.random() * 5200);
    };
    tTimer(t, spawnDrip, 1600 + Math.random() * 1600);

    // Сигналы монитора: мягкие двойные «пип» далеко в коридоре.
    const spawnBeep = () => {
      if (!t.alive || t.dead) return;
      const l = openLayer(t);
      const at = ctx.currentTime + 0.06;
      const env = layerGain(l, 0, root);
      const lp = layerFilter(l, 'lowpass', 1700, 0.8, env);
      const f = Math.random() < 0.5 ? 880 : 987.77;
      const d = 0.085;
      layerOsc(l, { type: 'sine', freq: f, at, dur: d, dest: lp });
      layerOsc(l, { type: 'sine', freq: f, at: at + 0.17, dur: d, dest: lp });
      // Два коротких пика огибающей.
      const g = env.gain;
      g.setValueAtTime(EPS, at);
      g.linearRampToValueAtTime(0.09, at + 0.012);
      g.setValueAtTime(0.09, at + d - 0.008);
      g.exponentialRampToValueAtTime(EPS, at + d + 0.02);
      g.setValueAtTime(EPS, at + 0.17);
      g.linearRampToValueAtTime(0.075, at + 0.17 + 0.012);
      g.setValueAtTime(0.075, at + 0.17 + d - 0.008);
      g.exponentialRampToValueAtTime(EPS, at + 0.17 + d + 0.025);
      g.setValueAtTime(0, at + 0.17 + d + 0.03);
      closeLayer(l);
      tTimer(t, spawnBeep, 9000 + Math.random() * 9000);
    };
    tTimer(t, spawnBeep, 4500 + Math.random() * 4500);

    armBeds(t, (at, dur) => {
      spawnHum(at, dur);
      spawnPad(at, dur);
      spawnTension(at, dur);
    }, { dur: 30, renew: 25 });
    armPulse(t, { peak: 0.36, slow: 2.2, fast: 1.25, freq: 56 });
  }

  // -------------------------------------------------------------------------
  // Жизненный цикл тем
  // -------------------------------------------------------------------------

  function createThemeRuntime(name) {
    const mix = THEME_MIX[name];
    const t = {
      name,
      root: ctx.createGain(),
      buses: {},
      nodes: new Set(),
      layers: new Set(),
      timers: new Set(),
      alive: true,
      dead: false,
      level: mix.level,
    };
    t.root.gain.value = 0;
    t.root.connect(ambienceBus);
    t.nodes.add(t.root);
    // Шины, которыми управляет setIntensity: пульс, тревожность, бас.
    for (const bus of ['pulse', 'tension', 'bass']) {
      const g = ctx.createGain();
      g.gain.value = themeBusGain(name, bus, intensity);
      g.connect(t.root);
      t.nodes.add(g);
      t.buses[bus] = g;
    }
    return t;
  }

  function startTheme(name) {
    if (!ctx || muted || disposed) return null;
    const mix = THEME_MIX[name];
    if (!mix) return null;
    const t = createThemeRuntime(name);
    const now = ctx.currentTime;
    // Плавное появление всей темы.
    t.root.gain.setValueAtTime(0, now);
    t.root.gain.linearRampToValueAtTime(t.level, now + mix.fadeIn);
    try {
      if (name === 'menu') buildMenuTheme(t);
      else if (name === 'avenue') buildAvenueTheme(t);
      else buildHospitalTheme(t);
    } catch {
      // Если построение темы сорвалось — убираем за собой, звук игры не страдает.
      disposeTheme(t);
      return null;
    }
    return t;
  }

  function disposeTheme(t) {
    if (!t || t.dead) return;
    t.alive = false;
    t.dead = true;
    clearThemeTimers(t);
    for (const [id, th] of [...dyingThemes]) {
      if (th === t) {
        clearTimer(id);
        dyingThemes.delete(id);
      }
    }
    for (const l of [...t.layers]) disposeLayer(l);
    const now = ctx ? ctx.currentTime : 0;
    try {
      t.root.gain.cancelScheduledValues(now);
      t.root.gain.setValueAtTime(0, now);
    } catch {
      /* ignore */
    }
    for (const n of t.nodes) {
      try {
        n.disconnect();
      } catch {
        /* ignore */
      }
    }
    t.nodes.clear();
  }

  // Плавное затухание темы с последующей полной очисткой нод и таймеров.
  function fadeOutTheme(t, fade = 0.8) {
    if (!t || t.dead) return;
    t.alive = false;
    clearThemeTimers(t);
    const now = ctx.currentTime;
    const g = t.root.gain;
    try {
      if (typeof g.cancelAndHoldAtTime === 'function') {
        g.cancelAndHoldAtTime(now);
        g.linearRampToValueAtTime(0, now + fade);
      } else {
        g.cancelScheduledValues(now);
        g.setTargetAtTime(0, now, Math.max(fade / 4, 0.02));
      }
    } catch {
      /* ignore */
    }
    const id = later(() => {
      dyingThemes.delete(id);
      disposeTheme(t);
    }, Math.ceil((fade + 0.12) * 1000));
    dyingThemes.set(id, t);
  }

  function applyTheme() {
    if (disposed || muted || tabHidden || !ctx || ctx.state !== 'running') return;
    if (activeTheme && activeTheme.name === desiredTheme) return;
    if (activeTheme) {
      const old = activeTheme;
      activeTheme = null;
      fadeOutTheme(old, 0.8); // кроссфейд: старая тема гаснет, новая появляется
    }
    if (desiredTheme) activeTheme = startTheme(desiredTheme);
  }

  function setTheme(theme) {
    if (disposed) return;
    desiredTheme = typeof theme === 'string' && THEME_NAMES.has(theme) ? theme : null;
    applyTheme(); // до unlock() просто запоминаем выбор
  }

  function setIntensity(value) {
    const v = Number(value);
    if (!Number.isFinite(v)) return;
    intensity = clamp(v, 0, 1);
    if (!ctx || !activeTheme) return;
    const now = ctx.currentTime;
    for (const bus of ['pulse', 'tension', 'bass']) {
      const g = activeTheme.buses[bus];
      if (!g) continue;
      try {
        const target = themeBusGain(activeTheme.name, bus, intensity);
        g.gain.cancelScheduledValues(now);
        g.gain.setTargetAtTime(target, now, 0.45); // плавно, без скачков
      } catch {
        /* ignore */
      }
    }
  }

  // -------------------------------------------------------------------------
  // Mute
  // -------------------------------------------------------------------------

  function applyMuteGain() {
    if (!ctx || !muteGain) return;
    try {
      const now = ctx.currentTime;
      const g = muteGain.gain;
      g.cancelScheduledValues(now);
      g.setTargetAtTime(muted ? 0 : 1, now, 0.006); // ~несколько мс — воспринимается как мгновенно
    } catch {
      /* ignore */
    }
  }

  function setMuted(next) {
    const value = !!next;
    const changed = value !== muted;
    muted = value;
    writeStoredMuted(storageKey, muted);
    if (disposed || !ctx) return muted;

    applyMuteGain();
    if (muted) {
      // Master-гейн уже заглушил звук; освобождаем фоновые ноды и активные голоса.
      for (const [, t] of [...dyingThemes]) disposeTheme(t);
      if (activeTheme) {
        const t = activeTheme;
        activeTheme = null;
        fadeOutTheme(t, 0.12);
      }
      for (const v of [...voices]) killVoice(v, 0.03);
    } else if (changed) {
      applyTheme(); // возвращаем запрошенную тему
    }
    return muted;
  }

  function setTabHidden(hidden) {
    const next = !!hidden;
    if (next === tabHidden || disposed) return;
    tabHidden = next;
    if (!ctx) return;

    if (tabHidden) {
      for (const [, t] of [...dyingThemes]) disposeTheme(t);
      if (activeTheme) {
        const t = activeTheme;
        activeTheme = null;
        disposeTheme(t);
      }
      for (const v of [...voices]) killVoice(v, 0.02);
      if (ctx.state === 'running' && typeof ctx.suspend === 'function') {
        try {
          const p = ctx.suspend();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch {
          /* ignore */
        }
      }
    } else if (!muted) {
      if ((ctx.state === 'suspended' || ctx.state === 'interrupted') && typeof ctx.resume === 'function') {
        try {
          const p = ctx.resume();
          if (p && typeof p.then === 'function') {
            p.then(() => {
              if (!disposed && !tabHidden && !muted && ctx && ctx.state === 'running') {
                applyMuteGain();
                applyTheme();
              }
            }).catch(() => {});
          }
        } catch {
          /* ignore */
        }
      } else if (ctx.state === 'running') {
        applyMuteGain();
        applyTheme();
      }
    }
  }

  // -------------------------------------------------------------------------
  // unlock / stopAll / dispose
  // -------------------------------------------------------------------------

  function unlock() {
    if (disposed) return Promise.resolve(false);
    if (ctx && ctx.state === 'running') {
      applyMuteGain();
      applyTheme();
      return Promise.resolve(true);
    }
    if (unlockPromise) return unlockPromise;

    unlockPromise = (async () => {
      try {
        if (!ctx) {
          if (!initAudio()) return false;
        }
        if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
          await ctx.resume();
        }
        if (!ctx || ctx.state !== 'running') return false;
        applyMuteGain();
        applyTheme(); // тема, выбранная до unlock(), стартует здесь
        return true;
      } catch {
        return false;
      } finally {
        unlockPromise = null;
      }
    })();
    return unlockPromise;
  }

  function stopAll() {
    if (disposed) return;
    desiredTheme = null;
    lastPlayed.clear(); // после полной остановки тот же звук можно запустить сразу
    // Сначала — уже затухающие темы, затем активная с коротким фейдом.
    for (const [, t] of [...dyingThemes]) disposeTheme(t);
    if (activeTheme) {
      const t = activeTheme;
      activeTheme = null;
      fadeOutTheme(t, 0.06);
    }
    for (const v of [...voices]) killVoice(v, 0.03);
    // Голосовые finalize-таймеры доживут ~0.15 с и очистятся сами.
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    desiredTheme = null;
    if (activeTheme) {
      const t = activeTheme;
      activeTheme = null;
      disposeTheme(t);
    }
    for (const [, t] of [...dyingThemes]) disposeTheme(t);
    for (const v of [...voices]) {
      for (const s of v.sources) {
        try {
          s.stop(0);
        } catch {
          /* ignore */
        }
      }
      finalizeVoice(v);
    }
    for (const id of [...timers]) clearTimeout(id);
    timers.clear();
    for (const n of graphNodes) {
      try {
        n.disconnect();
      } catch {
        /* ignore */
      }
    }
    graphNodes.length = 0;
    const c = ctx;
    ctx = null;
    masterIn = compressor = limiterDrive = clipper = muteGain = masterOut = sfxBus = ambienceBus = convolver = reverbReturn = null;
    noiseBuffers = null;
    satCurve = null;
    unlockPromise = null;
    if (c) {
      try {
        const p = c.close();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {
        /* ignore */
      }
    }
  }

  return {
    unlock,
    setMuted,
    isMuted: () => muted,
    toggleMuted: () => setMuted(!muted),
    setTheme,
    setIntensity,
    setTabHidden,
    play,
    stopAll,
    dispose,
  };
}
