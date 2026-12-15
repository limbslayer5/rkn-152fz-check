import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir, open, rename, rm } from 'node:fs/promises';
import { dirname, join, posix, relative, win32 } from 'node:path';

export function htmlText(value) {
  return String(value ?? '').replace(/[\r\n]+/g, ' ')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

export function markdownText(value) {
  return htmlText(value).replace(/[\\`|[\]!*_]/g, '\\$&');
}

// Client copies should not include runner directories, URL credentials or query strings.
export function targetLabel(target, baseDir = process.cwd()) {
  const raw = String(target ?? '');
  if (/^https?:\/\//i.test(raw)) {
    const url = new URL(raw);
    return url.origin + url.pathname;
  }
  const windows = /^(?:[a-z]:[\\/]|\\\\)/i;
  const paths = windows.test(raw) || (windows.test(baseDir) && !raw.startsWith('/')) ? win32 : posix;
  const path = raw.replaceAll('\\', '/');
  const label = paths.relative(baseDir, paths.resolve(baseDir, path)).replaceAll('\\', '/');
  return /^(?:\.\.(?:\/|$)|\/|[a-z]:\/)/i.test(label) ? win32.basename(raw) : label;
}

export function normalizeArtifactUri(target, baseDir) {
  const label = targetLabel(target, baseDir);
  if (!label) throw new TypeError('Пустой путь к файлу.');
  if (/^https?:\/\//i.test(label)) return label.replace(/%(?![\da-f]{2})/gi, '%25');
  return label.split('/').map(encodeURIComponent).join('/');
}

const styles = `
* { box-sizing: border-box }
body { margin: 0; color: #17283e; background: #f3f6fa; font: 16px/1.55 system-ui, sans-serif; overflow-wrap: anywhere }
main { max-width: 58rem; margin: auto; padding: clamp(1rem, 4vw, 2.5rem) }
header, aside, article, dl div { border-radius: .85rem; padding: 1.2rem }
header { background: #102843; color: white; padding: clamp(1.25rem, 4vw, 2rem) }
header small { font-size: .79rem; letter-spacing: .08em; color: #8de7d7; text-transform: uppercase; font-weight: 700 }
h1, h2, h3 { line-height: 1.25; margin: 0; break-after: avoid }
h1 { text-wrap: balance; margin-top: .55rem; font-size: clamp(1.7rem, 5vw, 2.7rem) }
h2 { font-size: 1.2rem }
h3 { font-size: 1.15rem; margin-top: .5rem }
p { margin: .55rem 0 0 }
dl { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .65rem }
dl div, article { background: white; border: 1px solid #d5dee9; border-top: 3px solid var(--tone, #536780) }
dt, .location, .reference, footer { font-size: .9rem; color: #445771 }
dd { font-size: 1.8rem; font-weight: 700; font-variant-numeric: tabular-nums; margin: 0 }
section { margin-top: 2rem }
article { margin: .9rem 0; border-top: 1px solid #d5dee9; border-left: 4px solid var(--tone, #536780) }
[data-level="critical"] { --tone: #ae2144 }
[data-level="high"] { --tone: #9c4a0f }
[data-level="medium"] { --tone: #265cad }
[data-level="low"] { --tone: #546882 }
.location strong, dd { color: var(--tone) }
code { font: .9rem/1.5 ui-monospace, monospace }
.fix { padding: .8rem 1rem; border-radius: .5rem; background: #edf8f6; color: #084f49 }
.fix strong { display: block }
footer { margin-top: 1.5rem }
aside { margin-top: 1.25rem; border: 1px solid #b9d1e4; background: #e8f2fd }
a { color: #114f90; text-underline-offset: .2em }
@media (max-width: 36rem) {
  dl { grid-template-columns: repeat(2, minmax(0, 1fr)) }
  dl div, article, aside { padding: .9rem }
}
@page { margin: 14mm }
@media print {
  body { background: white; font-size: 10pt }
  main { max-width: none; padding: 0 }
  header, header small, aside, .fix { color: #17283e; background: white }
  header { border-bottom: 2px solid; padding: 0 0 .7rem }
  dl { grid-template-columns: repeat(4, minmax(0, 1fr)) }
  dl div, article, aside, .fix { padding: .6rem }
  .fix { border-left: 2px solid }
  dl, article, aside { break-inside: avoid }
}`;

export function validateResult(result, keys) {
  const { findings, counts } = result;
  if (typeof result.target !== 'string' || !result.target.trim() || !Array.isArray(findings) || result.total !== findings.length ||
      keys.some(key => counts[key] !== findings.filter(f => f.severity === key).length) ||
      findings.some(f => [f.ruleId, f.title, f.fix, f.article].some(text => typeof text !== 'string' || !text.trim()) ||
        !keys.includes(f.severity) || !Number.isSafeInteger(f.line) || f.line < 1)) {
    throw new TypeError('Неполный результат проверки. Проверьте адрес, число замечаний и номера строк.');
  }
}

// Keep one example per rule. Preserve scan order for ties, including across files.
export function topFindings(results, keys, baseDir) {
  if (!Array.isArray(results)) throw new TypeError('Ожидается массив результатов проверки.');
  const groups = new Map();
  let order = 0;
  for (const result of results) {
    validateResult(result, keys);
    const target = targetLabel(result.target, baseDir);
    for (const finding of result.findings) {
      const previous = groups.get(finding.ruleId);
      const priority = keys.indexOf(finding.severity);
      if (!previous || priority < previous.priority) {
        groups.set(finding.ruleId, { target, finding, priority, order, count: (previous?.count || 0) + 1 });
      } else {
        previous.count++;
      }
      order++;
    }
  }
  return [...groups.values()].sort((a, b) => a.priority - b.priority || a.order - b.order).slice(0, 5);
}

export function tableCell(value) {
  const text = value.length > 140 ? '…' + value.slice(-139) : value;
  return markdownText(text).replaceAll('@', '&#64;').replace(/(?<!&)#(?=\d)/g, '&#35;');
}

export function reportDocument(results, summary, levels, findingCard, copy) {
  const keys = Object.keys(levels);
  const stats = keys.map(key =>
    `<div data-level="${key}"><dt>${htmlText(levels[key])}</dt><dd>${htmlText(summary[key])}</dd></div>`
  ).join('\n');

  const sections = results.map(result => {
    validateResult(result, keys);
    const { findings } = result;
    const ordered = [...findings].sort((a, b) => keys.indexOf(a.severity) - keys.indexOf(b.severity) || a.line - b.line);
    return `<section><h2>${htmlText(targetLabel(result.target))}</h2>
${ordered.length ? ordered.map(findingCard).join('\n') : `<p>${htmlText(copy.clean)}</p>`}</section>`;
  }).join('\n');

  return `<!doctype html>
<html lang="${copy.lang}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${htmlText(copy.title)}</title>
<style>${styles}</style>
</head>
<body><main>
<header><small>${htmlText(copy.subtitle)}</small><h1>${htmlText(copy.title)}</h1><p>${htmlText(copy.totals)}</p></header>
<dl>${stats}</dl>
${sections || `<p>${htmlText(copy.empty)}</p>`}
<footer>${htmlText(copy.scope)}</footer>
${copy.offer}
</main></body>
</html>`;
}

// При параллельной записи клиент должен получить один целый отчёт.
export async function writeReport(file, output, _format, results) {
  const dir = dirname(file);
  await mkdir(dir, { recursive: true });
  if (results.some(({ target }) => !/^https?:/i.test(target) && relative(target, file) === '')) {
    throw new Error('Сохраните отчёт отдельно от проверяемых файлов.');
  }
  const temporary = join(dir, '.report-' + randomUUID() + '.tmp');
  const handle = await open(temporary, 'wx', 0o600);
  try {
    try {
      await handle.writeFile(output + '\n', 'utf8');
    } finally {
      await handle.close();
    }
    // A competing Windows writer can briefly hold the destination open.
    for (let attempt = 0; ; attempt++) {
      try {
        await rename(temporary, file);
        break;
      } catch (error) {
        if (attempt >= 3 || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
        await delay(10 * 2 ** attempt);
      }
    }
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}
