import { DISCLAIMER } from './rules.mjs';

export const SITE_URL = 'https://audit152fz.ru/';
export const BOT_HANDLE = '@audit152fz_ru_bot';
export const BOT_URL = 'https://t.me/audit152fz_ru_bot';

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

export function formatText(results) {
  const s = summarizeResults(results);
  const lines = [
    `rkn-152fz-check — проверено целей: ${s.targets}, найдено признаков риска: ${s.total} (critical: ${s.critical}, high: ${s.high}, medium: ${s.medium}, low: ${s.low})`,
  ];
  for (const r of results) {
    lines.push('', `Цель: ${r.target} (уровень: ${r.riskLevel}, признаков: ${r.total})`);
    if (!r.findings.length) {
      lines.push('  OK — в статическом HTML явных технических признаков риска 152-ФЗ не найдено.');
      continue;
    }
    for (const f of r.findings) {
      lines.push(`  [${f.severity.toUpperCase()}] ${f.ruleId} (строка ${f.line}) — ${f.title}`);
      lines.push(`    Ориентир: ${f.article}`);
      lines.push(`    Факт:     ${f.details}`);
      lines.push(`    Что сделать: ${f.fix}`);
    }
  }
  lines.push(
    '',
    `Примечание: ${DISCLAIMER}`,
    `Полная браузерная проверка (включая динамические сетевые запросы JS) и готовые патчи: ${SITE_URL}`,
    `Быстрая проверка домена в Telegram: ${BOT_HANDLE} (${BOT_URL})`,
  );
  return lines.join('\n');
}

export function formatMarkdown(results) {
  const s = summarizeResults(results);
  const lines = [
    '## Сводка проверки 152-ФЗ (`rkn-152fz-check`)',
    '',
    '| Целей | Всего признаков | Critical | High | Medium | Low |',
    '|---:|---:|---:|---:|---:|---:|',
    `| ${s.targets} | ${s.total} | ${s.critical} | ${s.high} | ${s.medium} | ${s.low} |`,
    '',
  ];
  for (const r of results) {
    lines.push(`### ${r.target}`);
    if (!r.findings.length) {
      lines.push('', 'В статическом HTML явных технических признаков риска 152-ФЗ не найдено.', '');
      continue;
    }
    lines.push('', '| Уровень | Правило | Строка | Ориентир | Описание |', '|---|---|---:|---|---|');
    const esc = v => String(v || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
    for (const f of r.findings) {
      lines.push(`| ${f.severity} | \`${f.ruleId}\` | ${f.line} | ${esc(f.article)} | ${esc(f.title)} |`);
    }
    lines.push('');
  }
  lines.push(
    `> ${DISCLAIMER}`,
    `> Полная браузерная проверка динамических запросов и готовый комплект исправлений: [${SITE_URL}](${SITE_URL}) · Telegram-бот: [${BOT_HANDLE}](${BOT_URL})`,
  );
  return lines.join('\n');
}

export function formatReport(results, format = 'text') {
  const fmt = String(format || 'text').toLowerCase();
  if (fmt === 'json') {
    return JSON.stringify({
      tool: 'rkn-152fz-check',
      version: '1.0.0',
      disclaimer: DISCLAIMER,
      summary: summarizeResults(results),
      results,
      webScanner: SITE_URL,
      telegramBot: BOT_URL,
    }, null, 2);
  }
  if (fmt === 'markdown' || fmt === 'md') return formatMarkdown(results);
  if (fmt === 'text') return formatText(results);
  throw new Error(`Неподдерживаемый формат "${format}". Допустимо: text, json, markdown.`);
}
