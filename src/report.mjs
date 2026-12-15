import { appendSuggestions } from './fixes.mjs';
import { readFileSync } from 'node:fs';
import { DISCLAIMER, FOREIGN_SERVICES, shouldFail } from './rules.mjs';
import {
  htmlText, markdownText, normalizeArtifactUri, reportDocument, tableCell, targetLabel, topFindings, validateResult,
} from './print.mjs';

export { normalizeArtifactUri };

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
// Derive the publisher from package metadata, including in downstream forks.
const publisher = new URL(pkg.repository.url).pathname.split('/')[1];
export function redactPublisher(output) {
  return publisher ? output.replace(new RegExp(publisher.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '[…]') : output;
}
export const TOOL_VERSION = pkg.version || '1.0.1';
export const SITE_URL = 'https://audit152fz.ru/';
export const BOT_HANDLE = '@audit152fz_ru_bot';
export const BOT_URL = 'https://t.me/audit152fz_ru_bot';
const PRICING = `${SITE_URL}#pricing`;
const CHAT = `${BOT_URL}?start=oss_cli`;
const TRIAL = 'Пробный разбор 1 990 ₽';
const CREDIT = 'Зачтём 100% стоимости разбора, если закажете Фикс-пак за 14 900 ₽.';
const OFFER = 'Подготовим правки за 48 часов';

export function summarizeResults(results) {
  const s = { targets: results.length, total: 0, critical: 0, high: 0, medium: 0, low: 0 };
  for (const r of results) {
    s.total += r.total;
    s.critical += r.counts.critical;
    s.high += r.counts.high;
    s.medium += r.counts.medium;
    s.low += r.counts.low;
  }
  return s;
}

export function formatText(results, { whiteLabel = false, suggestFixes = false } = {}) {
  const s = summarizeResults(results);
  const lines = [
    `${whiteLabel ? 'Проверка по 152-ФЗ' : `rkn-152fz-check v${TOOL_VERSION}`} — проверено целей: ${s.targets}, найдено признаков риска: ${s.total} (critical: ${s.critical}, high: ${s.high}, medium: ${s.medium}, low: ${s.low})`,
  ];
  for (const r of results) {
    lines.push('', `Цель: ${whiteLabel ? targetLabel(r.target) : r.target} (уровень: ${r.riskLevel}, признаков: ${r.total})`);
    if (!r.findings.length) {
      lines.push('  OK — в статическом коде явных технических признаков риска 152-ФЗ не найдено.');
      continue;
    }
    for (const f of r.findings) {
      lines.push(`  [${f.severity.toUpperCase()}] ${f.ruleId} (строка ${f.line}) — ${f.title}`);
      lines.push(`    Ориентир: ${f.article}`);
      lines.push(`    Факт:     ${f.details}`);
      lines.push(`    Что сделать: ${f.fix}`);
    }
  }
  lines.push('', `Примечание: ${DISCLAIMER}`);
  if (suggestFixes) appendSuggestions(lines, results);
  if (suggestFixes && !whiteLabel && s.total) lines.push('', 'Полный пакет правок за 48 часов включает повторную проверку.');
  if (!whiteLabel) {
    lines.push(
      `Полная браузерная проверка (включая динамические сетевые запросы JS) и готовые патчи: ${SITE_URL}`,
      `Быстрая проверка домена в Telegram: ${BOT_HANDLE} (${BOT_URL})`,
    );
  }
  return lines.join('\n');
}

export function formatMarkdown(results, { whiteLabel = false, suggestFixes = false } = {}) {
  const s = summarizeResults(results);
  const lines = [
    whiteLabel ? '## Сводка проверки 152-ФЗ' : `## Сводка проверки 152-ФЗ (\`rkn-152fz-check\` v${TOOL_VERSION})`,
    '',
    '| Целей | Всего признаков | Critical | High | Medium | Low |',
    '|---:|---:|---:|---:|---:|---:|',
    `| ${s.targets} | ${s.total} | ${s.critical} | ${s.high} | ${s.medium} | ${s.low} |`,
    '',
  ];
  for (const r of results) {
    lines.push(`### ${markdownText(targetLabel(r.target))}`);
    if (!r.findings.length) {
      lines.push('', 'В статическом коде явных технических признаков риска 152-ФЗ не найдено.', '');
      continue;
    }
    lines.push('', '| Уровень | Правило | Строка | Ориентир | Описание |', '|---|---|---:|---|---|');
    for (const f of r.findings) {
      lines.push(`| ${markdownText(f.severity)} | \`${markdownText(f.ruleId)}\` | ${markdownText(f.line)} | ${markdownText(f.article)} | ${markdownText(f.title)} |`);
    }
    lines.push('');
  }
  lines.push(`> ${DISCLAIMER}`);
  if (suggestFixes) appendSuggestions(lines, results, true);
  if (!whiteLabel && s.total > 0) {
    lines.push('', `> **${OFFER}.** [${TRIAL}](${PRICING}). ${CREDIT} В пакет входит повторная проверка. Напишите в [${BOT_HANDLE}](${CHAT}). Всё обсудим в переписке.`);
  }
  return lines.join('\n');
}

const LEVELS = { critical: 'Критический', high: 'Высокий', medium: 'Средний', low: 'Низкий' };

function findingCard(f) {
  return `<article data-level="${htmlText(f.severity)}">
  <div class="location"><strong>${htmlText(LEVELS[f.severity])} риск</strong> · Строка ${htmlText(f.line)} · <code>${htmlText(f.ruleId)}</code></div>
  <h3>${htmlText(f.title)}</h3>
  <p>${htmlText(f.details)}</p>
  <p class="fix"><strong>Как исправить</strong> ${htmlText(f.fix)}</p>
  <p class="reference">${htmlText(f.article)}</p>
</article>`;
}

export function formatHtml(results, options = {}) {
  const whiteLabel = options.whiteLabel || options.brandName;
  const summary = summarizeResults(results);
  const document = reportDocument(results, summary, LEVELS, findingCard, {
    client: 'Клиент', print: 'Печать / Сохранить в PDF', start: 'Начните отсюда',
    triage: 'Сначала разберите критические замечания. Проверьте общие шаблоны, затем повторите проверку всех затронутых страниц.',
    partial: 'Часть страниц недоступна. Повторите их проверку, прежде чем делать выводы обо всём сайте.',
    truncated: 'Достигнут лимит страниц. В отчёт вошла только проверенная часть списка.',
    patterns: 'Риски по шаблонам страниц', path: 'Шаблон пути', pages: 'Страниц', total: 'Всего',
    grouping: 'Шаблоны определены по адресам страниц. Числовые идентификаторы и UUID сгруппированы.',
    targets: 'Страницы и файлы', page: 'Адрес', copy: 'Скопировать исправленный пример', copied: 'Скопировано',
    manual: 'Текст выделен. Нажмите Ctrl+C или ⌘C.',
    lang: 'ru', title: 'Проверка сайта по 152-ФЗ', subtitle: 'Технический отчёт · HTML, CSS и JavaScript',
    totals: `Проверено страниц и файлов: ${summary.targets} · Признаков риска: ${summary.total}`,
    empty: 'Нет файлов или страниц для проверки.',
    clean: 'В статическом коде признаков риска не обнаружено.',
    scope: DISCLAIMER,
    offer: !whiteLabel && summary.total > 0
      ? `<aside><h2>${OFFER}</h2><p><a href="${PRICING}">${TRIAL}</a>. ${CREDIT} В пакет входит повторная проверка.</p><p>Напишите в <a href="${CHAT}">${BOT_HANDLE}</a>. Всё обсудим в переписке.</p></aside>`
      : '',
  }, options);
  return whiteLabel ? redactPublisher(document) : document;
}

function sarifLevel(severity) {
  if (severity === 'critical' || severity === 'high') return 'error';
  if (severity === 'medium') return 'warning';
  return 'note';
}

const CONSENT = `<label>
  <input type="checkbox" name="pdn_consent" required>
  Даю согласие на обработку персональных данных
</label>
<a href="/consent-pdn.html">Текст согласия</a>
<a href="/privacy.html">Политика обработки персональных данных</a>`;

// Примеры не копируют содержимое формы, адреса с параметрами или значения полей.
function fixExample(f) {
  if (f.ruleId.startsWith('form-') && f.ruleId.endsWith('-consent')) return CONSENT;
  if (f.ruleId === 'form-consent-not-required') return CONSENT;
  if (f.ruleId === 'form-missing-policy-link' || f.ruleId === 'missing-privacy-policy') {
    return '<a href="/privacy.html">Политика обработки персональных данных</a>';
  }
  if (f.ruleId === 'foreign-form') return '<form method="post" action="/requests">';
  if (f.ruleId === 'foreign-captcha') {
    return '<input type="text" name="website_check" hidden tabindex="-1" autocomplete="off">';
  }
  if (f.ruleId === 'foreign-crm-widget') return '<a href="/contacts/">Написать в поддержку</a>';
  return '';
}

// Для трекеров показываем удаляемое подключение без идентификаторов клиента.
const LOADERS = {
  'foreign-analytics-ga': 'www.google-analytics.com/analytics.js',
  'foreign-gtm': 'www.googletagmanager.com/gtm.js',
  'foreign-ads-google': 'www.googleadservices.com/pagead/conversion.js',
  'foreign-meta-pixel': 'connect.facebook.net/en_US/fbevents.js',
  'foreign-session-replay': 'static.hotjar.com/c/hotjar.js',
};

export function formatPrComment(results, { whiteLabel = false, failOn, baseDir, suggestFixes = false, errors = [] } = {}) {
  const top = topFindings(results, Object.keys(LEVELS), baseDir);
  const summary = summarizeResults(results);
  if (!summary.targets && errors.length) return '## Проверка не завершена';
  if (!summary.targets) return '## Проверка 152-ФЗ · `⚪ НЕТ ФАЙЛОВ И СТРАНИЦ`';
  const badge = errors.length ? '⚠ НЕ ЗАВЕРШЕНО' : shouldFail(results, failOn) ? '❌ FAIL' : '✅ PASS';
  const lines = [
    `## Проверка 152-ФЗ · \`${badge}\``,
    `Проверено страниц и файлов: ${summary.targets} · Замечаний: ${summary.total} · Критических: ${summary.critical}`,
  ];
  if (!top.length) return lines.join('\n\n');
  lines.push('', '| Риск | Правило | Всего | Первый пример |', '|---|---|---:|---|');
  for (const { target, finding: f, count } of top) {
    lines.push(`| ${LEVELS[f.severity]} | ${tableCell(f.ruleId)} | ${count} | ${tableCell(target)}:${f.line} |`);
  }
  const first = top[0].finding;
  lines.push('', `**${tableCell(first.title)}**`, '', markdownText(first.fix));
  if (suggestFixes) {
    appendSuggestions(lines, results, true);
  } else {
    const example = fixExample(first);
    if (Object.hasOwn(LOADERS, first.ruleId)) {
      const loader = first.ruleId === 'foreign-session-replay' && first.title.includes('clarity.ms')
        ? 'www.clarity.ms/tag/' : LOADERS[first.ruleId];
      lines.push('', 'Удалите загрузчик и связанный код инициализации. Пример без параметров проекта.',
        '```diff', `- <script src="https://${loader}"></script>`, '```');
    } else if (example) {
      lines.push('', 'Пример для первой строки таблицы. Проверьте адреса и обработку на сервере.', '```html', example, '```');
      if (first.ruleId === 'foreign-captcha') {
        lines.push('Удалите внешний виджет. На сервере отклоняйте заявки с заполненным website_check и ограничьте частоту отправки.');
      }
    }
  }
  if (suggestFixes && !whiteLabel) lines.push('', 'Полный пакет правок за 48 часов включает повторную проверку.');
  if (!whiteLabel) lines.push('', `[Получить полный Фикс-пак с готовыми правками](${PRICING})`);
  return lines.join('\n');
}

const LAW = 'https://www.consultant.ru/document/cons_doc_LAW_61801/';

function ruleDescriptor(f) {
  const service = FOREIGN_SERVICES.find(s => s.id === f.ruleId);
  let helpUri = LAW;
  if (f.ruleId.includes('policy')) helpUri += 'eeeebe22bf738fd65bb66b95cc278911ae2525ee/';
  else if (f.ruleId.includes('consent')) helpUri += '6c94959bc017ac80140621762d2ac59f6006b08c/';
  else if (service) helpUri += 'e4ebbe1780de623c7cf32a59ca82a7bb523a25dd/';
  const title = service?.service || f.title.replace(/^Форма #\d+: /, '');
  return {
    id: f.ruleId,
    shortDescription: { text: title },
    fullDescription: { text: `${service?.details || title} (${f.article})` },
    help: { text: service?.fix || f.fix },
    helpUri,
    defaultConfiguration: { level: sarifLevel(service?.severity || f.severity) },
  };
}

export function formatSarif(results, { whiteLabel = false, baseDir } = {}) {
  if (!Array.isArray(results)) throw new TypeError('Ожидается массив результатов проверки.');
  const indices = new Map();
  const rules = [];
  const sarifResults = [];
  for (const result of results) {
    validateResult(result, Object.keys(LEVELS));
    const uri = normalizeArtifactUri(result.target, baseDir);
    for (const f of result.findings) {
      if (!indices.has(f.ruleId)) {
        indices.set(f.ruleId, rules.length);
        rules.push(ruleDescriptor(f));
      }
      sarifResults.push({
        ruleId: f.ruleId,
        ruleIndex: indices.get(f.ruleId),
        level: sarifLevel(f.severity),
        message: { text: `${f.title}. ${f.fix}` },
        locations: [{
          physicalLocation: {
            artifactLocation: { uri },
            region: { startLine: f.line },
          },
        }],
        properties: { severity: f.severity, category: f.category, article: f.article },
      });
    }
  }

  return JSON.stringify({
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'rkn-152fz-check',
            version: TOOL_VERSION,
            ...(whiteLabel ? {} : { informationUri: SITE_URL }),
            rules,
          },
        },
        results: sarifResults,
        properties: {
          disclaimer: DISCLAIMER,
          ...(whiteLabel ? {} : { webScanner: SITE_URL, telegramBot: BOT_URL }),
        },
      },
    ],
  }, null, 2);
}

