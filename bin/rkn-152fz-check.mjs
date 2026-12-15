#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import { dirname, relative } from 'node:path';
import { collectUrls, pageLimit, readLogo } from '../src/batch.mjs';
import { renderBadge, renderJUnit } from '../src/ci.mjs';
import { writeReport } from '../src/print.mjs';
import { fileURLToPath } from 'node:url';
import { filterResults, scanPath152Fz, scanUrl152Fz } from '../src/scanner.mjs';
import { shouldFail } from '../src/rules.mjs';
import { formatReport, redactPublisher, TOOL_VERSION } from '../src/report.mjs';

const HELP = `rkn-152fz-check v${TOOL_VERSION} — быстрая техническая проверка сайта и бандлов по 152-ФЗ (без внешних зависимостей)

Использование:
  rkn-152fz-check --url <https://site.ru> [опции]
  rkn-152fz-check --file <dist/index.html|dist/> [опции]

Опции:
  --url <url>             Проверить публичную страницу по HTTP/HTTPS (можно повторять)
  --file <path>           Проверить локальный HTML/CSS/JS файл или каталог (можно повторять)
  --sitemap <url|файл>    Прочитать карту сайта в XML или индекс карт
  --urls <файл>           Прочитать по одному адресу из каждой строки
  --max-pages <n>         Лимит страниц в пакете (1–100, по умолчанию 10)
  --brand-name <название> Указать агентство и убрать рекламу сервиса
  --brand-logo <файл>     Встроить локальный PNG или JPEG до 512 КиБ
  --client-name <имя>     Указать клиента в HTML
  --junit <файл>          Сохранить отчёт JUnit
  --badge-json <файл>     Сохранить JSON для значка Shields
  --suggest-fixes         Показать двухстрочные примеры правок
  --format <fmt>          text | json | markdown | sarif | pr-comment | html (по умолчанию: text)
                          Сокращения для Markdown: md, summary
  --fail-on <level>       critical | high | medium | low | none (по умолчанию: high)
  --ignore-rule <id>      Игнорировать правило (можно повторять или через запятую)
  --ignore-path <glob>    Игнорировать путь/маску файла (можно повторять или через запятую)
  --out <path>            Сохранить отчёт в файл
  --timeout-ms <ms>       Таймаут HTTP-запроса в мс (100..300000, по умолчанию: 15000)
  --allow-private         Разрешить localhost и приватные IP (для локальных стендов)
  --white-label           Убрать из отчёта рекламу и ссылки на сервис
  -v, --version           Показать версию
  -h, --help              Показать справку

Полная браузерная проверка и готовые патчи: https://audit152fz.ru/
Быстрая проверка в Telegram: @audit152fz_ru_bot`;

const ALLOWED_FORMATS = new Set(['text', 'json', 'markdown', 'md', 'summary', 'sarif', 'pr-comment', 'html']);
const ALLOWED_FAIL_ON = new Set(['critical', 'high', 'medium', 'low', 'none']);

const values = {
  '--urls': 'urlsFile', '--sitemap': 'sitemap', '--brand-name': 'brandName', '--brand-logo': 'brandLogo',
  '--client-name': 'clientName', '--junit': 'junit', '--badge-json': 'badgeJson', '--max-pages': 'maxPages',
};

