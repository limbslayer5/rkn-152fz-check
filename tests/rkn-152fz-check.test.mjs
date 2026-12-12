import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { analyzeHtml152Fz, assertSafeUrl, isPrivateIp, scanPath152Fz, scanUrl152Fz } from '../src/scanner.mjs';
import { matchForeignService, shouldFail } from '../src/rules.mjs';
import { BOT_HANDLE, formatReport, SITE_URL } from '../src/report.mjs';
import { runAction } from '../src/action-runner.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = join(root, 'bin', 'rkn-152fz-check.mjs');

const CLEAN_RU_HTML = `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <title>Чистый сайт РФ</title>
</head>
<body>
  <main>
    <h1>Услуги компании</h1>
    <form method="post" action="/lead.php">
      <label for="email">Почта</label>
      <input id="email" name="email" type="email" required>
      <label>
        <input type="checkbox" name="consent" required>
        Даю согласие на обработку персональных данных по <a href="/privacy.html">Политике обработки ПДн</a>.
      </label>
      <button type="submit">Отправить</button>
    </form>
  </main>
  <footer>
    <p>Уведомление о файлах cookie: используем российскую аналитику Яндекс Метрика.</p>
    <a href="/privacy.html">Политика обработки ПДн</a>
  </footer>
</body>
</html>`;

const RISKY_RU_HTML = `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">
  <script src="https://www.googletagmanager.com/gtag/js?id=G-TEST123"></script>
  <script src="https://www.google.com/recaptcha/api.js"></script>
</head>
<body>
  <iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>
  <form method="post" action="/contact">
    <input type="tel" name="phone" placeholder="Телефон">
    <label><input type="checkbox" name="agree" checked> Согласен на обработку персональных данных</label>
    <button type="submit">Заказать звонок</button>
  </form>
</body>
</html>`;

test('чистая российская страница проходит проверку с 0 признаков риска', () => {
  const res = analyzeHtml152Fz(CLEAN_RU_HTML, { target: 'clean.html', baseUrl: 'https://example.ru/' });
  assert.equal(res.total, 0);
  assert.equal(res.riskLevel, 'clean');
  assert.equal(shouldFail([res], 'low'), false);
});

test('страница с зарубежными сервисами и предпроставленной галочкой выявляет все нарушения', () => {
  const res = analyzeHtml152Fz(RISKY_RU_HTML, { target: 'risky.html', baseUrl: 'https://example.ru/' });
  const ids = new Set(res.findings.map(f => f.ruleId));
  for (const expected of [
    'foreign-fonts',
    'foreign-gtm',
    'foreign-captcha',
    'foreign-video-embed',
    'missing-privacy-policy',
    'form-prechecked-consent',
    'form-consent-not-required',
    'form-missing-policy-link',
    'missing-cookie-notice',
  ]) {
    assert.ok(ids.has(expected), `ожидалось правило ${expected}`);
  }
  assert.equal(res.riskLevel, 'critical');
  assert.equal(shouldFail([res], 'critical'), true);
  assert.equal(shouldFail([res], 'none'), false);
});

test('форма без чекбокса согласия помечается как form-missing-consent, а форма поиска игнорируется', () => {
  const html = `<html lang="ru"><body>
    <form role="search"><input type="search" name="q"></form>
    <form method="post"><input type="email" name="mail"><button>Ок</button></form>
    <p>Сайт использует файлы cookie.</p>
    <a href="/privacy.html">Политика ПДн</a>
  </body></html>`;
  const res = analyzeHtml152Fz(html);
  assert.ok(res.findings.some(f => f.ruleId === 'form-missing-consent'));
  assert.equal(res.findings.filter(f => f.category === 'forms').length, 2); // missing consent + missing policy link in form
});

test('matchForeignService точно распознаёт зарубежные домены и не трогает российские', () => {
  assert.equal(matchForeignService('https://www.google-analytics.com/g/collect')?.id, 'foreign-analytics-ga');
  assert.equal(matchForeignService('https://connect.facebook.net/en_US/fbevents.js')?.id, 'foreign-meta-pixel');
  assert.equal(matchForeignService('https://mc.yandex.ru/metrika/tag.js'), null);
  assert.equal(matchForeignService('https://audit152fz.ru/styles.css'), null);
});

test('SSRF-защита блокирует localhost и приватные адреса без --allow-private', async () => {
  assert.equal(isPrivateIp('127.0.0.1'), true);
  assert.equal(isPrivateIp('172.16.0.1'), true);
  assert.equal(isPrivateIp('77.88.55.242'), false);
  await assert.rejects(() => assertSafeUrl('http://localhost:3000/'));
  await assert.rejects(() => assertSafeUrl('http://10.0.0.1/'));
  await assert.rejects(() => assertSafeUrl('file:///etc/hosts'));
  const allowed = await assertSafeUrl('http://127.0.0.1:3000/', { allowPrivate: true });
  assert.equal(allowed.hostname, '127.0.0.1');
});

test('scanUrl152Fz и форматы вывода включают дисклеймер, сайт и Telegram-бота', async () => {
  const fetchImpl = async () => new Response(RISKY_RU_HTML, { status: 200 });
  const resolveHost = async () => [{ address: '77.88.55.242', family: 4 }];
  const res = await scanUrl152Fz('https://shop.example.ru/', { fetchImpl, resolveHost });
  assert.equal(res.httpStatus, 200);

  const text = formatReport([res], 'text');
  assert.ok(text.includes(SITE_URL));
  assert.ok(text.includes(BOT_HANDLE));

  const md = formatReport([res], 'markdown');
  assert.ok(md.includes(SITE_URL));
  assert.ok(md.includes(BOT_HANDLE));

  const json = JSON.parse(formatReport([res], 'json'));
  assert.equal(json.webScanner, SITE_URL);
  assert.ok(json.telegramBot.includes('audit152fz_ru_bot'));
});

test('CLI и GitHub Action runner работают с локальными файлами и кодами возврата', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'rkn-152fz-check-'));
  try {
    const cleanFile = join(dir, 'clean.html');
    const riskyFile = join(dir, 'risky.html');
    const ghOutput = join(dir, 'gh-output.txt');
    const ghSummary = join(dir, 'gh-summary.md');
    await writeFile(cleanFile, CLEAN_RU_HTML, 'utf8');
    await writeFile(riskyFile, RISKY_RU_HTML, 'utf8');

    const batch = await scanPath152Fz(dir);
    assert.equal(batch.length, 2);

    const pClean = spawnSync(process.execPath, [cli, '--file', cleanFile, '--format', 'json'], { encoding: 'utf8' });
    assert.equal(pClean.status, 0, pClean.stderr);
    assert.equal(JSON.parse(pClean.stdout).summary.total, 0);

    const pRisky = spawnSync(process.execPath, [cli, '--file', riskyFile, '--fail-on', 'high'], { encoding: 'utf8' });
    assert.equal(pRisky.status, 1);
    assert.ok(pRisky.stdout.includes('https://audit152fz.ru/'));
    assert.ok(pRisky.stdout.includes('@audit152fz_ru_bot'));

    const actionRes = await runAction({
      INPUT_FILE: riskyFile,
      'INPUT_FAIL-ON': 'critical',
      INPUT_FORMAT: 'markdown',
      GITHUB_OUTPUT: ghOutput,
      GITHUB_STEP_SUMMARY: ghSummary,
    });
    assert.equal(actionRes.failed, true);
    assert.match(await readFile(ghOutput, 'utf8'), /passed=false/);
    assert.ok((await readFile(ghSummary, 'utf8')).includes('https://audit152fz.ru/'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
