// «Блокпост-17» — детерминированная симуляция без зависимостей от рендера.
// Состояние читает Three.js-сцена и DOM-интерфейс; события (events) превращаются
// в звук, вспышки, трассеры и цифры урона.

import {
  GAME,
  OPERATIVES,
  OPERATIVES_BY_ID,
  WEAPONS_BY_ID,
  ABILITY_TUNING,
  buildWave,
  scaleEnemy,
  mulberry32,
  operativeMaxHp,
  operativeDamageMult,
  weaponDamage,
  weaponReloadTime,
  abilityCooldown,
  abilityPower,
  effectiveRange,
  baseUpgrades,
  baseShelter,
  postWaveHealFrac,
  waveClearBonus,
  upgradeCost,
  shelterUpgradeCost,
  OP_UPGRADES_BY_ID,
  SHELTER_UPGRADES_BY_ID,
} from './config.js';
import {
  buildNav,
  resolveCircle,
  rayWorld,
  hasLos,
  buildFlowField,
  flowDirection,
  pointInSolid,
  pointFree,
  cellReachable,
  worldToCell,
  cellCenter,
  isBlockedCell,
} from './spatial.js';

const OP_RADIUS = 0.42;
const OP_SPEED = 5.4;
const ALLY_SPEED = 5.75;
const ALLY_DAMAGE_MULT = 0.72;
const ALLY_SLOTS = [
  [-2.2, 1.7],
  [2.2, 1.7],
  [0, 2.75],
];
const FLOW_INTERVAL = 0.28;

const clamp = (v, min, max) => (v < min ? min : v > max ? max : v);

function normalize(x, z) {
  const l = Math.hypot(x, z);
  if (l < 1e-6) return { x: 0, z: 0, len: 0 };
  return { x: x / l, z: z / l, len: l };
}

export class Simulation {
  constructor(level, opts = {}) {
    this.level = level;
    this.levelId = level.id;
    this.nav = buildNav(level);
    this.seed = (opts.seed ?? ((Math.random() * 0xffffffff) >>> 0)) >>> 0;
    this.events = [];
    this.flow = { fields: {}, wide: {}, timer: 0 };
    this.state = null;
    this.startRun(opts);
  }

  // ── Служебное ──────────────────────────────────────────────────────────────

  emit(type, payload = {}) {
    this.events.push({ type, ...payload });
  }

  drainEvents() {
    const list = this.events;
    this.events = [];
    return list;
  }

  get activeOp() {
    return this.state.operatives.find((o) => o.id === this.state.activeId) || null;
  }

  getOp(opId) {
    return this.state.operatives.find((o) => o.id === opId) || null;
  }

  setAim(x, z) {
    if (Number.isFinite(x) && Number.isFinite(z)) {
      this.state.lastAimX = x;
      this.state.lastAimZ = z;
    }
  }

  // ── Запуск и волны ────────────────────────────────────────────────────────

  startRun(opts = {}) {
    if (opts.seed !== undefined) this.seed = opts.seed >>> 0;
    this.events = [];
    this.flow = { fields: {}, wide: {}, timer: 0 };
    const level = this.level;
    const baseZ = level.id === 'hospital' ? 2.2 : 3.2;
    const startSlots = [
      [0, baseZ],
      [-2.0, baseZ + 1.25],
      [2.0, baseZ + 1.25],
      [0, baseZ + 2.35],
    ];
    const shelter = baseShelter();
    const operatives = OPERATIVES.map((def, index) => {
      const pos = resolveCircle(this.nav, startSlots[index][0], startSlots[index][1], OP_RADIUS);
      const upgrades = baseUpgrades();
      const maxHp = operativeMaxHp(def, upgrades, shelter);
      const weapon = WEAPONS_BY_ID.pistol;
      return {
        id: def.id,
        def,
        x: pos.x,
        z: pos.z,
        hp: maxHp,
        maxHp,
        downed: false,
        upgrades,
        weaponId: 'pistol',
        ammo: weapon.mag,
        reloading: false,
        reloadTimer: 0,
        reloadDuration: 0,
        fireCooldown: 0,
        abilityCooldown: 0,
        reviveProgress: 0,
        hitFlash: 0,
        facing: Math.PI,
        aimDirX: 0,
        aimDirZ: -1,
        moving: false,
        moveX: 0,
        moveZ: 0,
        walkPhase: 0,
        targetId: null,
        targetTimer: 0,
        aiAbilityTimer: 0.6 + index * 0.25,
      };
    });

    this.rng = mulberry32(this.seed);
    this.state = {
      levelId: level.id,
      level,
      seed: this.seed,
      phase: 'prep',
      time: 0,
      wave: 0,
      prepTimer: GAME.prepTimeFirst,
      waveElapsed: 0,
      waveTotal: 0,
      waveRemaining: 0,
      waveAlive: 0,
      waveInfo: null,
      scrap: GAME.startingScrap,
      totalScrapEarned: 0,
      kills: 0,
      bossKills: 0,
      damageDealt: 0,
      shotsFired: 0,
      operatives,
      activeId: 'bars',
      holdPosition: false,
      weaponsOwned: ['pistol'],
      shelter,
      enemies: [],
      projectiles: [],
      turrets: [],
      pickups: [],
      pending: [],
      deferredBoss: null,
      bossSpawnAt: 0,
      nextSpawnAt: 0,
      nextId: 1,
      revive: null,
      reviveCandidate: null,
      boss: null,
      lastAimX: 0,
      lastAimZ: baseZ - 6,
    };
    this.emit('runStart', { levelId: level.id, wave: 0 });
    return this.state;
  }

  beginWave(n) {
    const s = this.state;
    const comp = buildWave(n);
    s.wave = n;
    s.waveInfo = comp;
    s.waveTotal = comp.total;
    s.waveElapsed = 0;
    s.pending = comp.list.filter((type) => type !== 'boss');
    s.deferredBoss = comp.boss ? 'boss' : null;
    s.bossSpawnAt = 1.75;
    s.nextSpawnAt = 0.25;
    s.waveRemaining = comp.total;
    s.waveAlive = 0;
    s.boss = null;
    s.phase = 'wave';
    s.revive = null;
    s.reviveCandidate = null;
    s.prepTimer = 0;
    this.rng = mulberry32((this.seed + n * 7919) >>> 0);
    for (let i = 0; i < s.operatives.length; i += 1) {
      const op = s.operatives[i];
      const weapon = WEAPONS_BY_ID[op.weaponId];
      op.ammo = weapon.mag;
      op.reloading = false;
      op.reloadTimer = 0;
      op.fireCooldown = 0;
      op.targetId = null;
      op.targetTimer = 0;
      op.reviveProgress = 0;
      op.aiAbilityTimer = 2.2 + i * 0.45;
    }
    this.flow.timer = 0;
    this.emit('waveStart', {
      wave: n,
      total: comp.total,
      boss: comp.boss,
      bossTier: comp.bossTier,
      modifier: comp.modifier || null,
    });
  }

  endWave() {
    const s = this.state;
    s.phase = 'intermission';
    s.boss = null;
    s.pending = [];
    s.deferredBoss = null;
    s.projectiles = [];
    for (const turret of s.turrets) this.emit('turretEnd', { x: turret.x, z: turret.z });
    s.turrets = [];
    s.revive = null;
    s.reviveCandidate = null;
    s.waveAlive = 0;
    s.waveRemaining = 0;

    const healFrac = postWaveHealFrac(s.shelter);
    const healed = [];
    const revived = [];
    for (const op of s.operatives) {
      const weapon = WEAPONS_BY_ID[op.weaponId];
      op.reloading = false;
      op.reloadTimer = 0;
      op.fireCooldown = 0;
      op.ammo = weapon.mag;
      op.targetId = null;
      op.moving = false;
      if (op.downed) {
        op.downed = false;
        op.hp = Math.max(1, Math.round(op.maxHp * GAME.downedHealFrac));
        op.reviveProgress = 0;
        revived.push(op.id);
      } else {
        const before = op.hp;
        op.hp = Math.min(op.maxHp, Math.round(op.hp + op.maxHp * healFrac));
        if (op.hp > before) healed.push(op.id);
      }
    }

    const modMult = s.waveInfo?.modifier?.scrapBonus || 1;
    const bonus = Math.round(waveClearBonus(s.wave) * s.level.modifiers.scrapMult * modMult);
    s.scrap += bonus;
    s.totalScrapEarned += bonus;
    this.emit('waveClear', {
      wave: s.wave,
      bonus,
      scrap: s.scrap,
      healed,
      revived,
      nextWave: s.wave + 1,
    });
  }

  openHQ() {
    const s = this.state;
    if (s.phase === 'hq') return true;
    if (s.phase !== 'intermission') return false;
    s.phase = 'hq';
    this.emit('hqOpen', { wave: s.wave });
    return true;
  }

  startNextWave() {
    const s = this.state;
    if (s.phase !== 'hq' && s.phase !== 'intermission') return false;
    s.phase = 'prep';
    s.prepTimer = GAME.prepTimeNext;
    s.pending = [];
    s.deferredBoss = null;
    s.waveElapsed = 0;
    s.revive = null;
    s.reviveCandidate = null;
    this.emit('prepStart', { wave: s.wave + 1 });
    return true;
  }

  // ── Главный шаг ────────────────────────────────────────────────────────────

  update(dtRaw, input = {}) {
    const s = this.state;
    if (!s) return;
    if (s.phase === 'defeat' || s.phase === 'hq' || s.phase === 'intermission') return;
    const dt = clamp(dtRaw, 0, 0.05);
    if (dt <= 0) return;

    const inp = {
      moveX: Number.isFinite(input.moveX) ? input.moveX : 0,
      moveZ: Number.isFinite(input.moveZ) ? input.moveZ : 0,
      aimX: Number.isFinite(input.aimX) ? input.aimX : s.lastAimX,
      aimZ: Number.isFinite(input.aimZ) ? input.aimZ : s.lastAimZ,
      firing: !!input.firing,
      interact: !!input.interact,
    };
    s.time += dt;

    if (s.phase === 'prep') {
      s.prepTimer -= dt;
      this.updateOperatives(dt, inp);
      if (s.prepTimer <= 0 && s.phase === 'prep') this.beginWave(s.wave + 1);
      return;
    }

    if (s.phase === 'wave') {
      s.waveElapsed += dt;
      this.updateWaveSpawning(dt);
      this.updateOperatives(dt, inp);
      if (s.phase === 'defeat') return;
      this.updateEnemies(dt);
      if (s.phase === 'defeat') return;
      this.updateProjectiles(dt);
      if (s.phase === 'defeat') return;
      this.updateTurrets(dt);
      if (s.phase === 'defeat') return;
      this.updatePickups(dt);
      this.cleanupDead();
      this.updateWaveState();
      if (s.phase === 'wave' && s.waveRemaining === 0) this.endWave();
    }
  }

  maxAlive() {
    return Math.min(GAME.maxAliveCap, GAME.maxAliveBase + GAME.maxAlivePerWave * this.state.wave);
  }

  batchSize() {
    const w = this.state.wave;
    return 2 + (w >= 4 ? 1 : 0) + (w >= 9 ? 1 : 0) + (w >= 14 ? 1 : 0);
  }

  updateWaveSpawning() {
    const s = this.state;
    if (!s.waveInfo) return;
    const cap = this.maxAlive();
    let guard = 0;
    while (s.waveElapsed >= s.nextSpawnAt && s.pending.length > 0 && s.enemies.length < cap && guard < 8) {
      guard += 1;
      const count = Math.min(this.batchSize(), s.pending.length, cap - s.enemies.length);
      for (let i = 0; i < count; i += 1) this.spawnEnemy(s.pending.shift(), false);
      const interval = Math.max(0.55, 1.45 - 0.045 * s.wave);
      s.nextSpawnAt = s.waveElapsed + interval * (0.82 + this.rng() * 0.36);
    }
    if (s.pending.length > 0 && s.enemies.length >= cap) {
      s.nextSpawnAt = Math.max(s.nextSpawnAt, s.waveElapsed + 0.35);
    }
    if (s.deferredBoss && s.waveElapsed >= s.bossSpawnAt) {
      s.deferredBoss = null;
      this.spawnEnemy('boss', true);
    }
  }

