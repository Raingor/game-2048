import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

const base = process.env.GAME_URL || 'http://localhost:5174';
const classicKey = 'puzzle-2048-v1';
const challengeKey = 'puzzle-2048-challenges-v1';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
const checks = [];
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
const check = (label, condition) => { assert.ok(condition, label); checks.push(label); console.log('PASS', label); };
const read = (key = challengeKey) => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
const board = () => page.locator('.tile').evaluateAll(tiles => tiles.map(tile => Number(tile.dataset.value)).join(','));
const click = selector => page.locator(selector).click();
const mode = name => click(`[data-mode="${name}"]`);
const action = name => click(`[data-dialog="${name}"]`);
const play = async path => {
  await page.locator('#board').focus();
  const keys = { u: 'ArrowUp', d: 'ArrowDown', l: 'ArrowLeft', r: 'ArrowRight' };
  for (const step of path) await page.keyboard.press(keys[step]);
};
const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
  [...document.querySelectorAll('dialog[open], .goal-grid, .challenge-card, .mode-switch')].every(item => item.scrollWidth <= item.clientWidth));
const solutions = [
  'uulduddrl', 'rlurudrlurddldrdl', 'uddllul', 'dludullldruldudldlu',
  'ulrulurlrrduluuruulddldrl', 'udurldrrdlur', 'drdlduldrldullruuururudrdu',
  'dululurllddllrldudrudrurru', 'ldldulrrdl', 'urrulruuuldrdluuru', 'lddluruu', 'lurudrdl',
];

try {
  await mkdir('artifacts', { recursive: true });
  await page.clock.setFixedTime(new Date('2026-12-14T15:59:59Z'));
  await page.goto(base, { waitUntil: 'networkidle' });
  await play('lu');
  const classic = await read(classicKey);
  const original = await board();
  await mode('daily');
  const seed = await board();
  check('UTC+8 date at 23:59:59', !!(await read()).runs['daily:2026-12-14']);
  await play('r');
  const first = await board();
  check('first valid step enables undo', first !== seed && await page.locator('#undo').isEnabled());
  await click('#undo');
  check('undo restores board and budget', await board() === seed && (await read()).runs['daily:2026-12-14'].moves === 0);
  await play('r');
  check('replaying after undo reproduces spawned tile', first === await board());
  await page.reload();
  check('reload opens untouched classic save', original === await board());
  await mode('daily');
  check('daily resumes mid-puzzle', first === await board());
  await click('#restart');
  await action('close');
  check('cancel preserves daily progress', first === await board());
  await click('#restart');
  await action('challenge-restart');
  check('daily restart restores fixed layout', seed === await board());
  await play('rdlurduuldulllurudldlrullrdlrdudrdludlu');
  check('daily win does not unlock campaign', (await read()).dailyRecords['2026-12-14']?.moves === 39 && (await read()).goalUnlocked === 1);
  for (const [date, path] of [['15', 'rulrllurldlldludlulurudld'], ['16', 'rlrddlulldlulrlrludrulruullu']]) {
    await page.clock.setFixedTime(new Date(`2026-12-${Number(date) - 1}T16:00:00Z`));
    await page.locator('#challenge-card').getByText(`2026-12-${date}`, { exact: false }).waitFor();
    check(`midnight refresh on ${date} closes previous result`, !await page.locator('dialog').isVisible() && await board() !== seed);
    await play(path);
    check(`daily puzzle on ${date} clears in ${path.length} steps`, (await read()).dailyRecords[`2026-12-${date}`]?.moves === path.length);
  }
  await action('close');
  await click('#stats');
  check('three-day streak and daily results', (await page.locator('.stats-summary').innerText()).includes('3 / 3') && await page.locator('.daily-record').count() === 3);
  await action('close');
  await mode('goals');
  check('12 levels with 11 initially locked', await page.locator('.goal-option').count() === 12 && await page.locator('.goal-option:disabled').count() === 11);
  await click('[data-level="1"]');
  const start = await board();
  await play('lllllluuuduuurlllu');
  check('exhausting the budget fails and keeps level two locked', (await read()).runs['goals:1'].outcome === 'failed' && (await read()).goalUnlocked === 1);
  await action('retry');
  check('retry restores opening and full budget', start === await board() && (await read()).runs['goals:1'].moves === 0);
  for (const [index, path] of solutions.entries()) {
    const level = index + 1;
    if (level === 12) await page.emulateMedia({ reducedMotion: 'no-preference' });
    await play(path);
    const progress = await read();
    check(`level ${level} earns three stars and saves before presentation finishes`, progress.goalRecords[level]?.stars === 3 &&
      progress.goalRecords[level].moves === path.length && progress.goalUnlocked === Math.min(level + 1, 12));
    if (level < 12) await action('next-goal');
  }
  await page.locator('dialog[open]').waitFor();
  check('final result omits next level', await page.locator('[data-dialog="next-goal"]').count() === 0);
  await action('close');
  await mode('classic');
  assert.deepEqual(await read(classicKey), classic);
  check('classic board, best and undo intact', original === await board());
  await page.reload();
  await click('#stats');
  check('36 stars, six achievements and largest merge survive reload', (await page.locator('.stats-summary').innerText()).includes('36 / 36') && (await read()).highestTile === 2048 && await page.locator('.achievement').count() === 6);
  await page.screenshot({ path: 'artifacts/challenge-stats.png' });
  await action('close');
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await mode('daily');
    check(`${width}px daily board fits`, await fits());
    await page.screenshot({ path: `artifacts/daily-${width}.png`, fullPage: true });
    await mode('goals');
    await page.locator('[data-level="12"]').scrollIntoViewIfNeeded();
    check(`${width}px level picker fits and scrolls to unlocked final level`, await fits() && await page.locator('[data-level="12"]').isEnabled());
    await click('[data-level="12"]');
    await click('#stats');
    check(`${width}px statistics fit`, await fits());
    await action('close');
  }
  check(`no browser errors ${errors.join(' ')}`, errors.length === 0);
  console.log(`Challenge checks passed: ${checks.length}`);
} finally {
  await browser.close();
  await writeFile('artifacts/challenges-results.json', JSON.stringify({ base, checks, errors }, null, 2));
}
