// DOM-интерфейс «Блокпост-17»: меню, HUD, полевой штаб, пауза, итоги.

import {
  GAME,
  OPERATIVES,
  OPERATIVES_BY_ID,
  WEAPONS,
  WEAPONS_BY_ID,
  OP_UPGRADES,
  OP_UPGRADES_BY_ID,
  SHELTER_UPGRADES,
  SHELTER_UPGRADES_BY_ID,
  ENEMIES,
  upgradeCost,
  shelterUpgradeCost,
  operativeMaxHp,
  weaponDamage,
  weaponDps,
  effectiveRange,
  abilityCooldown,
  abilityPower,
  postWaveHealFrac,
  baseUpgrades,
} from '../game/config.js';
import { portraitSvg, iconSvg, weaponSvg, levelMiniSvg } from './art.js';
import { LEVELS, getLevel } from '../game/levels.js';

const $ = (id) => document.getElementById(id);
const pad2 = (n) => String(n).padStart(2, '0');
const fmtTime = (sec) => {
  const s = Math.max(0, Math.floor(sec));
  return `${pad2(Math.floor(s / 60))}:${pad2(s % 60)}`;
};
const ROMAN = ['', '', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

const WAVE_FLAVOR = [
  'Заражённые наступают со всех сторон',
  'Они идут по улице — держи сектор',
  'Шум привлекает новых. Не останавливайся',
  'Стреляй коротко. Береги магазин',
  'Блокпост не сдаётся',
];

export class GameUI {
  constructor(callbacks) {
    this.cb = callbacks;
    this.selectedLevel = 'avenue';
    this.records = { avenue: 0, hospital: 0 };
    this.soundMuted = false;
    this.pointer = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    this.bannerTimer = null;
    this.hitTimer = null;
    this.damageTimer = null;
    this.hintTimer = null;
    this.toastTimer = null;
    this.hq = {
      sim: null,
      tab: 'squad',
      fighter: 'bars',
      lastBonus: 0,
      lastCleared: 0,
      toastTimer: null,
    };
    this.hudCache = { ammo: -1, weapon: '', op: '', ability: '', boss: '', hp: {}, downed: {}, wave: '' };
    this.radarStatic = null;
    this.radarTimer = 0;
    this.radarCtx = null;

    this.el = {
      body: document.body,
      menu: $('menu-screen'),
      hud: $('hud'),
      hq: $('hq-screen'),
      hqBody: $('hq-body'),
      hqTabs: $('hq-tabs'),
      pause: $('pause-screen'),
      saves: $('saves-screen'),
      savesList: $('saves-list'),
      savesBtn: $('saves-btn'),
      savesCount: $('saves-count'),
      defeat: $('defeat-screen'),
      loading: $('loading-screen'),
      desktopNote: $('desktop-note'),
      menuSquad: $('menu-squad'),
      districtList: $('district-list'),
      startBtn: $('start-btn'),
      startLevelName: $('start-level-name'),
      menuSound: $('menu-sound'),
      hudSound: $('hud-sound'),
      hudPause: $('hud-pause'),
      abilityBtn: $('ability-btn'),
      squadCards: $('squad-cards'),
      banner: $('banner'),
      bannerKicker: $('banner-kicker'),
      bannerTitle: $('banner-title'),
      bannerSub: $('banner-sub'),
      controlHint: $('control-hint'),
      revivePrompt: $('revive-prompt'),
      reviveText: $('revive-text'),
      reviveFill: $('revive-fill'),
      holdIndicator: $('hold-indicator'),
      bossPanel: $('boss-panel'),
      bossName: $('boss-name'),
      bossState: $('boss-state'),
      bossFill: $('boss-fill'),
      lowHp: $('low-hp-vignette'),
      damageVignette: $('damage-vignette'),
      hitmarker: $('hitmarker'),
      minimap: $('minimap'),
      hqToast: $('hq-toast'),
    };

    this.bindStatic();
    this.renderMenuSquad();
    this.renderDistricts();
  }

  // ── Привязки ───────────────────────────────────────────────────────────────

  bindStatic() {
    const sfx = (name, opts) => this.cb.sfx && this.cb.sfx(name, opts);

    this.el.startBtn.addEventListener('click', () => {
      sfx('uiClick');
      this.cb.onStart(this.selectedLevel);
    });

    this.el.districtList.addEventListener('click', (e) => {
      const card = e.target.closest('.district-card');
      if (!card) return;
      sfx('uiClick');
      this.selectLevel(card.dataset.level, true);
    });

    this.el.menuSound.addEventListener('click', () => this.toggleSound());
    this.el.hudSound.addEventListener('click', () => this.toggleSound());
    this.el.hudPause.addEventListener('click', () => {
      sfx('uiClick');
      this.cb.onPause();
    });
    this.el.hudPause.innerHTML = iconSvg('pause');
    $('res-scrap-icon').innerHTML = iconSvg('scrap');
    $('res-kills-icon').innerHTML = iconSvg('skull');
    $('res-time-icon').innerHTML = iconSvg('clock');
    $('hq-scrap-icon').innerHTML = iconSvg('scrap');

    this.el.squadCards.addEventListener('click', (e) => {
      const card = e.target.closest('.squad-card');
      if (!card) return;
      sfx('uiClick');
      this.cb.onSwitchOperative(card.dataset.op);
    });

    this.el.abilityBtn.addEventListener('click', () => {
      this.cb.onAbility();
    });

    $('resume-btn').addEventListener('click', () => {
      sfx('uiClick');
      this.cb.onResume();
    });
    $('pause-save-btn').addEventListener('click', () => {
      sfx('uiPurchase');
      if (this.cb.onSaveRun) {
        const res = this.cb.onSaveRun();
        const btn = $('pause-save-btn');
        if (btn && res?.ok) {
          btn.textContent = 'СОХРАНЕНО ✓';
          window.setTimeout(() => {
            btn.textContent = 'СОХРАНИТЬ';
          }, 1500);
        }
      }
    });
    $('pause-menu-btn').addEventListener('click', () => {
      sfx('uiClick');
      this.cb.onExitToMenu();
    });
    $('pause-sound-btn').addEventListener('click', () => this.toggleSound());

    if (this.el.savesBtn) {
      this.el.savesBtn.addEventListener('click', () => {
        sfx('uiClick');
        this.openSaves(this.cb.getSaves ? this.cb.getSaves() : []);
      });
    }
    $('saves-close-btn').addEventListener('click', () => {
      sfx('uiClick');
      this.closeSaves();
    });
    this.el.savesList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-save-action]');
      if (!btn) return;
      const act = btn.dataset.saveAction;
      const id = btn.dataset.saveId;
      if (act === 'load' && this.cb.onLoadSave) {
        sfx('uiClick');
        this.closeSaves();
        this.cb.onLoadSave(id);
      } else if (act === 'delete' && this.cb.onDeleteSave) {
        sfx('uiClick');
        const next = this.cb.onDeleteSave(id);
        this.renderSaves(next);
      }
    });

    $('defeat-retry').addEventListener('click', () => {
      sfx('uiClick');
      this.cb.onRetry();
    });
    $('defeat-menu').addEventListener('click', () => {
      sfx('uiClick');
      this.cb.onExitToMenu();
    });

    this.el.hq.addEventListener('click', (e) => {
      const actionEl = e.target.closest('[data-action]');
      if (!actionEl) return;
      e.preventDefault();
      this.handleHqAction(actionEl);
    });
  }

  toggleSound() {
    const muted = this.cb.onToggleSound();
    this.setSoundState(muted);
    if (!muted) this.cb.sfx && this.cb.sfx('uiClick');
  }

  setSoundState(muted) {
    this.soundMuted = !!muted;
    const icon = iconSvg(muted ? 'soundOff' : 'sound');
    if (this.el.menuSound) {
      this.el.menuSound.innerHTML = icon;
      this.el.menuSound.title = muted ? 'Включить звук' : 'Выключить звук';
      this.el.menuSound.setAttribute('aria-label', muted ? 'Включить звук' : 'Выключить звук');
    }
    if (this.el.hudSound) {
      this.el.hudSound.innerHTML = icon;
      this.el.hudSound.title = muted ? 'Включить звук' : 'Выключить звук';
      this.el.hudSound.setAttribute('aria-label', muted ? 'Включить звук' : 'Выключить звук');
    }
    const pauseBtn = $('pause-sound-btn');
    if (pauseBtn) pauseBtn.textContent = muted ? 'ЗВУК: ВЫКЛ' : 'ЗВУК: ВКЛ';
  }

  // ── Меню ───────────────────────────────────────────────────────────────────

  renderMenuSquad() {
    this.el.menuSquad.innerHTML = OPERATIVES.map(
      (op) => `
        <div class="menu-fighter" style="--op-color:${op.color}">
          <div class="portrait-box">${portraitSvg(op.id)}</div>
          <div class="menu-fighter-info">
            <span class="menu-fighter-callsign">${op.callsign}</span>
            <span class="menu-fighter-role">${op.classTag}</span>
            <span class="menu-fighter-ability">${op.ability.short}</span>
          </div>
        </div>`,
    ).join('');
  }

  renderDistricts() {
    this.el.districtList.innerHTML = LEVELS.map((level) => this.districtCardHtml(level)).join('');
    this.setSelectedLevel(this.selectedLevel, false);
  }

  districtCardHtml(level) {
    const pips = [1, 2, 3, 4]
      .map((i) => `<i class="pip ${i <= level.difficultyLevel ? 'on' : ''} ${level.difficultyLevel >= 3 ? 'red' : ''}"></i>`)
      .join('');
    const rec = this.records[level.id] || 0;
    return `
      <button class="district-card" type="button" data-level="${level.id}">
        <div class="district-info">
          <div class="district-top">
            <span class="district-code">${level.code}</span>
            <span class="district-diff">${pips} ${level.difficulty}</span>
          </div>
          <div class="district-name">${level.name}</div>
          <div class="district-tags">${level.tags.map((t) => `<span>${t}</span>`).join('')}</div>
          <div class="district-rec"><span>РЕКОРД</span><strong data-rec="${level.id}">${rec > 0 ? `ВОЛНА ${pad2(rec)}` : 'НЕТ ДАННЫХ'}</strong></div>
        </div>
        <div class="district-map">${levelMiniSvg(level)}</div>
      </button>`;
  }

  setRecords(records) {
    const base = Object.fromEntries(LEVELS.map((l) => [l.id, 0]));
    this.records = { ...base, ...(records || {}) };
    for (const lv of LEVELS) {
      const el = this.el.districtList.querySelector(`[data-rec="${lv.id}"]`);
      if (el) el.textContent = this.records[lv.id] > 0 ? `ВОЛНА ${pad2(this.records[lv.id])}` : 'НЕТ ДАННЫХ';
    }
  }

  setSelectedLevel(levelId, notify = false) {
    this.selectedLevel = levelId;
    const cards = this.el.districtList.querySelectorAll('.district-card');
    cards.forEach((c) => c.classList.toggle('selected', c.dataset.level === levelId));
    const lv = getLevel(levelId);
    const idx = Math.max(0, LEVELS.findIndex((l) => l.id === lv.id));
    const countEl = document.querySelector('.menu-side .side-count');
    if (countEl) countEl.textContent = `${pad2(idx + 1)} / ${pad2(LEVELS.length)}`;
    if (this.el.startLevelName) this.el.startLevelName.textContent = lv.name.toUpperCase();
    if (notify) this.cb.onSelectLevel(levelId);
  }

  selectLevel(levelId, notify = false) {
    this.setSelectedLevel(levelId, notify);
  }

  setSavesCount(count) {
    if (this.el.savesCount) this.el.savesCount.textContent = String(count || 0);
  }

  openSaves(saves) {
    this.renderSaves(saves);
    this.el.saves.classList.remove('hidden');
  }

  closeSaves() {
    this.el.saves.classList.add('hidden');
  }

  renderSaves(saves = []) {
    this.setSavesCount(saves.length);
    if (!saves.length) {
      this.el.savesList.innerHTML =
        '<div class="saves-empty">Сохранённых операций пока нет. Завершите первую волну или нажмите «Сохранить» в штабе или в паузе.</div>';
      return;
    }
    this.el.savesList.innerHTML = saves
      .map((item) => {
        const st = item.state || {};
        const lv = getLevel(st.levelId);
        const waveNum = st.phase === 'hq' ? st.wave : Math.max(1, (st.wave || 0) + 1);
        const phaseLabel = st.phase === 'hq' ? `ШТАБ ПОСЛЕ ВОЛНЫ ${pad2(waveNum)}` : `СТАРТ ВОЛНЫ ${pad2(waveNum)}`;
        const dt = new Date(item.savedAt || Date.now());
        const dateStr = `${pad2(dt.getDate())}.${pad2(dt.getMonth() + 1)} ${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
        return `
          <div class="save-row ${item.auto ? 'auto' : ''}">
            <div class="save-meta">
              <div class="save-top">
                <span class="save-badge ${item.auto ? 'auto' : ''}">${item.auto ? 'АВТО' : 'СЛОТ'}</span>
                <strong class="save-name">${lv.name}</strong>
                <span class="save-date">${dateStr}</span>
              </div>
              <div class="save-details">
                <span>${phaseLabel}</span>
                <span>Детали: <b>${st.scrap ?? 0}</b></span>
                <span>Убито: <b>${st.kills ?? 0}</b></span>
                <span>Оружия: <b>${(st.weaponsOwned || []).length}</b></span>
              </div>
            </div>
            <div class="save-actions">
              <button class="btn btn-primary save-load-btn" type="button" data-save-action="load" data-save-id="${item.id}">ЗАГРУЗИТЬ</button>
              <button class="btn btn-danger-ghost save-del-btn" type="button" data-save-action="delete" data-save-id="${item.id}">УДАЛИТЬ</button>
            </div>
          </div>`;
      })
      .join('');
  }

  showMenu(records) {
    if (records) this.setRecords(records);
    this.el.menu.classList.remove('hidden');
    this.el.hud.classList.add('hidden');
    this.el.hq.classList.add('hidden');
    this.el.pause.classList.add('hidden');
    this.el.defeat.classList.add('hidden');
    document.body.classList.remove('is-playing');
    this.el.controlHint.classList.add('fade');
    this.clearBanner();
  }

  hideMenu() {
    this.el.menu.classList.add('hidden');
  }

  hideLoading() {
    if (!this.el.loading) return;
    this.el.loading.classList.add('done');
    window.setTimeout(() => this.el.loading.classList.add('hidden'), 480);
  }

  // ── HUD ────────────────────────────────────────────────────────────────────

  buildSquadCards(sim) {
    this.el.squadCards.innerHTML = sim.state.operatives
      .map(
        (op, index) => `
        <button class="squad-card" type="button" data-op="${op.id}" style="--op-color:${op.def.color}">
          <span class="squad-key">${index + 1}</span>
          <span class="squad-portrait">${portraitSvg(op.id)}</span>
          <span class="squad-info">
            <span class="squad-callsign">${op.def.callsign}</span>
            <span class="squad-role">${op.def.classTag}</span>
            <span class="squad-weapon" data-squad-weapon="${op.id}"></span>
            <span class="hp-line"><span class="hp-bar"><i data-hp-bar="${op.id}"></i></span><span class="hp-num" data-hp-num="${op.id}"></span></span>
          </span>
          <span class="squad-down">РАНЕН · E</span>
        </button>`,
      )
      .join('');
    this.squadMap = {};
    for (const op of sim.state.operatives) {
      this.squadMap[op.id] = {
        card: this.el.squadCards.querySelector(`[data-op="${op.id}"]`),
        bar: this.el.squadCards.querySelector(`[data-hp-bar="${op.id}"]`),
        num: this.el.squadCards.querySelector(`[data-hp-num="${op.id}"]`),
        weapon: this.el.squadCards.querySelector(`[data-squad-weapon="${op.id}"]`),
      };
    }
    this.hudCache = { ammo: -1, weapon: '', op: '', ability: '', boss: null, hp: {}, downed: {}, wave: '' };
  }

  showGame(sim, level) {
    this.sim = sim;
    this.hq.lastBonus = 0;
    this.hq.lastCleared = 0;
    this.el.menu.classList.add('hidden');
    this.el.hq.classList.add('hidden');
    this.el.pause.classList.add('hidden');
    this.el.defeat.classList.add('hidden');
    this.el.hud.classList.remove('hidden');
    document.body.classList.add('is-playing');
    this.buildSquadCards(sim);
    this.setupMinimap(level);
    this.hudCache = { ammo: -1, weapon: '', op: '', ability: '', boss: null, hp: {}, downed: {}, wave: '' };
    this.el.controlHint.classList.remove('fade');
    this.el.bossPanel.classList.add('hidden');
    this.el.lowHp.style.opacity = '0';
    this.clearBanner();
    this.el.hitmarker.classList.remove('show');
    this.el.revivePrompt.classList.add('hidden');
    this.el.holdIndicator.classList.add('hidden');
    $('hud-district-code').textContent = level.code;
    $('hud-district-name').textContent = level.name;
    $('radar-sector').textContent = level.code;
    this.el.abilityBtn.classList.remove('cooling');
    this.el.abilityBtn.classList.add('ready');
    this.updateHud(sim, 0.016);
  }

  hideGameHud() {
    this.el.hud.classList.add('hidden');
    document.body.classList.remove('is-playing');
    this.clearBanner();
  }

  setPointer(x, y) {
    this.pointer.x = x;
    this.pointer.y = y;
    if (this.el.hitmarker) {
      this.el.hitmarker.style.left = `${x}px`;
      this.el.hitmarker.style.top = `${y}px`;
    }
  }

  updateHud(sim, dt = 0.016) {
    const s = sim.state;
    const active = sim.activeOp || s.operatives[0];
    if (!active) return;

    // Фаза и волна.
    const phase = s.phase;
    let badge = 'ПОДГОТОВКА';
    let badgeClass = 'prep';
    let waveLabel = `ВОЛНА ${pad2(s.wave + 1)}`;
    let remaining = '';
    let sub = WAVE_FLAVOR[0];
    let fill = 0;
    if (phase === 'prep') {
      const prepTotal = s.wave === 0 ? GAME.prepTimeFirst : GAME.prepTimeNext;
      badge = 'ПОДГОТОВКА';
      badgeClass = 'prep';
      waveLabel = `ВОЛНА ${pad2(s.wave + 1)}`;
      remaining = `СТАРТ ЧЕРЕЗ ${Math.max(0, Math.ceil(s.prepTimer))} С`;
      sub = s.wave === 0 ? 'Займи позицию. Отряд следует за тобой' : 'Передышка окончена — займи позицию';
      fill = Math.max(0, Math.min(100, (1 - s.prepTimer / prepTotal) * 100));
    } else if (phase === 'wave') {
      badge = 'БОЙ';
      badgeClass = 'wave';
      waveLabel = `ВОЛНА ${pad2(s.wave)}`;
      remaining = `ОСТАЛОСЬ ${s.waveRemaining}`;
      sub =
        s.boss && !s.boss.dead
          ? s.boss.enraged
            ? 'МЯСНИК В ЯРОСТИ • УХОДИ ИЗ КРУГА И ОТСЕКАЙ БЕГУНОВ'
            : 'МЯСНИК НА ПЛОЩАДКЕ • БЕЙ И УХОДИ ИЗ КРУГА'
          : s.waveInfo?.modifier
            ? `${s.waveInfo.modifier.name} • ${s.waveInfo.modifier.desc}`
            : WAVE_FLAVOR[(s.wave - 1) % WAVE_FLAVOR.length];
      fill = s.waveTotal > 0 ? Math.max(0, Math.min(100, ((s.waveTotal - s.waveRemaining) / s.waveTotal) * 100)) : 0;
    } else if (phase === 'intermission' || phase === 'hq') {
      badge = 'ПЕРЕДЫШКА';
      badgeClass = 'intermission';
      waveLabel = `ВОЛНА ${pad2(s.wave)}`;
      remaining = 'ЗАЧИЩЕНО';
      sub = 'Полевой штаб развёрнут • таймер остановлен';
      fill = 100;
    } else {
      badge = 'ПОТЕРИ';
      badgeClass = 'wave';
      waveLabel = `ВОЛНА ${pad2(s.wave)}`;
      remaining = 'СВЯЗЬ ПОТЕРЯНА';
      sub = 'Отряд не выходит на связь';
      fill = 0;
    }
    const waveKey = `${badge}|${waveLabel}|${remaining}`;
    if (this.hudCache.wave !== waveKey) {
      this.hudCache.wave = waveKey;
      $('hud-phase').textContent = badge;
      $('hud-phase').className = `phase-badge ${badgeClass}`;
      $('hud-wave-label').textContent = waveLabel;
      $('hud-remaining').textContent = remaining;
      $('hud-mission-sub').textContent = sub;
    } else {
      $('hud-mission-sub').textContent = sub;
    }
    $('wave-fill').style.width = `${fill}%`;

    // Ресурсы.
    $('hud-scrap').textContent = String(s.scrap);
    $('hud-kills').textContent = String(s.kills);
    $('hud-time').textContent = fmtTime(s.time);

    // Отряд.
    const activeChanged = this.hudCache.active !== s.activeId;
    for (const op of s.operatives) {
      const entry = this.squadMap?.[op.id];
      if (!entry) continue;
      const isActive = op.id === s.activeId;
      if (this.hudCache.downed[op.id] !== op.downed) {
        this.hudCache.downed[op.id] = op.downed;
        entry.card.classList.toggle('downed', op.downed);
      }
      if (activeChanged) {
        entry.card.classList.toggle('active', isActive);
      }
      const hpFrac = op.downed ? 0 : Math.max(0, Math.min(1, op.hp / op.maxHp));
      const hpPct = Math.round(hpFrac * 100);
      const hpColor = hpFrac > 0.55 ? '#8be08e' : hpFrac > 0.26 ? '#ffcf5a' : '#ff5a3c';
      entry.bar.style.width = `${hpPct}%`;
      entry.bar.style.background = hpColor;
      entry.num.textContent = op.downed ? '0' : String(Math.ceil(op.hp));
      const w = WEAPONS_BY_ID[op.weaponId];
      entry.weapon.textContent = w ? w.short : '';
    }
    if (activeChanged) {
      this.hudCache.active = s.activeId;
    }

    // Оружие активного.
    const weapon = WEAPONS_BY_ID[active.weaponId];
    const weaponKey = `${active.id}:${active.weaponId}`;
    if (this.hudCache.weapon !== weaponKey) {
      this.hudCache.weapon = weaponKey;
      $('hud-weapon-owner').textContent = active.def.callsign;
      $('hud-weapon-name').textContent = weapon.name;
      $('hud-weapon-role').textContent = `${weapon.short} · ${weapon.role}`;
      $('hud-weapon-icon').innerHTML = weaponSvg(active.weaponId);
      $('hud-mag').textContent = weapon.mag;
    }
    const ammo = active.downed ? 0 : active.ammo;
    if (this.hudCache.ammo !== ammo) {
      this.hudCache.ammo = ammo;
      $('hud-ammo').textContent = String(ammo);
    }
    $('hud-mag').textContent = weapon.mag;
    const weaponBox = document.querySelector('.hud-weapon');
    weaponBox.classList.toggle('reloading', !!active.reloading);
    weaponBox.classList.toggle('low-ammo', !active.reloading && active.ammo <= Math.max(2, Math.ceil(weapon.mag * 0.22)));
    if (active.reloading) {
      const p = 1 - active.reloadTimer / Math.max(0.01, active.reloadDuration);
      $('hud-reload-label').textContent = `ПЕРЕЗАРЯДКА ${Math.max(0, active.reloadTimer).toFixed(1)} С`;
      $('hud-reload-fill').style.width = `${Math.max(0, Math.min(100, p * 100))}%`;
    } else {
      $('hud-reload-label').textContent = active.downed ? 'БОЕЦ РАНЕН' : 'R — ПЕРЕЗАРЯДКА';
      $('hud-reload-fill').style.width = '0%';
    }

    // Способность.
    const ability = active.def.ability;
    const abilityKey = `${active.id}:${ability.id}`;
    if (this.hudCache.ability !== abilityKey) {
      this.hudCache.ability = abilityKey;
      $('ability-icon').innerHTML = iconSvg(ability.id);
      $('ability-name').textContent = ability.name;
    }
    const maxCd = abilityCooldown(active.def, active.upgrades);
    const cd = Math.max(0, active.abilityCooldown);
    const ready = cd <= 0.01 && s.phase === 'wave' && !active.downed;
    this.el.abilityBtn.classList.toggle('cooling', !ready);
    this.el.abilityBtn.classList.toggle('ready', ready);
    $('ability-state').textContent = active.downed
      ? 'БОЕЦ РАНЕН'
      : s.phase !== 'wave'
        ? 'ТОЛЬКО В БОЮ'
        : ready
          ? 'ГОТОВО'
          : `ПЕРЕЗАРЯДКА ${cd.toFixed(1)} С`;
    $('ability-cd').style.width = `${ready ? 100 : Math.max(0, Math.min(100, (1 - cd / Math.max(0.01, maxCd)) * 100))}%`;

    // Босс.
    const boss = s.boss && !s.boss.dead ? s.boss : null;
    if (boss) {
      this.el.bossPanel.classList.remove('hidden');
      const tier = s.waveInfo?.bossTier || 1;
      const baseTitle = (boss.bossName || ENEMIES.boss.name).toUpperCase();
      const bossName = tier > 3 ? `${baseTitle} ${ROMAN[Math.ceil(tier / 3)] || ''}`.trim() : baseTitle;
      if (this.hudCache.boss !== boss.id) {
        this.hudCache.boss = boss.id;
        this.el.bossName.textContent = bossName;
      }
      this.el.bossFill.style.width = `${Math.max(0, Math.min(100, (boss.hp / boss.maxHp) * 100))}%`;
      const winding = boss.windup > 0 || boss.chargeTime > 0;
      this.el.bossPanel.classList.toggle('windup', winding);
      this.el.bossState.textContent =
        boss.chargeTime > 0
          ? 'РЫВОК ТАРАНА • УХОДИ С ЛИНИИ'
          : boss.windup > 0
            ? 'ЗАМАХ • УХОДИ ИЗ КРУГА'
            : boss.enraged
              ? 'ЯРОСТЬ • ПОДМОГА НА ПОДХОДЕ'
              : boss.bossSubtitle || 'ЦЕЛЬ: УНИЧТОЖИТЬ';
    } else {
      if (this.hudCache.boss !== null) {
        this.hudCache.boss = null;
        this.el.bossPanel.classList.add('hidden');
      }
    }

    // Подъём раненого.
    if (s.reviveCandidate) {
      const op = s.operatives.find((o) => o.id === s.reviveCandidate.opId);
      if (op) {
        this.el.revivePrompt.classList.remove('hidden');
        this.el.controlHint.classList.add('fade');
        this.el.reviveText.textContent = `Удерживайте E — поднять бойца «${op.def.callsign}»`;
        const prog = s.revive && s.revive.opId === op.id ? s.revive.progress : Math.max(0, op.reviveProgress / GAME.reviveTime);
        this.el.reviveFill.style.width = `${Math.max(0, Math.min(100, prog * 100))}%`;
      } else {
        this.el.revivePrompt.classList.add('hidden');
      }
    } else {
      this.el.revivePrompt.classList.add('hidden');
    }

    // Удержание позиции.
    this.el.holdIndicator.classList.toggle('hidden', !s.holdPosition);

    // Низкое здоровье.
    const low = active.downed ? 1 : Math.max(0, (0.36 - active.hp / active.maxHp) / 0.36);
    this.el.lowHp.style.opacity = String(Math.min(0.95, low * 0.92));

    // Радар.
    this.radarTimer -= dt;
    if (this.radarTimer <= 0) {
      this.radarTimer = 0.085;
      this.drawMinimap(sim);
    }
  }

  // ── Радар ──────────────────────────────────────────────────────────────────

  setupMinimap(level) {
    this.currentLevel = level;
    this.radarCtx = this.el.minimap.getContext('2d');
    const W = 380;
    const H = 236;
    const b = level.bounds;
    const pad = 16;
    const s = Math.min((W - pad * 2) / (b.maxX - b.minX), (H - pad * 2) / (b.maxZ - b.minZ));
    const ox = (W - (b.maxX - b.minX) * s) / 2;
    const oz = (H - (b.maxZ - b.minZ) * s) / 2;
    this.radarT = { W, H, s, ox, oz, b };
    const off = document.createElement('canvas');
    off.width = W;
    off.height = H;
    const c = off.getContext('2d');
    const X = (x) => ox + (x - b.minX) * s;
    const Z = (z) => oz + (z - b.minZ) * s;
    c.fillStyle = '#070e11';
    c.fillRect(0, 0, W, H);
    // Сетка.
    c.strokeStyle = 'rgba(120, 155, 160, 0.09)';
    c.lineWidth = 1;
    for (let gx = ox % 28; gx < W; gx += 28) {
      c.beginPath();
      c.moveTo(gx, 0);
      c.lineTo(gx, H);
      c.stroke();
    }
    for (let gy = oz % 28; gy < H; gy += 28) {
      c.beginPath();
      c.moveTo(0, gy);
      c.lineTo(W, gy);
      c.stroke();
    }
    // Фон арены.
    c.fillStyle = level.ground.road ? '#121d21' : '#122126';
    c.fillRect(X(b.minX), Z(b.minZ), (b.maxX - b.minX) * s, (b.maxZ - b.minZ) * s);
    if (level.ground.road) {
      c.fillStyle = '#1b272c';
      c.fillRect(X(b.minX), Z(level.ground.road.zMin), (b.maxX - b.minX) * s, (level.ground.road.zMax - level.ground.road.zMin) * s);
      c.strokeStyle = 'rgba(200, 190, 160, 0.35)';
      c.setLineDash([8, 9]);
      c.beginPath();
      c.moveTo(X(b.minX), Z(0));
      c.lineTo(X(b.maxX), Z(0));
      c.stroke();
      c.setLineDash([]);
      for (const cw of level.ground.crosswalks || []) {
        c.fillStyle = 'rgba(190, 190, 170, 0.22)';
        c.fillRect(X(cw.x - cw.w / 2), Z(level.ground.road.zMin + 0.4), cw.w * s, (level.ground.road.zMax - level.ground.road.zMin - 0.8) * s);
      }
    } else if (level.ground.courtyard) {
      const c0 = level.ground.courtyard;
      c.fillStyle = '#1c2a2f';
      c.fillRect(X(c0.minX), Z(c0.minZ), (c0.maxX - c0.minX) * s, (c0.maxZ - c0.minZ) * s);
      c.strokeStyle = 'rgba(140, 190, 195, 0.22)';
      c.lineWidth = 1;
      for (let gx = c0.minX; gx <= c0.maxX; gx += 4) {
        c.beginPath();
        c.moveTo(X(gx), Z(c0.minZ));
        c.lineTo(X(gx), Z(c0.maxZ));
        c.stroke();
      }
      for (let gz = c0.minZ; gz <= c0.maxZ; gz += 4) {
        c.beginPath();
        c.moveTo(X(c0.minX), Z(gz));
        c.lineTo(X(c0.maxX), Z(gz));
        c.stroke();
      }
    }
    // Объекты.
    for (const p of level.props) {
      if (!p.solid) continue;
      if (p.kind === 'building') {
        c.fillStyle = '#26363d';
        c.fillRect(X(p.x - p.w / 2), Z(p.z - p.d / 2), p.w * s, p.d * s);
        c.strokeStyle = '#526b74';
        c.lineWidth = 1.5;
        c.strokeRect(X(p.x - p.w / 2), Z(p.z - p.d / 2), p.w * s, p.d * s);
        c.fillStyle = 'rgba(255, 184, 74, 0.25)';
        c.fillRect(X(p.x - p.w / 2) + 4, Z(p.z + p.d / 2) - 4, p.w * s - 8, 2);
      } else if (p.kind === 'fence') {
        c.fillStyle = '#506a72';
        c.fillRect(X(p.x - p.w / 2), Z(p.z - p.d / 2), Math.max(2, p.w * s), Math.max(2, p.d * s));
      } else {
        const col = p.kind === 'car' || p.kind === 'bus' ? '#8a7752' : p.kind === 'barricade' ? '#7d8886' : p.kind === 'tree' ? '#3e5a3e' : p.kind === 'tent' ? '#6e928c' : '#576a70';
        c.fillStyle = col;
        c.fillRect(X(p.x - p.w / 2), Z(p.z - p.d / 2), Math.max(2.5, p.w * s), Math.max(2.5, p.d * s));
        c.strokeStyle = 'rgba(6, 12, 14, 0.8)';
        c.lineWidth = 1;
        c.strokeRect(X(p.x - p.w / 2), Z(p.z - p.d / 2), Math.max(2.5, p.w * s), Math.max(2.5, p.d * s));
      }
    }
    // Точки прорыва.
    for (const sp of level.spawns) {
      const px = X(sp.x);
      const pz = Z(sp.z);
      c.strokeStyle = '#ff5a3c';
      c.lineWidth = 2.2;
      c.beginPath();
      c.moveTo(px - 5, pz - 5);
      c.lineTo(px + 5, pz + 5);
      c.moveTo(px + 5, pz - 5);
      c.lineTo(px - 5, pz + 5);
      c.stroke();
    }
    // Рамка.
    c.strokeStyle = 'rgba(255, 184, 74, 0.22)';
    c.lineWidth = 1;
    c.strokeRect(X(b.minX), Z(b.minZ), (b.maxX - b.minX) * s, (b.maxZ - b.minZ) * s);
    c.fillStyle = 'rgba(255, 184, 74, 0.55)';
    const corners = [
      [X(b.minX), Z(b.minZ), 1, 1],
      [X(b.maxX), Z(b.minZ), -1, 1],
      [X(b.minX), Z(b.maxZ), 1, -1],
      [X(b.maxX), Z(b.maxZ), -1, -1],
    ];
    for (const [cx, cy, sx, sy] of corners) {
      c.fillRect(cx - (sx < 0 ? 12 : 0), cy - (sy < 0 ? 0 : 2), 12, 2);
      c.fillRect(cx - (sx < 0 ? 0 : 2), cy - (sy < 0 ? 12 : 0), 2, 12);
    }
    this.radarStatic = off;
  }

  drawMinimap(sim) {
    if (!this.radarStatic || !this.radarCtx) return;
    const ctx = this.radarCtx;
    const { W, H, s, ox, oz, b } = this.radarT;
    const X = (x) => ox + (x - b.minX) * s;
    const Z = (z) => oz + (z - b.minZ) * s;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(this.radarStatic, 0, 0);
    const state = sim.state;
    const t = state.time;

    // Радарная развёртка.
    const sweepAngle = (t * 0.7) % (Math.PI * 2);
    const cxm = W / 2;
    const cym = H / 2;
    const grad = ctx.createConicGradient ? ctx.createConicGradient(sweepAngle, cxm, cym) : null;
    if (grad) {
      grad.addColorStop(0, 'rgba(255, 184, 74, 0)');
      grad.addColorStop(0.1, 'rgba(255, 184, 74, 0.12)');
      grad.addColorStop(0.11, 'rgba(255, 184, 74, 0)');
      grad.addColorStop(1, 'rgba(255, 184, 74, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    }

    // Телеграф босса.
    for (const e of state.enemies) {
      if (e.boss && e.windup > 0 && e.slam) {
        ctx.beginPath();
        ctx.arc(X(e.x), Z(e.z), e.slam.radius * s, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 90, 60, 0.18)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 90, 60, 0.85)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }

    // Аптечки.
    for (const p of state.pickups) {
      const px = X(p.x);
      const pz = Z(p.z);
      ctx.fillStyle = '#5fe0c0';
      ctx.fillRect(px - 4, pz - 1.5, 8, 3);
      ctx.fillRect(px - 1.5, pz - 4, 3, 8);
      ctx.strokeStyle = 'rgba(8, 20, 18, 0.9)';
      ctx.lineWidth = 1;
      ctx.strokeRect(px - 4, pz - 4, 8, 8);
    }

    // Турели.
    for (const tur of state.turrets) {
      ctx.save();
      ctx.translate(X(tur.x), Z(tur.z));
      ctx.fillStyle = '#ffb347';
      ctx.fillRect(-4, -4, 8, 8);
      ctx.strokeStyle = '#1b1206';
      ctx.lineWidth = 1;
      ctx.strokeRect(-4, -4, 8, 8);
      ctx.restore();
    }

    // Заражённые.
    for (const e of state.enemies) {
      if (e.dead) continue;
      const px = X(e.x);
      const pz = Z(e.z);
      if (e.boss) {
        ctx.beginPath();
        ctx.arc(px, pz, 8, 0, Math.PI * 2);
        ctx.fillStyle = '#ff4b36';
        ctx.fill();
        ctx.strokeStyle = '#fff0c8';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(px, pz, 12 + Math.sin(t * 5) * 1.5, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 90, 60, 0.6)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(px, pz, e.type === 'brute' ? 4.2 : e.type === 'runner' ? 2.6 : 3.1, 0, Math.PI * 2);
        ctx.fillStyle = e.type === 'spitter' ? '#c8ff62' : e.type === 'brute' ? '#ff8a6a' : '#ff5a3c';
        ctx.fill();
      }
    }

    // Отряд.
    const activeId = state.activeId;
    for (const op of state.operatives) {
      const px = X(op.x);
      const pz = Z(op.z);
      const color = op.def.color;
      if (op.id === activeId && !op.downed) {
        ctx.beginPath();
        ctx.arc(px, pz, 8.5 + Math.sin(t * 4) * 0.8, 0, Math.PI * 2);
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(px, pz, op.downed ? 3.4 : 4.6, 0, Math.PI * 2);
      ctx.fillStyle = op.downed ? '#7a3933' : color;
      ctx.fill();
      ctx.strokeStyle = '#071013';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      if (op.downed) {
        ctx.strokeStyle = '#ff5a3c';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(px - 4, pz - 4);
        ctx.lineTo(px + 4, pz + 4);
        ctx.moveTo(px + 4, pz - 4);
        ctx.lineTo(px - 4, pz + 4);
        ctx.stroke();
      }
    }

    // Уголёк-«ты».
    if (activeId) {
      const op = state.operatives.find((o) => o.id === activeId);
      if (op) {
        ctx.beginPath();
        ctx.arc(X(op.x), Z(op.z), 10.5, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 240, 200, 0.4)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
  }

  // ── Баннеры, вспышки, хитмаркер ────────────────────────────────────────────

  showBanner(kicker, title, sub, tone = '', duration = 2200) {
    window.clearTimeout(this.bannerTimer);
    this.el.bannerKicker.textContent = kicker || '';
    this.el.bannerTitle.textContent = title || '';
    this.el.bannerSub.textContent = sub || '';
    this.el.banner.className = `banner show ${tone}`.trim();
    this.bannerTimer = window.setTimeout(() => {
      this.el.banner.classList.remove('show');
    }, duration);
  }

  clearBanner() {
    window.clearTimeout(this.bannerTimer);
    this.el.banner.className = 'banner';
  }

  hitmarker(kill = false) {
    const el = this.el.hitmarker;
    el.style.left = `${this.pointer.x}px`;
    el.style.top = `${this.pointer.y}px`;
    el.classList.remove('show', 'kill');
    void el.offsetWidth;
    el.classList.add('show');
    if (kill) el.classList.add('kill');
    window.clearTimeout(this.hitTimer);
    this.hitTimer = window.setTimeout(() => el.classList.remove('show', 'kill'), 170);
  }

  flashDamage() {
    const el = this.el.damageVignette;
    el.classList.add('hit');
    window.clearTimeout(this.damageTimer);
    this.damageTimer = window.setTimeout(() => el.classList.remove('hit'), 110);
  }

  handleEvent(e) {
    switch (e.type) {
      case 'waveStart': {
        if (e.wave === 1) {
          // Подсказка управления ещё немного поживёт в первой волне.
          window.clearTimeout(this.hintTimer);
          this.hintTimer = window.setTimeout(() => this.el.controlHint.classList.add('fade'), 7000);
        } else {
          this.el.controlHint.classList.add('fade');
        }
        const sub = e.boss
          ? 'МЯСНИК НА ПОДХОДЕ'
          : e.modifier
            ? `${e.modifier.name} • ${e.modifier.desc}`
            : WAVE_FLAVOR[(e.wave - 1) % WAVE_FLAVOR.length];
        this.showBanner(
          e.modifier ? `ОСОБАЯ ВОЛНА • ${e.modifier.name}` : `СЕКТОР 17 • ВОЛНА ${pad2(e.wave)}`,
          `ВОЛНА ${pad2(e.wave)}`,
          sub.toUpperCase(),
          e.boss || e.modifier ? 'danger' : '',
          2200,
        );
        break;
      }
      case 'bossRoar': {
        const bName = (e.bossName || 'МЯСНИК').toUpperCase();
        this.showBanner(
          e.enraged ? 'ФАЗА ЯРОСТИ • ПОДКРЕПЛЕНИЕ' : 'БОСС • ПРИГОТОВЬСЯ',
          e.enraged ? `${bName} В ЯРОСТИ` : bName,
          e.enraged ? 'УСКОРЯЕТСЯ И ЗОВЁТ СВИТУ — НЕ СТОЙ НА МЕСТЕ' : e.bossSubtitle || 'УХОДИ ИЗ КРАСНОГО КРУГА И БЕЙ В КОРПУС',
          'danger',
          2500,
        );
        break;
      }
      case 'kill':
        if (e.boss) {
          this.showBanner('ЦЕЛЬ УНИЧТОЖЕНА', 'МЯСНИК ПОВЕРЖЕН', `+${e.scrap} ДЕТАЛЕЙ • ОТРЯД ДЕРЖИТСЯ`, 'good', 2400);
        }
        break;
      case 'hit':
        if (e.byPlayer) this.hitmarker(!!e.killed);
        break;
      case 'opDamaged': {
        const activeId = this.sim?.state.activeId;
        if (e.opId === activeId) this.flashDamage();
        break;
      }
      case 'downed':
        this.flashDamage();
        this.showBanner('БОЕЦ РАНЕН', `«${e.callsign || 'БОЕЦ'}» ВЫВЕДЕН ИЗ СТРОЯ`, 'УДЕРЖИВАЙ E РЯДОМ, ЧТОБЫ ПОДНЯТЬ', 'danger', 2400);
        break;
      case 'waveClear':
        this.hq.lastBonus = e.bonus;
        this.hq.lastCleared = e.wave;
        this.el.controlHint.classList.add('fade');
        this.showBanner('СЕКТОР ЗАЧИЩЕН', `ВОЛНА ${pad2(e.wave)}`, `+${e.bonus} ДЕТАЛЕЙ`, 'good', 1250);
        break;
      case 'pickup':
        break;
      default:
        break;
    }
  }

  // ── Штаб ───────────────────────────────────────────────────────────────────

  openHQ(sim, handlers) {
    this.hq.sim = sim;
    this.hq.handlers = handlers;
    this.hq.tab = 'squad';
    this.hq.fighter = sim.state.activeId;
    this.hq.lastBonus = this.hq.lastBonus || 0;
    this.el.hud.classList.add('hidden');
    this.el.hq.classList.remove('hidden');
    document.body.classList.remove('is-playing');
    this.hideBannerNow();
    this.refreshHQ();
  }

  closeHQ() {
    this.el.hq.classList.add('hidden');
    this.el.hud.classList.remove('hidden');
    document.body.classList.add('is-playing');
    this.hq.sim = null;
    this.clearHqToast();
  }

  hideBannerNow() {
    window.clearTimeout(this.bannerTimer);
    this.el.banner.classList.remove('show');
  }

  handleHqAction(el) {
    const action = el.dataset.action;
    const sim = this.hq.sim;
    if (!sim) return;
    const handlers = this.hq.handlers || {};
    const sfx = (name, opts) => this.cb.sfx && this.cb.sfx(name, opts);
    if (action === 'tab') {
      this.hq.tab = el.dataset.tab;
      sfx('uiClick');
      this.refreshHQ();
      return;
    }
    if (action === 'fighter') {
      this.hq.fighter = el.dataset.op;
      if (handlers.onSelectFighter) handlers.onSelectFighter(this.hq.fighter);
      sfx('uiClick');
      this.refreshHQ();
      return;
    }
    if (action === 'next-wave') {
      sfx('uiClick');
      if (handlers.onNextWave) handlers.onNextWave();
      return;
    }
    if (action === 'save-run') {
      if (this.hq.handlers?.onSaveRun) {
        const res = this.hq.handlers.onSaveRun();
        this.showHqToast(res?.ok ? `Сохранено в архив (слотов: ${res.count})` : 'Не удалось сохранить', !res?.ok);
      }
      return;
    }
    if (action === 'exit-menu') {
      sfx('uiClick');
      if (handlers.onExitToMenu) handlers.onExitToMenu();
      return;
    }
    if (action === 'upgrade-op') {
      const opId = el.dataset.op;
      const statId = el.dataset.stat;
      const def = OP_UPGRADES_BY_ID[statId];
      const res = handlers.onUpgradeOperative ? handlers.onUpgradeOperative(opId, statId) : { ok: false };
      if (res && res.ok) {
        const op = OPERATIVES_BY_ID[opId];
        this.refreshHQ();
        this.showHqToast(`«${op.callsign}»: ${def.name.toLowerCase()} → ур. ${res.level}${res.level >= def.max ? ' (максимум)' : ''}`, false);
      } else {
        this.showHqToast(this.failText(res), true);
      }
      return;
    }
    if (action === 'equip') {
      const weaponId = el.dataset.weapon;
      const weapon = WEAPONS_BY_ID[weaponId];
      const res = handlers.onAcquire ? handlers.onAcquire(weaponId, this.hq.fighter) : { ok: false };
      if (res && res.ok) {
        const op = OPERATIVES_BY_ID[this.hq.fighter];
        this.refreshHQ();
        if (res.bought) this.showHqToast(`${weapon.name} куплен и выдан бойцу «${op.callsign}»`, false);
        else if (!res.alreadyEquipped) this.showHqToast(`${weapon.name} выдан бойцу «${op.callsign}»`, false);
      } else {
        this.showHqToast(this.failText(res), true);
      }
      return;
    }
    if (action === 'upgrade-shelter') {
      const id = el.dataset.id;
      const def = SHELTER_UPGRADES_BY_ID[id];
      const res = handlers.onUpgradeShelter ? handlers.onUpgradeShelter(id) : { ok: false };
      if (res && res.ok) {
        this.refreshHQ();
        this.showHqToast(`${def.name}: уровень ${res.level}${res.level >= def.max ? ' (максимум)' : ''}`, false);
      } else {
        this.showHqToast(this.failText(res), true);
      }
    }
  }

  failText(res) {
    if (!res) return 'Действие недоступно';
    if (res.reason === 'scrap') return res.cost ? `Не хватает деталей: нужно ${res.cost}` : 'Не хватает деталей';
    if (res.reason === 'max') return 'Уже максимальный уровень';
    return 'Сейчас недоступно';
  }

  showHqToast(text, error = false) {
    const el = this.el.hqToast;
    if (!el) return;
    window.clearTimeout(this.hq.toastTimer);
    el.textContent = text;
    el.className = `hq-toast show${error ? ' error' : ''}`;
    this.hq.toastTimer = window.setTimeout(() => el.classList.remove('show'), 2400);
  }

  clearHqToast() {
    window.clearTimeout(this.hq.toastTimer);
    if (this.el.hqToast) this.el.hqToast.classList.remove('show');
  }

  refreshHQ() {
    const sim = this.hq.sim;
    if (!sim) return;
    const s = sim.state;
    const op = sim.getOp(this.hq.fighter) || s.operatives[0];
    if (op) this.hq.fighter = op.id;

    // Заголовок и ресурсы.
    const cleared = this.hq.lastCleared || s.wave;
    const status = $('hq-status');
    if (status) {
      status.textContent = `Волна ${pad2(cleared)} зачищена${this.hq.lastBonus ? ` • +${this.hq.lastBonus} деталей` : ''} • отряд в строю`;
    }
    $('hq-scrap').textContent = String(s.scrap);
    const nextWave = s.wave + 1;
    for (const id of ['hq-next-kicker', 'hq-next-kicker-2']) {
      const el = $(id);
      if (el) el.textContent = `ГОТОВНОСТЬ К ВОЛНЕ ${pad2(nextWave)}`;
    }
    for (const tab of ['squad', 'arsenal', 'shelter']) {
      const btn = this.el.hqTabs.querySelector(`[data-tab="${tab}"]`);
      if (btn) {
        const isActive = this.hq.tab === tab;
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-selected', String(isActive));
      }
    }
    $('hq-count-squad').textContent = String(s.operatives.length);
    $('hq-count-arsenal').textContent = String(WEAPONS.length);
    $('hq-count-shelter').textContent = String(SHELTER_UPGRADES.length);

    const body = this.el.hqBody;
    const scrollTop = body.scrollTop;
    if (this.hq.tab === 'squad') body.innerHTML = this.squadTabHtml(sim, op);
    else if (this.hq.tab === 'arsenal') body.innerHTML = this.arsenalTabHtml(sim, op);
    else body.innerHTML = this.shelterTabHtml(sim);
    body.scrollTop = scrollTop;

    const tip = $('hq-tip-text');
    if (tip) {
      tip.textContent =
        this.hq.tab === 'squad'
          ? 'Улучшения бойца действуют до конца операции. Броня сразу добавляет здоровье, остальное — к следующей волне.'
          : this.hq.tab === 'arsenal'
            ? 'Купленное оружие остаётся в арсенале на всю операцию. Его можно выдать любому бойцу — хоть всем четверым.'
            : 'Улучшения убежища действуют на весь отряд. «Полевой госпиталь» лечит после каждой волны, включая следующую.';
    }
  }

  pipsHtml(level, max, cls = '') {
    return Array.from({ length: max }, (_, i) => `<i class="upg-pip ${i < level ? 'on' : ''} ${cls}"></i>`).join('');
  }

  squadTabHtml(sim, selected) {
    const s = sim.state;
    const roster = s.operatives
      .map((op) => {
        const w = WEAPONS_BY_ID[op.weaponId];
        const total = Object.values(op.upgrades).reduce((a, b) => a + b, 0);
        const active = op.id === selected.id;
        return `
          <button class="hq-fighter-card ${active ? 'active' : ''}" type="button" data-action="fighter" data-op="${op.id}" style="--op-color:${op.def.color}">
            <span class="portrait-box">${portraitSvg(op.id)}</span>
            <span class="hq-fighter-meta">
              <span class="hq-fighter-name"><strong>${op.def.callsign}</strong><span>${op.def.fullName}</span></span>
              <span class="hq-fighter-class">${op.def.classTag}</span>
              <span class="hq-fighter-loadout"><span>${w.short}</span><span>${Math.ceil(op.hp)}/${op.maxHp} HP</span></span>
              <span class="hq-mini-hp"><i style="width:${Math.max(0, Math.min(100, (op.hp / op.maxHp) * 100))}%"></i></span>
            </span>
            <span class="hq-fighter-level"><span>УЛУЧШ.</span><strong>${total}/16</strong></span>
          </button>`;
      })
      .join('');

    const op = selected;
    const def = op.def;
    const w = WEAPONS_BY_ID[op.weaponId];
    const stats = sim.describeOperative(op.id);
    const weapon = w;
    const upgrades = OP_UPGRADES.map((up) => {
      const lvl = op.upgrades[up.id];
      const maxed = lvl >= up.max;
      const cost = upgradeCost(up.id, lvl);
      const cant = !maxed && s.scrap < cost;
      return `
        <div class="upgrade-card">
          <div class="upg-head">
            <span class="upg-icon">${iconSvg(up.icon)}</span>
            <div><strong>${up.name}</strong><span>${up.desc}</span></div>
          </div>
          <div class="pips">${this.pipsHtml(lvl, up.max)}</div>
          <button class="btn-upg ${cant ? 'cant-afford' : ''}" type="button" data-action="upgrade-op" data-op="${op.id}" data-stat="${up.id}" ${maxed ? 'disabled' : ''}>
            ${maxed ? `<span>МАКСИМУМ</span><span>${lvl}/${up.max}</span>` : `<span>УЛУЧШИТЬ</span><span class="cost">${cost}</span>`}
          </button>
        </div>`;
    }).join('');

    return `
      <div class="hq-squad-layout">
        <div class="hq-roster">${roster}</div>
        <div class="hq-detail" style="--op-color:${def.color}">
          <div class="hq-detail-head">
            <div class="hq-portrait-big">${portraitSvg(op.id)}</div>
            <div class="hq-detail-title">
              <div class="eyebrow"><span class="eyebrow-line"></span> ${def.role}</div>
              <h3>${def.callsign}<span>${def.fullName}</span></h3>
              <div class="hq-class-row"><span class="tag">${def.classTag}</span><span class="tag" style="--op-color:var(--amber)">${weapon.name}</span></div>
              <p class="hq-bio">${def.bio}</p>
            </div>
            <div class="hq-stats">
              <div class="hq-stat"><span>ЗДОРОВЬЕ</span><strong>${Math.ceil(op.hp)}<em>/ ${op.maxHp}</em></strong></div>
              <div class="hq-stat"><span>УРОН ОРУЖИЯ</span><strong>${Math.round(stats.damage)}<em>×${stats.damageMult.toFixed(2)}</em></strong></div>
              <div class="hq-stat"><span>ПЕРЕЗАРЯДКА</span><strong>${stats.reloadTime.toFixed(2)}<em>С</em></strong></div>
              <div class="hq-stat"><span>СПОСОБНОСТЬ</span><strong>${abilityCooldown(def, op.upgrades).toFixed(0)}<em>С</em></strong></div>
            </div>
          </div>
          <div class="hq-ability-line">
            <span class="ability-chip">${iconSvg(def.ability.id)} ${def.ability.name}</span>
            <span>${def.ability.desc}</span>
            <span class="passive-chip">ПАССИВ: ${def.passive.toUpperCase()}</span>
          </div>
          <div class="hq-upgrades">${upgrades}</div>
        </div>
      </div>`;
  }

  arsenalTabHtml(sim, selected) {
    const s = sim.state;
    const chips = s.operatives
      .map((op) => {
        const w = WEAPONS_BY_ID[op.weaponId];
        return `
          <button class="fighter-chip ${op.id === selected.id ? 'active' : ''}" type="button" data-action="fighter" data-op="${op.id}" style="--op-color:${op.def.color}">
            <span class="portrait-box">${portraitSvg(op.id)}</span>${op.def.callsign}<em>${w.short}</em>
          </button>`;
      })
      .join('');
    const maxDps = Math.max(...WEAPONS.map((w) => weaponDps(w)));
    const maxRate = Math.max(...WEAPONS.map((w) => w.fireRate));
    const maxMag = Math.max(...WEAPONS.map((w) => w.mag));
    const maxRange = Math.max(...WEAPONS.map((w) => w.range));
    const cards = WEAPONS.map((w) => {
      const owned = s.weaponsOwned.includes(w.id);
      const equippedOnSelected = selected.weaponId === w.id;
      const holders = s.operatives.filter((o) => o.weaponId === w.id).map((o) => o.def.callsign);
      const dps = Math.round(weaponDps(w));
      const canAfford = s.scrap >= w.price;
      const stats = [
        {
          label: 'УРОН/СЕК',
          value: dps,
          max: maxDps,
          text: w.kind === 'flame' ? `${dps} + ожог` : w.kind === 'explosive' ? `${dps} (AoE)` : `${dps}`,
        },
        { label: 'ТЕМП', value: w.fireRate, max: maxRate, text: `${w.fireRate.toFixed(1)}/с` },
        { label: 'МАГАЗИН', value: w.mag, max: maxMag, text: `${w.mag}${w.kind === 'flame' ? ' топл.' : ''}` },
        { label: 'ДАЛЬНОСТЬ', value: w.range, max: maxRange, text: `${w.range} м` },
      ]
        .map(
          (row) => `
            <div class="wc-stat">
              <span>${row.label}</span>
              <span class="bar"><i style="width:${Math.min(100, Math.round((row.value / row.max) * 100))}%"></i></span>
              <b>${row.text}</b>
            </div>`,
        )
        .join('');
      let btn;
      if (equippedOnSelected) {
        btn = `<button class="btn-wc" type="button" disabled><span>ЭКИПИРОВАНО</span><span>${selected.def.callsign}</span></button>`;
      } else if (owned) {
        btn = `<button class="btn-wc" type="button" data-action="equip" data-weapon="${w.id}"><span>ВЫДАТЬ БОЙЦУ</span><span>${selected.def.callsign}</span></button>`;
      } else {
        btn = `<button class="btn-wc ${canAfford ? '' : 'cant-afford'}" type="button" data-action="equip" data-weapon="${w.id}"><span>КУПИТЬ И ВЫДАТЬ</span><span class="cost">${w.price}</span></button>`;
      }
      const holdersText = holders.length ? `У бойцов: <b>${holders.join(', ')}</b>` : 'Ещё ни у кого';
      const traitHtml = w.trait ? `<div class="wc-trait">${w.trait}</div>` : '';
      return `
        <article class="weapon-card ${equippedOnSelected ? 'equipped' : ''}">
          <div class="wc-head">
            <div class="wc-icon">${weaponSvg(w.id)}</div>
            <div class="wc-title">
              <div class="wc-top"><span class="tag" style="${equippedOnSelected ? '' : '--op-color:var(--dim)'}">${w.tag}</span><span class="wc-role">${w.role}</span></div>
              <h3>${w.name}</h3>
            </div>
            <div class="wc-price ${owned ? 'owned' : ''}">${owned ? 'В АРСЕНАЛЕ' : 'НЕТ В НАЛИЧИИ'}</div>
          </div>
          ${traitHtml}
          <p class="wc-desc">${w.desc}</p>
          <div class="wc-stats">${stats}</div>
          <div class="wc-foot">
            <div class="wc-holders">${holdersText}</div>
            ${btn}
          </div>
        </article>`;
    }).join('');
    return `
      <div class="hq-fighter-select">
        <span class="eyebrow"><span class="eyebrow-line"></span> ВЫДАТЬ ОРУЖИЕ БОЙЦУ:</span>
        ${chips}
      </div>
      <div class="weapon-grid">${cards}</div>`;
  }

  shelterTabHtml(sim) {
    const s = sim.state;
    const cards = SHELTER_UPGRADES.map((up) => {
      const lvl = s.shelter[up.id];
      const maxed = lvl >= up.max;
      const cost = shelterUpgradeCost(up.id, lvl);
      const cant = !maxed && s.scrap < cost;
      let effect = '';
      if (up.id === 'medbay') effect = `После волны: <b>+${Math.round((postWaveHealFrac(s.shelter)) * 100)}%</b> здоровья отряда`;
      else if (up.id === 'armor') effect = `Максимальное здоровье бойцов: <b>+${8 * lvl}%</b>`;
      else effect = `Урон всего отряда: <b>+${8 * lvl}%</b>`;
      return `
        <article class="shelter-card">
          <div class="shelter-top">
            <span class="shelter-icon">${iconSvg(up.icon)}</span>
            <div><div class="shelter-tag">${up.short}</div><div class="shelter-title">${up.name}</div></div>
          </div>
          <p class="shelter-desc">${up.desc}</p>
          <div class="shelter-effect">${effect}</div>
          <div class="pips">${this.pipsHtml(lvl, up.max)}</div>
          <button class="btn-wc ${cant ? 'cant-afford' : ''}" type="button" data-action="upgrade-shelter" data-id="${up.id}" ${maxed ? 'disabled' : ''}>
            ${maxed ? '<span>МАКСИМУМ</span><span>' + lvl + '/' + up.max + '</span>' : `<span>УЛУЧШИТЬ УБЕЖИЩЕ</span><span class="cost">${cost}</span>`}
          </button>
        </article>`;
    }).join('');
    return `
      <div class="hq-shelter">
        <div class="shelter-intro">Убежище — это общая база отряда. Вложения сюда усиливают всех четверых и работают до конца операции. Выбирай, что важнее: пережить следующую волну или выжать больше урона.</div>
        <div class="shelter-grid">${cards}</div>
        <div class="shelter-summary">
          <span>ЛЕЧЕНИЕ ПОСЛЕ ВОЛНЫ: <b>${Math.round(postWaveHealFrac(s.shelter) * 100)}%</b></span>
          <span>БОНУС ЗДОРОВЬЯ: <b>+${8 * s.shelter.armor}%</b></span>
          <span>БОНУС УРОНА: <b>+${8 * s.shelter.weapons}%</b></span>
          <span>БОЕЦ В ШТАБЕ: <b>${selectedName(s)}</b></span>
        </div>
      </div>`;
  }

  // ── Пауза и поражение ──────────────────────────────────────────────────────

  showPause() {
    this.el.pause.classList.remove('hidden');
    document.body.classList.remove('is-playing');
    const btn = $('pause-sound-btn');
    if (btn) btn.textContent = this.soundMuted ? 'ЗВУК: ВЫКЛ' : 'ЗВУК: ВКЛ';
  }

  hidePause() {
    this.el.pause.classList.add('hidden');
    if (!this.el.hq.classList.contains('hidden')) return;
    if (!this.el.defeat.classList.contains('hidden')) return;
    document.body.classList.add('is-playing');
  }

  showDefeat(sim, info) {
    const s = sim.state;
    const level = s.level;
    $('defeat-level').textContent = level.name;
    $('defeat-wave').textContent = pad2(s.wave);
    $('defeat-kills').textContent = String(s.kills);
    $('defeat-scrap').textContent = String(s.totalScrapEarned);
    $('defeat-time').textContent = fmtTime(s.time);
    $('defeat-bosses').textContent = String(s.bossKills);
    $('defeat-sub').textContent =
      s.wave >= 5
        ? `Отряд держался до волны ${s.wave}. Сектор 17 запомнит этот бой — но коридор всё ещё нужно удержать.`
        : 'Сектор 17 остался без защиты. Собери отряд, закупи снаряжение в штабе и попробуй снова.';
    const recEl = $('defeat-record');
    const best = info?.best ?? s.wave;
    if (info?.isNewRecord) {
      recEl.className = 'defeat-record new';
      recEl.innerHTML = `${iconSvg('ability')} НОВЫЙ РЕКОРД РАЙОНА: ВОЛНА ${pad2(best)}`;
    } else {
      recEl.className = 'defeat-record';
      recEl.innerHTML = `${iconSvg('flag')} ЛУЧШИЙ РЕЗУЛЬТАТ РАЙОНА: ВОЛНА ${pad2(best)}`;
    }
    $('defeat-squad').innerHTML = s.operatives
      .map(
        (op) => `
        <div class="defeat-op">
          <span class="portrait-box">${portraitSvg(op.id)}</span>
          <b>${op.def.callsign}</b> · ${op.def.classTag} · ур. ${Object.values(op.upgrades).reduce((a, b) => a + b, 0)}
        </div>`,
      )
      .join('');
    this.el.hud.classList.add('hidden');
    this.el.hq.classList.add('hidden');
    this.el.pause.classList.add('hidden');
    this.el.defeat.classList.remove('hidden');
    document.body.classList.remove('is-playing');
    this.hideBannerNow();
  }

  hideDefeat() {
    this.el.defeat.classList.add('hidden');
  }
}

function selectedName(s) {
  const op = s.operatives.find((o) => o.id === s.activeId);
  return op ? op.def.callsign : '—';
}

export { pad2, fmtTime };
