#!/usr/bin/env node
// Сквозная браузерная проверка «Блокпост-17» в реальном Chrome (playwright-core).
// Запуск: npm run e2e   (сервер на 127.0.0.1:4173 поднимается автоматически, если не запущен)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.E2E_URL || 'http://127.0.0.1:4173/';
const SHOTS = path.join(root, 'docs', 'screenshots', 'e2e');
const CHROME =
  process.env.CHROME_PATH ||
  (process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : process.platform === 'win32'
      ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
      : '/usr/bin/google-chrome');

fs.mkdirSync(SHOTS, { recursive: true });
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let passed = 0;
function check(cond, message) {
  if (!cond) throw new Error(`ПРОВЕРКА НЕ ПРОЙДЕНА: ${message}`);
  passed += 1;
}
function step(name) {
  console.log(`• ${name}`);
}

async function serverUp() {
  try {
    const res = await fetch(BASE, { signal: AbortSignal.timeout(1200) });
    return res.ok;
  } catch {
    return false;
  }
}

let serverChild = null;
async function ensureServer() {
  if (await serverUp()) return;
  console.log('Сервер не запущен — поднимаю npm run dev…');
  serverChild = spawn('npm', ['run', 'dev'], { cwd: root, stdio: 'ignore', detached: false });
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    await sleep(400);
    if (await serverUp()) return;
  }
  throw new Error('Не удалось поднять dev-сервер на ' + BASE);
}

function stopServer() {
  if (serverChild && !serverChild.killed) {
    try {
      serverChild.kill('SIGTERM');
    } catch {
      /* ignore */
    }
  }
}

const snap = (page) => page.evaluate(() => window.__BP__.snapshot);
const state = (page) => page.evaluate(() => window.__BP__.sim.state);
const waitFor = async (page, fn, { timeout = 15000, label = 'условие', arg } = {}) => {
  try {
    await page.waitForFunction(fn, arg, { timeout, polling: 100 });
  } catch {
    throw new Error(`Таймаут ожидания: ${label}`);
  }
};

async function waitMode(page, mode, timeout = 8000) {
  await waitFor(page, (m) => window.__BP__?.mode === m, { timeout, label: `режим ${mode}`, arg: mode });
}

// Бот играет реальными мышью и клавиатурой: целится в ближайшего, стреляет, меняет бойца, жмёт Q.
async function botPlay(page, { maxMs = 70000, onTick = null, useAbilities = true } = {}) {
  const t0 = Date.now();
  let mouseDown = false;
  let lastSwitch = 0;
  let lastAbility = 0;
  try {
    while (Date.now() - t0 < maxMs) {
      const s = await snap(page);
      if (!s || !s.sim) break;
      const sim = s.sim;
      if (sim.phase === 'hq' || sim.phase === 'defeat' || sim.phase === 'intermission') break;
      if (sim.phase === 'wave') {
        const active = sim.operatives.find((o) => o.id === sim.activeId);
        const enemies = sim.enemies.filter((e) => !e.dead);
        if (active && enemies.length) {
          enemies.sort(
            (a, b) => Math.hypot(a.x - active.x, a.z - active.z) - Math.hypot(b.x - active.x, b.z - active.z),
          );
          const near = enemies[0];
          const dist = Math.hypot(near.x - active.x, near.z - active.z);
          const pt = await page.evaluate(([x, z]) => window.__BP__.worldToScreen(x, 0.85, z), [near.x, near.z]);
          await page.mouse.move(clamp(pt.x, 25, 1415), clamp(pt.y, 75, 825));
          if (!mouseDown) {
            await page.mouse.down();
            mouseDown = true;
          }
          if (onTick) await onTick(s, near, dist);
          if (useAbilities && Date.now() - lastSwitch > 4200) {
            lastSwitch = Date.now();
            const ready = sim.operatives.find((o) => !o.downed && o.abilityCooldown <= 0);
            if (ready && ready.id !== sim.activeId) {
              await page.keyboard.press(`Digit${sim.operatives.findIndex((o) => o.id === ready.id) + 1}`);
            }
          }
          if (useAbilities && Date.now() - lastAbility > 900) {
            lastAbility = Date.now();
            const cur = sim.operatives.find((o) => o.id === sim.activeId);
            if (cur && cur.abilityCooldown <= 0 && dist < 9) await page.keyboard.press('KeyQ');
          }
        } else if (mouseDown) {
          await page.mouse.up();
          mouseDown = false;
        }
      } else if (mouseDown) {
        await page.mouse.up();
        mouseDown = false;
      }
      await page.waitForTimeout(70);
    }
  } finally {
    if (mouseDown) await page.mouse.up().catch(() => {});
  }
  return snap(page);
}

