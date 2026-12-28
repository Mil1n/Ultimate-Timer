import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { chromium } from 'playwright';

let browser, base;
const types = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.html': 'text/html',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json'
};
const server = createServer(async (req, res) => {
  const name = new URL(req.url, 'http://localhost').pathname;
  const path = resolve('.' + (name === '/' ? '/index.html' : name));
  const mime = types[extname(path)];
  try {
    if (!mime || !path.startsWith(process.cwd() + sep)) throw new Error();
    const data = await readFile(path);
    res.writeHead(200, { 'Content-Type': mime }).end(data);
  } catch {
    res.writeHead(404).end();
  }
});

before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = 'http://127.0.0.1:' + server.address().port + '/';
  const systemBrowser = !existsSync(chromium.executablePath()) && existsSync('/usr/bin/chromium');
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || (systemBrowser ? '/usr/bin/chromium' : undefined)
  });
});

after(async () => {
  await browser?.close();
  server.close();
});

async function app(t, width = 1280) {
  const page = await browser.newPage({ viewport: { width, height: 860 }, locale: 'ru-RU' });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(async () => {
    await page.context().close();
    assert.deepEqual(errors, []);
  });
  await page.clock.install();
  await page.goto(base);
  const action = (id) => page.locator(`[data-action="${id}"]`).first().click();
  const mode = (id) => page.locator(`[data-mode="${id}"]`).click();
  const nav = (id) => page.locator(`[data-page="${id}"]`).click();
  const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('ultimateTimer.v3')));
  const submit = () => page.click('#modalForm [type=submit]');
  const display = () => page.innerText('#display');
  const fill = (name, value) => page.fill(`#modalForm [name="${name}"]`, String(value));
  assert.equal(await display(), '25:00');
  return { page, action, mode, nav, state, submit, display, fill };
}

test('launch, adjust, pause, switch modes and restore multiple timers', async (t) => {
  const { page, action, mode, state, submit, display, fill } = await app(t);
  await action('toggle');
  await page.clock.fastForward(5500);
  assert.match(await display(), /^24:5[45]$/);
  await action('add-time');
  await action('toggle');
  const time = await display();
  assert.match(time, /^25:2[345]$/);
  await mode('multi');
  for (const name of ['Чай', 'Ужин']) {
    await action('new-timer');
    await fill('name', name);
    await submit();
    await page.locator('.subcard').last().locator('[data-action=toggle]').click();
  }
  await page.clock.fastForward(4000);
  await page.reload();
  await page.waitForSelector('.subcard');
  assert.equal(await page.locator('.multi-list [data-action=toggle]').count(), 2);
  assert.ok((await page.locator('[data-time]').allInnerTexts()).every((s) => s.startsWith('04:5')));
  await action('toggle');
  assert.equal(Object.values((await state()).timers).filter((t) => t.status === 'running').length, 1);
  await mode('countdown');
  assert.equal(await display(), time);
});

test('one completed task session reaches the goal and shows in statistics and history', async (t) => {
  const { page, action, nav, mode, state, submit, fill } = await app(t);
  await action('new-task');
  await fill('name', 'Зачёт <b>HTML</b>');
  await fill('category', 'Учёба');
  await submit();
  await action('goal');
  await page.selectOption('[name=goalType]', 'sessions');
  await fill('sessions', 1);
  await submit();
  await mode('pomodoro');
  await action('modeSettings');
  await fill('minutes', 0);
  await fill('seconds', 3);
  await page.check('[name=auto]');
  await submit();
  await action('toggle');
  await page.clock.fastForward(4000);
  assert.equal(await page.innerText('.goal-ring'), '100%');
  assert.equal((await state()).history.length, 1);
  await page.clock.fastForward(60000);
  assert.equal((await state()).history.length, 1);
  await nav('stats');
  assert.equal(await page.innerText('.metrics strong:first-of-type >> nth=0'), '3 с');
  assert.match(await page.innerText('.rankings'), /Учёба/);
  assert.match(await page.innerText('.rankings'), /<b>HTML<\/b>/);
  await page.locator('.heat button').last().click();
  assert.equal(await page.locator('.history .list-row').count(), 1);
  await nav('timer');
  await action('complete-task');
  assert.equal((await state()).selectedTask, '');
});