export function parseCliArgs(argv) {
  const opts = {
    urls: [],
    files: [],
    format: 'text',
    failOn: 'high',
    ignoreRules: [],
    ignorePaths: [],
    out: '',
    timeoutMs: 15000,
    allowPrivate: false,
    whiteLabel: false,
    help: false,
    version: false,
  };
  const takeValue = (i, flag) => {
    const val = argv[i + 1];
    if (val === undefined || val === '' || val.startsWith('-')) {
      throw new Error(`Для параметра ${flag} требуется значение.`);
    }
    return val;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '-v' || a === '--version') opts.version = true;
    else if (a === '--suggest-fixes') opts.suggestFixes = true;
    else if (Object.hasOwn(values, a)) {
      const value = takeValue(i++, a).trim();
      if (!value) throw new Error('Пустое значение параметра ' + a);
      opts[values[a]] = a === '--max-pages' ? pageLimit(value) : value;
      if (a === '--brand-name') opts.whiteLabel = true;
    } else if (a === '--url') {
      const val = takeValue(i, '--url');
      if (!/^https?:\/\//i.test(val)) throw new Error(`Некорректный URL для --url: "${val}"`);
      opts.urls.push(val);
      i++;
    } else if (a === '--file') {
      opts.files.push(takeValue(i, '--file'));
      i++;
    } else if (a === '--format') {
      const val = takeValue(i, '--format').toLowerCase();
      if (!ALLOWED_FORMATS.has(val)) throw new Error(`Неподдерживаемый формат "${val}". Допустимо: text, json, markdown, md, summary, sarif, pr-comment, html.`);
      opts.format = val;
      i++;
    } else if (a === '--fail-on') {
      const val = takeValue(i, '--fail-on').toLowerCase();
      if (!ALLOWED_FAIL_ON.has(val)) throw new Error(`Неверный уровень --fail-on "${val}". Допустимо: critical, high, medium, low, none.`);
      opts.failOn = val;
      i++;
    } else if (a === '--ignore-rule') {
      opts.ignoreRules.push(...takeValue(i, '--ignore-rule').split(',').map(s => s.trim()).filter(Boolean));
      i++;
    } else if (a === '--ignore-path') {
      opts.ignorePaths.push(...takeValue(i, '--ignore-path').split(',').map(s => s.trim()).filter(Boolean));
      i++;
    } else if (a === '--out') {
      opts.out = takeValue(i, '--out');
      i++;
    } else if (a === '--timeout-ms') {
      const raw = takeValue(i, '--timeout-ms');
      if (!/^\d+$/.test(raw)) throw new Error(`Некорректное значение --timeout-ms: "${raw}"`);
      const ms = Number(raw);
      if (!Number.isSafeInteger(ms) || ms < 100 || ms > 300000) {
        throw new Error(`Значение --timeout-ms должно быть целым от 100 до 300000.`);
      }
      opts.timeoutMs = ms;
      i++;
    } else if (a === '--allow-private') opts.allowPrivate = true;
    else if (a === '--white-label') opts.whiteLabel = true;
    else if (!a.startsWith('-')) {
      if (/^https?:\/\//i.test(a)) opts.urls.push(a);
      else opts.files.push(a);
    } else {
      throw new Error(`Неизвестный параметр: ${a}`);
    }
  }
  return opts;
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return process.argv[1].replaceAll('\\', '/').endsWith('/rkn-152fz-check.mjs');
  }
}

if (isMainModule()) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.version) {
      console.log(TOOL_VERSION);
      process.exit(0);
    }
    if (opts.help || (!opts.urls.length && !opts.files.length && !opts.urlsFile && !opts.sitemap)) {
      console.log(HELP);
      process.exit(opts.help ? 0 : 2);
    }
    const batch = Boolean(opts.sitemap || opts.urlsFile || (opts.maxPages && opts.urls.length));
    const input = batch ? await collectUrls(opts) : { urls: opts.urls, inputs: [] };
    const logo = await readLogo(opts.brandLogo);
    const errors = [];
    const rawResults = [];
    for (const url of input.urls) {
      try {
        rawResults.push(await scanUrl152Fz(url, { timeoutMs: opts.timeoutMs, allowPrivate: opts.allowPrivate }));
      } catch (error) {
        if (!batch && !opts.junit && !opts.badgeJson) throw error;
        errors.push({ target: url, message: error.message });
      }
    }
    for (const file of opts.files) {
      rawResults.push(...(await scanPath152Fz(file, { ignorePaths: opts.ignorePaths, ignoreRules: opts.ignoreRules })));
    }
    const results = filterResults(rawResults, opts);
    const failed = shouldFail(results, opts.failOn);
    const output = formatReport(results, opts.format, { ...opts, batch, logo, truncated: input.truncated, errors });
    const files = [];
    if (opts.out) files.push([opts.out, output]);
    if (opts.junit) files.push([opts.junit, renderJUnit(results, errors)]);
    if (opts.badgeJson) files.push([opts.badgeJson, renderBadge(results, errors)]);
    const reserved = [...input.inputs, opts.sitemap, opts.urlsFile, opts.brandLogo, ...opts.files,
      ...results.map(r => r.target), process.env.GITHUB_STEP_SUMMARY, process.env.GITHUB_OUTPUT]
      .filter(path => path && !/^https?:/i.test(path));
    for (const [file] of files) {
      if (reserved.some(path => !relative(path, file))) throw new Error('Выберите разные пути для исходных файлов и отчётов.');
      reserved.push(file);
      await mkdir(dirname(file), { recursive: true });
      const existing = await stat(file).catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (existing && !existing.isFile()) throw new Error('Выходной путь должен указывать на файл.');
    }
    for (const [file, content] of files) {
      await writeReport(file, opts.whiteLabel ? redactPublisher(content) : content, opts.format, results);
    }
    console.log(output);
    if (errors.length) process.exitCode = 2;
    else if (failed) process.exitCode = 1;
  } catch (err) {
    console.error(`Ошибка: ${err.message}`);
    process.exitCode = 2;
  }
}