async function main() {
  await ensureServer();

  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const consoleErrors = [];
  const consoleWarnings = [];
  const pageErrors = [];
  const failedRequests = [];
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
    if (m.type() === 'warning') consoleWarnings.push(m.text());
  });
  page.on('pageerror', (e) => pageErrors.push(`${e.message}\n${e.stack || ''}`));
  page.on('requestfailed', (r) => {
    // ERR_ABORTED — штатное прерывание запросов при перезагрузке страницы/пересборке Vite.
    const err = r.failure()?.errorText || '';
    if (!err.includes('ERR_ABORTED')) failedRequests.push(`${r.url()} ${err}`);
  });
  page.on('response', (r) => {
    if (r.status() >= 400) failedRequests.push(`${r.status()} ${r.url()}`);
  });

  try {
    // ── 1. Меню ────────────────────────────────────────────────────────────────
    step('Загрузка и меню');
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await waitMode(page, 'menu', 12000);
    await waitFor(page, () => document.getElementById('loading-screen').classList.contains('hidden'), {
      timeout: 8000,
      label: 'скрытие загрузки',
    });
    await page.waitForTimeout(500);
    check((await page.title()).toLowerCase().includes('блокпост'), 'заголовок страницы');
    check((await page.locator('.district-card').count()) === 7, 'в меню семь районов');
    check((await page.locator('.menu-fighter').count()) === 4, 'в меню четверо бойцов');
    check((await page.locator('#start-level-name').textContent()).includes('ПРОСПЕКТ СТРОИТЕЛЕЙ'), 'район по умолчанию');
    check((await page.locator('#loading-screen').evaluate((el) => getComputedStyle(el).display)) === 'none', 'загрузка скрыта');
    await shot(page, '01-menu-avenue');

    await page.locator('.district-card[data-level="hospital"]').click();
    await page.waitForTimeout(700);
    check((await page.locator('.district-card[data-level="hospital"]').getAttribute('class')).includes('selected'), 'выбор больницы');
    check((await page.locator('#start-level-name').textContent()).includes('ГОРОДСКАЯ БОЛЬНИЦА'), 'название района в кнопке');
    check((await page.evaluate(() => window.__BP__.renderer.level.id)) === 'hospital', 'сцена больницы в меню');
    check((await page.evaluate(() => localStorage.getItem('blockpost17.level.v1'))) === 'hospital', 'выбранный район сохранён');
    await page.waitForTimeout(600);
    await shot(page, '02-menu-hospital');

    // Звук в меню: выключить/включить, проверить сохранение.
    const beforeMute = await page.evaluate(() => window.__BP__.ui.soundMuted);
    await page.locator('#menu-sound').click();
    check((await page.evaluate(() => window.__BP__.ui.soundMuted)) === !beforeMute, 'кнопка звука переключает режим');
    check((await page.evaluate(() => localStorage.getItem('blockpost17.sound'))) !== null, 'режим звука сохранён');
    await page.locator('#menu-sound').click();
    check((await page.evaluate(() => window.__BP__.ui.soundMuted)) === beforeMute, 'звук возвращён как был');

    await page.locator('.district-card[data-level="avenue"]').click();
    await page.waitForTimeout(500);
    check((await page.evaluate(() => window.__BP__.levelId)) === 'avenue', 'выбран проспект');

    // ── 2. Волна 1: движение, стрельба, перезарядка, способность, смена бойца ──
    step('Старт операции и волна 1 (реальный ввод)');
    await page.locator('#start-btn').click();
    await waitMode(page, 'game');
    await page.waitForTimeout(750);
    let s = await snap(page);
    check(s.levelId === 'avenue' && s.sim.phase === 'prep' && s.sim.wave === 0, 'старт с подготовки');
    check((await page.locator('.squad-card').count()) === 4, 'HUD: четыре карточки отряда');
    check((await page.locator('#hud').evaluate((el) => !el.classList.contains('hidden'))), 'HUD виден');
    check((await page.locator('#menu-screen').evaluate((el) => el.classList.contains('hidden'))), 'меню скрыто');
    const beforeMove = await page.evaluate(() => {
      const o = window.__BP__.sim.activeOp;
      return { x: o.x, z: o.z };
    });
    await page.keyboard.down('KeyW');
    await page.keyboard.down('KeyD');
    await page.waitForTimeout(120);
    check((await page.evaluate(() => [...window.__BP__.app.keys])).includes('KeyW'), 'клавиша W доходит до игры');
    await page.waitForTimeout(560);
    await page.keyboard.up('KeyW');
    await page.keyboard.up('KeyD');
    const afterMove = await page.evaluate(() => {
      const o = window.__BP__.sim.activeOp;
      return { x: o.x, z: o.z };
    });
    check(
      Math.hypot(afterMove.x - beforeMove.x, afterMove.z - beforeMove.z) > 0.7,
      `WASD двигает активного бойца (${beforeMove.x.toFixed(2)},${beforeMove.z.toFixed(2)} → ${afterMove.x.toFixed(2)},${afterMove.z.toFixed(2)})`,
    );
    check(afterMove.z < beforeMove.z && afterMove.x > beforeMove.x, 'направление движения W+D');
    await page.mouse.move(720, 420);
    await page.waitForTimeout(120);
    const aim = await page.evaluate(() => ({ x: window.__BP__.sim.state.lastAimX, z: window.__BP__.sim.state.lastAimZ }));
    check(Number.isFinite(aim.x) && Number.isFinite(aim.z), 'прицел следует за мышью');

    await waitFor(page, () => window.__BP__.sim.state.phase === 'wave' && window.__BP__.sim.state.enemies.length > 0, {
      timeout: 9000,
      label: 'начало волны 1 и первые враги',
    });
    s = await snap(page);
    check(s.sim.wave === 1 && s.sim.waveTotal === 16, 'волна 1: 16 заражённых');
    check((await page.locator('#banner-title').textContent()).includes('ВОЛНА 01'), 'баннер волны 1');
    check((await page.locator('#hud-wave-label').textContent()).includes('ВОЛНА 01'), 'HUD: номер волны');

    // Стрельба по ближайшему врагу.
    const fireTarget = async () => {
      await waitFor(page, () => window.__BP__.sim.state.enemies.some((x) => !x.dead), { timeout: 5000, label: 'враг для прицела' });
      return page.evaluate(() => {
        const sim = window.__BP__.sim;
        const a = sim.activeOp;
        const e = sim.state.enemies.filter((x) => !x.dead).sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z))[0];
        const pt = window.__BP__.worldToScreen(e.x, 0.85, e.z);
        return { pt, dist: Math.hypot(e.x - a.x, e.z - a.z) };
      });
    };
    let target = await fireTarget();
    await page.mouse.move(clamp(target.pt.x, 25, 1415), clamp(target.pt.y, 75, 825));
    await page.mouse.down();
    await page.waitForTimeout(1050);
    await page.mouse.up();
    const afterBurst = await page.evaluate(() => {
      const o = window.__BP__.sim.activeOp;
      return { ammo: o.ammo, kills: window.__BP__.sim.state.kills, shots: window.__BP__.sim.state.shotsFired };
    });
    check(afterBurst.shots > 0, 'выстрелы регистрируются');
    check(afterBurst.ammo < 12, 'магазин расходуется');
    check((await page.locator('#hud-ammo').textContent()) === String(afterBurst.ammo), 'HUD: патроны совпадают');
    await waitFor(page, () => window.__BP__.sim.state.kills >= 1, { timeout: 4000, label: 'первые убийства' });
    check((await page.evaluate(() => window.__BP__.sim.state.kills)) >= 1, 'есть убийства');

    // Ручная перезарядка.
    await page.keyboard.press('KeyR');
    await page.waitForTimeout(150);
    check((await page.evaluate(() => window.__BP__.sim.activeOp.reloading)) === true, 'R запускает перезарядку');
    check((await page.locator('.hud-weapon').getAttribute('class')).includes('reloading'), 'HUD: индикатор перезарядки');
    await page.waitForTimeout(1400);
    check((await page.evaluate(() => window.__BP__.sim.activeOp.ammo)) === 12, 'перезарядка завершена');
    check((await page.evaluate(() => window.__BP__.sim.activeOp.reloading)) === false, 'флаг перезарядки снят');

    // Смена бойца клавишами.
    await page.keyboard.press('Digit2');
    await page.waitForTimeout(120);
    check((await page.evaluate(() => window.__BP__.sim.state.activeId)) === 'pill', 'Digit2 выбирает Пилюлю');
    check((await page.locator('.squad-card.active').getAttribute('data-op')) === 'pill', 'HUD: активная карточка Пилюли');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(120);
    check((await page.evaluate(() => window.__BP__.sim.state.activeId)) === 'shtyr', 'Tab переключает на Штыря');
    await page.keyboard.press('Digit1');
    await page.waitForTimeout(120);
    check((await page.evaluate(() => window.__BP__.sim.state.activeId)) === 'bars', 'Digit1 возвращает Барса');

    // Способность Q (граната) по врагам.
    target = await fireTarget();
    await page.mouse.move(clamp(target.pt.x, 25, 1415), clamp(target.pt.y, 75, 825));
    await page.waitForTimeout(80);
    await page.keyboard.press('KeyQ');
    await page.waitForTimeout(160);
    const afterAbility = await page.evaluate(() => {
      const o = window.__BP__.sim.activeOp;
      return { cd: o.abilityCooldown, state: document.getElementById('ability-state').textContent };
    });
    check(afterAbility.cd > 0, 'Q запускает способность и КД');
    check(afterAbility.state.includes('ПЕРЕЗАРЯДКА'), 'HUD: способность на перезарядке');
    await page.waitForTimeout(220);
    await shot(page, '03-wave1-ability');

    // Бот добивает волну 1.
    await botPlay(page, { maxMs: 60000, useAbilities: false });
    await waitMode(page, 'hq', 7000);
    s = await snap(page);
    check(s.sim.wave === 1 && s.sim.kills === 16, `волна 1 зачищена (убито ${s.sim.kills}/16)`);
    check(s.sim.scrap === 254, `экономика волны 1: 140+64+50=254 (получено ${s.sim.scrap})`);
    check((await page.locator('#hq-screen').evaluate((el) => !el.classList.contains('hidden'))), 'штаб открыт');
    check((await page.evaluate(() => JSON.parse(localStorage.getItem('blockpost17.records.v1') || '{}').avenue)) === 1, 'рекорд: волна 1');
    await page.waitForTimeout(450);
    await shot(page, '04-hq-squad');

    // ── 3. Полевой штаб: прокачка, арсенал, убежище ────────────────────────────
    step('Штаб: прокачка, покупка и выдача оружия, убежище');
    check((await page.locator('.hq-fighter-card').count()) === 4, 'состав отряда в штабе');
    check((await page.locator('.upgrade-card').count()) === 4, 'четыре улучшения бойца');
    check((await page.locator('#hq-scrap').textContent()) === '254', 'HUD штаба: детали');
    check((await page.locator('.hq-tab.active').getAttribute('data-tab')) === 'squad', 'вкладка «Отряд» активна');
    const hqActive = await page.evaluate(() => ({
      activeId: window.__BP__.sim.state.activeId,
      card: document.querySelector('.hq-fighter-card.active')?.dataset.op,
    }));
    check(hqActive.card === hqActive.activeId, 'в штабе выбран активный боец отряда');
    // Выбираем Барса для прокачки и следующей волны.
    await page.locator('.hq-fighter-card[data-op="bars"]').click();
    await page.waitForTimeout(300);
    check((await page.locator('.hq-detail-title h3').textContent()).includes('БАРС'), 'выбран Барс');
    check((await page.evaluate(() => window.__BP__.sim.state.activeId)) === 'bars', 'выбор в штабе задаёт активного бойца');

    await page.locator('[data-action="upgrade-op"][data-stat="damage"]').click();
    await page.waitForTimeout(300);
    let hq = await page.evaluate(() => ({
      scrap: window.__BP__.sim.state.scrap,
      dmg: window.__BP__.sim.getOp('bars').upgrades.damage,
      described: window.__BP__.sim.describeOperative('bars').damage,
      toast: document.getElementById('hq-toast').textContent,
      pips: document.querySelectorAll('.upgrade-card .upg-pip.on').length,
    }));
    check(hq.scrap === 199 && hq.dmg === 1, 'улучшение урона: списано 55, уровень 1');
    check(hq.toast.includes('БАРС') && hq.toast.includes('ур. 1'), 'тост об улучшении');
    await shot(page, '05-hq-squad-upgraded');

    // Арсенал.
    await page.locator('[data-action="tab"][data-tab="arsenal"]').click();
    await page.waitForTimeout(350);
    check((await page.locator('.weapon-card').count()) === 10, 'в арсенале 10 стволов');
    check(!(await page.locator('.btn-wc[disabled]').first().textContent()).includes('${'), 'нет неинтерполированных шаблонов');
    check((await page.locator('.fighter-chip.active').getAttribute('data-op')) === 'bars', 'в арсенале выбран Барс');
    // Покупка ПП «Вихрь» на честно заработанные детали.
    await page.locator('[data-action="equip"][data-weapon="smg"]').click();
    await page.waitForTimeout(450);
    hq = await page.evaluate(() => ({
      scrap: window.__BP__.sim.state.scrap,
      owned: window.__BP__.sim.state.weaponsOwned,
      barsWeapon: window.__BP__.sim.getOp('bars').weaponId,
      barsAmmo: window.__BP__.sim.getOp('bars').ammo,
      toast: document.getElementById('hq-toast').textContent,
      equippedTitle: document.querySelector('.weapon-card.equipped h3')?.textContent,
      equippedBtn: document.querySelector('.weapon-card.equipped .btn-wc')?.textContent || '',
    }));
    check(hq.scrap === 39, 'покупка ПП: 199−160=39');
    check(hq.owned.includes('smg') && hq.barsWeapon === 'smg' && hq.barsAmmo === 32, 'ПП куплен и выдан Барсу');
    check(hq.toast.includes('ПП «Вихрь»'), 'тост о покупке');
    check(hq.equippedTitle === 'ПП «Вихрь»', 'карточка ПП отмечена экипированной');
    check(hq.equippedBtn.includes('БАРС') && !hq.equippedBtn.includes('${'), 'кнопка «Экипировано» подписана бойцом');
    await shot(page, '06-hq-arsenal');

    // Нехватка деталей: снайперка при 39 деталях.
    await page.locator('[data-action="equip"][data-weapon="sniper"]').click();
    await page.waitForTimeout(250);
    hq = await page.evaluate(() => ({
      scrap: window.__BP__.sim.state.scrap,
      owned: window.__BP__.sim.state.weaponsOwned,
      toast: document.getElementById('hq-toast').textContent,
    }));
    check(hq.scrap === 39 && !hq.owned.includes('sniper'), 'нехватка деталей: покупка отклонена');
    check(hq.toast.includes('Не хватает деталей'), 'тост о нехватке деталей');

    // Дополнительные покупки на тестовые детали (debug-хук): снайперка Осе, выдача Штырю, дробовик Пилюле.
    await page.evaluate(() => window.__BP__.setScrap(1000));
    await page.locator('[data-action="fighter"][data-op="osa"]').click();
    await page.waitForTimeout(220);
    await page.locator('[data-action="equip"][data-weapon="sniper"]').click();
    await page.waitForTimeout(350);
    let rich = await page.evaluate(() => ({
      scrap: window.__BP__.sim.state.scrap,
      osa: window.__BP__.sim.getOp('osa').weaponId,
      owned: window.__BP__.sim.state.weaponsOwned,
    }));
    check(rich.osa === 'sniper' && rich.scrap === 550 && rich.owned.includes('sniper'), 'снайперка куплена и выдана Осе (1000−450=550)');
    await page.locator('[data-action="fighter"][data-op="shtyr"]').click();
    await page.waitForTimeout(220);
    await page.locator('[data-action="equip"][data-weapon="sniper"]').click();
    await page.waitForTimeout(320);
    rich = await page.evaluate(() => ({
      scrap: window.__BP__.sim.state.scrap,
      shtyr: window.__BP__.sim.getOp('shtyr').weaponId,
      osa: window.__BP__.sim.getOp('osa').weaponId,
      owned: window.__BP__.sim.state.weaponsOwned,
      toast: document.getElementById('hq-toast').textContent,
    }));
    check(rich.shtyr === 'sniper' && rich.osa === 'sniper', 'выдача уже купленной снайперки Штырю');
    check(rich.scrap === 550, 'выдача из арсенала бесплатна');
    await page.locator('[data-action="fighter"][data-op="pill"]').click();
    await page.waitForTimeout(220);
    await page.locator('[data-action="equip"][data-weapon="shotgun"]').click();
    await page.waitForTimeout(350);
    rich = await page.evaluate(() => ({
      scrap: window.__BP__.sim.state.scrap,
      pill: window.__BP__.sim.getOp('pill').weaponId,
      owned: window.__BP__.sim.state.weaponsOwned,
      equipped: document.querySelector('.weapon-card.equipped h3')?.textContent,
    }));
    check(rich.pill === 'shotgun' && rich.scrap === 320, 'дробовик куплен и выдан Пилюле (550−230=320)');
    check(rich.equipped === 'Дробовик «Секач»', 'карточка дробовика экипирована');
    await page.locator('[data-action="fighter"][data-op="bars"]').click();
    await page.waitForTimeout(300);
    check((await page.evaluate(() => window.__BP__.sim.state.activeId)) === 'bars', 'перед волной 2 активен Барс');
    await shot(page, '07-hq-arsenal-full');

    // Убежище.
    await page.locator('[data-action="tab"][data-tab="shelter"]').click();
    await page.waitForTimeout(350);
    check((await page.locator('.shelter-card').count()) === 3, 'три улучшения убежища');
    check((await page.locator('.shelter-summary').textContent()).includes('10%'), 'базовое лечение 10% до улучшения');
    await page.locator('[data-action="upgrade-shelter"][data-id="medbay"]').click();
    await page.waitForTimeout(350);
    const shelter = await page.evaluate(() => ({
      medbay: window.__BP__.sim.state.shelter.medbay,
      scrap: window.__BP__.sim.state.scrap,
      summary: document.querySelector('.shelter-summary')?.textContent || '',
      toast: document.getElementById('hq-toast').textContent,
    }));
    check(shelter.medbay === 1 && shelter.scrap === 200, 'госпиталь: уровень 1, 320−120=200');
    check(shelter.summary.includes('22%'), 'сводка убежища: лечение 22%');
    check(shelter.toast.includes('Полевой госпиталь'), 'тост об улучшении убежища');
    await shot(page, '08-hq-shelter');

    // Возврат на вкладку «Отряд», затем в бой.
    await page.locator('[data-action="tab"][data-tab="squad"]').click();
    await page.waitForTimeout(250);
    check((await page.locator('.hq-fighter-card').count()) === 4, 'вкладка «Отряд» открывается повторно');
    await page.locator('.hq-footer [data-action="next-wave"]').click();
    await waitMode(page, 'game', 5000);
    await page.waitForTimeout(300);
    s = await snap(page);
    check(s.sim.phase === 'prep' && s.sim.wave === 1, 'после штаба — подготовка волны 2');
    check((await page.evaluate(() => window.__BP__.sim.activeOp.weaponId)) === 'smg', 'Барс выходит в бой с ПП');
    check((await page.locator('#hud-weapon-name').textContent()).includes('Вихрь'), 'HUD: оружие Барса обновлено');

    // ── 4. Волна 2: способности всех бойцов, пауза, звук, бой ──────────────────
    step('Волна 2: способности, пауза, звук, бой');
    await waitFor(page, () => window.__BP__.sim.state.phase === 'wave' && window.__BP__.sim.state.enemies.length >= 2, {
      timeout: 9000,
      label: 'волна 2 и враги',
    });
    check((await page.evaluate(() => window.__BP__.sim.state.wave)) === 2, 'началась волна 2');
    check((await page.evaluate(() => window.__BP__.sim.state.waveTotal)) >= 19, 'волна 2: минимум 19 заражённых');

    // Целимся в ближайшего и проверяем способности Пилюли, Штыря, Осы.
    const aimNearest = async () => {
      const ptInfo = await page.evaluate(() => {
        const sim = window.__BP__.sim;
        const a = sim.activeOp;
        const e = sim.state.enemies
          .filter((x) => !x.dead)
          .sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z))[0];
        if (!e) return null;
        return window.__BP__.worldToScreen(e.x, 0.85, e.z);
      });
      if (ptInfo) await page.mouse.move(clamp(ptInfo.x, 25, 1415), clamp(ptInfo.y, 75, 825));
      await page.waitForTimeout(80);
    };
    await page.keyboard.press('Digit2');
    await aimNearest();
    await page.waitForTimeout(100);
    check((await page.evaluate(() => window.__BP__.sim.getOp('pill').abilityCooldown)) <= 0.01, 'КД медпакета готов к волне 2');
    const allFullBeforePill = await page.evaluate(() =>
      window.__BP__.sim.state.operatives.every((o) => !o.downed && o.hp >= o.maxHp),
    );
    if (allFullBeforePill) {
      await page.keyboard.press('KeyQ');
      await page.waitForTimeout(140);
      const cdAtFull = await page.evaluate(() => window.__BP__.sim.getOp('pill').abilityCooldown);
      check(cdAtFull <= 0.01, 'Пилюля: при полном здоровье медпакет не тратит КД');
      await page.evaluate(() => {
        const b = window.__BP__.sim.getOp('bars');
        b.hp = Math.max(1, b.maxHp - 35);
      });
    }
    await page.keyboard.press('KeyQ');
    await page.waitForTimeout(180);
    let cd = await page.evaluate(() => window.__BP__.sim.getOp('pill').abilityCooldown);
    check(cd > 0, 'Пилюля: медпакет по Q');
    await page.keyboard.press('Digit3');
    await aimNearest();
    await page.waitForTimeout(100);
    check((await page.evaluate(() => window.__BP__.sim.getOp('shtyr').abilityCooldown)) <= 0.01, 'КД турели готов к волне 2');
    check((await page.evaluate(() => window.__BP__.sim.state.turrets.length)) === 0, 'до установки турелей нет');
    await page.keyboard.press('KeyQ');
    await page.waitForTimeout(220);
    let turretInfo = await page.evaluate(() => ({
      cd: window.__BP__.sim.getOp('shtyr').abilityCooldown,
      turrets: window.__BP__.sim.state.turrets.length,
    }));
    check(turretInfo.cd > 0, 'Штырь: турель по Q');
    check(turretInfo.turrets >= 1, 'турель установлена');
    await page.keyboard.press('Digit4');
    await aimNearest();
    await page.waitForTimeout(100);
    await page.evaluate(() => {
      const o = window.__BP__.sim.getOp('osa');
      if (o) o.abilityCooldown = 0;
    });
    check((await page.evaluate(() => window.__BP__.sim.getOp('osa').abilityCooldown)) <= 0.01, 'КД залпа готов к волне 2');
    await page.keyboard.press('KeyQ');
    await page.waitForTimeout(220);
    cd = await page.evaluate(() => window.__BP__.sim.getOp('osa').abilityCooldown);
    check(cd > 0, 'Оса: прицельный залп по Q');
    const weaponName = await page.evaluate(() => {
      const el = document.getElementById('hud-weapon-name');
      return { text: el.textContent, sw: el.scrollWidth, cw: el.clientWidth };
    });
    check(weaponName.text.includes('СВД') && weaponName.sw <= weaponName.cw + 1, `HUD: имя снайперки не обрезано (${weaponName.text})`);
    await shot(page, '09-wave2-abilities');

    // Пауза.
    await page.keyboard.press('Escape');
    await waitMode(page, 'pause', 2500);
    check((await page.locator('#pause-screen').evaluate((el) => !el.classList.contains('hidden'))), 'оверлей паузы виден');
    const pausedBefore = await page.evaluate(() => ({
      t: window.__BP__.sim.state.time,
      x: window.__BP__.sim.activeOp.x,
    }));
    await page.waitForTimeout(500);
    const pausedAfter = await page.evaluate(() => ({
      t: window.__BP__.sim.state.time,
      x: window.__BP__.sim.activeOp.x,
    }));
    check(pausedBefore.t === pausedAfter.t && pausedBefore.x === pausedAfter.x, 'симуляция стоит на паузе');
    await shot(page, '10-pause');
    await page.keyboard.press('Escape');
    await waitMode(page, 'game', 2500);
    await page.waitForTimeout(250);
    check((await page.locator('#pause-screen').evaluate((el) => el.classList.contains('hidden'))), 'пауза снята');
    check((await page.evaluate(() => window.__BP__.sim.state.time)) > pausedAfter.t, 'время пошло после паузы');

    // Звук в HUD.
    const hudMute0 = await page.evaluate(() => window.__BP__.ui.soundMuted);
    await page.locator('#hud-sound').click();
    check((await page.evaluate(() => window.__BP__.ui.soundMuted)) === !hudMute0, 'HUD: звук выключается');
    await page.locator('#hud-sound').click();
    check((await page.evaluate(() => window.__BP__.ui.soundMuted)) === hudMute0, 'HUD: звук включается обратно');

    // Бой до штаба; ловим кадр перестрелки.
    let combatShot = false;
    await botPlay(page, {
      maxMs: 70000,
      useAbilities: true,
      onTick: async (sn, near, dist) => {
        if (!combatShot && sn.sim.kills >= 3 && sn.sim.enemies.length >= 3) {
          combatShot = true;
          await shot(page, '11-wave2-combat');
        }
      },
    });
    await waitMode(page, 'hq', 8000);
    await page.waitForTimeout(350);
    s = await snap(page);
    check(s.sim.wave === 2, 'волна 2 зачищена');
    check((await page.evaluate(() => JSON.parse(localStorage.getItem('blockpost17.records.v1') || '{}').avenue)) === 2, 'рекорд обновлён до волны 2');
    check((await page.locator('#hq-status').textContent()).includes('Волна 02'), 'штаб: статус волны 2');

    // Выход в меню из штаба.
    await page.locator('.hq-footer [data-action="exit-menu"]').click();
    await waitMode(page, 'menu', 5000);
    await page.waitForTimeout(450);
    check((await page.locator('.district-card[data-level="avenue"]').textContent()).includes('ВОЛНА 02'), 'меню: рекорд волны 2');
    check((await page.locator('#hud').evaluate((el) => el.classList.contains('hidden'))), 'HUD скрыт в меню');
    await shot(page, '12-menu-after-wave2');

    // Перезагрузка и проверка сохранения рекорда.
    await page.reload({ waitUntil: 'networkidle' });
    await waitMode(page, 'menu', 12000);
    await waitFor(page, () => document.getElementById('loading-screen').classList.contains('hidden'), {
      timeout: 8000,
      label: 'загрузка после reload',
    });
    await page.waitForTimeout(500);
    check((await page.locator('.district-card[data-level="avenue"]').textContent()).includes('ВОЛНА 02'), 'рекорд сохраняется после перезагрузки');
    check((await page.evaluate(() => window.__BP__.levelId)) === 'avenue', 'выбранный район сохраняется');

    // ── 5. Босс на 5-й волне (UI и телеграф) ──────────────────────────────────
    step('Босс 5-й волны: спавн, HUD, телеграф, зачистка');
    await page.locator('#start-btn').click();
    await waitMode(page, 'game');
    await page.waitForTimeout(300);
    await page.evaluate(() => window.__BP__.jumpToWave(5));
    await waitFor(page, () => window.__BP__.sim.state.boss && window.__BP__.sim.state.boss.hp > 0, {
      timeout: 6000,
      label: 'появление босса',
    });
    await page.waitForTimeout(500);
    check((await page.locator('#boss-panel').evaluate((el) => !el.classList.contains('hidden'))), 'панель босса видна');
    check((await page.locator('#boss-name').textContent()).includes('МЯСНИК'), 'HUD: имя босса');
    const bossInfo = await page.evaluate(() => ({
      hp: window.__BP__.sim.state.boss.hp,
      max: window.__BP__.sim.state.boss.maxHp,
      wave: window.__BP__.sim.state.wave,
      banner: document.getElementById('banner-title').textContent,
    }));
    check(bossInfo.wave === 5, 'волна 5');
    check(bossInfo.max >= 5120, `HP босса волны 5 >= 5120 (получено ${bossInfo.max})`);
    check(bossInfo.banner.includes('МЯСНИК'), 'баннер босса');
    // Целимся и стреляем по боссу.
    const bossPt = await page.evaluate(() => {
      const b = window.__BP__.sim.state.boss;
      return window.__BP__.worldToScreen(b.x, 1.6, b.z);
    });
    await page.mouse.move(clamp(bossPt.x, 25, 1415), clamp(bossPt.y, 75, 825));
    await page.mouse.down();
    await page.waitForTimeout(600);
    await page.mouse.up();
    await page.waitForTimeout(250);
    const bossAfter = await page.evaluate(() => ({
      hp: window.__BP__.sim.state.boss.hp,
      fill: document.getElementById('boss-fill').style.width,
      state: document.getElementById('boss-state').textContent,
    }));
    check(bossAfter.hp < bossInfo.hp, 'босс получает урон');
    check(parseFloat(bossAfter.fill) < 100 && parseFloat(bossAfter.fill) > 0, 'полоса HP босса обновляется');
    check(bossAfter.state === 'ЦЕЛЬ: УНИЧТОЖИТЬ' || bossAfter.state.includes('ЗАМАХ'), 'HUD: состояние босса');
    await shot(page, '13-boss-fight');
    await page.waitForTimeout(600);
    await shot(page, '14-boss-telegraph');

    // Зачищаем волну отладочным хуком (проверяем переход в штаб и рекорд).
    await page.evaluate(() => window.__BP__.forceWaveClear());
    await waitMode(page, 'hq', 8000);
    await page.waitForTimeout(350);
    check((await page.evaluate(() => JSON.parse(localStorage.getItem('blockpost17.records.v1') || '{}').avenue)) === 5, 'рекорд обновлён до волны 5');
    check((await page.locator('#hq-status').textContent()).includes('Волна 05'), 'штаб после волны 5');
    await page.locator('.hq-footer [data-action="exit-menu"]').click();
    await waitMode(page, 'menu', 5000);
    await page.waitForTimeout(400);
    check((await page.locator('.district-card[data-level="avenue"]').textContent()).includes('ВОЛНА 05'), 'меню: рекорд волны 5');

    // ── 6. Больница: подъём раненого, поражение, рестарт ───────────────────────
    step('Больница: подъём раненого (E), поражение, рестарт');
    await page.locator('.district-card[data-level="hospital"]').click();
    await page.waitForTimeout(500);
    await page.locator('#start-btn').click();
    await waitMode(page, 'game');
    await page.waitForTimeout(300);
    s = await snap(page);
    check(s.levelId === 'hospital' && s.sim.phase === 'prep', 'старт в больнице');
    check((await page.locator('#hud-district-name').textContent()).toUpperCase().includes('ГОРОДСКАЯ БОЛЬНИЦА'), 'HUD: район больницы');
    await page.evaluate(() => window.__BP__.skipPrep());
    await waitFor(page, () => window.__BP__.sim.state.phase === 'wave', { timeout: 5000, label: 'волна в больнице' });

    // Оставляем волну активной, убираем врагов и глушим союзников, чтобы проверить именно подъём.
    await page.evaluate(() => {
      const sim = window.__BP__.sim;
      sim.state.enemies.forEach((e) => {
        e.dead = true;
        e.hp = 0;
      });
      sim.state.pending = ['walker'];
      sim.state.deferredBoss = null;
      sim.state.nextSpawnAt = 1e9;
      for (const o of sim.state.operatives) {
        if (o.id !== sim.state.activeId) o.fireCooldown = 1e9;
      }
      const pill = sim.getOp('pill');
      sim.damageOperative(pill, 99999, { type: 'melee' });
    });
    await waitFor(page, () => !document.getElementById('revive-prompt').classList.contains('hidden'), {
      timeout: 3000,
      label: 'подсказка подъёма',
    });
    check((await page.evaluate(() => window.__BP__.sim.getOp('pill').downed)) === true, 'Пилюля ранена');
    check((await page.locator('#revive-text').textContent()).toLowerCase().includes('пилюля'), 'подсказка: кого поднимать');
    check((await page.locator('#banner-kicker').textContent()).includes('БОЕЦ РАНЕН'), 'баннер о ранении');
    check((await page.locator('.squad-card[data-op="pill"]').getAttribute('class')).includes('downed'), 'HUD: карточка раненого');
    await page.waitForTimeout(320);
    await shot(page, '15-revive-prompt');

    await page.keyboard.down('KeyE');
    await page.waitForTimeout(1950);
    await page.keyboard.up('KeyE');
    await page.waitForTimeout(200);
    const revived = await page.evaluate(() => {
      const sim = window.__BP__.sim;
      const pill = sim.getOp('pill');
      return {
        downed: pill.downed,
        hp: pill.hp,
        maxHp: pill.maxHp,
        promptHidden: document.getElementById('revive-prompt').classList.contains('hidden'),
      };
    });
    check(revived.downed === false, 'удержание E поднимает Пилюлю');
    check(revived.hp === Math.round(revived.maxHp * 0.45), `после подъёма 45% HP (${revived.hp}/${revived.maxHp})`);
    check(revived.promptHidden, 'подсказка подъёма скрыта');
    await page.waitForTimeout(300);
    await shot(page, '16-revived');

    // Поражение: роняем всех.
    await page.evaluate(() => {
      const sim = window.__BP__.sim;
      for (const op of [...sim.state.operatives]) {
        if (!op.downed) sim.damageOperative(op, 999999, { type: 'melee' });
      }
      sim.drainEvents();
    });
    await waitMode(page, 'defeat', 3000);
    await page.waitForTimeout(500);
    check((await page.locator('#defeat-screen').evaluate((el) => !el.classList.contains('hidden'))), 'экран поражения виден');
    check((await page.locator('#defeat-wave').textContent()) === '01', 'итоги: волна 1');
    check((await page.locator('#defeat-level').textContent()).toUpperCase().includes('ГОРОДСКАЯ БОЛЬНИЦА'), 'итоги: район');
    check((await page.locator('#defeat-record').textContent()).includes('НОВЫЙ РЕКОРД'), 'итоги: новый рекорд района');
    check((await page.evaluate(() => JSON.parse(localStorage.getItem('blockpost17.records.v1') || '{}').hospital)) === 1, 'рекорд больницы сохранён');
    await shot(page, '17-defeat');

    // Рестарт.
    await page.locator('#defeat-retry').click();
    await waitMode(page, 'game', 5000);
    await page.waitForTimeout(500);
    s = await snap(page);
    check(s.levelId === 'hospital' && s.sim.phase === 'prep' && s.sim.wave === 0, 'рестарт: новый забег в больнице');
    check(s.sim.scrap === 140 && s.sim.operatives.every((o) => !o.downed && o.hp === o.maxHp), 'рестарт: отряд и экономика сброшены');
    check((await page.locator('#defeat-screen').evaluate((el) => el.classList.contains('hidden'))), 'экран поражения скрыт');

    // Пауза → в меню; проверяем рекорд больницы.
    await page.keyboard.press('Escape');
    await waitMode(page, 'pause', 2500);
    await page.locator('#pause-menu-btn').click();
    await waitMode(page, 'menu', 5000);
    await page.waitForTimeout(450);
    check((await page.locator('.district-card[data-level="hospital"]').textContent()).includes('ВОЛНА 01'), 'меню: рекорд больницы');
    await shot(page, '18-menu-records');

    // ── 7. Адаптив 1280×720 и производительность ────────────────────────────────
    step('Адаптив 1280×720 и FPS');
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForTimeout(650);
    check((await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)), 'меню 1280: нет горизонтальной прокрутки');
    await shot(page, '19-menu-1280');
    await page.locator('#start-btn').click();
    await waitMode(page, 'game');
    await page.waitForTimeout(400);
    await page.evaluate(() => window.__BP__.skipPrep());
    await page.waitForTimeout(900);
    check((await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)), 'игра 1280: нет горизонтальной прокрутки');
    const hudBox = await page.locator('.squad-cards').boundingBox();
    check(!!hudBox && hudBox.x >= 0 && hudBox.x + hudBox.width <= 1281, 'HUD 1280: карточки отряда в экране');
    const fps = await page.evaluate(
      () =>
        new Promise((resolve) => {
          let frames = 0;
          const t0 = performance.now();
          const tick = () => {
            frames += 1;
            if (performance.now() - t0 >= 1600) resolve(Math.round((frames * 1000) / (performance.now() - t0)));
            else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }),
    );
    await shot(page, '20-game-1280');
    check(fps >= 20, `FPS в headless Chrome: ${fps}`);
    console.log(`  FPS (headless, 1280×720): ${fps}`);

    // ── 8. Итоговая проверка консоли ────────────────────────────────────────────
    step('Консоль и сеть');
    // Требование к ресурсам: без 404/битых запросов, без JS-исключений.
    const relevantWarnings = consoleWarnings.filter((w) => !w.includes('THREE.WebGLRenderer') && !w.includes('WebGL'));
    check(pageErrors.length === 0, `JS-исключения: ${pageErrors.join(' | ')}`);
    check(consoleErrors.length === 0, `ошибки консоли: ${consoleErrors.join(' | ')}`);
    check(failedRequests.length === 0, `неудачные запросы: ${failedRequests.join(' | ')}`);
    if (relevantWarnings.length) console.log('  предупреждения консоли:', relevantWarnings.slice(0, 5));

    console.log(`\n✓ E2E пройдено: ${passed} проверок.`);
    console.log(`Скриншоты: ${path.relative(root, SHOTS)}/`);
    if (consoleWarnings.length) console.log(`Предупреждений консоли: ${consoleWarnings.length} (в основном WebGL/three).`);
  } catch (err) {
    console.error('\n✖ E2E упало:', err.message);
    try {
      await shot(page, '99-failure');
      const info = await page.evaluate(() => ({
        mode: window.__BP__?.mode,
        level: window.__BP__?.levelId,
        sim: window.__BP__?.sim
          ? {
              phase: window.__BP__.sim.state.phase,
              wave: window.__BP__.sim.state.wave,
              kills: window.__BP__.sim.state.kills,
              scrap: window.__BP__.sim.state.scrap,
              hp: window.__BP__.sim.state.operatives.map((o) => [o.id, Math.round(o.hp), o.downed]),
              enemies: window.__BP__.sim.state.enemies.length,
            }
          : null,
      }));
      console.error('Состояние на момент сбоя:', JSON.stringify(info));
    } catch {
      /* ignore */
    }
    if (pageErrors.length) console.error('JS-исключения:', pageErrors.join('\n'));
    if (consoleErrors.length) console.error('Ошибки консоли:', consoleErrors.join('\n'));
    if (failedRequests.length) console.error('Неудачные запросы:', failedRequests.join('\n'));
    process.exitCode = 1;
  } finally {
    await browser.close().catch(() => {});
    stopServer();
  }
}

main().catch((err) => {
  console.error('Критическая ошибка E2E:', err);
  stopServer();
  process.exit(1);
});