export function formatReport(results, format = 'text', options = {}) {
  const fmt = String(format || 'text').toLowerCase();
  const whiteLabel = Boolean(options.whiteLabel || options.brandName);
  const errors = options.errors ?? [];
  const settings = { ...options, whiteLabel };
  let output = render(results, fmt, settings);
  if (fmt === 'json' && (errors.length || options.truncated)) {
    const failures = errors.map(e => ({ target: targetLabel(e.target), message: e.message }));
    output = JSON.stringify({ ...JSON.parse(output), errors: failures, truncated: Boolean(options.truncated) }, null, 2);
  } else if (fmt === 'sarif' && errors.length) {
    const sarif = JSON.parse(output);
    sarif.runs[0].invocations = [{
      executionSuccessful: false,
      toolExecutionNotifications: errors.map(e => ({ level: 'error', message: { text: targetLabel(e.target) + ' · ' + e.message } })),
    }];
    output = JSON.stringify(sarif, null, 2);
  } else if (!['json', 'sarif', 'html'].includes(fmt)) {
    const notes = errors.map(e => tableCell(targetLabel(e.target)) + ' · ' + tableCell(e.message));
    if (options.truncated) notes.push('Достигнут лимит страниц.');
    if (notes.length) output += '\n\n' + notes.join('\n');
  }
  return whiteLabel ? redactPublisher(output) : output;
}

function render(results, fmt, options) {
  if (fmt === 'json') {
    return JSON.stringify({
      tool: 'rkn-152fz-check',
      version: TOOL_VERSION,
      disclaimer: DISCLAIMER,
      summary: summarizeResults(results),
      results,
      ...(options.whiteLabel ? {} : { webScanner: SITE_URL, telegramBot: BOT_URL }),
    }, null, 2);
  }
  if (fmt === 'pr-comment') return formatPrComment(results, options);
  if (fmt === 'html') return formatHtml(results, options);
  if (fmt === 'sarif') return formatSarif(results, options);
  if (fmt === 'markdown' || fmt === 'md' || fmt === 'summary') return formatMarkdown(results, options);
  if (fmt === 'text') return formatText(results, options);
  throw new Error(`Неподдерживаемый формат "${format}". Допустимо: text, json, markdown, md, summary, html, pr-comment, sarif.`);
}
