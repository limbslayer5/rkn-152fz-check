#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanPath152Fz, scanUrl152Fz } from '../src/scanner.mjs';
import { shouldFail } from '../src/rules.mjs';
import { formatReport } from '../src/report.mjs';

const HELP = `rkn-152fz-check — быстрая техническая проверка сайта по 152-ФЗ (без внешних зависимостей)

Использование:
  rkn-152fz-check --url <https://site.ru> [опции]
  rkn-152fz-check --file <dist/index.html|dist/> [опции]

Опции:
  --url <url>           Проверить публичную страницу по HTTP/HTTPS (можно повторять)
  --file <path>         Проверить локальный HTML-файл или каталог (можно повторять)
  --format <fmt>        text | json | markdown (по умолчанию: text)
  --fail-on <level>     critical | high | medium | low | none (по умолчанию: high)
  --out <path>          Сохранить отчёт в файл
  --timeout-ms <ms>     Таймаут HTTP-запроса в мс (по умолчанию: 15000)
  --allow-private       Разрешить localhost и приватные IP (для локальных стендов)
  -h, --help            Показать справку

Полная браузерная проверка и готовые патчи: https://audit152fz.ru/
Быстрая проверка в Telegram: @audit152fz_ru_bot`;

export function parseCliArgs(argv) {
  const opts = {
    urls: [],
    files: [],
    format: 'text',
    failOn: 'high',
    out: '',
    timeoutMs: 15000,
    allowPrivate: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '--url' && argv[i + 1]) opts.urls.push(argv[++i]);
    else if (a === '--file' && argv[i + 1]) opts.files.push(argv[++i]);
    else if (a === '--format' && argv[i + 1]) opts.format = argv[++i];
    else if (a === '--fail-on' && argv[i + 1]) opts.failOn = argv[++i];
    else if (a === '--out' && argv[i + 1]) opts.out = argv[++i];
    else if (a === '--timeout-ms' && argv[i + 1]) opts.timeoutMs = Number(argv[++i]);
    else if (a === '--allow-private') opts.allowPrivate = true;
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
    if (opts.help || (!opts.urls.length && !opts.files.length)) {
      console.log(HELP);
      process.exit(opts.help ? 0 : 2);
    }
    const results = [];
    for (const url of opts.urls) {
      results.push(await scanUrl152Fz(url, { timeoutMs: opts.timeoutMs, allowPrivate: opts.allowPrivate }));
    }
    for (const file of opts.files) {
      results.push(...(await scanPath152Fz(file)));
    }
    const output = formatReport(results, opts.format);
    if (opts.out) {
      await mkdir(dirname(opts.out), { recursive: true });
      await writeFile(opts.out, output + '\n', 'utf8');
    }
    console.log(output);
    if (shouldFail(results, opts.failOn)) process.exitCode = 1;
  } catch (err) {
    console.error(`Ошибка: ${err.message}`);
    process.exitCode = 2;
  }
}
