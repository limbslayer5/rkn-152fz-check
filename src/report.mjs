import { readFileSync } from 'node:fs';
import { DISCLAIMER, FOREIGN_SERVICES } from './rules.mjs';
import { htmlText, markdownText, reportDocument, targetLabel } from './print.mjs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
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

export function formatText(results, { whiteLabel = false } = {}) {
  const s = summarizeResults(results);
  const lines = [
    `${whiteLabel ? 'Проверка по 152-ФЗ' : `rkn-152fz-check v${TOOL_VERSION}`} — проверено целей: ${s.targets}, найдено признаков риска: ${s.total} (critical: ${s.critical}, high: ${s.high}, medium: ${s.medium}, low: ${s.low})`,
  ];
  for (const r of results) {
    lines.push('', `Цель: ${r.target} (уровень: ${r.riskLevel}, признаков: ${r.total})`);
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
  if (!whiteLabel) {
    lines.push(
      `Полная браузерная проверка (включая динамические сетевые запросы JS) и готовые патчи: ${SITE_URL}`,
      `Быстрая проверка домена в Telegram: ${BOT_HANDLE} (${BOT_URL})`,
    );
  }
  return lines.join('\n');
}

export function formatMarkdown(results, { whiteLabel = false } = {}) {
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
  if (!whiteLabel && s.total > 0) {
    lines.push('', `> **${OFFER}.** [${TRIAL}](${PRICING}). ${CREDIT} Напишите в [${BOT_HANDLE}](${CHAT}). Всё обсудим в переписке.`);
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

export function formatHtml(results, { whiteLabel = false } = {}) {
  const summary = summarizeResults(results);
  return reportDocument(results, summary, LEVELS, findingCard, {
    lang: 'ru', title: 'Проверка сайта по 152-ФЗ', subtitle: 'Технический отчёт · HTML, CSS и JavaScript',
    totals: `Проверено страниц и файлов: ${summary.targets} · Признаков риска: ${summary.total}`,
    empty: 'Нет файлов или страниц для проверки.',
    clean: 'В статическом коде признаков риска не обнаружено.',
    scope: DISCLAIMER,
    offer: !whiteLabel && summary.total > 0
      ? `<aside><h2>${OFFER}</h2><p><a href="${PRICING}">${TRIAL}</a>. ${CREDIT}</p><p>Напишите в <a href="${CHAT}">${BOT_HANDLE}</a>. Всё обсудим в переписке.</p></aside>`
      : '',
  });
}

function sarifLevel(severity) {
  if (severity === 'critical' || severity === 'high') return 'error';
  if (severity === 'medium') return 'warning';
  return 'note';
}

export function formatSarif(results, { whiteLabel = false } = {}) {
  const ruleMap = new Map();
  for (const svc of FOREIGN_SERVICES) {
    if (!ruleMap.has(svc.id)) {
      ruleMap.set(svc.id, {
        id: svc.id,
        shortDescription: { text: svc.service },
        fullDescription: { text: `${svc.details} (${svc.article})` },
        help: { text: svc.fix },
        defaultConfiguration: { level: sarifLevel(svc.severity) },
      });
    }
  }
  const sarifResults = [];
  for (const r of results) {
    const uri = String(r.target || '').replaceAll('\\', '/');
    for (const f of r.findings) {
      if (!ruleMap.has(f.ruleId)) {
        ruleMap.set(f.ruleId, {
          id: f.ruleId,
          shortDescription: { text: f.title },
          fullDescription: { text: `${f.details} (${f.article})` },
          help: { text: f.fix },
          defaultConfiguration: { level: sarifLevel(f.severity) },
        });
      }
      sarifResults.push({
        ruleId: f.ruleId,
        level: sarifLevel(f.severity),
        message: { text: `${f.title}. ${f.details} ${f.fix}` },
        locations: [
          {
            physicalLocation: {
              artifactLocation: { uri },
              region: { startLine: Math.max(1, Number(f.line) || 1) },
            },
          },
        ],
        properties: {
          severity: f.severity,
          category: f.category,
          article: f.article,
        },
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
            rules: [...ruleMap.values()],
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
  if (fmt === 'html') return formatHtml(results, options);
  if (fmt === 'sarif') return formatSarif(results, options);
  if (fmt === 'markdown' || fmt === 'md' || fmt === 'summary') return formatMarkdown(results, options);
  if (fmt === 'text') return formatText(results, options);
  throw new Error(`Неподдерживаемый формат "${format}". Допустимо: text, json, markdown, summary, html, sarif.`);
}
