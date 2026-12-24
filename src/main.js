// «Блокпост-17» — точка входа: загрузка, игровой цикл, ввод, звук и связь UI ↔ симуляция ↔ рендер.

import './styles.css';
import { Simulation } from './game/sim.js';
import { LEVELS, LEVELS_BY_ID, getLevel } from './game/levels.js';
import { GAME, WEAPONS_BY_ID } from './game/config.js';
import { GameRenderer } from './render/renderer.js';
import { GameUI } from './ui/ui.js';
import { createAudioManager } from './audio.js';

const RECORDS_KEY = 'blockpost17.records.v1';
const LEVEL_KEY = 'blockpost17.level.v1';
const SAVES_KEY = 'blockpost17.saves.v1';
const MAX_SAVES = 30;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const $ = (id) => document.getElementById(id);

function loadRecords() {
  const base = Object.fromEntries(LEVELS.map((l) => [l.id, 0]));
  try {
    const raw = JSON.parse(localStorage.getItem(RECORDS_KEY) || '{}');
    for (const lv of LEVELS) base[lv.id] = Math.max(0, Number(raw[lv.id]) || 0);
    return base;
  } catch {
    return base;
  }
}

function saveRecords(records) {
  try {
    localStorage.setItem(RECORDS_KEY, JSON.stringify(records));
  } catch {
    /* приватный режим — просто не сохраняем */
  }
}

function loadLevelId() {
  try {
    const v = localStorage.getItem(LEVEL_KEY);
    return LEVELS_BY_ID[v] ? v : 'avenue';
  } catch {
    return 'avenue';
  }
}

function saveLevelId(id) {
  try {
    localStorage.setItem(LEVEL_KEY, id);
  } catch {
    /* ignore */
  }
}

function loadSaves() {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVES_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((item) => item && item.id && item.state && LEVELS_BY_ID[item.state.levelId]);
  } catch {
    return [];
  }
}

function writeSaves(list) {
  try {
    localStorage.setItem(SAVES_KEY, JSON.stringify(list.slice(0, MAX_SAVES)));
    return true;
  } catch {
    return false;
  }
}

function showFatal(message) {
  const text = $('loading-text');
  if (text) text.textContent = message;
  const inner = document.querySelector('.loading-inner');
  if (inner) {
    const err = document.createElement('div');
    err.className = 'loading-error';
    err.textContent = 'Проверь, что браузер поддерживает WebGL и аппаратное ускорение, затем перезагрузи страницу.';
    inner.appendChild(err);
  }
}

