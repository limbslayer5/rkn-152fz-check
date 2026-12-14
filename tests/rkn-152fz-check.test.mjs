import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { analyzeCss152Fz, analyzeHtml152Fz, analyzeJs152Fz, assertSafeUrl, isPrivateIp, MAX_HTML_BYTES, scanPath152Fz, scanUrl152Fz } from '../src/scanner.mjs';
import { matchForeignService, shouldFail } from '../src/rules.mjs';
import { BOT_HANDLE, formatReport, SITE_URL, TOOL_VERSION } from '../src/report.mjs';
import { runAction } from '../src/action-runner.mjs';
import { parseCliArgs } from '../bin/rkn-152fz-check.mjs';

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

test('scanUrl152Fz и форматы вывода включают дисклеймер, сайт, версию из package.json, SARIF и Telegram-бота', async () => {
  const fetchImpl = async () => new Response(RISKY_RU_HTML, {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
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
  assert.equal(json.version, TOOL_VERSION);
  assert.equal(json.webScanner, SITE_URL);
  assert.ok(json.telegramBot.includes('audit152fz_ru_bot'));

  const sarif = JSON.parse(formatReport([res], 'sarif'));
  assert.equal(sarif.version, '2.1.0');
  assert.equal(sarif.runs[0].tool.driver.version, TOOL_VERSION);
  assert.ok(sarif.runs[0].results.length === res.findings.length);
  assert.ok(sarif.runs[0].tool.driver.rules.length > 0);
});

test('расширенный ruleset 2026, маскирование script/template, sibling span, hasFormPolicy, 156-ФЗ и CSS/JS бандлы', async () => {
  const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8">
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/normalize/8.0.1/normalize.min.css">
    <script src="https://static.cloudflareinsights.com/beacon.min.js"></script>
    <img src="https://s.w.org/images/core/emoji/15.0.3/svg/2705.svg">
    <iframe src="https://www.google.com/maps/embed?pb=123"></iframe>
    <script src="https://apps.elfsight.com/p/platform.js"></script>
    <script>const fake = '<form><input type="email"></form><a href="/privacy.html">Политика ПДн</a>';</script>
    <template><form><input type="email"></form></template>
  </head><body>
    <form action="https://formspree.io/f/xyz" method="post">
      <input type="email" name="email">
      <input type="checkbox" required><span>Даю согласие на обработку ПДн и оферту</span>
      <a href="/about">О компании</a>
    </form>
    <a href="/polzovatelskoe-soglashenie">Пользовательское соглашение</a>
    <p>Уведомление о файлах cookie.</p>
  </body></html>`;
  const res = analyzeHtml152Fz(html, { target: 'page.html', baseUrl: 'https://example.ru/' });
  const byId = new Map(res.findings.map(f => [f.ruleId, f]));
  assert.ok(byId.has('foreign-cdn'));
  assert.ok(byId.has('foreign-wp-leak'));
  assert.ok(byId.has('foreign-maps'));
  assert.ok(byId.has('foreign-form'));
  assert.ok(byId.has('foreign-crm-widget'));
  assert.equal(byId.get('foreign-cloudflare-analytics')?.severity, 'high');
  assert.ok(byId.has('form-bundled-consent'), '156-FZ bundled consent must be detected');
  assert.ok(byId.has('form-missing-policy-link'), '/about must not satisfy hasFormPolicy');
  assert.ok(byId.has('missing-privacy-policy'), '/polzovatelskoe-soglashenie must not satisfy policy');
  assert.ok(!byId.has('form-missing-consent'), 'sibling <span> consent must prevent false form-missing-consent');

  const cssRes = analyzeCss152Fz('@import "https://fonts.googleapis.com/css2?family=Inter"; body{background:url(https://cdn.jsdelivr.net/a.png)}', { target: 'dist/app.css' });
  assert.equal(cssRes.findings.length, 2);
  const jsRes = analyzeJs152Fz('const dsn = "https://abc@o1.ingest.sentry.io/1"; const db = "https://app.firebaseio.com/data.json";', { target: 'dist/app.js' });
  assert.equal(jsRes.findings.length, 2);
});

test('SSRF, Content-Type, потоковый лимит MAX_HTML_BYTES, windows-1251, CLI валидация и --ignore-rule/--ignore-path', async () => {
  for (const ip of ['100.64.1.1', '198.18.0.1', '224.0.0.1', '::1', 'fe80::1', 'fe90::1', 'fc00::1', 'ff02::1', '::ffff:7f00:1', '64:ff9b::1']) {
    assert.equal(isPrivateIp(ip), true, ip);
  }
  const resolveHost = async () => [{ address: '77.88.55.242', family: 4 }];
  await assert.rejects(() => scanUrl152Fz('https://shop.example.ru/api', {
    resolveHost,
    fetchImpl: async () => new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } }),
  }), /Content-Type/);

  await assert.rejects(() => scanUrl152Fz('https://shop.example.ru/huge', {
    resolveHost,
    fetchImpl: async () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(MAX_HTML_BYTES + 10));
        controller.close();
      },
    }), { status: 200, headers: { 'content-type': 'text/html' } }),
  }), /лимит/);

  // windows-1251 encoded Cyrillic: "Политика конфиденциальности" + "файлы cookie"
  // Build windows-1251 bytes for Russian text cleanly
  const win1251Map = new Map();
  const dec = new TextDecoder('windows-1251');
  for (let b = 0; b < 256; b++) win1251Map.set(dec.decode(Uint8Array.of(b)), b);
  const encode1251 = str => Uint8Array.from([...str].map(ch => win1251Map.get(ch) ?? 63));
  const cp1251Html = encode1251('<!doctype html><html><head><meta charset="windows-1251"></head><body><a href="/privacy.html">Политика конфиденциальности</a><p>Сайт использует файлы cookie.</p></body></html>');
  const winRes = await scanUrl152Fz('https://cp1251.example.ru/', {
    resolveHost,
    fetchImpl: async () => new Response(cp1251Html, { status: 200, headers: { 'content-type': 'text/html; charset=windows-1251' } }),
  });
  assert.equal(winRes.total, 0);

  // CLI argument validation
  assert.throws(() => parseCliArgs(['--url', '--format', 'json']), /требуется значение/);
  assert.throws(() => parseCliArgs(['--url', 'not-a-url']), /Некорректный URL/);
  assert.throws(() => parseCliArgs(['--timeout-ms', 'abc']), /timeout-ms/);
  assert.throws(() => parseCliArgs(['--timeout-ms', '10']), /timeout-ms/);
  const parsed = parseCliArgs(['--file', 'dist/', '--format', 'sarif', '--ignore-rule', 'missing-cookie-notice,foreign-cdn', '--ignore-path', 'vendor/**']);
  assert.equal(parsed.format, 'sarif');
  assert.deepEqual(parsed.ignoreRules, ['missing-cookie-notice', 'foreign-cdn']);
  assert.deepEqual(parsed.ignorePaths, ['vendor/**']);

  // --ignore-rule and --ignore-path via CLI
  const dir = await mkdtemp(join(tmpdir(), 'rkn-152fz-ignore-'));
  try {
    await writeFile(join(dir, 'index.html'), RISKY_RU_HTML, 'utf8');
    await writeFile(join(dir, 'vendor.js'), 'const a = "https://www.google-analytics.com/analytics.js";', 'utf8');
    const p = spawnSync(process.execPath, [
      cli, '--file', dir, '--format', 'json',
      '--ignore-path', 'vendor.js',
      '--ignore-rule', 'foreign-fonts,missing-cookie-notice',
      '--fail-on', 'none',
    ], { encoding: 'utf8' });
    assert.equal(p.status, 0, p.stderr);
    const out = JSON.parse(p.stdout);
    assert.equal(out.results.length, 1);
    assert.ok(!out.results[0].findings.some(f => f.ruleId === 'foreign-fonts' || f.ruleId === 'missing-cookie-notice'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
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

test('печатный отчёт показывает риски, строки, основания и шаги для разработчика', () => {
  const target = 'https://reviewer@shop.example/order?preview=private#checkout';
  const review = analyzeHtml152Fz('<main>\n<form><input name="email" type="email"></form></main>', { target });
  const original = JSON.stringify(review);
  const html = formatReport([review], 'html');
  assert.match(html, /^<!doctype html>\s*<html lang="ru">/);
  assert.match(html, /152-ФЗ/);
  assert.match(html, /<dt>Критический<\/dt><dd>1<\/dd>/);
  assert.match(html, /Строка 2 · <code>form-missing-consent<\/code>/);
  assert.match(html, /Как исправить.*&lt;input type=&quot;checkbox&quot; required&gt;/);
  assert.match(html, /ст\. 9/);
  assert.match(html, /не заменяет юридическое заключение/);
  assert.ok(html.includes('https://shop.example/order'));
  assert.doesNotMatch(html, /reviewer@|preview=private|#checkout/);
  assert.equal(formatReport([review], 'HTML'), html);
  assert.equal(JSON.stringify(review), original);
});

test('предложение с зачётом и ссылками появляется один раз и только при наличии замечаний', () => {
  const risk = analyzeHtml152Fz(RISKY_RU_HTML);
  const clean = analyzeHtml152Fz(CLEAN_RU_HTML);
  for (const fmt of ['html', 'summary', 'markdown', 'md']) {
    const report = formatReport([risk, clean, risk], fmt);
    assert.equal(report.split('Пробный разбор 1 990 ₽').length, 2);
    assert.ok(report.includes('100%'));
    assert.ok(report.includes('14 900 ₽'));
    assert.ok(report.includes('48 часов'));
    assert.ok(report.includes('https://audit152fz.ru/#pricing'));
    assert.ok(report.includes('https://t.me/audit152fz_ru_bot?start=oss_cli'));
    assert.doesNotMatch(formatReport([clean], fmt), /audit152fz|₽|48 часов|<aside/i);
  }
  assert.match(formatReport([clean], 'html'), /признаков риска не обнаружено/);
  assert.match(formatReport([], 'html'), /Нет файлов или страниц/);
});

test('передача отчёта клиенту убирает продавца во всех форматах и сохраняет технические результаты', () => {
  const results = [analyzeHtml152Fz(RISKY_RU_HTML)];
  for (const fmt of ['html', 'text', 'json', 'sarif', 'summary', 'markdown', 'md']) {
    const report = formatReport(results, fmt, { whiteLabel: true });
    assert.doesNotMatch(report, /audit152fz|t\.me\/|₽|48 часов|Пробный разбор|Фикс-пак|<aside/i, fmt);
    assert.ok(report.includes(results[0].findings[0].ruleId), fmt);
    if (fmt === 'json') assert.equal(JSON.parse(report).summary.total, results[0].total);
    if (fmt === 'sarif') assert.equal(JSON.parse(report).runs[0].results.length, results[0].total);
  }
});

test('экранирование всех полей, автономный HTML и защита сводки от вставки разметки', () => {
  const bad = '"><svg onload=bad()>&\'</style>\n![x](https://img.example/p)';
  const r = analyzeHtml152Fz(RISKY_RU_HTML, { target: 'x"><svg onload=bad()>.html' });
  Object.assign(r.findings[0], { title: bad, ruleId: bad, details: bad, fix: bad, article: bad });
  const html = formatReport([r], 'html');
  assert.ok(html.includes("default-src 'none'; style-src 'unsafe-inline'"));
  assert.match(html, /@media print/);
  assert.match(html, /&quot;&gt;&lt;svg onload=bad\(\)&gt;&amp;&#39;&lt;\/style&gt;/);
  assert.doesNotMatch(html, /<(?:script|img|link|svg|iframe)\b|\sstyle\s*=|@import|url\(/i);
  assert.equal(html.split('</style>').length, 2);
  assert.doesNotMatch(formatReport([r], 'summary'), /<svg|!\[x\]\(/);
});

test('неполный результат и ошибочная строка не превращаются в успешный отчёт', () => {
  const r = analyzeHtml152Fz(RISKY_RU_HTML);
  for (const malformed of [null, {}, { ...r, total: 0 }, { ...r, counts: {} }, { ...r, findings: null }]) {
    assert.throws(() => formatReport([malformed], 'html'), TypeError);
  }
  r.findings[0].line = -1;
  assert.throws(() => formatReport([r], 'html'), /Неполный/);
});

test('CLI пишет HTML в stdout и файл при превышении порога и при повторном запуске без бренда', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'rkn-print-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'shop.html');
  const out = join(dir, 'client', 'review.html');
  await writeFile(file, RISKY_RU_HTML);
  const args = [cli, '--file', file, '--format', 'html', '--out', out];
  const branded = spawnSync(process.execPath, args, { encoding: 'utf8' });
  assert.equal(branded.status, 1, branded.stderr);
  assert.equal(await readFile(out, 'utf8'), branded.stdout);
  assert.match(branded.stdout, /1 990 ₽/);
  const client = spawnSync(process.execPath, [...args, '--white-label', '--fail-on', 'none'], { encoding: 'utf8' });
  assert.equal(client.status, 0, client.stderr);
  assert.equal(await readFile(out, 'utf8'), client.stdout);
  assert.match(client.stdout, /<article data-level=/);
  assert.doesNotMatch(client.stdout, /audit152fz|₽|48 часов/i);
  assert.ok(!client.stdout.includes(dir));
  assert.equal(await readFile(file, 'utf8'), RISKY_RU_HTML);
});

test('GitHub Action одновременно создаёт отдельные отчёты и сводки с ценами и без', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'rkn-actions-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'store.html');
  await writeFile(file, RISKY_RU_HTML);
  await Promise.all(['true', 'false'].map(async flag => {
    const summary = join(dir, flag + '.md');
    const report = join(dir, flag + '.html');
    const outputs = join(dir, flag + '.txt');
    const res = await runAction({
      INPUT_FILE: file, INPUT_FORMAT: 'html', 'INPUT_WHITE-LABEL': flag,
      'INPUT_REPORT-FILE': report, GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: outputs,
    });
    assert.equal(res.failed, true);
    assert.ok((await readFile(outputs, 'utf8')).includes('report-path=' + report));
    assert.equal(await readFile(report, 'utf8'), res.output + '\n');
    const md = await readFile(summary, 'utf8');
    assert.match(md, /^## Сводка проверки 152-ФЗ/);
    assert.match(res.output, /^<!doctype html>/);
    for (const text of [md, res.output]) {
      assert.equal(text.includes('https://audit152fz.ru/#pricing'), flag === 'false');
      assert.equal(text.includes('audit152fz_ru_bot?start=oss_cli'), flag === 'false');
      assert.equal(text.includes('₽'), flag === 'false');
    }
  }));
});

test('после фильтрации единственного правила нет предложения и падения шага', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'rkn-ignore-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'app.css');
  await writeFile(file, '@import "https://fonts.googleapis.com/css2?family=Inter";');
  const res = await runAction({ INPUT_FILE: file, INPUT_FORMAT: 'html', 'INPUT_IGNORE-RULE': 'foreign-fonts' });
  assert.equal(res.summary.total, 0);
  assert.equal(res.failed, false);
  assert.doesNotMatch(res.output, /audit152fz|₽/);
});

test('ошибки параметров и записи не оставляют сводку об успешной проверке', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'rkn-errors-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'page.html');
  await writeFile(file, CLEAN_RU_HTML);
  const env = { INPUT_FILE: file, INPUT_FORMAT: 'html', GITHUB_STEP_SUMMARY: join(dir, 'job.md') };
  await assert.rejects(runAction({ ...env, 'INPUT_WHITE-LABEL': 'treu' }), /white-label/);
  await assert.rejects(runAction({ ...env, 'INPUT_REPORT-FILE': 'foo\nbar' }), /report-file/);
  await assert.rejects(runAction({ ...env, 'INPUT_REPORT-FILE': dir }));
  await assert.rejects(readFile(env.GITHUB_STEP_SUMMARY), { code: 'ENOENT' });
  for (const args of [['--out', '--white-label'], ['--format', '--white-label'], ['--format', 'pdf'], ['--out', dir]]) {
    const result = spawnSync(process.execPath, [cli, '--file', file, '--format', 'html', ...args], { encoding: 'utf8' });
    assert.equal(result.status, 2, result.stderr);
    assert.equal(result.stdout, '');
  }
});

test('Параллельная запись даёт целый HTML и не позволяет затереть исходный файл', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'html-report-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'store.html');
  const report = join(dir, 'report.html');
  await writeFile(file, RISKY_RU_HTML);
  const env = { INPUT_FILE: file, INPUT_FORMAT: 'html', 'INPUT_REPORT-FILE': report };
  const writes = await Promise.all(['true', 'false'].map(flag => runAction({ ...env, 'INPUT_WHITE-LABEL': flag })));
  const saved = await readFile(report, 'utf8');
  assert.ok(writes.some(r => saved === r.output + '\n'));
  await assert.rejects(runAction({ ...env, 'INPUT_REPORT-FILE': file }), /отдельно/);
  assert.equal(await readFile(file, 'utf8'), RISKY_RU_HTML);
  await assert.rejects(runAction({ ...env, INPUT_FILE: join(dir, 'missing.html') }));
  await assert.rejects(runAction({ ...env, 'INPUT_REPORT-FILE': dir }));
  assert.equal(await readFile(report, 'utf8'), saved);
  assert.deepEqual((await readdir(dir)).sort(), ['report.html', 'store.html']);
});
