#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { writeReport } from '../src/print.mjs';
import { fileURLToPath } from 'node:url';
import { filterResults, scanPath152Fz, scanUrl152Fz } from '../src/scanner.mjs';
import { shouldFail } from '../src/rules.mjs';
import { formatReport, TOOL_VERSION } from '../src/report.mjs';

const HELP = `rkn-152fz-check v${TOOL_VERSION} — быстрая техническая проверка сайта и бандлов по 152-ФЗ (без внешних зависимостей)

Использование:
  rkn-152fz-check --url <https://site.ru> [опции]
  rkn-152fz-check --file <dist/index.html|dist/> [опции]

Опции:
  --url <url>             Проверить публичную страницу по HTTP/HTTPS (можно повторять)
  --file <path>           Проверить локальный HTML/CSS/JS файл или каталог (можно повторять)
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
    else if (a === '--url') {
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
    if (opts.help || (!opts.urls.length && !opts.files.length)) {
      console.log(HELP);
      process.exit(opts.help ? 0 : 2);
    }
    const rawResults = [];
    for (const url of opts.urls) {
      rawResults.push(await scanUrl152Fz(url, { timeoutMs: opts.timeoutMs, allowPrivate: opts.allowPrivate }));
    }
    for (const file of opts.files) {
      rawResults.push(...(await scanPath152Fz(file, { ignorePaths: opts.ignorePaths, ignoreRules: opts.ignoreRules })));
    }
    const results = filterResults(rawResults, { ignoreRules: opts.ignoreRules, ignorePaths: opts.ignorePaths });
    const failed = shouldFail(results, opts.failOn);
    const output = formatReport(results, opts.format, { whiteLabel: opts.whiteLabel, failOn: opts.failOn });
    if (opts.out) await writeReport(opts.out, output, opts.format, results);
    console.log(output);
    if (failed) process.exitCode = 1;
  } catch (err) {
    console.error(`Ошибка: ${err.message}`);
    process.exitCode = 2;
  }
}