test('intervals finish after a reload and the stopwatch preserves laps', async (t) => {
  const { page, mode, action, submit, state, fill } = await app(t);
  await mode('interval');
  await action('modeSettings');
  await fill('work', 6);
  await fill('rounds', 2);
  await fill('rest', 2);
  await submit();
  await action('toggle');
  await page.clock.fastForward(9500);
  await page.reload();
  assert.match(await page.innerText('.eyebrow'), /2\/2/);
  await page.clock.fastForward(7000);
  assert.equal((await state()).history[0].duration, 12);
  await mode('stopwatch');
  await action('toggle');
  await page.clock.fastForward(1500);
  await action('lap');
  await action('toggle');
  await page.reload();
  assert.equal(await page.locator('.below .list-row').count(), 1);
  await action('finish');
  assert.equal((await state()).history[0].mode, 'stopwatch');
});

test('build, reorder, share, review and run a routine with a repeated block', async (t) => {
  const { page, action, nav, submit, state, fill } = await app(t);
  await nav('scenarios');
  await action('create');
  await fill('name', 'Два этапа');
  await fill('step', 'Фокус');
  await fill('min', 0);
  await fill('sec', 2);
  await action('add-step');
  const last = page.locator('.step').last();
  await last.locator('[name=step]').fill('Пауза');
  await last.locator('[name=min]').fill('0');
  await last.locator('[name=sec]').fill('2');
  await last.locator('[data-action=step-up]').click();
  await fill('repeats', 2);
  await submit();
  const routine = (await state()).scenarios[0];
  assert.equal(routine.steps[0].name, 'Пауза');
  assert.equal(routine.to, 2);
  await page.context().grantPermissions(['clipboard-write', 'clipboard-read']);
  await action('share');
  await page.waitForSelector('#toast');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  assert.ok(link.startsWith(base + '#scenario='));
  await page.goto(link);
  assert.equal(await page.inputValue('[name=name]'), 'Два этапа');
  assert.equal((await state()).scenarios.length, 1);
  await action('close');
  await action('run');
  assert.equal(await page.locator('.track-list .list-row').count(), 4);
  await page.clock.fastForward(8500);
  assert.equal((await state()).history[0].duration, 8);
});

test('settings, custom presets, audio and language persist while offline', async (t) => {
  const { page, action, fill, submit, display } = await app(t, 390);
  await action('presets');
  await fill('name', 'Спринт');
  await fill('minutes', 17);
  await submit();
  await page.locator('.presets-list [data-action=preset]').click();
  assert.equal(await display(), '17:00');
  await page.selectOption('#ambient', 'rain');
  await page.selectOption('#ambient', 'off');
  await action('settings');
  await page.selectOption('#lang', 'en');
  await page.click('[data-theme=forest]');
  await action('test-sound');
  await action('close');
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.context().setOffline(true);
  await page.reload();
  await page.waitForSelector('#display');
  assert.equal(await display(), '17:00');
  assert.equal(await page.innerText('.play'), 'Start');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'forest');
  await action('toggle');
  assert.equal(await page.innerText('.play'), 'Pause');
  await page.clock.fastForward(3000);
  assert.match(await display(), /^16:/);
});

