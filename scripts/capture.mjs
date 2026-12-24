#!/usr/bin/env node
// Постановочные кадры для документации: ближний бой и босс крупным планом.
// Использует реальный рендер и логику игры; враги расставлены отладочными хуками.
// Запуск: npm run capture   (сервер на 127.0.0.1:4173 должен быть запущен; при отсутствии поднимется сам)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.E2E_URL || 'http://127.0.0.1:4173/';
const OUT = path.join(root, 'docs', 'screenshots', 'showcase');
const CHROME =
  process.env.CHROME_PATH ||
  (process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : process.platform === 'win32'
      ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
      : '/usr/bin/google-chrome');
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

async function up() {
  try {
    const r = await fetch(BASE, { signal: AbortSignal.timeout(1000) });
    return r.ok;
  } catch {
    return false;
  }
}

let child = null;
async function ensureServer() {
  if (await up()) return;
  child = spawn('npm', ['run', 'dev'], { cwd: root, stdio: 'ignore' });
  for (let i = 0; i < 60; i += 1) {
    await sleep(400);
    if (await up()) return;
  }
  throw new Error('dev-сервер не поднялся');
}

async function openPage(browser, errors) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__BP__?.mode === 'menu');
  await page.waitForFunction(() => document.getElementById('loading-screen').classList.contains('hidden'));
  await page.waitForTimeout(500);
  await page.locator('#start-btn').click();
  await page.waitForFunction(() => window.__BP__?.mode === 'game');
  await page.waitForTimeout(600);
  return page;
}

async function heal(page) {
  await page.evaluate(() => {
    const sim = window.__BP__.sim;
    for (const o of sim.state.operatives) {
      if (!o.downed) {
        o.hp = o.maxHp;
        o.hitFlash = 0;
      }
    }
  });
}

async function captureCombat(browser, errors) {
  const page = await openPage(browser, errors);
  await page.evaluate(() => window.__BP__.jumpToWave(4));
  await page.waitForTimeout(2400); // баннер волны гаснет
  await page.evaluate(() => {
    const sim = window.__BP__.sim;
    const a = sim.activeOp;
    sim.state.enemies.length = 0;
    sim.state.pending = ['walker'];
    sim.state.deferredBoss = null;
    sim.state.nextSpawnAt = 1e9;
    for (const o of sim.state.operatives) o.fireCooldown = 0;
    const defs = [
      ['brute', a.x - 1.4, a.z - 6.6],
      ['walker', a.x + 2.2, a.z - 5.4],
      ['runner', a.x - 4.8, a.z - 4.0],
      ['runner', a.x + 4.6, a.z - 4.4],
      ['spitter', a.x + 0.2, a.z - 7.8],
      ['walker', a.x - 0.4, a.z - 5.2],
    ];
    for (const [type, x, z] of defs) {
      const e = sim.spawnEnemy(type, false);
      e.x = x;
      e.z = z;
      e.hp = e.maxHp * 2.2;
      e.maxHp = e.hp;
      e.targetOpId = null;
      e.retargetTimer = 0;
    }
    sim.drainEvents();
  });
  // Стреляем по ближайшему врагу, подлечиваем отряд для кадра.
  const box = await page.evaluate(() => {
    const sim = window.__BP__.sim;
    const a = sim.activeOp;
    const e = sim.state.enemies
      .filter((x) => !x.dead)
      .sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z))[0];
    return window.__BP__.worldToScreen(e.x, 0.9, e.z);
  });
  await page.mouse.move(clamp(box.x, 40, 1400), clamp(box.y, 90, 800));
  await page.mouse.down();
  for (let i = 0; i < 5; i += 1) {
    await sleep(130);
    await heal(page);
    const pt = await page.evaluate(() => {
      const sim = window.__BP__.sim;
      const a = sim.activeOp;
      const e = sim.state.enemies
        .filter((x) => !x.dead)
        .sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z))[0];
      return e ? window.__BP__.worldToScreen(e.x, 0.9, e.z) : null;
    });
    if (pt) await page.mouse.move(clamp(pt.x, 40, 1400), clamp(pt.y, 90, 800));
  }
  await heal(page);
  await page.screenshot({ path: path.join(OUT, 'combat.png') });
  await page.mouse.up();
  await page.close();
}

async function captureBoss(browser, errors) {
  const page = await openPage(browser, errors);
  await page.evaluate(() => window.__BP__.jumpToWave(5));
  await page.waitForFunction(() => window.__BP__.sim.state.boss && window.__BP__.sim.state.boss.hp > 0, {
    timeout: 8000,
  });
  // Пока висит баннер «МЯСНИК», держим босса вдали и лечим отряд.
  for (let i = 0; i < 28; i += 1) {
    await page.evaluate(() => {
      const sim = window.__BP__.sim;
      const a = sim.activeOp;
      sim.state.pending = ['walker'];
      sim.state.nextSpawnAt = 1e9;
      sim.state.deferredBoss = null;
      const boss = sim.state.boss;
      if (boss) {
        boss.x = a.x;
        boss.z = a.z - 9;
        boss.windup = 0;
        boss.slamCooldown = 1.5;
      }
      sim.state.enemies = sim.state.enemies.filter((e) => e.type === 'boss' || e.dead);
      for (const o of sim.state.operatives) {
        if (!o.downed) o.hp = o.maxHp;
        o.fireCooldown = 1e9;
      }
    });
    await sleep(100);
  }
  // Расставляем босса и свиту в зоне видимости.
  await page.evaluate(() => {
    const sim = window.__BP__.sim;
    const a = sim.activeOp;
    sim.state.enemies.length = 0;
    sim.state.pending = ['walker'];
    sim.state.deferredBoss = null;
    sim.state.nextSpawnAt = 1e9;
    for (const o of sim.state.operatives) {
      if (!o.downed) o.hp = o.maxHp;
      o.fireCooldown = 1e9;
    }
    const boss = sim.spawnEnemy('boss', true);
    boss.x = a.x + 0.5;
    boss.z = a.z - 4.5;
    boss.hp = boss.maxHp;
    boss.slamCooldown = 0;
    boss.windup = 0;
    boss.targetOpId = a.id;
    boss.retargetTimer = 999;
    for (const [type, x, z] of [
      ['brute', a.x - 2.9, a.z - 3.9],
      ['walker', a.x + 3.3, a.z - 3.0],
      ['walker', a.x - 4.0, a.z - 2.2],
      ['spitter', a.x + 4.6, a.z - 5.0],
    ]) {
      const e = sim.spawnEnemy(type, false);
      e.x = x;
      e.z = z;
      e.targetOpId = a.id;
      e.retargetTimer = 999;
    }
    sim.drainEvents();
    window.__BP__.ui.clearBanner();
  });
  await page.mouse.move(740, 420);
  await page.waitForTimeout(330);
  await heal(page);
  await page.screenshot({ path: path.join(OUT, 'boss-telegraph.png') });
  await page.waitForTimeout(270);
  await heal(page);
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(OUT, 'boss-slam.png') });
  await page.close();
}

async function main() {
  await ensureServer();
  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist'],
  });
  const errors = [];
  try {
    await captureCombat(browser, errors);
    await captureBoss(browser, errors);
    console.log('Кадры сохранены в', path.relative(root, OUT));
    if (errors.length) {
      console.error('Ошибки при съёмке:', errors.join('\n'));
      process.exitCode = 1;
    }
  } finally {
    await browser.close().catch(() => {});
    if (child && !child.killed) child.kill('SIGTERM');
  }
}

main().catch((e) => {
  console.error(e);
  if (child && !child.killed) child.kill('SIGTERM');
  process.exit(1);
});