  pickSpawnPoint(radius, isBoss = false) {
    const s = this.state;
    const living = s.operatives.filter((o) => !o.downed);
    let spawns = this.level.spawns;
    // Босс слишком широкий для узких карманов: выбираем только достижимые точки.
    if (isBoss) {
      const active = living[0] || s.operatives[0];
      const reachable = spawns.filter((sp) =>
        cellReachable(this.nav, this.nav.gridWide, active.x, active.z, sp.x, sp.z),
      );
      if (reachable.length > 0) spawns = reachable;
    }
    let best = spawns[0];
    let bestScore = -Infinity;
    for (const sp of spawns) {
      let nearest = Infinity;
      for (const op of living) nearest = Math.min(nearest, Math.hypot(op.x - sp.x, op.z - sp.z));
      if (!Number.isFinite(nearest)) nearest = 0;
      const crowded = s.enemies.some((e) => !e.dead && Math.hypot(e.x - sp.x, e.z - sp.z) < 1.5);
      let score = nearest + this.rng() * (isBoss ? 2.0 : 2.6);
      if (crowded) score -= 5;
      if (score > bestScore) {
        bestScore = score;
        best = sp;
      }
    }
    const jitter = 0.28;
    const px = best.x + (this.rng() - 0.5) * jitter * 2;
    const pz = best.z + (this.rng() - 0.5) * jitter * 2;
    return resolveCircle(this.nav, px, pz, Math.min(radius, 0.9));
  }

  spawnEnemy(type, isBoss = false) {
    const s = this.state;
    const stats = scaleEnemy(type, s.wave, s.level.modifiers.enemyHpMult);
    const pos = this.pickSpawnPoint(stats.radius, isBoss);
    const active = this.activeOp;
    const face = active ? Math.atan2(active.x - pos.x, active.z - pos.z) : 0;
    const enemy = {
      ...stats,
      type,
      id: s.nextId++,
      x: pos.x,
      z: pos.z,
      hp: stats.hp,
      maxHp: stats.maxHp,
      dead: false,
      targetOpId: null,
      retargetTimer: 0,
      attackCooldown: 0.35 + this.rng() * 0.45,
      attackAnim: 0,
      fireCooldown: 0.7 + this.rng() * 0.9,
      slamCooldown: 1.4,
      summonTimer: isBoss ? 8.0 : 0,
      barrageTimer: isBoss ? 2.8 : 0,
      chargeTimer: isBoss ? 3.4 : 0,
      chargeTime: 0,
      chargeDirX: 0,
      chargeDirZ: 0,
      windup: 0,
      windupMax: 0,
      facing: face,
      animPhase: this.rng() * Math.PI * 2,
      hitFlash: 0,
      knockX: 0,
      knockZ: 0,
      burnTime: 0,
      burnDps: 0,
      burnTick: 0,
      burnSourceOpId: null,
      stuckTime: 0,
    };
    s.enemies.push(enemy);
    if (isBoss) {
      s.boss = enemy;
      this.emit('spawn', {
        id: enemy.id,
        enemyType: type,
        x: enemy.x,
        z: enemy.z,
        boss: true,
        bossTier: s.waveInfo?.bossTier || 1,
        bossName: enemy.bossName,
        bossArchetype: enemy.bossArchetype,
      });
      this.emit('bossRoar', {
        id: enemy.id,
        x: enemy.x,
        z: enemy.z,
        bossTier: s.waveInfo?.bossTier || 1,
        bossName: enemy.bossName,
        bossSubtitle: enemy.bossSubtitle,
      });
    } else {
      this.emit('spawn', { id: enemy.id, enemyType: type, x: enemy.x, z: enemy.z, boss: false });
    }
    return enemy;
  }

  // ── Оперативники ───────────────────────────────────────────────────────────

  updateOperatives(dt, input) {
    const s = this.state;
    const active = this.activeOp || s.operatives.find((o) => !o.downed);
    if (!active) return;

    // Прицел активного бойца.
    s.lastAimX = input.aimX;
    s.lastAimZ = input.aimZ;
    const aimDx = input.aimX - active.x;
    const aimDz = input.aimZ - active.z;
    const aimLen = Math.hypot(aimDx, aimDz);
    if (aimLen > 0.35) {
      active.aimDirX = aimDx / aimLen;
      active.aimDirZ = aimDz / aimLen;
      active.facing = Math.atan2(active.aimDirX, active.aimDirZ);
    }

    let allySlot = 0;
    const living = s.operatives.filter((o) => !o.downed);
    this.flow.timer -= dt;
    if (this.flow.timer <= 0 && living.length > 0) {
      this.rebuildFlow(living);
      this.flow.timer = FLOW_INTERVAL;
    }

    for (const op of s.operatives) {
      if (op.hitFlash > 0) op.hitFlash = Math.max(0, op.hitFlash - dt);
      if (op.fireCooldown > 0) op.fireCooldown = Math.max(0, op.fireCooldown - dt);
      if (op.abilityCooldown > 0) op.abilityCooldown = Math.max(0, op.abilityCooldown - dt);

      if (op.reloading) {
        op.reloadTimer -= dt;
        if (op.reloadTimer <= 0) {
          const weapon = WEAPONS_BY_ID[op.weaponId];
          op.reloading = false;
          op.reloadTimer = 0;
          op.ammo = weapon.mag;
          this.emit('reloadDone', { opId: op.id, weaponId: weapon.id });
        }
      }

      if (op.downed) {
        op.moving = false;
        continue;
      }

      if (op.id === active.id) {
        const move = normalize(input.moveX, input.moveZ);
        if (move.len > 0.01) {
          const speed = OP_SPEED;
          const nx = op.x + move.x * speed * dt;
          const nz = op.z + move.z * speed * dt;
          const res = resolveCircle(this.nav, nx, nz, OP_RADIUS);
          op.x = res.x;
          op.z = res.z;
          op.moving = true;
          op.moveX = move.x;
          op.moveZ = move.z;
          op.walkPhase += dt * 9.5;
        } else {
          op.moving = false;
          op.moveX = 0;
          op.moveZ = 0;
        }
        if (input.firing) this.tryFire(op, 'op');
      } else {
        this.updateAlly(op, active, allySlot, dt);
        allySlot += 1;
      }
    }

    this.updateRevive(dt, input);
  }

  updateAlly(op, active, slotIndex, dt) {
    const s = this.state;
    const weapon = WEAPONS_BY_ID[op.weaponId];
    const range = effectiveRange(op.def, weapon) * (weapon.kind === 'flame' ? 0.92 : 0.96);
    const isClose = weapon.kind === 'flame' || weapon.id === 'shotgun';
    const isLong = weapon.id === 'sniper' || weapon.id === 'carbine' || weapon.id === 'plasma';

    // Ближайший живой враг для тактического позиционирования и разворота строя.
    let nearest = null;
    let nearestDist = Infinity;
    for (const enemy of s.enemies) {
      if (enemy.dead) continue;
      const d = Math.hypot(enemy.x - op.x, enemy.z - op.z);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = enemy;
      }
    }

    // Ось строя: смотрим в сторону угрозы или прицела командира.
    let fwdX = active.aimDirX;
    let fwdZ = active.aimDirZ;
    if (nearest) {
      const n = normalize(nearest.x - active.x, nearest.z - active.z);
      if (n.len > 0.1) {
        fwdX = n.x;
        fwdZ = n.z;
      }
    }
    const rightX = -fwdZ;
    const rightZ = fwdX;

    let desiredX = op.x;
    let desiredZ = op.z;
    let dodgingBoss = false;

    // 1. Уклонение от телеграфа удара босса (работает даже при удержании позиции).
    const boss = s.boss && !s.boss.dead && s.boss.windup > 0 ? s.boss : null;
    if (boss) {
      const slamR = (boss.slam?.radius || 3.7) + 1.15;
      const bdx = op.x - boss.x;
      const bdz = op.z - boss.z;
      const bd = Math.hypot(bdx, bdz);
      if (bd < slamR) {
        const away = bd > 0.05 ? { x: bdx / bd, z: bdz / bd } : { x: -fwdX, z: -fwdZ };
        desiredX = boss.x + away.x * (slamR + 0.8);
        desiredZ = boss.z + away.z * (slamR + 0.8);
        dodgingBoss = true;
      }
    }

    if (!dodgingBoss && !s.holdPosition) {
      const lateralSign = slotIndex % 3 === 0 ? -1 : slotIndex % 3 === 1 ? 1 : 0;
      const lateralOffset = lateralSign * 2.35;
      const forwardOffset = isClose ? 2.6 : isLong ? -1.6 : slotIndex % 3 === 2 ? -1.4 : 0.7;

      // Позиция в повернутой формации вокруг активного бойца.
      let goalX = active.x + fwdX * forwardOffset + rightX * lateralOffset;
      let goalZ = active.z + fwdZ * forwardOffset + rightZ * lateralOffset;

      if (nearest) {
        const distActiveToEnemy = Math.hypot(nearest.x - active.x, nearest.z - active.z);
        if (isClose && distActiveToEnemy <= range + 9.0) {
          // Огнемётчик и дробовик выдвигаются вперёд на рабочую дистанцию, не отрываясь далеко от командира.
          const ideal = Math.max(2.6, range * 0.66);
          const toOp = normalize(op.x - nearest.x, op.z - nearest.z);
          const dirX = toOp.len > 0.05 ? toOp.x : -fwdX;
          const dirZ = toOp.len > 0.05 ? toOp.z : -fwdZ;
          const pushX = nearest.x + dirX * ideal + rightX * (lateralSign * 1.1);
          const pushZ = nearest.z + dirZ * ideal + rightZ * (lateralSign * 1.1);
          const leash = 10.5;
          const ldx = pushX - active.x;
          const ldz = pushZ - active.z;
          const ld = Math.hypot(ldx, ldz);
          if (ld > leash) {
            goalX = active.x + (ldx / ld) * leash;
            goalZ = active.z + (ldz / ld) * leash;
          } else {
            goalX = pushX;
            goalZ = pushZ;
          }
        } else if (isLong && nearestDist < 4.5) {
          // Снайпер и карабин отступают, если враг подошёл вплотную.
          const away = normalize(op.x - nearest.x, op.z - nearest.z);
          goalX = op.x + away.x * 3.0;
          goalZ = op.z + away.z * 3.0;
        } else if (!isLong && nearestDist > range * 0.92 && distActiveToEnemy <= range + 6.0) {
          // Средняя дистанция: чуть подшагнуть вперёд, если не хватает дальности.
          const toEnemy = normalize(nearest.x - op.x, nearest.z - op.z);
          goalX = active.x + fwdX * 2.2 + rightX * lateralOffset + toEnemy.x * 1.2;
          goalZ = active.z + fwdZ * 2.2 + rightZ * lateralOffset + toEnemy.z * 1.2;
        }
      }

      // Мягкое расхождение между бойцами отряда, чтобы не слипались в одну точку.
      for (const other of s.operatives) {
        if (other.id === op.id || other.downed) continue;
        const sx = op.x - other.x;
        const sz = op.z - other.z;
        const sd = Math.hypot(sx, sz);
        if (sd > 0.01 && sd < 1.35) {
          const push = (1.35 - sd) * 0.85;
          goalX += (sx / sd) * push;
          goalZ += (sz / sd) * push;
        }
      }

      const t = resolveCircle(this.nav, goalX, goalZ, OP_RADIUS);
      desiredX = t.x;
      desiredZ = t.z;
    }

