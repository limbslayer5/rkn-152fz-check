import { after, before, intro, suggestions } from './fixes.mjs';
import { createHash, randomUUID } from 'node:crypto';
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
button { cursor: pointer; background: #0c625b; color: white; font: inherit; font-weight: 650; padding: .65rem 1rem; border: 0; border-radius: .5rem; margin-top: .75rem }
header button { background: white; color: #102843 }
:focus-visible { outline: 3px solid #e67c34; outline-offset: 3px }
header img { display: block; width: auto; height: auto; max-width: min(100%, 12rem); max-height: 4rem; margin-bottom: .75rem }
table { margin-top: .8rem; width: 100%; table-layout: fixed; border-collapse: collapse; background: white; font-size: .9rem; font-variant-numeric: tabular-nums }
td, th { text-align: right; border-bottom: 1px solid #cbd6db; padding: .55rem .35rem; vertical-align: top }
th:first-child { width: 38%; text-align: left }
thead { color: #445771 }
pre { white-space: pre-wrap; overflow-wrap: anywhere; padding: .75rem; background: #edf8f6; color: #084f49 }
.warning { color: #9c3517; font-weight: 650 }
@media screen and (max-width: 40rem) {
  thead { position: absolute; clip-path: inset(100%); width: 1px; height: 1px; overflow: hidden }
  tr { display: block; border-top: 1px solid #cbd6db; padding: .6rem }
  table, tbody { display: block }
  td, th:first-child { display: flex; gap: .5rem; justify-content: space-between; width: 100%; border: 0; padding: .1rem }
  td::before { content: attr(data-label); text-align: left }
}
@page { margin: 14mm }
@media print {
  button { display: none }
  tr, pre { break-inside: avoid }
  pre { background: white; color: black }
  thead { display: table-header-group }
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

const controls = `
document.getElementById('print').addEventListener('click', () => window.print());
document.querySelectorAll('[data-copy]').forEach(button => {
  button.addEventListener('click', async () => {
    const code = button.closest('article').querySelector('code');
    try {
      await navigator.clipboard.writeText(code.textContent);
      button.textContent = button.dataset.copied;
    } catch {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(code);
      selection.removeAllRanges();
      selection.addRange(range);
      button.textContent = button.dataset.manual;
    }
  });
});`;
const hash = source => "'sha256-" + createHash('sha256').update(source).digest('base64') + "'";

function overview(results, errors, levels, copy) {
  const keys = Object.keys(levels);
  const groups = new Map();
  const headers = first => [first, ...Object.values(levels)];
  const cells = (first, values) => values.map((n, i) => `<td data-label="${htmlText(headers(first)[i])}">${htmlText(n)}</td>`).join('');
  const table = (name, first, rows) => `<table><thead><tr><th scope="col">${name}</th>${headers(first).map(h => `<th scope="col">${htmlText(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('\n')}</tbody></table>`;
  const pages = results.map(({ target, counts, total }, i) => {
    const label = targetLabel(target);
    const path = label.replace(/\/(?:\d+|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})(?=\/|$)/gi, '/:id');
    const group = groups.get(path) ?? Array(keys.length + 1).fill(0);
    group[0]++;
    keys.forEach((key, j) => { group[j + 1] += counts[key]; });
    groups.set(path, group);
    return `<tr><th scope="row"><a href="#page-${i}">${htmlText(label)}</a></th>${cells(copy.total, [total, ...keys.map(k => counts[k])])}</tr>`;
  });
  const patterns = [...groups].map(([path, counts]) => `<tr><th scope="row">${htmlText(path)}</th>${cells(copy.pages, counts)}</tr>`);
  const summary = results.length ? `<h2>${copy.patterns}</h2><p>${copy.grouping}</p>${table(copy.path, copy.pages, patterns)}` : '';
  return `<section>${summary}</section>
<section><h2>${copy.targets}</h2>${pages.length ? table(copy.page, copy.total, pages) : ''}
${errors.map(e => `<p class="warning">${htmlText(targetLabel(e.target))} · ${htmlText(e.message)}</p>`).join('')}</section>`;
}

function fixesHtml(results, copy) {
  const examples = suggestions(results);
  if (!examples.size) return '';
  const rows = [...examples].map(([id, [oldCode, newCode]]) => `<article>
<h3>${htmlText(id)}</h3>
<pre>${before}: ${htmlText(oldCode)}
${after}: <code>${htmlText(newCode)}</code></pre>
<button type="button" data-copy data-copied="${copy.copied}" data-manual="${copy.manual}">${copy.copy}</button>
</article>`);
  return `<section><h2>${before} → ${after}</h2><p>${htmlText(intro)}</p>${rows.join('\n')}</section>`;
}

export function reportDocument(results, summary, levels, findingCard, copy, options = {}) {
  const keys = Object.keys(levels);
  const stats = keys.map(key =>
    `<div data-level="${key}"><dt>${htmlText(levels[key])}</dt><dd>${htmlText(summary[key])}</dd></div>`
  ).join('\n');

  const sections = results.map((result, index) => {
    validateResult(result, keys);
    const { findings } = result;
    const ordered = [...findings].sort((a, b) => keys.indexOf(a.severity) - keys.indexOf(b.severity) || a.line - b.line);
    return `<section id="page-${index}"><h2>${htmlText(targetLabel(result.target))}</h2>
${ordered.length ? ordered.map(findingCard).join('\n') : `<p>${htmlText(copy.clean)}</p>`}</section>`;
  }).join('\n');

  const { brandName, clientName, logo, errors = [], truncated, suggestFixes } = options;
  const interactive = Boolean(options.batch || brandName || logo || clientName || suggestFixes);
  if (logo && !/^data:image\/(?:png|jpeg);base64,[a-z0-9+/]+=*$/i.test(logo)) throw new Error('Неверный формат логотипа');
  const policy = interactive
    ? `default-src 'none'; style-src ${hash(styles)}; script-src ${hash(controls)}; img-src data:; base-uri 'none'; form-action 'none'`
    : "default-src 'none'; style-src 'unsafe-inline'";
  const start = results.length || errors.length ? `<section><h2>${copy.start}</h2>
${errors.length ? `<p class="warning">${copy.partial}</p>` : ''}
${truncated ? `<p>${copy.truncated}</p>` : ''}
${results.length ? `<p>${summary.total ? copy.triage : copy.scope}</p>` : ''}</section>` : '';
  return `<!doctype html>
<html lang="${copy.lang}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${brandName ? htmlText(brandName) + ' · ' : ''}${htmlText(copy.title)}</title>
<style>${styles}</style>
</head>
<body><main>
<header>${logo ? `<img alt="" src="${htmlText(logo)}">` : ''}<small>${htmlText(brandName || copy.subtitle)}</small>
<h1>${htmlText(copy.title)}</h1>${clientName ? `<p>${copy.client} · ${htmlText(clientName)}</p>` : ''}
<p>${htmlText(copy.totals)}</p>${interactive ? `<button type="button" id="print">${copy.print}</button>` : ''}</header>
<dl>${stats}</dl>
${start}
${interactive || results.length > 1 || errors.length ? overview(results, errors, levels, copy) : ''}
${suggestFixes ? fixesHtml(results, copy) : ''}
${sections || (errors.length ? '' : `<p>${htmlText(copy.empty)}</p>`)}
<footer>${htmlText(copy.scope)}</footer>
${copy.offer}
</main>${interactive ? `<script>${controls}</script>` : ''}</body>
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