test('narrow layouts keep all main controls and the routine builder within the viewport', async (t) => {
  const { page, action, nav } = await app(t, 360);
  for (const width of [320, 390, 768, 860, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    for (const route of ['timer', 'stats', 'history', 'scenarios']) {
      await nav(route);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
        route + ' at ' + width
      );
    }
    await action('edit-routine');
    assert.ok(
      await page.evaluate(
        () => document.querySelector('dialog').scrollWidth <= document.querySelector('dialog').clientWidth
      )
    );
    await action('close');
  }
});
test('data export, reset and import restore a task and the paused session', async (t) => {
  const { page, action, state, nav, display } = await app(t);
  page.on('dialog', (d) => d.accept());
  await page.fill('#quickTask input', 'Test');
  await page.press('#quickTask input', 'Enter');
  await action('toggle');
  await page.clock.fastForward(3500);
  await action('toggle');
  const remaining = await display();
  assert.equal((await state()).timers.countdown.task.name, 'Test');
  await nav('history');
  const downloading = page.waitForEvent('download');
  await action('export');
  const download = await downloading;
  await action('settings');
  await action('resetAll');
  await page.waitForSelector('.empty-tasks');
  await page.setInputFiles('#importFile', await download.path());
  await page.waitForSelector('.task');
  assert.equal(await display(), remaining);
  assert.equal((await state()).tasks[0].name, 'Test');
  await page.reload();
  assert.equal(await display(), remaining);
});

