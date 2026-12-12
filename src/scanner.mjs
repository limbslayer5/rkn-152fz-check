import { readFile, readdir, stat } from 'node:fs/promises';
import { lookup } from 'node:dns/promises';
import net from 'node:net';
import { extname, join, resolve } from 'node:path';
import { matchForeignService, PATTERNS } from './rules.mjs';

const MAX_HTML_BYTES = 2 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 5;

function decodeEntities(raw) {
  return String(raw || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function stripTags(html) {
  return decodeEntities(
    String(html || '')
      .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' '),
  ).replace(/\s+/g, ' ').trim();
}

function parseAttributes(rawAttrs) {
  const attrs = Object.create(null);
  const re = /([^\s"'=<>`/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(rawAttrs))) {
    attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

function lineAt(src, offset) {
  let line = 1;
  for (let i = 0; i < offset && i < src.length; i++) {
    if (src.charCodeAt(i) === 10) line++;
  }
  return line;
}

function maskComments(html) {
  return String(html || '').replace(/<!--[\s\S]*?-->/g, m => m.replace(/[^\n]/g, ' '));
}

function resolveMaybe(raw, baseUrl) {
  const clean = String(raw || '').trim();
  if (!clean || /^(?:javascript|mailto|tel|data|#):?/i.test(clean)) return null;
  try {
    return baseUrl ? new URL(clean, baseUrl).href : new URL(clean).href;
  } catch {
    return null;
  }
}

export function isPrivateIp(ip) {
  const clean = String(ip || '').replace(/^::ffff:/i, '');
  if (net.isIPv4(clean)) {
    const [a, b] = clean.split('.').map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(clean)) {
    const lower = clean.toLowerCase();
    return lower === '::1' || lower === '::' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80');
  }
  return false;
}

export async function assertSafeUrl(rawUrl, { allowPrivate = false, resolveHost = lookup } = {}) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Некорректный адрес URL: "${rawUrl}"`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`Неподдерживаемый протокол "${parsed.protocol}". Разрешены только http и https.`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('Логин и пароль в URL не поддерживаются.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!allowPrivate) {
    if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
      throw new Error(`Заблокирован локальный хост "${host}". Для локальной проверки укажите --allow-private.`);
    }
    if (net.isIP(host)) {
      if (isPrivateIp(host)) {
        throw new Error(`Заблокирован приватный IP "${host}". Для локальной проверки укажите --allow-private.`);
      }
    } else {
      const records = await resolveHost(host, { all: true });
      if (records.some(r => isPrivateIp(r.address))) {
        throw new Error(`Домен "${host}" указывает на приватный IP. Для локальной проверки укажите --allow-private.`);
      }
    }
  }
  return parsed;
}

export function analyzeHtml152Fz(html, { target = 'input.html', baseUrl = null } = {}) {
  const source = String(html || '');
  const noComments = maskComments(source);
  const findings = [];
  const seenForeign = new Set();

  const checkForeignUrl = (rawUrl, sourceKind, line) => {
    const resolved = resolveMaybe(rawUrl, baseUrl);
    if (!resolved) return;
    const hit = matchForeignService(resolved);
    if (!hit) return;
    const dedupe = `${hit.id}|${hit.host}`;
    if (seenForeign.has(dedupe)) return;
    seenForeign.add(dedupe);
    findings.push({
      ruleId: hit.id,
      severity: hit.severity,
      category: hit.category,
      title: `Зарубежный сервис: ${hit.service} (${hit.host})`,
      article: hit.article,
      details: `${hit.details} Источник: ${sourceKind} (${hit.cleanUrl}).`,
      fix: hit.fix,
      line,
    });
  };

  // 1. Внешние ресурсы в HTML-тегах (script, link, iframe, img, embed, object)
  const tagRe = /<(script|link|iframe|img|embed|object)\b((?:[^>"']|"[^"]*"|'[^']*')*)\/?>/gi;
  let m;
  while ((m = tagRe.exec(noComments))) {
    const tag = m[1].toLowerCase();
    const attrs = parseAttributes(m[2] || '');
    const line = lineAt(source, m.index);
    if (tag === 'link') {
      const rel = (attrs.rel || '').toLowerCase();
      if (!/(stylesheet|preconnect|dns-prefetch|preload|modulepreload|icon)/i.test(rel)) continue;
      if (attrs.href) checkForeignUrl(attrs.href, `<link rel="${rel}">`, line);
    } else if (tag === 'object') {
      if (attrs.data) checkForeignUrl(attrs.data, '<object data>', line);
    } else if (attrs.src) {
      checkForeignUrl(attrs.src, `<${tag} src>`, line);
    }
  }

  // 2. Внешние url(...) в <style>
  const styleRe = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  while ((m = styleRe.exec(noComments))) {
    const line = lineAt(source, m.index);
    for (const u of m[1].matchAll(/url\(\s*['"]?(https?:\/\/[^'")\s]+)['"]?\s*\)/gi)) {
      checkForeignUrl(u[1], '<style> url()', line);
    }
  }

  // 3. Явные URL зарубежных трекеров во встроенных <script>
  const inlineScriptRe = /<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi;
  while ((m = inlineScriptRe.exec(noComments))) {
    const line = lineAt(source, m.index);
    for (const u of m[1].matchAll(/https?:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s'"`)<>]*)?/gi)) {
      checkForeignUrl(u[0], 'встроенный <script>', line);
    }
  }

  // 4. Глобальная ссылка на Политику обработки ПДн
  const anchorRe = /<a\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/a>/gi;
  const policyLinks = [];
  while ((m = anchorRe.exec(noComments))) {
    const attrs = parseAttributes(m[1] || '');
    const text = stripTags(m[2] || '');
    const href = attrs.href || '';
    if (PATTERNS.policyHref.test(href) || PATTERNS.policyText.test(text) || PATTERNS.policyText.test(attrs.title || '')) {
      policyLinks.push({ href, text, line: lineAt(source, m.index) });
    }
  }
  if (!policyLinks.length) {
    findings.push({
      ruleId: 'missing-privacy-policy',
      severity: 'high',
      category: 'policy',
      title: 'Не найдена публичная ссылка на Политику обработки ПДн',
      article: '152-ФЗ ч. 2 ст. 18.1 · КоАП РФ ч. 3 ст. 13.11',
      details: 'На странице не обнаружена ссылка на Политику обработки персональных данных.',
      fix: 'Опубликуйте страницу /privacy.html с актуальными реквизитами оператора и разместите видимую ссылку в подвале и рядом с формами.',
      line: 1,
    });
  }

  // 5. Проверка форм сбора ПДн (согласие, предпроставленная галочка, обязательность, ссылка на политику)
  const formRe = /<form\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/form>/gi;
  let formIndex = 0;
  while ((m = formRe.exec(noComments))) {
    const formAttrs = parseAttributes(m[1] || '');
    const formBody = m[2] || '';
    const formLine = lineAt(source, m.index);
    if ((formAttrs.role || '').toLowerCase() === 'search' || /search/i.test(formAttrs.class || '')) continue;

    // Собираем текстовые подписи <label>
    const labelsById = new Map();
    const labelBlocks = [];
    for (const lm of formBody.matchAll(/<label\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/label>/gi)) {
      const la = parseAttributes(lm[1] || '');
      const lt = stripTags(lm[2] || '');
      if (la.for) labelsById.set(la.for, lt);
      labelBlocks.push({ raw: lm[0], text: lt, start: lm.index, end: lm.index + lm[0].length });
    }

    const pdnInputs = [];
    const consentCheckboxes = [];
    for (const im of formBody.matchAll(/<(input|textarea)\b((?:[^>"']|"[^"]*"|'[^']*')*)\/?>/gi)) {
      const tag = im[1].toLowerCase();
      const ia = parseAttributes(im[2] || '');
      const type = tag === 'textarea' ? 'textarea' : (ia.type || 'text').toLowerCase();
      if (Object.hasOwn(ia, 'disabled')) continue;
      if (['hidden', 'submit', 'button', 'reset', 'radio', 'range', 'color', 'search', 'file', 'image'].includes(type)) continue;

      const wrapLabel = labelBlocks.find(lb => im.index > lb.start && im.index < lb.end);
      const labelText = [
        ia.id ? labelsById.get(ia.id) || '' : '',
        wrapLabel ? wrapLabel.text : '',
        ia['aria-label'] || '',
        ia.name || '',
        ia.placeholder || '',
      ].join(' ');

      if (type === 'checkbox') {
        if (PATTERNS.consentText.test(labelText)) {
          consentCheckboxes.push({
            checked: Object.hasOwn(ia, 'checked'),
            required: Object.hasOwn(ia, 'required') || ia['aria-required'] === 'true',
          });
        }
        continue;
      }

      if (PATTERNS.searchHint.test(ia.name || '') || PATTERNS.searchHint.test(ia.id || '') || PATTERNS.searchHint.test(ia.placeholder || '')) {
        if (!['email', 'tel'].includes(type)) continue;
      }
      if (['email', 'tel'].includes(type) || PATTERNS.pdnHint.test(labelText)) {
        pdnInputs.push(ia.name || type);
      }
    }

    if (!pdnInputs.length) continue;
    formIndex++;
    const hasFormPolicy = /<a\b[^>]*>/i.test(formBody) && (PATTERNS.policyHref.test(formBody) || PATTERNS.policyText.test(stripTags(formBody)));

    if (!consentCheckboxes.length) {
      findings.push({
        ruleId: 'form-missing-consent',
        severity: 'high',
        category: 'forms',
        title: `Форма #${formIndex}: не найден отдельный чекбокс согласия на обработку ПДн`,
        article: '152-ФЗ ч. 1 ст. 9 · КоАП РФ ч. 1 / ч. 2 ст. 13.11',
        details: `Форма собирает контактные данные (${pdnInputs.slice(0, 3).join(', ')}), но не содержит чекбокса согласия с привязкой к Политике ПДн.`,
        fix: 'Добавьте пустой обязательный чекбокс <input type="checkbox" required> с текстом согласия и ссылкой на Политику обработки ПДн.',
        line: formLine,
      });
    } else {
      if (consentCheckboxes.some(c => c.checked)) {
        findings.push({
          ruleId: 'form-prechecked-consent',
          severity: 'high',
          category: 'forms',
          title: `Форма #${formIndex}: галочка согласия на обработку ПДн проставлена заранее`,
          article: '152-ФЗ ч. 1 ст. 9 · КоАП РФ ч. 1 / ч. 2 ст. 13.11',
          details: 'Атрибут checked заранее включает согласие без явного действия пользователя.',
          fix: 'Уберите атрибут checked с чекбокса согласия: пользователь должен отметить его сам.',
          line: formLine,
        });
      }
      if (!consentCheckboxes.some(c => c.required)) {
        findings.push({
          ruleId: 'form-consent-not-required',
          severity: 'medium',
          category: 'forms',
          title: `Форма #${formIndex}: чекбокс согласия не помечен как обязательный`,
          article: '152-ФЗ ч. 1 ст. 9 · КоАП РФ ч. 1 ст. 13.11',
          details: 'У чекбокса согласия отсутствует атрибут required / aria-required="true".',
          fix: 'Добавьте атрибут required на чекбокс согласия и проверяйте согласие на сервере до записи заявки.',
          line: formLine,
        });
      }
    }

    if (!hasFormPolicy) {
      findings.push({
        ruleId: 'form-missing-policy-link',
        severity: 'medium',
        category: 'forms',
        title: `Форма #${formIndex}: рядом с формой нет ссылки на Политику ПДн`,
        article: '152-ФЗ ч. 2 ст. 18.1 · КоАП РФ ч. 3 ст. 13.11',
        details: 'Внутри формы сбора ПДн не найдена ссылка на Политику обработки персональных данных.',
        fix: 'Разместите ссылку на Политику обработки ПДн прямо в подписи к чекбоксу согласия.',
        line: formLine,
      });
    }
  }

  // 6. Уведомление о cookie / метрических данных
  const visibleText = stripTags(noComments);
  const hasCookieNotice = PATTERNS.cookieNotice.test(visibleText);
  if (!hasCookieNotice) {
    findings.push({
      ruleId: 'missing-cookie-notice',
      severity: 'medium',
      category: 'cookies',
      title: 'Не обнаружено уведомление о файлах cookie / веб-аналитике',
      article: '152-ФЗ ст. 6, ст. 18.1 · КоАП РФ ч. 1 ст. 13.11',
      details: 'На странице не найден текст уведомления об использовании (или неиспользовании) файлов cookie и метрических программ.',
      fix: 'Добавьте короткое уведомление о файлах cookie со ссылкой на Политику ПДн.',
      line: 1,
    });
  }

  const counts = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const f of findings) counts[f.severity]++;

  return {
    target,
    total: findings.length,
    counts,
    riskLevel: counts.critical > 0 ? 'critical' : counts.high > 0 ? 'high' : findings.length > 0 ? 'medium' : 'clean',
    findings,
  };
}

export async function fetchPageHtml(rawUrl, {
  timeoutMs = DEFAULT_TIMEOUT_MS,
  allowPrivate = false,
  fetchImpl = fetch,
  resolveHost = lookup,
} = {}) {
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const parsed = await assertSafeUrl(currentUrl, { allowPrivate, resolveHost });
    const res = await fetchImpl(parsed.href, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'user-agent': 'rkn-152fz-check/1.0 (+https://audit152fz.ru/)',
        accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) throw new Error(`Редирект (${res.status}) без заголовка Location: ${parsed.href}`);
      currentUrl = new URL(location, parsed.href).href;
      continue;
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} при загрузке ${parsed.href}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength > MAX_HTML_BYTES) {
      throw new Error(`Страница превышает лимит ${MAX_HTML_BYTES} байт: ${parsed.href}`);
    }
    return { url: parsed.href, status: res.status, html: buf.toString('utf8') };
  }
  throw new Error(`Слишком много редиректов (>${MAX_REDIRECTS}) для ${rawUrl}`);
}

export async function scanUrl152Fz(rawUrl, options = {}) {
  const page = await fetchPageHtml(rawUrl, options);
  return {
    ...analyzeHtml152Fz(page.html, { target: page.url, baseUrl: page.url }),
    httpStatus: page.status,
  };
}

async function collectHtmlFiles(targetPath, out = []) {
  const full = resolve(targetPath);
  const info = await stat(full);
  if (info.isFile()) {
    out.push(full);
    return out;
  }
  if (info.isDirectory()) {
    const entries = await readdir(full, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const child = join(full, entry.name);
      if (entry.isDirectory()) await collectHtmlFiles(child, out);
      else if (['.html', '.htm'].includes(extname(entry.name).toLowerCase())) out.push(child);
    }
  }
  return out;
}

export async function scanPath152Fz(targetPath) {
  const files = await collectHtmlFiles(targetPath);
  if (!files.length) throw new Error(`HTML-файлы не найдены по пути "${targetPath}".`);
  const results = [];
  for (const file of files) {
    const html = await readFile(file, 'utf8');
    results.push(analyzeHtml152Fz(html, { target: file }));
  }
  return results;
}