    if (dodgingBoss || !s.holdPosition) {
      const dx = desiredX - op.x;
      const dz = desiredZ - op.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.45) {
        let dirX = dx / dist;
        let dirZ = dz / dist;
        if (!dodgingBoss && dist > 1.8 && !hasLos(this.nav, op.x, op.z, desiredX, desiredZ, 0.35)) {
          const flow = this.getFlowFor(op, active);
          if (flow) {
            dirX = flow.x;
            dirZ = flow.z;
          }
        }
        const speed = dodgingBoss ? ALLY_SPEED * 1.15 : ALLY_SPEED;
        const step = Math.min(dist, speed * dt);
        const res = resolveCircle(this.nav, op.x + dirX * step, op.z + dirZ * step, OP_RADIUS);
        op.x = res.x;
        op.z = res.z;
        op.moving = true;
        op.moveX = dirX;
        op.moveZ = dirZ;
        op.walkPhase += dt * 9.5;
      } else {
        op.moving = false;
        op.moveX = 0;
        op.moveZ = 0;
      }
    } else {
      op.moving = false;
      op.moveX = 0;
      op.moveZ = 0;
    }

    // Автономное применение способностей напарниками.
    if (s.phase === 'wave') {
      this.tryAllyAbility(op, dt);
    }

    // Выбор цели и огонь.
    let target = op.targetId ? s.enemies.find((e) => e.id === op.targetId && !e.dead) : null;
    if (target) {
      const d = Math.hypot(target.x - op.x, target.z - op.z);
      const maxKeep = range + target.radius + (weapon.kind === 'flame' ? 0.4 : 1.2);
      if (d > maxKeep || !hasLos(this.nav, op.x, op.z, target.x, target.z, 0.35)) target = null;
    }
    op.targetTimer -= dt;
    if (!target && op.targetTimer <= 0) {
      target = this.findAllyTarget(op, range);
      op.targetId = target ? target.id : null;
      op.targetTimer = 0.16 + this.rng() * 0.1;
    }

    if (target) {
      const dx = target.x - op.x;
      const dz = target.z - op.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      op.facing = Math.atan2(dx, dz);
      op.aimDirX = dx / dist;
      op.aimDirZ = dz / dist;
      const inRange = dist <= range + target.radius * 0.85;
      if (inRange && !op.reloading && op.fireCooldown <= 0) {
        const base = Math.atan2(dx, dz);
        const jitter = (this.rng() - 0.5) * (weapon.id === 'sniper' || weapon.id === 'plasma' ? 0.025 : 0.085);
        const a = base + jitter;
        this.fireWeapon(op, Math.sin(a), Math.cos(a), 'ai');
      }
    } else if (!op.reloading && op.ammo < weapon.mag * 0.35) {
      this.startReload(op);
    }
  }

  tryAllyAbility(op, dt) {
    const s = this.state;
    if (op.downed || op.abilityCooldown > 0) return;
    op.aiAbilityTimer = (op.aiAbilityTimer ?? 0) - dt;
    if (op.aiAbilityTimer > 0) return;
    op.aiAbilityTimer = 0.45 + this.rng() * 0.25;

    const abilityId = op.def.ability.id;
    const livingEnemies = s.enemies.filter((e) => !e.dead);
    if (livingEnemies.length === 0 && abilityId !== 'medkit') return;

    if (abilityId === 'medkit') {
      const anyDowned = s.operatives.some((o) => o.downed);
      const anyLow = s.operatives.some((o) => !o.downed && o.hp / o.maxHp < 0.55);
      const livingOps = s.operatives.filter((o) => !o.downed);
      const avgHp = livingOps.length
        ? livingOps.reduce((acc, o) => acc + o.hp / o.maxHp, 0) / livingOps.length
        : 1;
      if (anyDowned || anyLow || avgHp < 0.68) {
        this.useAbilityFor(op, op.x, op.z);
      }
      return;
    }

    if (abilityId === 'grenade') {
      const tuning = ABILITY_TUNING.grenade;
      let bestTarget = null;
      let bestScore = 0;
      for (const e of livingEnemies) {
        const d = Math.hypot(e.x - op.x, e.z - op.z);
        if (d < 2.2 || d > tuning.maxRange) continue;
        let count = 0;
        for (const other of livingEnemies) {
          if (Math.hypot(other.x - e.x, other.z - e.z) <= tuning.radius * 0.9) {
            count += other.boss ? 3 : other.type === 'brute' ? 2 : 1;
          }
        }
        if (count > bestScore) {
          bestScore = count;
          bestTarget = e;
        }
      }
      if (bestTarget && bestScore >= 3) {
        this.useAbilityFor(op, bestTarget.x, bestTarget.z);
      }
      return;
    }

    if (abilityId === 'turret') {
      if (s.turrets.length > 0) return;
      if (livingEnemies.length < 4 && !(s.boss && !s.boss.dead)) return;
      let nearest = livingEnemies[0];
      let bestD = Infinity;
      for (const e of livingEnemies) {
        const d = Math.hypot(e.x - op.x, e.z - op.z);
        if (d < bestD) {
          bestD = d;
          nearest = e;
        }
      }
      const n = normalize(nearest.x - op.x, nearest.z - op.z);
      const aimX = op.x + (n.len > 0.05 ? n.x : 0) * 2.6;
      const aimZ = op.z + (n.len > 0.05 ? n.z : -1) * 2.6;
      this.useAbilityFor(op, aimX, aimZ);
      return;
    }

    if (abilityId === 'rail') {
      const tuning = ABILITY_TUNING.rail;
      let best = null;
      let bestScore = 0;
      for (const e of livingEnemies) {
        const d = Math.hypot(e.x - op.x, e.z - op.z);
        if (d > tuning.range || !hasLos(this.nav, op.x, op.z, e.x, e.z, 0.3)) continue;
        const dx = (e.x - op.x) / Math.max(0.01, d);
        const dz = (e.z - op.z) / Math.max(0.01, d);
        let score = e.boss ? 4 : e.type === 'brute' ? 3 : e.type === 'spitter' ? 2 : 1;
        for (const other of livingEnemies) {
          if (other.id === e.id) continue;
          const rx = other.x - op.x;
          const rz = other.z - op.z;
          const t = rx * dx + rz * dz;
          if (t < 0 || t > tuning.range) continue;
          const perp = Math.abs(rx * dz - rz * dx);
          if (perp <= tuning.halfWidth + other.radius * 0.5) score += 1;
        }
        if (score > bestScore) {
          bestScore = score;
          best = e;
        }
      }
      if (best && bestScore >= 2) {
        this.useAbilityFor(op, best.x, best.z);
      }
    }
  }

  findAllyTarget(op, range) {
    const s = this.state;
    let best = null;
    let bestScore = Infinity;
    for (const enemy of s.enemies) {
      if (enemy.dead) continue;
      const dx = enemy.x - op.x;
      const dz = enemy.z - op.z;
      const dist = Math.hypot(dx, dz);
      if (dist > range + enemy.radius) continue;
      if (!hasLos(this.nav, op.x, op.z, enemy.x, enemy.z, 0.35)) continue;
      let score = dist;
      if (enemy.boss) score -= 2.5;
      if (enemy.type === 'spitter') score -= 2.0;
      if (score < bestScore) {
        bestScore = score;
        best = enemy;
      }
    }
    return best;
  }

  tryFire(op, source) {
    if (op.downed || op.reloading || op.fireCooldown > 0) return false;
    if (op.ammo <= 0) {
      this.startReload(op);
      return false;
    }
    this.fireWeapon(op, op.aimDirX, op.aimDirZ, source);
    return true;
  }

  startReload(op) {
    if (!op || op.downed || op.reloading) return false;
    const weapon = WEAPONS_BY_ID[op.weaponId];
    if (op.ammo >= weapon.mag) return false;
    op.reloading = true;
    op.reloadDuration = weaponReloadTime(weapon, op.def, op.upgrades);
    op.reloadTimer = op.reloadDuration;
    this.emit('reloadStart', { opId: op.id, weaponId: weapon.id, duration: op.reloadDuration });
    return true;
  }

  reloadActive() {
    const active = this.activeOp;
    if (!active || active.downed) return false;
    return this.startReload(active);
  }

  // ── Оружие ─────────────────────────────────────────────────────────────────

  fireWeapon(op, dirX, dirZ, source) {
    const s = this.state;
    const weapon = WEAPONS_BY_ID[op.weaponId];
    const range = effectiveRange(op.def, weapon);
    const baseDamage =
      weaponDamage(op.def, weapon, op.upgrades, s.shelter) * (source === 'ai' ? ALLY_DAMAGE_MULT : 1);
    op.fireCooldown = 1 / weapon.fireRate;
    op.ammo = Math.max(0, op.ammo - 1);
    s.shotsFired += 1;
    const rays = [];

    if (weapon.kind === 'flame') {
      const half = weapon.spread;
      const cosHalf = Math.cos(half);
      const burnDps =
        weapon.burn * operativeDamageMult(op.def, op.upgrades, s.shelter) * (source === 'ai' ? ALLY_DAMAGE_MULT : 1);
      const sourceKind = source === 'op' ? 'weapon' : 'ai';
      for (const enemy of s.enemies) {
        if (enemy.dead) continue;
        const dx = enemy.x - op.x;
        const dz = enemy.z - op.z;
        const dist = Math.hypot(dx, dz);
        if (dist > range + enemy.radius) continue;
        if (dist < 0.2) continue;
        const dot = (dx * dirX + dz * dirZ) / dist;
        const angleAllow = half + Math.asin(Math.min(1, enemy.radius / Math.max(dist, 0.5)));
        if (dot < Math.cos(angleAllow)) continue;
        if (dot < cosHalf - 0.06 && dist > 2.2) continue;
        if (!hasLos(this.nav, op.x, op.z, enemy.x, enemy.z, 0.25)) continue;
        enemy.burnTime = 2.0;
        enemy.burnDps = burnDps;
        enemy.burnTick = Math.min(enemy.burnTick || 0.35, 0.25);
        enemy.burnSourceOpId = op.id;
        this.applyDamage(enemy, baseDamage, {
          source: sourceKind,
          sourceOpId: op.id,
          dirX,
          dirZ,
          knockback: weapon.knockback,
          byPlayer: source === 'op',
          weaponId: weapon.id,
        });
      }
      rays.push({ toX: op.x + dirX * range, toZ: op.z + dirZ * range, hit: false, world: false, flame: true });
      this.emit('shot', {
        opId: op.id,
        weaponId: weapon.id,
        source,
        fromX: op.x,
        fromZ: op.z,
        dirX,
        dirZ,
        range,
        flame: true,
        rays,
      });
      if (op.ammo <= 0) this.startReload(op);
      return;
    }

    if (weapon.kind === 'explosive') {
      const baseAngle = Math.atan2(dirX, dirZ);
      const a = baseAngle + (this.rng() * 2 - 1) * weapon.spread;
      const dx = Math.sin(a);
      const dz = Math.cos(a);
      const world = rayWorld(this.nav, op.x, op.z, dx, dz, range);
      const maxT = world.hit ? Math.max(0.25, world.t) : range;
      const candidates = this.traceEnemies(op.x, op.z, dx, dz, maxT);
      const firstHit = candidates[0] || null;
      const impactT = firstHit ? Math.max(0.25, firstHit.t) : maxT;
      const hitX = op.x + dx * impactT;
      const hitZ = op.z + dz * impactT;
      const splashR = weapon.splashRadius || 3.0;
      const heavyMult = weapon.heavyMult || 1;
      for (const enemy of s.enemies) {
        if (enemy.dead) continue;
        const ex = enemy.x - hitX;
        const ez = enemy.z - hitZ;
        const d = Math.hypot(ex, ez);
        if (d > splashR + enemy.radius) continue;
        const falloff = 1 - 0.45 * Math.min(1, d / Math.max(0.1, splashR + enemy.radius));
        const mult = enemy.boss || enemy.type === 'brute' ? heavyMult : 1;
        const k = d > 0.05 ? 1 / d : 1;
        this.applyDamage(enemy, baseDamage * falloff * mult, {
          source: source === 'op' ? 'weapon' : 'ai',
          sourceOpId: op.id,
          dirX: d > 0.05 ? ex * k : dx,
          dirZ: d > 0.05 ? ez * k : dz,
          knockback: weapon.knockback * falloff,
          weaponId: weapon.id,
          byPlayer: source === 'op',
        });
      }
      rays.push({ toX: hitX, toZ: hitZ, hit: true, world: world.hit && !firstHit });
      this.emit('explosion', { x: hitX, z: hitZ, radius: splashR, sourceOpId: op.id });
      this.emit('shot', {
        opId: op.id,
        weaponId: weapon.id,
        source,
        fromX: op.x,
        fromZ: op.z,
        dirX: dx,
        dirZ: dz,
        range: impactT,
        flame: false,
        rays,
      });
      if (op.ammo <= 0) this.startReload(op);
      return;
    }

    const baseAngle = Math.atan2(dirX, dirZ);
    const heavyMult = weapon.heavyMult || 1;
    for (let i = 0; i < weapon.pellets; i += 1) {
      const offset = (this.rng() * 2 - 1) * weapon.spread;
      const a = baseAngle + offset;
      const dx = Math.sin(a);
      const dz = Math.cos(a);
      const world = rayWorld(this.nav, op.x, op.z, dx, dz, range);
      const maxT = world.hit ? Math.max(0.05, world.t) : range;
      const candidates = this.traceEnemies(op.x, op.z, dx, dz, maxT);
      let hits = 0;
      let endT = maxT;
      let hitEnemy = false;
      for (const cand of candidates) {
        if (hits > weapon.pierce) break;
        const enemy = cand.enemy;
        if (enemy.dead) continue;
        endT = Math.max(0.1, cand.t);
        hitEnemy = true;
        hits += 1;
        const mult = enemy.boss || enemy.type === 'brute' ? heavyMult : 1;
        const critChance =
          weapon.id === 'sniper' ? 0.3 : weapon.id === 'plasma' ? 0.24 : weapon.id === 'carbine' ? 0.22 : 0.1;
        const crit = source === 'op' && this.rng() < critChance;
        this.applyDamage(enemy, baseDamage * mult * (crit ? 1.55 : 1), {
          source: source === 'op' ? 'weapon' : 'ai',
          sourceOpId: op.id,
          dirX: dx,
          dirZ: dz,
          knockback: weapon.knockback,
          weaponId: weapon.id,
          byPlayer: source === 'op',
          crit,
        });
      }
      if (!hitEnemy && world.hit) endT = Math.max(0.05, world.t);
      rays.push({
        toX: op.x + dx * endT,
        toZ: op.z + dz * endT,
        hit: hitEnemy,
        world: world.hit && !hitEnemy,
      });
    }

    this.emit('shot', {
      opId: op.id,
      weaponId: weapon.id,
      source,
      fromX: op.x,
      fromZ: op.z,
      dirX,
      dirZ,
      range,
      flame: false,
      rays,
    });
    if (op.ammo <= 0) this.startReload(op);
  }

  traceEnemies(ox, oz, dx, dz, maxT, ignoreId = null) {
    const hits = [];
    for (const enemy of this.state.enemies) {
      if (enemy.dead || enemy.id === ignoreId) continue;
      const rx = enemy.x - ox;
      const rz = enemy.z - oz;
      const proj = rx * dx + rz * dz;
      if (proj < -enemy.radius || proj > maxT + enemy.radius) continue;
      const perp2 = rx * rx + rz * rz - proj * proj;
      const r = enemy.radius + 0.06;
      if (perp2 > r * r) continue;
      const t = proj - Math.sqrt(Math.max(0, r * r - perp2));
      if (t > maxT + 0.1) continue;
      hits.push({ enemy, t: Math.max(0.1, t) });
    }
    hits.sort((a, b) => a.t - b.t);
    return hits;
  }

  applyDamage(enemy, rawDamage, opts = {}) {
    if (!enemy || enemy.dead) return 0;
    const s = this.state;
    const dmg = Number.isFinite(rawDamage) ? rawDamage : 0;
    if (dmg <= 0) return 0;
    const dealt = Math.min(enemy.hp, dmg);
    enemy.hp -= dmg;
    if (opts.sourceOpId) s.damageDealt += dealt;
    if (!opts.quiet) enemy.hitFlash = 0.075;
    if (opts.knockback && opts.dirX !== undefined) {
      enemy.knockX += opts.dirX * opts.knockback * 2.3;
      enemy.knockZ += opts.dirZ * opts.knockback * 2.3;
    }
    let killed = false;
    if (enemy.hp <= 0) {
      enemy.hp = 0;
      enemy.dead = true;
      killed = true;
    } else if (enemy.boss && !enemy.enraged && enemy.hp <= enemy.maxHp * 0.5) {
      // Фаза 2 босса: ярость, ускорение и вызов двух бегунов.
      enemy.enraged = true;
      enemy.speed *= 1.25;
      if (enemy.slam) enemy.slam = { ...enemy.slam, cooldown: Math.max(2.4, enemy.slam.cooldown * 0.72) };
      this.emit('bossRoar', {
        id: enemy.id,
        x: enemy.x,
        z: enemy.z,
        wave: s.wave,
        enraged: true,
        bossName: enemy.bossName,
      });
      for (let i = 0; i < 2; i += 1) {
        this.spawnEnemy('runner', false);
        s.waveTotal += 1;
        s.waveRemaining += 1;
      }
    }
    this.emit('hit', {
      enemyId: enemy.id,
      enemyType: enemy.type,
      x: enemy.x,
      z: enemy.z,
      damage: Math.round(dmg),
      dealt: Math.round(dealt),
      hp: enemy.hp,
      maxHp: enemy.maxHp,
      killed,
      boss: !!enemy.boss,
      crit: !!opts.crit,
      source: opts.source || 'weapon',
      sourceOpId: opts.sourceOpId || null,
      byPlayer: !!opts.byPlayer,
      quiet: !!opts.quiet,
    });
    if (killed) this.handleKill(enemy, opts);
    return dealt;
  }

  handleKill(enemy, opts = {}) {
    const s = this.state;
    s.kills += 1;
    if (enemy.boss) {
      s.bossKills += 1;
      if (s.boss === enemy) s.boss = null;
    }
    if (enemy.type === 'bomber' && !enemy._exploded) {
      enemy._exploded = true;
      const r = enemy.explodeRadius || 3.0;
      const opDmg = enemy.explodeDamage || 30;
      const foeDmg = enemy.explodeFriendlyDamage || 90;
      this.emit('explosion', { x: enemy.x, z: enemy.z, radius: r, sourceOpId: opts.sourceOpId || null });
      for (const op of s.operatives) {
        if (op.downed) continue;
        const d = Math.hypot(op.x - enemy.x, op.z - enemy.z);
        if (d <= r + 0.35) {
          const falloff = 1 - 0.45 * Math.min(1, d / r);
          this.damageOperative(op, opDmg * falloff, { type: 'bomber', enemyId: enemy.id });
          if (s.phase === 'defeat') break;
        }
      }
      for (const other of s.enemies) {
        if (other.dead || other.id === enemy.id) continue;
        const d = Math.hypot(other.x - enemy.x, other.z - enemy.z);
        if (d <= r + other.radius) {
          const falloff = 1 - 0.4 * Math.min(1, d / (r + other.radius));
          this.applyDamage(other, foeDmg * falloff, {
            source: 'explosion',
            sourceOpId: opts.sourceOpId || null,
            byPlayer: !!opts.byPlayer,
          });
        }
      }
    }
    const scrap = Math.round(enemy.scrap * s.level.modifiers.scrapMult);
    s.scrap += scrap;
    s.totalScrapEarned += scrap;
    this.emit('kill', {
      enemyId: enemy.id,
      enemyType: enemy.type,
      x: enemy.x,
      z: enemy.z,
      scrap,
      boss: !!enemy.boss,
      source: opts.source || 'weapon',
      sourceOpId: opts.sourceOpId || null,
    });

    let chance = 0.065;
    if (enemy.boss) chance = 1;
    else if (enemy.type === 'brute') chance = 0.24;
    else if (enemy.type === 'spitter') chance = 0.12;
    if (s.pickups.length < 8 && this.rng() < chance) {
      const pos = resolveCircle(this.nav, enemy.x, enemy.z, 0.35);
      const pickup = {
        id: s.nextId++,
        kind: 'medkit',
        x: pos.x,
        z: pos.z,
        ttl: GAME.pickupTtl,
        bob: this.rng() * 6.28,
      };
      s.pickups.push(pickup);
      this.emit('drop', { id: pickup.id, kind: 'medkit', x: pickup.x, z: pickup.z });
    }
  }

  // ── Урон отряду, ранение и подъём ─────────────────────────────────────────

  damageOperative(op, amount, opts = {}) {
    const s = this.state;
    if (!op || op.downed || s.phase === 'defeat') return;
    const dmg = Math.max(1, amount);
    op.hp = Math.max(0, op.hp - dmg);
    op.hitFlash = 0.2;
    this.emit('opDamaged', {
      opId: op.id,
      amount: Math.round(dmg),
      hp: op.hp,
      maxHp: op.maxHp,
      x: op.x,
      z: op.z,
      source: opts.type || 'attack',
    });
    if (op.hp <= 0) this.downOperative(op);
  }

  downOperative(op) {
    const s = this.state;
    if (op.downed) return;
    op.downed = true;
    op.hp = 0;
    op.reloading = false;
    op.reloadTimer = 0;
    op.reviveProgress = 0;
    op.targetId = null;
    op.moving = false;
    this.emit('downed', { opId: op.id, x: op.x, z: op.z, callsign: op.def.callsign });

    const alive = s.operatives.filter((o) => !o.downed);
    if (alive.length === 0) {
      this.triggerDefeat();
      return;
    }
    if (s.activeId === op.id) {
      const idx = s.operatives.findIndex((o) => o.id === op.id);
      let next = null;
      for (let k = 1; k < s.operatives.length; k += 1) {
        const cand = s.operatives[(idx + k) % s.operatives.length];
        if (!cand.downed) {
          next = cand;
          break;
        }
      }
      if (next) {
        s.activeId = next.id;
        this.emit('switch', { opId: next.id, auto: true });
      }
    }
  }

  reviveOperative(op, source, hpFrac) {
    if (!op || !op.downed) return;
    op.downed = false;
    op.hp = Math.min(op.maxHp, Math.max(1, Math.round(op.maxHp * hpFrac)));
    op.reviveProgress = 0;
    op.reloading = false;
    op.fireCooldown = 0;
    op.hitFlash = 0;
    this.emit('revive', { opId: op.id, x: op.x, z: op.z, source });
  }

  updateRevive(dt, input) {
    const s = this.state;
    const active = this.activeOp;
    if (!active || active.downed) {
      s.revive = null;
      s.reviveCandidate = null;
      return;
    }
    let best = null;
    let bestD = Infinity;
    for (const op of s.operatives) {
      if (!op.downed) continue;
      const d = Math.hypot(op.x - active.x, op.z - active.z);
      if (d <= GAME.reviveRadius && d < bestD) {
        bestD = d;
        best = op;
      }
    }
    s.reviveCandidate = best ? { opId: best.id, callsign: best.def.callsign, distance: bestD } : null;
    for (const op of s.operatives) {
      if (!op.downed) continue;
      if (op !== best && op.reviveProgress > 0) {
        op.reviveProgress = Math.max(0, op.reviveProgress - dt * 2.2);
      }
    }
    if (best && input.interact) {
      best.reviveProgress += dt;
      s.revive = {
        opId: best.id,
        callsign: best.def.callsign,
        progress: Math.min(1, best.reviveProgress / GAME.reviveTime),
      };
      if (best.reviveProgress >= GAME.reviveTime) {
        this.reviveOperative(best, 'interact', GAME.reviveHpFrac);
        s.revive = null;
        s.reviveCandidate = null;
      }
    } else {
      s.revive = null;
      if (best && best.reviveProgress > 0) {
        best.reviveProgress = Math.max(0, best.reviveProgress - dt * 1.8);
      }
    }
  }

  triggerDefeat() {
    const s = this.state;
    if (s.phase === 'defeat') return;
    s.phase = 'defeat';
    s.pending = [];
    s.deferredBoss = null;
    s.projectiles = [];
    s.revive = null;
    s.reviveCandidate = null;
    this.emit('defeat', {
      wave: s.wave,
      kills: s.kills,
      scrapEarned: s.totalScrapEarned,
      scrap: s.scrap,
      time: s.time,
      levelId: s.levelId,
      bossKills: s.bossKills,
    });
  }

  // ── ИИ заражённых ──────────────────────────────────────────────────────────

  rebuildFlow(living) {
    for (const op of living) {
      this.flow.fields[op.id] = buildFlowField(this.nav, this.nav.grid, op.x, op.z);
      this.flow.wide[op.id] = buildFlowField(this.nav, this.nav.gridWide, op.x, op.z);
    }
  }

  getFlowFor(enemy, target) {
    const useWide = !!enemy.boss;
    const grid = useWide ? this.nav.gridWide : this.nav.grid;
    const bucket = useWide ? this.flow.wide : this.flow.fields;
    let field = bucket[target.id];
    if (!field) {
      field = buildFlowField(this.nav, grid, target.x, target.z);
      bucket[target.id] = field;
    }
    return flowDirection(this.nav, grid, field, enemy.x, enemy.z, target.x, target.z);
  }

  // Если заражённый застрял в щели между укрытиями, выводим его к ближайшей
  // достижимой клетке — иначе последний враг мог бы навсегда остановить волну.
  unstickEnemy(enemy, target, escalate = false) {
    const useWide = !!enemy.boss;
    const grid = useWide ? this.nav.gridWide : this.nav.grid;
    const bucket = useWide ? this.flow.wide : this.flow.fields;
    let field = bucket[target.id];
    if (!field) {
      field = buildFlowField(this.nav, grid, target.x, target.z);
      bucket[target.id] = field;
    }
    if (escalate) {
      // Повторно застрял — выводим к цели, чтобы волна гарантированно не зависла.
      for (let ring = 0; ring < 5; ring += 1) {
        const radius = 3.0 + ring * 1.1;
        for (let a = 0; a < 12; a += 1) {
          const ang = (a / 12) * Math.PI * 2 + ring * 0.26;
          const x = target.x + Math.cos(ang) * radius;
          const z = target.z + Math.sin(ang) * radius;
          if (!pointFree(this.nav, x, z, enemy.radius + 0.12)) continue;
          const { cx: tc, cz: tz } = worldToCell(this.nav, x, z);
          if (isBlockedCell(grid, tc, tz) || field.dist[tc + tz * this.nav.cols] < 0) continue;
          enemy.x = x;
          enemy.z = z;
          enemy.knockX = 0;
          enemy.knockZ = 0;
          return;
        }
      }
    }
    const { cx, cz } = worldToCell(this.nav, enemy.x, enemy.z);
    let best = null;
    // Сначала ищем достижимую клетку подальше (≥2,2 м), чтобы не вернуться в ту же щель.
    for (let pass = 0; pass < 2 && !best; pass += 1) {
      for (let r = pass === 0 ? 2 : 1; r <= 7 && !best; r += 1) {
      for (let dz = -r; dz <= r; dz += 1) {
        for (let dx = -r; dx <= r; dx += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const nx = cx + dx;
          const nz = cz + dz;
          if (isBlockedCell(grid, nx, nz)) continue;
          if (field.dist[nx + nz * this.nav.cols] < 0) continue;
          const c = cellCenter(this.nav, nx, nz);
          if (!pointFree(this.nav, c.x, c.z, enemy.radius + 0.12)) continue;
          const d = Math.hypot(c.x - enemy.x, c.z - enemy.z);
          if (pass === 0 && d < 2.2) continue;
          if (!best || d < best.d) best = { x: c.x, z: c.z, d };
        }
      }
      }
    }
    if (!best) {
      // Крайний случай — встаём рядом с целью, если там есть место.
      for (let a = 0; a < 8; a += 1) {
        const ang = (a / 8) * Math.PI * 2;
        const x = target.x + Math.cos(ang) * 2.4;
        const z = target.z + Math.sin(ang) * 2.4;
        if (pointFree(this.nav, x, z, enemy.radius + 0.1)) {
          best = { x, z, d: 0 };
          break;
        }
      }
    }
    if (best) {
      const res = resolveCircle(this.nav, best.x, best.z, enemy.radius);
      enemy.x = res.x;
      enemy.z = res.z;
      enemy.knockX = 0;
      enemy.knockZ = 0;
    }
  }

  pickEnemyTarget(enemy, living) {
    let best = null;
    let bestScore = Infinity;
    for (const op of living) {
      const d = Math.hypot(op.x - enemy.x, op.z - enemy.z);
      const wobble = 1 + 0.14 * Math.sin(enemy.id * 1.73 + op.x * 0.31);
      let score = d * wobble;
      if (enemy.targetsBackline) {
        // Ловкач охотится за тыловыми и ранеными бойцами (снайпер, медик).
        if (op.id === 'osa' || op.id === 'pill') score *= 0.62;
        score *= 0.72 + 0.28 * (op.hp / Math.max(1, op.maxHp));
      }
      if (score < bestScore) {
        bestScore = score;
        best = op;
      }
    }
    return best;
  }

  moveEnemy(enemy, dirX, dirZ, speed, dt) {
    const len = Math.hypot(dirX, dirZ);
    if (len < 1e-5) return;
    const step = speed * dt;
    const nx = enemy.x + (dirX / len) * step;
    const nz = enemy.z + (dirZ / len) * step;
    const res = resolveCircle(this.nav, nx, nz, enemy.radius);
    enemy.x = res.x;
    enemy.z = res.z;
  }

  enemySeparation(enemy, list) {
    let sx = 0;
    let sz = 0;
    for (const other of list) {
      if (other === enemy || other.dead) continue;
      const dx = enemy.x - other.x;
      const dz = enemy.z - other.z;
      const d = Math.hypot(dx, dz);
      const minD = (enemy.radius + other.radius) * 0.95;
      if (d > 0.001 && d < minD) {
        const f = (minD - d) / minD;
        sx += (dx / d) * f;
        sz += (dz / d) * f;
      }
    }
    // Не даём заражённым вставать внутрь бойцов — так читаемее ближний бой.
    for (const op of this.state.operatives) {
      if (op.downed) continue;
      const dx = enemy.x - op.x;
      const dz = enemy.z - op.z;
      const d = Math.hypot(dx, dz);
      const minD = enemy.radius + 0.62;
      if (d > 0.001 && d < minD) {
        const f = ((minD - d) / minD) * 1.35;
        sx += (dx / d) * f;
        sz += (dz / d) * f;
      }
    }
    return { x: sx, z: sz };
  }

  updateEnemies(dt) {
    const s = this.state;
    const living = s.operatives.filter((o) => !o.downed);
    if (living.length === 0) {
      this.triggerDefeat();
      return;
    }

    const list = s.enemies.slice();
    for (const enemy of list) {
      if (enemy.dead || s.phase === 'defeat') continue;
      enemy._startX = enemy.x;
      enemy._startZ = enemy.z;
      enemy.animPhase += dt * (enemy.type === 'runner' ? 12 : enemy.boss ? 4.2 : 7.5);
      if (enemy.hitFlash > 0) enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
      if (enemy.attackAnim > 0) enemy.attackAnim = Math.max(0, enemy.attackAnim - dt);
      if (enemy.attackCooldown > 0) enemy.attackCooldown -= dt;
      if (enemy.slamCooldown > 0) enemy.slamCooldown -= dt;
      if (enemy.fireCooldown > 0) enemy.fireCooldown -= dt;

      // Горение.
      if (enemy.burnTime > 0) {
        enemy.burnTime -= dt;
        enemy.burnTick -= dt;
        if (enemy.burnTick <= 0) {
          enemy.burnTick = 0.35;
          const burnDmg = Math.max(0.5, enemy.burnDps * 0.35);
          this.applyDamage(enemy, burnDmg, {
            source: 'burn',
            sourceOpId: enemy.burnSourceOpId,
            quiet: true,
          });
          if (enemy.dead) continue;
        }
      }

      // Отбрасывание.
      if (Math.abs(enemy.knockX) > 0.02 || Math.abs(enemy.knockZ) > 0.02) {
        const res = resolveCircle(this.nav, enemy.x + enemy.knockX * dt, enemy.z + enemy.knockZ * dt, enemy.radius);
        enemy.x = res.x;
        enemy.z = res.z;
        const decay = Math.exp(-9 * dt);
        enemy.knockX *= decay;
        enemy.knockZ *= decay;
      }

      let target = enemy.targetOpId ? s.operatives.find((o) => o.id === enemy.targetOpId && !o.downed) : null;
      enemy.retargetTimer -= dt;
      if (!target || enemy.retargetTimer <= 0) {
        target = this.pickEnemyTarget(enemy, living);
        enemy.targetOpId = target ? target.id : null;
        enemy.retargetTimer = 0.55 + this.rng() * 0.4;
      }
      if (!target) continue;

      const dx = target.x - enemy.x;
      const dz = target.z - enemy.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      const dirX = dx / dist;
      const dirZ = dz / dist;

      // Уникальные механики боссов: подкрепления, веер кислоты (Матка) и рывок (Таран).
      if (enemy.boss) {
        // Периодический вызов свиты, чтобы босс не оставался в одиночку в углу.
        if (enemy.summonInterval > 0) {
          enemy.summonTimer -= dt;
          if (enemy.summonTimer <= 0) {
            enemy.summonTimer = enemy.enraged ? enemy.summonInterval * 0.72 : enemy.summonInterval;
            const nonBossAlive = s.enemies.filter((e) => !e.dead && !e.boss).length;
            if (nonBossAlive < 8 && Array.isArray(enemy.summons)) {
              for (const subType of enemy.summons) {
                if (s.enemies.filter((e) => !e.dead).length >= this.maxAlive()) break;
                this.spawnEnemy(subType, false);
                s.waveTotal += 1;
                s.waveRemaining += 1;
              }
            }
          }
        }

        // Чумная Матка: веер из 5 кислотных снарядов.
        if (enemy.barrageCooldown > 0) {
          enemy.barrageTimer -= dt;
          if (enemy.barrageTimer <= 0 && dist <= 17 && hasLos(this.nav, enemy.x, enemy.z, target.x, target.z, 0.4)) {
            enemy.barrageTimer = enemy.enraged ? enemy.barrageCooldown * 0.75 : enemy.barrageCooldown;
            const count = enemy.barrageCount || 5;
            const baseA = Math.atan2(dirX, dirZ);
            const spread = 0.22;
            const speed = 9.0;
            for (let i = 0; i < count; i += 1) {
              const a = baseA + (i - (count - 1) / 2) * spread;
              const vx = Math.sin(a) * speed;
              const vz = Math.cos(a) * speed;
              const proj = {
                id: s.nextId++,
                kind: 'glob',
                x: enemy.x + Math.sin(a) * 1.1,
                z: enemy.z + Math.cos(a) * 1.1,
                vx,
                vz,
                radius: 0.46,
                damage: enemy.projectileDamage || 14,
                ttl: 2.8,
                ownerId: enemy.id,
              };
              s.projectiles.push(proj);
            }
            this.emit('spit', { id: enemy.id, enemyId: enemy.id, fromX: enemy.x, fromZ: enemy.z, toX: target.x, toZ: target.z });
          }
        }

        // Таран: стремительный рывок сквозь позиции отряда.
        if (enemy.chargeCooldown > 0) {
          if (enemy.chargeTime > 0) {
            enemy.chargeTime -= dt;
            enemy.facing = Math.atan2(enemy.chargeDirX, enemy.chargeDirZ);
            this.moveEnemy(enemy, enemy.chargeDirX, enemy.chargeDirZ, enemy.chargeSpeed || 10.5, dt);
            for (const op of s.operatives) {
              if (op.downed) continue;
              const od = Math.hypot(op.x - enemy.x, op.z - enemy.z);
              if (od <= enemy.radius + 0.65 && enemy.attackCooldown <= 0) {
                enemy.attackCooldown = 0.55;
                this.damageOperative(op, enemy.damage * 1.15, { type: 'bossCharge', enemyId: enemy.id });
                if (s.phase === 'defeat') return;
              }
            }
            continue;
          }
          enemy.chargeTimer -= dt;
          if (enemy.chargeTimer <= 0 && dist > 3.6 && dist < 13.5 && hasLos(this.nav, enemy.x, enemy.z, target.x, target.z, 0.5)) {
            enemy.chargeTimer = enemy.enraged ? enemy.chargeCooldown * 0.72 : enemy.chargeCooldown;
            enemy.chargeTime = enemy.chargeDuration || 0.65;
            enemy.chargeDirX = dirX;
            enemy.chargeDirZ = dirZ;
            this.emit('bossWindup', { id: enemy.id, x: enemy.x, z: enemy.z, radius: 2.5 });
          }
        }
      }

      // Замах босса.
      if (enemy.windup > 0) {
        enemy.windup -= dt;
        enemy.facing = Math.atan2(dirX, dirZ);
        if (enemy.windup <= 0) {
          enemy.windup = 0;
          const slam = enemy.slam || { radius: 3.6, cooldown: 4.6 };
          for (const op of s.operatives) {
            if (op.downed) continue;
            const d = Math.hypot(op.x - enemy.x, op.z - enemy.z);
            if (d <= slam.radius + 0.35) {
              const falloff = 1 - 0.35 * Math.min(1, d / slam.radius);
              this.damageOperative(op, (enemy.slamDamage || enemy.damage * 1.2) * falloff, {
                type: 'bossSlam',
                enemyId: enemy.id,
              });
              if (s.phase === 'defeat') return;
            }
          }
          enemy.slamCooldown = slam.cooldown;
          this.emit('bossSlam', { id: enemy.id, x: enemy.x, z: enemy.z, radius: slam.radius });
        }
        continue;
      }

      // Плевун.
      if (enemy.type === 'spitter') {
        const prefer = enemy.preferRange ?? 9.5;
        const minR = enemy.minRange ?? 5.5;
        const los = hasLos(this.nav, enemy.x, enemy.z, target.x, target.z, 0.35);
        enemy.facing = Math.atan2(dirX, dirZ);
        if (los && dist <= prefer + 1.6 && enemy.fireCooldown <= 0) {
          enemy.fireCooldown = enemy.attackRate;
          const speed = enemy.projectileSpeed ?? 8.5;
          const proj = {
            id: s.nextId++,
            kind: 'glob',
            x: enemy.x + dirX * 0.45,
            z: enemy.z + dirZ * 0.45,
            vx: dirX * speed,
            vz: dirZ * speed,
            radius: enemy.projectileRadius ?? 0.42,
            damage: enemy.projectileDamage ?? 10,
            ttl: 3.4,
            ownerId: enemy.id,
          };
          s.projectiles.push(proj);
          this.emit('spit', {
            id: proj.id,
            enemyId: enemy.id,
            fromX: proj.x,
            fromZ: proj.z,
            toX: target.x,
            toZ: target.z,
          });
        }
        let moveX = 0;
        let moveZ = 0;
        if (!los || dist > prefer + 0.8) {
          const flow = this.getFlowFor(enemy, target);
          if (flow) {
            moveX = flow.x;
            moveZ = flow.z;
          } else {
            moveX = dirX;
            moveZ = dirZ;
          }
        } else if (dist < minR) {
          moveX = -dirX;
          moveZ = -dirZ;
        }
        if (moveX !== 0 || moveZ !== 0) this.moveEnemy(enemy, moveX, moveZ, enemy.speed, dt);
        continue;
      }

      // Ближний бой и босс.
      const attackRange = enemy.radius + 0.55 + (enemy.reach ?? 0.65) * 0.55;
      if (enemy.boss && enemy.slam && dist <= enemy.slam.triggerRange && enemy.slamCooldown <= 0) {
        enemy.windup = enemy.slam.windup;
        enemy.windupMax = enemy.slam.windup;
        enemy.facing = Math.atan2(dirX, dirZ);
        this.emit('bossWindup', {
          id: enemy.id,
          x: enemy.x,
          z: enemy.z,
          radius: enemy.slam.radius,
          duration: enemy.slam.windup,
        });
        continue;
      }

      if (dist <= attackRange) {
        enemy.facing = Math.atan2(dirX, dirZ);
        if (enemy.attackCooldown <= 0) {
          enemy.attackCooldown = enemy.attackRate;
          enemy.attackAnim = 0.3;
          this.damageOperative(target, enemy.damage, {
            type: 'melee',
            enemyId: enemy.id,
            enemyType: enemy.type,
          });
          this.emit('enemyAttack', {
            enemyId: enemy.id,
            enemyType: enemy.type,
            targetOpId: target.id,
            x: enemy.x,
            z: enemy.z,
            boss: !!enemy.boss,
          });
          if (s.phase === 'defeat') return;
        }
        continue;
      }

      let mx = 0;
      let mz = 0;
      const flow = this.getFlowFor(enemy, target);
      if (flow) {
        mx = flow.x;
        mz = flow.z;
      } else {
        mx = dirX;
        mz = dirZ;
      }
      const sep = this.enemySeparation(enemy, list);
      mx += sep.x * 0.85;
      mz += sep.z * 0.85;
      const norm = normalize(mx, mz);
      if (norm.len > 0.01) this.moveEnemy(enemy, norm.x, norm.z, enemy.speed, dt);
      enemy.facing = Math.atan2(dirX, dirZ);
    }

    // Вытаскиваем застрявших: двигаться хотели, но сместились меньше чем на треть шага.
    for (const enemy of list) {
      if (enemy.dead || s.phase === 'defeat') continue;
      const target = enemy.targetOpId
        ? s.operatives.find((o) => o.id === enemy.targetOpId && !o.downed)
        : null;
      if (!target) {
        enemy.stuckTime = 0;
        continue;
      }
      const dist = Math.hypot(target.x - enemy.x, target.z - enemy.z);
      let wantsMove = false;
      if (enemy.windup > 0) {
        wantsMove = false;
      } else if (enemy.type === 'spitter') {
        const los = hasLos(this.nav, enemy.x, enemy.z, target.x, target.z, 0.35);
        const prefer = enemy.preferRange ?? 9.5;
        wantsMove = !los || dist > prefer + 0.8;
      } else {
        const attackRange = enemy.radius + 0.55 + (enemy.reach ?? 0.65) * 0.55;
        wantsMove = dist > attackRange;
      }
      const moved = Math.hypot(enemy.x - enemy._startX, enemy.z - enemy._startZ);
      if (wantsMove && moved < enemy.speed * dt * 0.3) {
        enemy.stuckTime += dt;
      } else {
        enemy.stuckTime = Math.max(0, enemy.stuckTime - dt * 2);
      }
      if (enemy.stuckTime > 1.25) {
        const escalate = s.time - (enemy.lastUnstickAt ?? -99) < 5;
        this.unstickEnemy(enemy, target, escalate);
        enemy.lastUnstickAt = s.time;
        enemy.stuckTime = 0;
      }
    }
  }

  // ── Снаряды, турели, подборы ───────────────────────────────────────────────

  updateProjectiles(dt) {
    const s = this.state;
    const keep = [];
    for (const proj of s.projectiles) {
      if (proj.kind === 'glob') {
        proj.x += proj.vx * dt;
        proj.z += proj.vz * dt;
        proj.ttl -= dt;
        let remove = proj.ttl <= 0;
        const b = this.nav.bounds;
        if (proj.x < b.minX + 0.2 || proj.x > b.maxX - 0.2 || proj.z < b.minZ + 0.2 || proj.z > b.maxZ - 0.2) remove = true;
        if (!remove && pointInSolid(this.nav, proj.x, proj.z, 0.12)) {
          remove = true;
          this.emit('spitHit', { x: proj.x, z: proj.z, world: true });
        }
        if (!remove) {
          for (const op of s.operatives) {
            if (op.downed) continue;
            if (Math.hypot(op.x - proj.x, op.z - proj.z) <= proj.radius + 0.45) {
              this.damageOperative(op, proj.damage, { type: 'spit', enemyId: proj.ownerId });
              this.emit('spitHit', { x: proj.x, z: proj.z, opId: op.id });
              remove = true;
              break;
            }
          }
        }
        if (!remove) keep.push(proj);
        if (s.phase === 'defeat') return;
      } else if (proj.kind === 'grenade') {
        proj.t += dt;
        const t = Math.min(1, proj.t / proj.duration);
        proj.x = proj.startX + (proj.targetX - proj.startX) * t;
        proj.z = proj.startZ + (proj.targetZ - proj.startZ) * t;
        proj.y = 1.0 + Math.sin(Math.PI * t) * 2.4;
        if (proj.t >= proj.duration) {
          this.explodeGrenade(proj);
        } else {
          keep.push(proj);
        }
        if (s.phase === 'defeat') return;
      } else {
        keep.push(proj);
      }
    }
    s.projectiles = keep;
  }

  explodeGrenade(proj) {
    const s = this.state;
    const radius = proj.radius;
    for (const enemy of s.enemies.slice()) {
      if (enemy.dead) continue;
      const dx = enemy.x - proj.targetX;
      const dz = enemy.z - proj.targetZ;
      const d = Math.hypot(dx, dz);
      if (d > radius + enemy.radius * 0.65) continue;
      const falloff = Math.max(0.55, 1 - 0.35 * Math.min(1, d / radius));
      const nx = d > 0.01 ? dx / d : 0;
      const nz = d > 0.01 ? dz / d : 1;
      this.applyDamage(enemy, proj.damage * falloff, {
        source: 'ability',
        sourceOpId: proj.sourceOpId,
        dirX: nx,
        dirZ: nz,
        knockback: 2.8,
        byPlayer: proj.sourceOpId === s.activeId,
      });
    }
    this.emit('explosion', { x: proj.targetX, z: proj.targetZ, radius, sourceOpId: proj.sourceOpId });
  }

  updateTurrets(dt) {
    const s = this.state;
    const keep = [];
    for (const turret of s.turrets) {
      turret.timer -= dt;
      if (turret.timer <= 0) {
        this.emit('turretEnd', { x: turret.x, z: turret.z });
        continue;
      }
      turret.fireCooldown -= dt;
      turret.retarget -= dt;
      let target = turret.targetId ? s.enemies.find((e) => e.id === turret.targetId && !e.dead) : null;
      if (target) {
        const d = Math.hypot(target.x - turret.x, target.z - turret.z);
        if (d > turret.range || !hasLos(this.nav, turret.x, turret.z, target.x, target.z, 0.35)) target = null;
      }
      if (!target && turret.retarget <= 0) {
        let best = null;
        let bestD = Infinity;
        for (const enemy of s.enemies) {
          if (enemy.dead) continue;
          const d = Math.hypot(enemy.x - turret.x, enemy.z - turret.z);
          if (d > turret.range) continue;
          if (!hasLos(this.nav, turret.x, turret.z, enemy.x, enemy.z, 0.35)) continue;
          let score = d;
          if (enemy.type === 'spitter') score -= 2.5;
          if (score < bestD) {
            bestD = score;
            best = enemy;
          }
        }
        target = best;
        turret.targetId = target ? target.id : null;
        turret.retarget = 0.16;
      }
      if (target) {
        const dx = target.x - turret.x;
        const dz = target.z - turret.z;
        const dist = Math.hypot(dx, dz) || 0.001;
        turret.facing = Math.atan2(dx, dz);
        if (turret.fireCooldown <= 0) {
          turret.fireCooldown = turret.interval;
          const base = Math.atan2(dx, dz);
          const a = base + (this.rng() - 0.5) * 0.035;
          const ddx = Math.sin(a);
          const ddz = Math.cos(a);
          const world = rayWorld(this.nav, turret.x, turret.z, ddx, ddz, turret.range);
          const maxT = world.hit ? Math.max(0.05, world.t) : turret.range;
          const cands = this.traceEnemies(turret.x, turret.z, ddx, ddz, maxT);
          let endT = maxT;
          let hitEnemy = false;
          let hitEnemyRef = null;
          if (cands.length > 0) {
            const cand = cands[0];
            hitEnemyRef = cand.enemy;
            if (hitEnemyRef && !hitEnemyRef.dead) {
              endT = Math.max(0.1, cand.t);
              hitEnemy = true;
              this.applyDamage(hitEnemyRef, turret.damage, {
                source: 'turret',
                sourceOpId: turret.ownerId,
                dirX: ddx,
                dirZ: ddz,
                knockback: 0.35,
                byPlayer: false,
              });
            }
          }
          this.emit('shot', {
            opId: turret.ownerId,
            weaponId: 'turret',
            source: 'turret',
            fromX: turret.x,
            fromZ: turret.z,
            dirX: ddx,
            dirZ: ddz,
            range: turret.range,
            flame: false,
            rays: [
              {
                toX: turret.x + ddx * endT,
                toZ: turret.z + ddz * endT,
                hit: hitEnemy,
                world: world.hit && !hitEnemy,
              },
            ],
          });
        }
      }
      keep.push(turret);
    }
    s.turrets = keep;
  }

  updatePickups(dt) {
    const s = this.state;
    const active = this.activeOp;
    const keep = [];
    const pickLowestInjured = (list) => {
      let best = null;
      let bestFrac = Infinity;
      for (const o of list) {
        if (o.downed || o.hp >= o.maxHp) continue;
        const frac = o.hp / o.maxHp;
        if (frac < bestFrac) {
          bestFrac = frac;
          best = o;
        }
      }
      return best;
    };
    for (const p of s.pickups) {
      p.ttl -= dt;
      if (p.ttl <= 0) continue;
      let target = null;
      const activeInRadius =
        active && !active.downed && Math.hypot(active.x - p.x, active.z - p.z) <= GAME.pickupRadius;
      if (activeInRadius) {
        if (active.hp < active.maxHp) {
          target = active;
        } else {
          target = pickLowestInjured(s.operatives);
        }
      }
      if (!target) {
        const inRadius = s.operatives.filter(
          (o) => !o.downed && o.hp < o.maxHp && Math.hypot(o.x - p.x, o.z - p.z) <= GAME.pickupRadius,
        );
        target = pickLowestInjured(inRadius);
      }
      if (target) {
        const amount = Math.min(target.maxHp - target.hp, Math.round(target.maxHp * GAME.pickupHealFrac));
        target.hp += amount;
        this.emit('pickup', {
          kind: p.kind,
          opId: target.id,
          x: p.x,
          z: p.z,
          amount: Math.round(amount),
        });
        continue;
      }
      keep.push(p);
    }
    s.pickups = keep;
  }

  cleanupDead() {
    const s = this.state;
    if (s.enemies.some((e) => e.dead)) s.enemies = s.enemies.filter((e) => !e.dead);
    if (s.boss && s.boss.dead) s.boss = null;
  }

  updateWaveState() {
    const s = this.state;
    const alive = s.enemies.filter((e) => !e.dead).length;
    s.waveAlive = alive;
    s.waveRemaining = s.pending.length + (s.deferredBoss ? 1 : 0) + alive;
  }

  // ── Способности ────────────────────────────────────────────────────────────

  useAbility() {
    return this.useAbilityFor(this.activeOp, this.state.lastAimX, this.state.lastAimZ);
  }

  useAbilityFor(op, targetAimX, targetAimZ) {
    const s = this.state;
    if (!op || op.downed) return { ok: false, reason: 'downed' };
    if (s.phase !== 'wave') return { ok: false, reason: 'phase' };
    if (op.abilityCooldown > 0) return { ok: false, reason: 'cooldown', remaining: op.abilityCooldown };
    const ability = op.def.ability;
    if (ability.id === 'medkit' && !s.operatives.some((o) => o.downed || o.hp < o.maxHp)) {
      return { ok: false, reason: 'full' };
    }
    const tuning = ABILITY_TUNING[ability.id];
    const power = abilityPower(op, op.upgrades);
    const maxCd = abilityCooldown(op.def, op.upgrades);
    op.abilityCooldown = maxCd;

    const aimX = Number.isFinite(targetAimX) ? targetAimX : s.lastAimX;
    const aimZ = Number.isFinite(targetAimZ) ? targetAimZ : s.lastAimZ;
    const aimDx = aimX - op.x;
    const aimDz = aimZ - op.z;
    const aimLen = Math.hypot(aimDx, aimDz);
    let dx = aimLen > 0.4 ? aimDx / aimLen : op.aimDirX;
    let dz = aimLen > 0.4 ? aimDz / aimLen : op.aimDirZ;
    const dl = Math.hypot(dx, dz);
    if (dl < 0.01) {
      dx = 0;
      dz = -1;
    } else {
      dx /= dl;
      dz /= dl;
    }
    const b = this.nav.bounds;

    if (ability.id === 'grenade') {
      const dist = clamp(aimLen > 0.4 ? aimLen : 6, 1.5, tuning.maxRange);
      const tx = clamp(op.x + dx * dist, b.minX + 0.5, b.maxX - 0.5);
      const tz = clamp(op.z + dz * dist, b.minZ + 0.5, b.maxZ - 0.5);
      s.projectiles.push({
        id: s.nextId++,
        kind: 'grenade',
        startX: op.x,
        startZ: op.z,
        targetX: tx,
        targetZ: tz,
        x: op.x,
        z: op.z,
        y: 1.0,
        t: 0,
        duration: tuning.flightTime,
        radius: tuning.radius,
        damage: tuning.damage * power,
        sourceOpId: op.id,
      });
      this.emit('ability', {
        opId: op.id,
        abilityId: 'grenade',
        x: tx,
        z: tz,
        fromX: op.x,
        fromZ: op.z,
        cooldown: maxCd,
      });
      return { ok: true, abilityId: 'grenade' };
    }

    if (ability.id === 'medkit') {
      const targets = [];
      const revived = [];
      for (const ally of s.operatives) {
        if (ally.downed) {
          const frac = Math.min(0.7, tuning.reviveFrac * power);
          this.reviveOperative(ally, 'medkit', frac);
          revived.push(ally.id);
        } else {
          const before = ally.hp;
          ally.hp = Math.min(ally.maxHp, Math.round(ally.hp + ally.maxHp * tuning.healFrac * power));
          if (ally.hp > before) targets.push({ opId: ally.id, x: ally.x, z: ally.z, amount: ally.hp - before });
        }
      }
      this.emit('ability', {
        opId: op.id,
        abilityId: 'medkit',
        x: op.x,
        z: op.z,
        cooldown: maxCd,
        targets,
        revived,
      });
      this.emit('heal', { opId: op.id, targets, revived, x: op.x, z: op.z });
      return { ok: true, abilityId: 'medkit' };
    }

    if (ability.id === 'turret') {
      const dist = clamp(aimLen > 0.4 ? aimLen : 2.5, 0.8, tuning.maxDist);
      let tx = clamp(op.x + dx * dist, b.minX + 0.8, b.maxX - 0.8);
      let tz = clamp(op.z + dz * dist, b.minZ + 0.8, b.maxZ - 0.8);
      if (!pointFree(this.nav, tx, tz, 0.7)) {
        const res = resolveCircle(this.nav, tx, tz, 0.7);
        tx = res.x;
        tz = res.z;
      }
      for (const old of s.turrets) this.emit('turretEnd', { x: old.x, z: old.z });
      s.turrets = [];
      const damage = tuning.damage * power * op.def.turretMult * (1 + 0.1 * op.upgrades.damage) * (1 + 0.08 * s.shelter.weapons);
      const turret = {
        id: s.nextId++,
        x: tx,
        z: tz,
        ownerId: op.id,
        timer: tuning.duration,
        maxTimer: tuning.duration,
        range: tuning.range,
        damage,
        interval: tuning.fireInterval,
        fireCooldown: 0.18,
        retarget: 0,
        targetId: null,
        facing: Math.atan2(dx, dz),
      };
      s.turrets.push(turret);
      this.emit('ability', {
        opId: op.id,
        abilityId: 'turret',
        x: tx,
        z: tz,
        cooldown: maxCd,
      });
      this.emit('turretPlace', { x: tx, z: tz, opId: op.id });
      return { ok: true, abilityId: 'turret' };
    }

    if (ability.id === 'rail') {
      const world = rayWorld(this.nav, op.x, op.z, dx, dz, tuning.range);
      const maxT = world.hit ? Math.max(0.2, world.t) : tuning.range;
      const candidates = [];
      for (const enemy of s.enemies) {
        if (enemy.dead) continue;
        const rx = enemy.x - op.x;
        const rz = enemy.z - op.z;
        const t = rx * dx + rz * dz;
        if (t < -0.2 || t > maxT + enemy.radius) continue;
        const perp = Math.abs(rx * dz - rz * dx);
        if (perp > tuning.halfWidth + enemy.radius * 0.55) continue;
        candidates.push({ enemy, t: Math.max(0, t) });
      }
      candidates.sort((a, b2) => a.t - b2.t);
      const hits = [];
      const endT = maxT;
      for (const cand of candidates) {
        const enemy = cand.enemy;
        if (enemy.dead) continue;
        this.applyDamage(enemy, tuning.damage * power, {
          source: 'ability',
          sourceOpId: op.id,
          dirX: dx,
          dirZ: dz,
          knockback: tuning.knockback,
          byPlayer: true,
        });
        hits.push({ enemyId: enemy.id, x: enemy.x, z: enemy.z, killed: enemy.dead });
      }
      const toX = op.x + dx * endT;
      const toZ = op.z + dz * endT;
      this.emit('ability', {
        opId: op.id,
        abilityId: 'rail',
        x: toX,
        z: toZ,
        fromX: op.x,
        fromZ: op.z,
        cooldown: maxCd,
      });
      this.emit('rail', {
        opId: op.id,
        fromX: op.x,
        fromZ: op.z,
        toX,
        toZ,
        dirX: dx,
        dirZ: dz,
        hits,
        world: world.hit && endT >= maxT - 0.05,
      });
      return { ok: true, abilityId: 'rail' };
    }

    return { ok: false, reason: 'unknown' };
  }

  // ── Управление отрядом ─────────────────────────────────────────────────────

  selectOperative(idOrIndex, auto = false) {
    const s = this.state;
    if (s.phase !== 'prep' && s.phase !== 'wave' && s.phase !== 'hq') return false;
    let op = null;
    if (typeof idOrIndex === 'number') op = s.operatives[idOrIndex];
    else op = s.operatives.find((o) => o.id === idOrIndex);
    if (!op || op.downed) return false;
    if (s.activeId === op.id) return true;
    s.activeId = op.id;
    s.revive = null;
    this.emit('switch', { opId: op.id, auto });
    return true;
  }

  cycleOperative(dir = 1) {
    const s = this.state;
    if (s.phase !== 'prep' && s.phase !== 'wave') return false;
    const idx = s.operatives.findIndex((o) => o.id === s.activeId);
    for (let k = 1; k <= s.operatives.length; k += 1) {
      const cand = s.operatives[(idx + ((k * dir) % s.operatives.length) + s.operatives.length) % s.operatives.length];
      if (!cand.downed) {
        if (cand.id === s.activeId) return false;
        return this.selectOperative(cand.id, false);
      }
    }
    return false;
  }

  toggleHold() {
    const s = this.state;
    if (s.phase !== 'prep' && s.phase !== 'wave') return false;
    s.holdPosition = !s.holdPosition;
    this.emit('hold', { hold: s.holdPosition });
    return s.holdPosition;
  }

  // ── Полевой штаб ───────────────────────────────────────────────────────────

  upgradeOperative(opId, statId) {
    const s = this.state;
    if (s.phase !== 'hq') return { ok: false, reason: 'phase' };
    const op = this.getOp(opId);
    const def = OP_UPGRADES_BY_ID[statId];
    if (!op || !def) return { ok: false, reason: 'unknown' };
    const level = op.upgrades[statId];
    if (level >= def.max) return { ok: false, reason: 'max' };
    const cost = upgradeCost(statId, level);
    if (cost == null) return { ok: false, reason: 'max' };
    if (s.scrap < cost) return { ok: false, reason: 'scrap', cost };
    s.scrap -= cost;
    const oldMax = op.maxHp;
    op.upgrades[statId] = level + 1;
    const newMax = operativeMaxHp(op.def, op.upgrades, s.shelter);
    op.maxHp = newMax;
    if (!op.downed) op.hp = Math.min(newMax, op.hp + Math.max(0, newMax - oldMax));
    this.emit('purchase', {
      kind: 'operative',
      opId,
      statId,
      level: level + 1,
      cost,
      scrap: s.scrap,
    });
    return { ok: true, level: level + 1, cost, scrap: s.scrap };
  }

  upgradeShelter(id) {
    const s = this.state;
    if (s.phase !== 'hq') return { ok: false, reason: 'phase' };
    const def = SHELTER_UPGRADES_BY_ID[id];
    if (!def) return { ok: false, reason: 'unknown' };
    const level = s.shelter[id];
    if (level >= def.max) return { ok: false, reason: 'max' };
    const cost = shelterUpgradeCost(id, level);
    if (cost == null) return { ok: false, reason: 'max' };
    if (s.scrap < cost) return { ok: false, reason: 'scrap', cost };
    s.scrap -= cost;
    const beforeMax = new Map(s.operatives.map((op) => [op.id, op.maxHp]));
    s.shelter[id] = level + 1;
    if (id === 'armor') {
      for (const op of s.operatives) {
        const oldMax = beforeMax.get(op.id);
        const newMax = operativeMaxHp(op.def, op.upgrades, s.shelter);
        op.maxHp = newMax;
        if (!op.downed) op.hp = Math.min(newMax, op.hp + Math.max(0, newMax - oldMax));
      }
    }
    this.emit('purchase', {
      kind: 'shelter',
      id,
      level: level + 1,
      cost,
      scrap: s.scrap,
    });
    return { ok: true, level: level + 1, cost, scrap: s.scrap };
  }

  acquireOrEquip(weaponId, opId) {
    const s = this.state;
    if (s.phase !== 'hq') return { ok: false, reason: 'phase' };
    const weapon = WEAPONS_BY_ID[weaponId];
    const op = this.getOp(opId);
    if (!weapon || !op) return { ok: false, reason: 'unknown' };
    let bought = false;
    let cost = 0;
    if (!s.weaponsOwned.includes(weaponId)) {
      if (s.scrap < weapon.price) return { ok: false, reason: 'scrap', cost: weapon.price };
      cost = weapon.price;
      s.scrap -= cost;
      s.weaponsOwned.push(weaponId);
      bought = true;
      this.emit('purchase', {
        kind: 'weapon',
        id: weaponId,
        weaponId,
        opId,
        cost,
        scrap: s.scrap,
      });
    }
    const alreadyEquipped = op.weaponId === weaponId;
    if (!alreadyEquipped) {
      op.weaponId = weaponId;
      op.ammo = weapon.mag;
      op.reloading = false;
      op.reloadTimer = 0;
      op.fireCooldown = 0;
      this.emit('equip', { opId, weaponId });
    }
    return { ok: true, bought, cost, alreadyEquipped, scrap: s.scrap };
  }

  describeOperative(opId) {
    const s = this.state;
    const op = this.getOp(opId);
    if (!op) return null;
    const weapon = WEAPONS_BY_ID[op.weaponId];
    return {
      id: op.id,
      callsign: op.def.callsign,
      role: op.def.role,
      classTag: op.def.classTag,
      passive: op.def.passive,
      color: op.def.color,
      hp: op.hp,
      maxHp: op.maxHp,
      downed: op.downed,
      upgrades: { ...op.upgrades },
      weaponId: op.weaponId,
      weaponName: weapon.name,
      ammo: op.ammo,
      mag: weapon.mag,
      reloading: op.reloading,
      reloadTime: weaponReloadTime(weapon, op.def, op.upgrades),
      damage: weaponDamage(op.def, weapon, op.upgrades, s.shelter),
      damageMult: operativeDamageMult(op.def, op.upgrades, s.shelter),
      range: effectiveRange(op.def, weapon),
      abilityId: op.def.ability.id,
      abilityName: op.def.ability.name,
      abilityCooldown: op.abilityCooldown,
      abilityMaxCooldown: abilityCooldown(op.def, op.upgrades),
      abilityPower: abilityPower(op.def, op.upgrades),
    };
  }

  exportSave() {
    const s = this.state;
    const isHq = s.phase === 'hq' || s.phase === 'intermission';
    return {
      v: 1,
      levelId: s.levelId,
      seed: s.seed,
      phase: isHq ? 'hq' : 'prep',
      wave: isHq ? s.wave : Math.max(0, s.wave - (s.phase === 'wave' ? 1 : 0)),
      displayWave: Math.max(1, s.wave || 1),
      time: Math.round(s.time * 10) / 10,
      scrap: s.scrap,
      totalScrapEarned: s.totalScrapEarned,
      kills: s.kills,
      bossKills: s.bossKills,
      damageDealt: Math.round(s.damageDealt),
      shotsFired: s.shotsFired,
      activeId: s.activeId,
      holdPosition: !!s.holdPosition,
      weaponsOwned: [...s.weaponsOwned],
      shelter: { ...s.shelter },
      operatives: s.operatives.map((o) => ({
        id: o.id,
        hp: Math.round(o.hp),
        downed: !!o.downed,
        weaponId: o.weaponId,
        upgrades: { ...o.upgrades },
      })),
    };
  }

  loadSave(data) {
    if (!data || typeof data !== 'object') return false;
    this.startRun({ seed: Number.isFinite(data.seed) ? data.seed >>> 0 : this.seed });
    const s = this.state;
    const owned = Array.isArray(data.weaponsOwned)
      ? data.weaponsOwned.filter((id) => !!WEAPONS_BY_ID[id])
      : ['pistol'];
    if (!owned.includes('pistol')) owned.unshift('pistol');
    s.weaponsOwned = [...new Set(owned)];
    s.shelter = {
      medbay: clamp(Number(data.shelter?.medbay) || 0, 0, GAME.shelterMaxLevel),
      armor: clamp(Number(data.shelter?.armor) || 0, 0, GAME.shelterMaxLevel),
      weapons: clamp(Number(data.shelter?.weapons) || 0, 0, GAME.shelterMaxLevel),
    };
    const savedOps = new Map((Array.isArray(data.operatives) ? data.operatives : []).map((o) => [o.id, o]));
    for (const op of s.operatives) {
      const saved = savedOps.get(op.id);
      if (saved) {
        op.upgrades = {
          damage: clamp(Number(saved.upgrades?.damage) || 0, 0, GAME.upgradeMaxLevel),
          armor: clamp(Number(saved.upgrades?.armor) || 0, 0, GAME.upgradeMaxLevel),
          reload: clamp(Number(saved.upgrades?.reload) || 0, 0, GAME.upgradeMaxLevel),
          ability: clamp(Number(saved.upgrades?.ability) || 0, 0, GAME.upgradeMaxLevel),
        };
        op.weaponId = WEAPONS_BY_ID[saved.weaponId] && s.weaponsOwned.includes(saved.weaponId) ? saved.weaponId : 'pistol';
        op.maxHp = operativeMaxHp(op.def, op.upgrades, s.shelter);
        op.downed = data.phase === 'hq' ? false : !!saved.downed;
        const rawHp = Number.isFinite(saved.hp) ? saved.hp : op.maxHp;
        op.hp = op.downed ? 0 : clamp(Math.round(rawHp), 1, op.maxHp);
      } else {
        op.maxHp = operativeMaxHp(op.def, op.upgrades, s.shelter);
        op.hp = op.maxHp;
      }
      const w = WEAPONS_BY_ID[op.weaponId];
      op.ammo = w.mag;
      op.reloading = false;
      op.reloadTimer = 0;
      op.fireCooldown = 0;
      op.abilityCooldown = 0;
    }
    if (s.operatives.every((o) => o.downed)) {
      s.operatives[0].downed = false;
      s.operatives[0].hp = Math.max(1, Math.round(s.operatives[0].maxHp * GAME.downedHealFrac));
    }
    const active = s.operatives.find((o) => o.id === data.activeId && !o.downed) || s.operatives.find((o) => !o.downed);
    s.activeId = active ? active.id : s.operatives[0].id;
    s.holdPosition = !!data.holdPosition;
    s.wave = Math.max(0, Math.floor(Number(data.wave) || 0));
    s.phase = data.phase === 'hq' ? 'hq' : 'prep';
    s.prepTimer = s.phase === 'prep' ? GAME.prepTimeNext : 0;
    s.time = Math.max(0, Number(data.time) || 0);
    s.scrap = Math.max(0, Math.floor(Number(data.scrap) || 0));
    s.totalScrapEarned = Math.max(s.scrap, Math.floor(Number(data.totalScrapEarned) || 0));
    s.kills = Math.max(0, Math.floor(Number(data.kills) || 0));
    s.bossKills = Math.max(0, Math.floor(Number(data.bossKills) || 0));
    s.damageDealt = Math.max(0, Number(data.damageDealt) || 0);
    s.shotsFired = Math.max(0, Math.floor(Number(data.shotsFired) || 0));
    this.events = [];
    return true;
  }

  // Компактный снимок для отладки, e2e-бота и внешних проверок.
  getSnapshot() {
    const s = this.state;
    const living = s.operatives.filter((o) => !o.downed);
    return {
      levelId: s.levelId,
      phase: s.phase,
      wave: s.wave,
      prepTimer: s.prepTimer,
      time: s.time,
      scrap: s.scrap,
      totalScrapEarned: s.totalScrapEarned,
      kills: s.kills,
      bossKills: s.bossKills,
      activeId: s.activeId,
      holdPosition: s.holdPosition,
      waveRemaining: s.waveRemaining,
      waveTotal: s.waveTotal,
      waveAlive: s.waveAlive,
      boss: s.boss && !s.boss.dead ? { id: s.boss.id, x: s.boss.x, z: s.boss.z, hp: s.boss.hp, maxHp: s.boss.maxHp, windup: s.boss.windup, windupMax: s.boss.windupMax } : null,
      revive: s.revive,
      reviveCandidate: s.reviveCandidate,
      weaponsOwned: [...s.weaponsOwned],
      shelter: { ...s.shelter },
      operatives: s.operatives.map((o) => ({
        id: o.id,
        callsign: o.def.callsign,
        x: o.x,
        z: o.z,
        hp: o.hp,
        maxHp: o.maxHp,
        downed: o.downed,
        weaponId: o.weaponId,
        ammo: o.ammo,
        reloading: o.reloading,
        abilityCooldown: o.abilityCooldown,
      })),
      enemies: s.enemies.filter((e) => !e.dead).map((e) => ({
        id: e.id,
        type: e.type,
        x: e.x,
        z: e.z,
        hp: e.hp,
        maxHp: e.maxHp,
        boss: !!e.boss,
        radius: e.radius,
        windup: e.windup,
      })),
      pickups: s.pickups.map((p) => ({ id: p.id, kind: p.kind, x: p.x, z: p.z })),
      turrets: s.turrets.map((t) => ({ id: t.id, x: t.x, z: t.z, timer: t.timer })),
    };
  }
}

export { OP_RADIUS };