async function boot() {
  const canvas = $('game-canvas');
  const floatLayer = $('float-layer');

  // Ждём шрифты, чтобы вывески и заголовки отрисовались корректно.
  try {
    await Promise.race([
      Promise.all([
        document.fonts.load('400 64px "Russo One"', 'БЛОКПОСТ 17'),
        document.fonts.load('600 24px "Oswald"', 'ВОЛНА'),
        document.fonts.load('600 16px "JetBrains Mono"', 'СЕКТОР'),
      ]),
      new Promise((resolve) => setTimeout(resolve, 2600)),
    ]);
    await document.fonts.ready;
  } catch {
    /* fallback-шрифты допустимы */
  }

  let renderer;
  try {
    renderer = new GameRenderer(canvas, floatLayer);
  } catch (err) {
    console.error('WebGL init failed', err);
    showFatal('НЕ УДАЛОСЬ ЗАПУСТИТЬ ГРАФИКУ');
    return;
  }

  const audio = createAudioManager();

  const app = {
    mode: 'loading',
    levelId: loadLevelId(),
    sim: null,
    records: loadRecords(),
    pointer: { x: window.innerWidth / 2, y: window.innerHeight / 2, moved: false },
    keys: new Set(),
    firing: false,
    aim: { x: 0, z: -4 },
    intermissionWait: 0,
    last: performance.now(),
    pauseBefore: null,
    defeatThemeTimer: null,
  };

  const intensityForWave = (wave) => clamp(0.18 + wave * 0.065, 0.18, 0.95);

  // ── Звук ───────────────────────────────────────────────────────────────────

  function playEventAudio(e) {
    const activeId = app.sim?.state.activeId;
    switch (e.type) {
      case 'shot': {
        if (e.source === 'turret') {
          audio.play('shoot_turret', { volume: 0.34 });
        } else if (e.weaponId === 'flamer') {
          audio.play('shoot_flamer', { volume: e.source === 'op' ? 0.46 : 0.2 });
        } else if (e.weaponId === 'launcher') {
          audio.play('grenade_throw', { volume: e.source === 'op' ? 0.65 : 0.3, pitch: 0.78 });
        } else if (e.weaponId === 'plasma') {
          audio.play('ability_rail', { volume: e.source === 'op' ? 0.45 : 0.2, pitch: 1.35 });
        } else {
          const soundMap = { carbine: 'shoot_sniper', lmg: 'shoot_rifle' };
          const sfxName = soundMap[e.weaponId] || `shoot_${e.weaponId}`;
          const basePitch = e.weaponId === 'carbine' ? 1.24 : e.weaponId === 'lmg' ? 0.86 : 1;
          audio.play(sfxName, {
            volume: e.source === 'op' ? 0.62 : 0.28,
            pitch: e.source === 'op' ? basePitch : basePitch * (0.92 + Math.random() * 0.12),
          });
        }
        break;
      }
      case 'reloadStart':
        if (e.opId === activeId) audio.play('reload_start', { volume: 0.46 });
        break;
      case 'reloadDone':
        if (e.opId === activeId) audio.play('reload_done', { volume: 0.46 });
        break;
      case 'hit':
        if (!e.quiet && (e.byPlayer || Math.random() < 0.3)) {
          audio.play('hit', { volume: e.byPlayer ? 0.32 : 0.13, pitch: 0.9 + Math.random() * 0.22 });
        }
        break;
      case 'kill':
        audio.play('kill', { volume: e.boss ? 0.88 : 0.28 });
        audio.play('zombie_death', { volume: e.boss ? 0.7 : 0.2, pitch: 0.82 + Math.random() * 0.3 });
        break;
      case 'enemyAttack':
        audio.play('zombie_bite', {
          volume: e.targetOpId === activeId ? 0.42 : 0.2,
          pitch: 0.88 + Math.random() * 0.22,
        });
        break;
      case 'opDamaged':
        if (e.opId === activeId) audio.play('hit', { volume: 0.46, pitch: 0.62 });
        break;
      case 'downed':
        audio.play('downed', { volume: 0.78 });
        break;
      case 'revive':
        audio.play('revive', { volume: 0.62 });
        break;
      case 'pickup':
        audio.play('pickup', { volume: 0.62 });
        break;
      case 'explosion':
        audio.play('explosion', { volume: 0.92 });
        break;
      case 'ability': {
        if (e.abilityId === 'grenade') audio.play('grenade_throw', { volume: 0.55 });
        else if (e.abilityId === 'medkit') audio.play('ability_heal', { volume: 0.68 });
        else if (e.abilityId === 'turret') audio.play('ability_turret', { volume: 0.72 });
        else if (e.abilityId === 'rail') audio.play('ability_rail', { volume: 0.88 });
        break;
      }
      case 'bossRoar':
        audio.play('boss_roar', { volume: 0.96 });
        break;
      case 'bossWindup':
        audio.play('boss_windup', { volume: 0.76 });
        break;
      case 'bossSlam':
        audio.play('boss_slam', { volume: 1 });
        break;
      case 'spit':
        audio.play('spit', { volume: 0.34 });
        break;
      case 'spawn':
        if (!e.boss && Math.random() < 0.24) {
          audio.play('zombie_growl', { volume: 0.15, pitch: 0.8 + Math.random() * 0.4 });
        }
        break;
      case 'waveStart':
        audio.play('wave_start', { volume: 0.62 });
        audio.setIntensity(intensityForWave(e.wave));
        break;
      case 'waveClear':
        audio.play('wave_clear', { volume: 0.66 });
        audio.setIntensity(0.1);
        break;
      case 'defeat':
        audio.play('defeat', { volume: 0.86 });
        audio.setIntensity(0.04);
        break;
      case 'purchase':
        audio.play('uiPurchase', { volume: 0.45 });
        break;
      default:
        break;
    }
  }

  function handleEvents(events) {
    for (const e of events) {
      if (e.type === 'waveClear') {
        const prev = app.records[app.levelId] || 0;
        if (e.wave > prev) {
          app.records[app.levelId] = e.wave;
          saveRecords(app.records);
          ui.setRecords(app.records);
        }
      }
      renderer.onEvent(e);
      ui.handleEvent(e);
      playEventAudio(e);
    }
  }

  // ── UI-колбэки ─────────────────────────────────────────────────────────────

  const hqHandlers = {
    onUpgradeOperative(opId, statId) {
      if (!app.sim) return { ok: false };
      const res = app.sim.upgradeOperative(opId, statId);
      app.sim.drainEvents();
      audio.play(res.ok ? 'uiPurchase' : 'uiDeny', { volume: 0.5 });
      return res;
    },
    onUpgradeShelter(id) {
      if (!app.sim) return { ok: false };
      const res = app.sim.upgradeShelter(id);
      app.sim.drainEvents();
      audio.play(res.ok ? 'uiPurchase' : 'uiDeny', { volume: 0.5 });
      return res;
    },
    onAcquire(weaponId, opId) {
      if (!app.sim) return { ok: false };
      const res = app.sim.acquireOrEquip(weaponId, opId);
      app.sim.drainEvents();
      audio.play(res.ok ? 'uiPurchase' : 'uiDeny', { volume: 0.5 });
      return res;
    },
    onNextWave() {
      startNextWave();
    },
    onSaveRun() {
      return createSaveSlot(false);
    },
    onExitToMenu() {
      exitToMenu();
    },
    onSelectFighter(opId) {
      if (!app.sim) return;
      app.sim.selectOperative(opId);
      app.sim.drainEvents();
    },
  };

  const ui = new GameUI({
    sfx: (name, opts) => audio.play(name, opts),
    onStart: (levelId) => startRun(levelId),
    onSelectLevel: (levelId) => {
      app.levelId = levelId;
      saveLevelId(levelId);
      if (app.mode === 'menu') {
        renderer.showMenu(getLevel(levelId));
        audio.setTheme('menu');
        audio.setIntensity(0);
      }
    },
    onSwitchOperative: (opId) => {
      if (app.mode !== 'game' || !app.sim) return;
      const ok = app.sim.selectOperative(opId);
      if (!ok) audio.play('uiDeny', { volume: 0.3 });
    },
    onAbility: () => {
      if (app.mode !== 'game' || !app.sim) return;
      const res = app.sim.useAbility();
      if (!res.ok) audio.play('uiDeny', { volume: 0.28 });
    },
    onPause: () => pauseGame(),
    onResume: () => resumeGame(),
    onSaveRun: () => createSaveSlot(false),
    getSaves: () => loadSaves(),
    onLoadSave: (saveId) => loadRunFromSave(saveId),
    onDeleteSave: (saveId) => deleteSaveSlot(saveId),
    onExitToMenu: () => exitToMenu(),
    onRetry: () => startRun(app.levelId),
    onToggleSound: () => {
      const muted = audio.toggleMuted();
      if (!muted) audio.unlock();
      ui.setSoundState(muted);
      return muted;
    },
  });

  // ── Переходы между состояниями ─────────────────────────────────────────────

  function updateAim() {
    if (!app.sim || app.mode !== 'game') return;
    if (app.pointer.moved) {
      const hit = renderer.screenToGround(app.pointer.x, app.pointer.y);
      if (hit) {
        app.aim.x = hit.x;
        app.aim.z = hit.z;
      }
    }
    app.sim.setAim(app.aim.x, app.aim.z);
  }

  function readInput() {
    const k = app.keys;
    const moveX = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const moveZ = (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0);
    return {
      moveX,
      moveZ,
      aimX: app.aim.x,
      aimZ: app.aim.z,
      firing: app.firing,
      interact: k.has('KeyE'),
    };
  }

  function startRun(levelId) {
    const level = getLevel(levelId);
    const id = level.id;
    audio.unlock();
    try {
      audio.setTheme(id === 'hospital' || id === 'depot' ? 'hospital' : 'avenue');
    } catch {
      /* ignore */
    }
    app.levelId = id;
    saveLevelId(id);
    window.clearTimeout(app.defeatThemeTimer);
    app.sim = new Simulation(level, { seed: (Date.now() ^ ((Math.random() * 0xffffffff) >>> 0)) >>> 0 });
    app.sim.drainEvents();
    app.mode = 'game';
    app.firing = false;
    app.keys.clear();
    app.intermissionWait = 0;
    app.pointer.moved = false;
    const active = app.sim.activeOp;
    app.aim.x = active.x;
    app.aim.z = active.z - 6;
    ui.setSelectedLevel(id, false);
    ui.hideDefeat();
    ui.hidePause();
    renderer.startRun(app.sim);
    ui.showGame(app.sim, level);
    ui.showBanner(`${level.code} • СЕКТОР 17`, 'ПОДГОТОВКА', 'ЗАЙМИ ПОЗИЦИЮ • ОТРЯД СЛЕДУЕТ ЗА ТОБОЙ', '', 1900);
    audio.setIntensity(0.16);
    app.last = performance.now();
    updateAim();
  }

  function createSaveSlot(auto = false) {
    if (!app.sim) return { ok: false, count: loadSaves().length };
    const list = loadSaves();
    const entry = {
      id: auto ? 'auto' : `slot-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      auto: !!auto,
      savedAt: Date.now(),
      state: app.sim.exportSave(),
    };
    const filtered = auto ? list.filter((s) => !s.auto) : list;
    const next = auto ? [entry, ...filtered] : [entry, ...filtered];
    const ok = writeSaves(next);
    ui.setSavesCount(next.length);
    return { ok, id: entry.id, count: next.length };
  }

  function deleteSaveSlot(saveId) {
    const next = loadSaves().filter((s) => s.id !== saveId);
    writeSaves(next);
    ui.setSavesCount(next.length);
    return next;
  }

  function loadRunFromSave(saveId) {
    const slot = loadSaves().find((s) => s.id === saveId);
    if (!slot || !slot.state) return false;
    const level = getLevel(slot.state.levelId);
    const id = level.id;
    audio.unlock();
    try {
      audio.setTheme(id === 'hospital' || id === 'depot' ? 'hospital' : 'avenue');
    } catch {
      /* ignore */
    }
    app.levelId = id;
    saveLevelId(id);
    window.clearTimeout(app.defeatThemeTimer);
    app.sim = new Simulation(level, { seed: slot.state.seed });
    app.sim.loadSave(slot.state);
    app.firing = false;
    app.keys.clear();
    app.intermissionWait = 0;
    app.pointer.moved = false;
    const active = app.sim.activeOp;
    app.aim.x = active.x;
    app.aim.z = active.z - 6;
    ui.setSelectedLevel(id, false);
    ui.hideDefeat();
    ui.hidePause();
    renderer.startRun(app.sim);
    ui.showGame(app.sim, level);
    if (app.sim.state.phase === 'hq') {
      app.mode = 'hq';
      ui.openHQ(app.sim, hqHandlers);
      audio.setIntensity(0.1);
    } else {
      app.mode = 'game';
      ui.showBanner(`${level.code} • ЗАГРУЗКА`, `ВОЛНА ${String(app.sim.state.wave + 1).padStart(2, '0')}`, 'ПРОДОЛЖЕНИЕ ОПЕРАЦИИ', '', 1900);
      audio.setIntensity(intensityForWave(app.sim.state.wave + 1));
    }
    app.last = performance.now();
    updateAim();
    return true;
  }

  function openHQ() {
    if (!app.sim || app.mode !== 'game') return;
    app.firing = false;
    app.keys.clear();
    app.sim.openHQ();
    app.sim.drainEvents();
    app.mode = 'hq';
    createSaveSlot(true);
    ui.openHQ(app.sim, hqHandlers);
    audio.setIntensity(0.1);
    app.last = performance.now();
  }

  function startNextWave() {
    if (!app.sim || app.mode !== 'hq') return;
    audio.unlock();
    ui.closeHQ();
    app.sim.startNextWave();
    handleEvents(app.sim.drainEvents());
    app.mode = 'game';
    app.firing = false;
    app.keys.clear();
    app.intermissionWait = 0;
    ui.el.controlHint.classList.remove('fade');
    audio.setIntensity(intensityForWave(app.sim.state.wave));
    app.last = performance.now();
  }

  function pauseGame() {
    if (app.mode !== 'game' || !app.sim) return;
    app.mode = 'pause';
    app.firing = false;
    app.keys.clear();
    ui.showPause();
    audio.setIntensity(0.06);
    app.last = performance.now();
  }

  function resumeGame() {
    if (app.mode !== 'pause' || !app.sim) return;
    app.mode = 'game';
    ui.hidePause();
    audio.setIntensity(intensityForWave(app.sim.state.wave));
    app.last = performance.now();
  }

  function exitToMenu() {
    window.clearTimeout(app.defeatThemeTimer);
    app.firing = false;
    app.keys.clear();
    app.sim = null;
    app.mode = 'menu';
    app.intermissionWait = 0;
    ui.closeHQ();
    ui.hidePause();
    ui.hideDefeat();
    ui.el.hud.classList.add('hidden');
    app.pointer.moved = false;
    renderer.showMenu(getLevel(app.levelId));
    ui.setSelectedLevel(app.levelId, false);
    ui.showMenu(app.records);
    audio.setTheme('menu');
    audio.setIntensity(0);
    app.last = performance.now();
  }

  function handleDefeat() {
    if (app.mode === 'defeat' || !app.sim) return;
    app.mode = 'defeat';
    app.firing = false;
    app.keys.clear();
    const s = app.sim.state;
    const prev = app.records[app.levelId] || 0;
    const best = Math.max(prev, s.wave);
    const isNewRecord = s.wave > prev && s.wave > 0;
    app.records[app.levelId] = best;
    saveRecords(app.records);
    ui.setRecords(app.records);
    ui.showDefeat(app.sim, { best, isNewRecord });
    audio.setIntensity(0.03);
    app.defeatThemeTimer = window.setTimeout(() => {
      if (app.mode === 'defeat') audio.setTheme('menu');
    }, 1100);
    app.last = performance.now();
  }

  // ── Ввод ───────────────────────────────────────────────────────────────────

  const MOVE_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

  function onKeyDown(e) {
    if (e.code === 'Escape') {
      if (!ui.el.saves.classList.contains('hidden')) {
        e.preventDefault();
        ui.closeSaves();
      } else if (app.mode === 'game') {
        e.preventDefault();
        pauseGame();
      } else if (app.mode === 'pause') {
        e.preventDefault();
        resumeGame();
      }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    audio.unlock();
    if (window.innerWidth <= 1040) {
      if (app.mode === 'game') pauseGame();
      return;
    }
    const activeTag = document.activeElement?.tagName;
    const isInteractiveFocused =
      activeTag === 'BUTTON' || activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
    if (e.code === 'Enter' && !e.repeat && !isInteractiveFocused) {
      if (app.mode === 'menu' || app.mode === 'defeat') {
        e.preventDefault();
        startRun(app.levelId);
        return;
      }
      if (app.mode === 'hq') {
        e.preventDefault();
        startNextWave();
        return;
      }
      if (app.mode === 'pause') {
        e.preventDefault();
        resumeGame();
        return;
      }
    }
    if (app.mode !== 'game') return;
    if (MOVE_CODES.has(e.code) || e.code === 'KeyE') {
      app.keys.add(e.code);
      e.preventDefault();
      return;
    }
    if (e.code === 'Tab' || e.code === 'Space') e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'Space') {
      if (!isInteractiveFocused && app.sim?.state.phase === 'prep') {
        app.sim.state.prepTimer = Math.min(app.sim.state.prepTimer, 0.05);
      }
      return;
    }
    if (e.code.startsWith('Digit')) {
      const idx = Number(e.code.slice(5)) - 1;
      if (idx >= 0 && idx < 4) {
        e.preventDefault();
        const op = app.sim?.state.operatives[idx];
        if (op) {
          const ok = app.sim.selectOperative(op.id);
          if (!ok) audio.play('uiDeny', { volume: 0.3 });
        }
      }
      return;
    }
    switch (e.code) {
      case 'Tab':
        app.sim?.cycleOperative(e.shiftKey ? -1 : 1);
        break;
      case 'KeyQ': {
        e.preventDefault();
        const res = app.sim?.useAbility();
        if (res && !res.ok) audio.play('uiDeny', { volume: 0.28 });
        break;
      }
      case 'KeyR': {
        e.preventDefault();
        const ok = app.sim?.reloadActive();
        if (!ok) audio.play('uiDeny', { volume: 0.24 });
        break;
      }
      case 'KeyF': {
        e.preventDefault();
        const hold = app.sim?.toggleHold();
        audio.play('uiClick', { volume: 0.4 });
        void hold;
        break;
      }
      default:
        break;
    }
  }

  function onKeyUp(e) {
    app.keys.delete(e.code);
  }

  function onPointerMove(e) {
    app.pointer.x = e.clientX;
    app.pointer.y = e.clientY;
    app.pointer.moved = true;
    ui.setPointer(e.clientX, e.clientY);
    if (app.mode === 'game') updateAim();
  }

  function onMouseDown(e) {
    if (e.button !== 0) return;
    if (e.target !== canvas) return;
    if (app.mode !== 'game') return;
    audio.unlock();
    app.firing = true;
    app.pointer.x = e.clientX;
    app.pointer.y = e.clientY;
    app.pointer.moved = true;
    ui.setPointer(e.clientX, e.clientY);
    updateAim();
    e.preventDefault();
  }

  function onMouseUp(e) {
    if (e.button === 0) app.firing = false;
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('mousemove', onPointerMove);
  window.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('blur', () => {
    app.firing = false;
    app.keys.clear();
    if (app.mode === 'game') pauseGame();
  });
  document.addEventListener('visibilitychange', () => {
    audio.setTabHidden?.(document.hidden);
    if (document.hidden) {
      app.firing = false;
      app.keys.clear();
      if (app.mode === 'game') pauseGame();
    }
  });
  window.addEventListener('resize', () => {
    if (window.innerWidth <= 1040 && app.mode === 'game') pauseGame();
  });
  for (const id of ['hud-pause', 'hud-sound', 'ability-btn']) {
    $(id)?.addEventListener('click', (e) => {
      e.currentTarget?.blur?.();
    });
  }
  window.addEventListener('pointerdown', () => audio.unlock());
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // ── Игровой цикл ───────────────────────────────────────────────────────────

  function frame(now) {
    requestAnimationFrame(frame);
    const raw = (now - app.last) / 1000;
    app.last = now;
    const dt = Math.min(0.05, Math.max(0.0005, raw));

    if (app.mode === 'menu' || app.mode === 'loading') {
      if (app.mode === 'menu') renderer.updateMenu(dt);
      renderer.render();
      return;
    }

    if (app.mode === 'game' && app.sim) {
      updateAim();
      const input = readInput();
      app.sim.update(dt, input);
      const events = app.sim.drainEvents();
      handleEvents(events);
      const phase = app.sim.state.phase;
      if (phase === 'intermission') {
        app.intermissionWait += dt;
        if (app.intermissionWait >= GAME.hqOpenDelay) openHQ();
      } else if (phase === 'defeat') {
        handleDefeat();
      } else {
        app.intermissionWait = 0;
      }
      if (app.mode === 'game') ui.updateHud(app.sim, dt);
    }

    if (app.sim) {
      renderer.updateGame(app.sim, dt);
      renderer.render();
    }
  }

  // ── Старт ──────────────────────────────────────────────────────────────────

  ui.setRecords(app.records);
  ui.setSavesCount(loadSaves().length);
  ui.setSelectedLevel(app.levelId, false);
  ui.setSoundState(audio.isMuted());
  renderer.showMenu(getLevel(app.levelId));
  audio.setTheme('menu');
  audio.setIntensity(0);
  ui.showMenu(app.records);
  app.mode = 'menu';
  app.last = performance.now();
  requestAnimationFrame(frame);
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      ui.hideLoading();
    });
  });

  // Отладочный API для автотестов и live-диагностики (не влияет на игру).
  window.__BP__ = {
    app,
    get mode() {
      return app.mode;
    },
    get levelId() {
      return app.levelId;
    },
    get snapshot() {
      return {
        mode: app.mode,
        levelId: app.levelId,
        records: { ...app.records },
        sim: app.sim ? app.sim.getSnapshot() : null,
      };
    },
    get sim() {
      return app.sim;
    },
    get renderer() {
      return renderer;
    },
    get ui() {
      return ui;
    },
    get audio() {
      return audio;
    },
    startRun,
    openHQ,
    startNextWave,
    pauseGame,
    resumeGame,
    exitToMenu,
    skipPrep() {
      if (app.sim && app.mode === 'game' && app.sim.state.phase === 'prep') {
        app.sim.beginWave(app.sim.state.wave + 1);
      }
    },
    setScrap(n) {
      if (app.sim) app.sim.state.scrap = Math.max(0, Math.floor(n));
    },
    forceWaveClear() {
      if (app.mode === 'game' && app.sim && app.sim.state.phase === 'wave') {
        for (const e of app.sim.state.enemies) {
          e.dead = true;
          e.hp = 0;
        }
        app.sim.state.pending = [];
        app.sim.state.deferredBoss = null;
      }
    },
    jumpToWave(n) {
      if (!app.sim) return;
      const target = Math.max(1, Math.min(99, Math.floor(n)));
      if (app.mode === 'hq') {
        ui.closeHQ();
        app.mode = 'game';
      }
      const s = app.sim.state;
      s.enemies = [];
      s.projectiles = [];
      s.turrets = [];
      s.pickups = [];
      s.wave = target - 1;
      app.sim.beginWave(target);
      app.mode = 'game';
      app.intermissionWait = 0;
      app.firing = false;
      app.keys.clear();
      audio.setIntensity(intensityForWave(target));
      app.last = performance.now();
    },
    worldToScreen(x, y, z) {
      return renderer.worldToScreen(x, y, z);
    },
  };
}

boot().catch((err) => {
  console.error('Boot failed', err);
  showFatal('ОШИБКА ЗАПУСКА ОПЕРАЦИИ');
});