test('a local WAV melody survives reload and can be removed', async (t) => {
  const { page, action, state } = await app(t);
  // One tenth of a second of mono 8-bit PCM.
  const buffer = Buffer.alloc(844, 128);
  buffer.write('RIFF');
  buffer.writeUInt32LE(836, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(8000, 24);
  buffer.writeUInt32LE(8000, 28);
  buffer.writeUInt16LE(1, 32);
  buffer.writeUInt16LE(8, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(800, 40);
  for (let i = 44; i < 844; i++) buffer[i] = 128 + Math.round(10 * Math.sin(i / 3));
  await action('settings');
  await page.setInputFiles('#melody', { name: 'test.wav', mimeType: 'audio/wav', buffer });
  await page.waitForSelector('[data-action=forget]');
  await action('test-sound');
  assert.equal((await state()).settings.soundType, 'custom');
  await page.reload();
  await page.waitForFunction(async () => (await import('./js/audio.js')).hasMelody());
  await action('settings');
  await action('forget');
  await page.waitForSelector('[data-action=forget]', { state: 'detached' });
  assert.equal((await state()).settings.soundType, 'classic');
});

test('Picture-in-Picture controls the original timer where supported', async (t) => {
  const { page, action, state } = await app(t);
  if (!(await page.evaluate(() => 'documentPictureInPicture' in window))) {
    assert.equal(await page.locator('[data-action=pip]').count(), 0);
    t.skip('Document Picture-in-Picture unavailable');
    return;
  }
  await action('pip');
  await page.waitForFunction(() => documentPictureInPicture.window?.document.querySelector('#mini'));
  await page.evaluate(() =>
    documentPictureInPicture.window.document.querySelector('[data-action=toggle]').click()
  );
  await page.clock.fastForward(2100);
  assert.equal((await state()).timers.countdown.status, 'running');
  assert.equal(
    await page.evaluate(() => documentPictureInPicture.window.document.querySelector('#mini').textContent),
    await page.innerText('#display')
  );
});

for (const width of [1366, 390, 320]) {
  test('Time Studio work, planner, goals, deadlines, reports and portable backup at ' + width + 'px', async (t) => {
    const { page, action, nav, submit, fill, state } = await app(t, width);
    await action('modeSettings');
    await fill('minutes', 0);
    await fill('seconds', 3);
    await submit();
    await action('toggle');
    await nav('studio');
    const studio = page.locator('#studio-content');
    const rate = studio.locator('[name=rate]');
    await rate.fill('500');
    await page.clock.fastForward(3500);
    assert.equal((await state()).history.length, 1);
    assert.equal(await rate.inputValue(), '500', 'timer completion must not erase Studio draft');
    const history = JSON.stringify((await state()).history);
    await studio.locator('[name=start]').fill('07:30');
    await studio.locator('[name=end]').fill('18:00');
    await studio.locator('[name=breakMinutes]').fill('30');
    await studio.locator('[name=note]').fill('=SYNTHETIC');
    await studio.getByRole('button', { name: 'Сохранить смену' }).click();
    const readStudio = () => page.evaluate(() => JSON.parse(localStorage.getItem('ultimateTimer.studio.v1')));
    assert.equal((await readStudio()).worklog.length, 1);
    const tally = await page.evaluate(async () => (await import('./js/studio-worklog.js')).summarizeWork(JSON.parse(localStorage.getItem('ultimateTimer.studio.v1')).worklog));
    assert.deepEqual([tally.minutes,tally.regularMinutes,tally.overtimeMinutes,tally.estimatedPay],[600,480,120,5500]);
    const csvTask = page.waitForEvent('download');
    await studio.getByRole('button', { name: 'Экспорт CSV' }).click();
    const csv = await csvTask;
    assert.ok((await readFile(await csv.path(), 'utf8')).includes("'=SYNTHETIC"));
    await page.locator('[data-studio-tab=day]').click();
    await studio.getByLabel('Название блока').fill('Учёба');
    await studio.getByRole('button', { name: 'Сохранить блок' }).click();
    await studio.getByLabel('Название блока').fill('Вторая задача');
    await studio.getByLabel('Начало', { exact: true }).fill('09:30');
    await studio.getByLabel('Конец', { exact: true }).fill('10:30');
    await studio.getByRole('button', { name: 'Сохранить блок' }).click();
    await studio.getByText('Некоторые блоки пересекаются', { exact: false }).waitFor();
    assert.equal((await readStudio())['day-planner'].length, 2);
    await page.locator('[data-studio-tab=budget]').click();
    await studio.getByLabel('Минут в неделю').fill('90');
    await studio.getByRole('button', { name: 'Добавить', exact: true }).click();
    assert.equal((await readStudio())['time-budget'][0].minutes, 90);
    await page.locator('[data-studio-tab=deadlines]').click();
    await studio.getByLabel('Название', { exact: true }).fill('Сдать работу');
    const tomorrow = await page.evaluate(() => {
      const d=new Date();d.setDate(d.getDate()+1);
      return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')+'T12:00';
    });
    await studio.getByLabel('Местное время').fill(tomorrow);
    await studio.getByRole('button', { name: 'Добавить', exact: true }).click();
    assert.equal((await readStudio()).deadlines.length,1);
    const icsTask = page.waitForEvent('download');
    await studio.getByRole('button', { name: 'Скачать все ICS' }).click();
    const ics=await icsTask;
    assert.match(await readFile(await ics.path(),'utf8'), /BEGIN:VCALENDAR[\s\S]+DTSTART:\d{8}T\d{6}Z/);
    await page.locator('[data-studio-tab=reports]').click();
    const txtTask=page.waitForEvent('download');
    await studio.getByRole('button',{name:'Скачать TXT'}).click();
    const report=await readFile(await (await txtTask).path(),'utf8');
    assert.ok(!report.includes('=SYNTHETIC'));
    assert.equal(JSON.stringify((await state()).history), history);
    const backupTask=page.waitForEvent('download');
    await page.getByRole('button',{name:'Копия Studio JSON'}).click();
    const backup=await readFile(await (await backupTask).path());
    const exported=JSON.parse(backup.toString('utf8'));
    assert.deepEqual(Object.keys(exported.data).sort(),['day-planner','deadlines','time-budget','worklog']);
    assert(!Object.hasOwn(exported.data,'history'));
    await page.evaluate(()=>localStorage.removeItem('ultimateTimer.studio.v1'));
    await page.reload();await studio.getByRole('heading',{name:'Журнал работы'}).waitFor();
    page.once('dialog',dialog=>dialog.accept());
    await page.locator('#studio-host input[type=file]').setInputFiles({name:'studio.json',mimeType:'application/json',buffer:backup});
    await page.getByText('Данные Time Studio восстановлены.',{exact:true}).waitFor();
    assert.equal((await readStudio()).worklog.length,1);
    assert.equal((await readStudio()).deadlines.length,1);
    assert.equal(JSON.stringify((await state()).history), history);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),true);
    await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
    await page.context().setOffline(true);
    await page.reload();
    await studio.getByRole('heading',{name:'Журнал работы'}).waitFor();
    await page.locator('[data-studio-tab=budget]').click();
    await studio.getByText('Недельный бюджет фокуса').waitFor();
    assert.equal((await readStudio())['time-budget'][0].minutes,90);
  });
}
