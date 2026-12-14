import { readFile, readdir, stat } from 'node:fs/promises';
import { lookup } from 'node:dns/promises';
import net from 'node:net';
import { extname, join, resolve } from 'node:path';
import { matchForeignFormAction, matchForeignService, PATTERNS } from './rules.mjs';

export const MAX_HTML_BYTES = 2 * 1024 * 1024;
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
      .replace(/<template\b[\s\S]*?<\/template>/gi, ' ')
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

function maskSpan(str) {
  return str.replace(/[^\n]/g, ' ');
}

function maskComments(html) {
  return String(html || '').replace(/<!--[\s\S]*?-->/g, maskSpan);
}

function maskNonMarkupBodies(html) {
  return String(html || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, maskSpan)
    .replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, maskSpan)
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, maskSpan);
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

function isPolicyAnchor(href, text, title = '') {
  if (!href || /^(?:#|javascript:|mailto:|tel:|data:)/i.test(href.trim())) return false;
  const combinedText = (text + ' ' + title).trim();
  if (PATTERNS.nonPolicyHref.test(href) && !/политик/iu.test(combinedText)) return false;
  if (PATTERNS.nonPolicyText.test(text.trim())) return false;
  return PATTERNS.policyHref.test(href) || PATTERNS.policyText.test(combinedText);
}

function parseIpv4(clean) {
  const parts = clean.split('.').map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return parts;
}

function isPrivateIpv4Parts([a, b, c]) {
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true; // 0/8, 10/8, 127/8, multicast/reserved 224+/4
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64/10
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF protocol / TEST-NET-1
  if (a === 192 && b === 88 && c === 99) return true; // 6to4 relay
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  return false;
}

export function isPrivateIp(ip) {
  const raw = String(ip || '').trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (!raw) return true;
  if (raw.startsWith('::ffff:')) {
    const tail = raw.slice(7);
    if (net.isIPv4(tail)) return isPrivateIp(tail);
    const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(tail);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      return isPrivateIpv4Parts([(hi >> 8) & 255, hi & 255, (lo >> 8) & 255, lo & 255]);
    }
    return true;
  }
  if (net.isIPv4(raw)) {
    const parts = parseIpv4(raw);
    return !parts || isPrivateIpv4Parts(parts);
  }
  if (net.isIPv6(raw)) {
    if (raw === '::' || raw === '::1' || raw === '0:0:0:0:0:0:0:0' || raw === '0:0:0:0:0:0:0:1') return true;
    const firstGroup = raw.split(':')[0] || '';
    // ULA fc00::/7, link-local fe80::/10, site-local fec0::/10, multicast ff00::/8
    if (/^(?:fc|fd|fe[89ab]|fe[cdef]|ff)/i.test(firstGroup)) return true;
    // NAT64 64:ff9b::/96, documentation 2001:db8::/32, Teredo 2001::/32, 6to4 2002::/16, discard 100::/64
    if (/^(?:64:ff9b:|2001:db8:|2001:0?:|2002:|100::)/i.test(raw)) return true;
    return false;
  }
  return true;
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
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!allowPrivate) {
    if (
      !host ||
      host === 'localhost' ||
      /\.(?:localhost|local|internal|lan|home|arpa)$/i.test(host)
    ) {
      throw new Error(`Заблокирован локальный хост "${host}". Для локальной проверки укажите --allow-private.`);
    }
    if (net.isIP(host)) {
      if (isPrivateIp(host)) {
        throw new Error(`Заблокирован приватный IP "${host}". Для локальной проверки укажите --allow-private.`);
      }
    } else {
      const records = await resolveHost(host, { all: true });
      if (!Array.isArray(records) || !records.length || records.some(r => isPrivateIp(r.address))) {
        throw new Error(`Домен "${host}" указывает на приватный IP. Для локальной проверки укажите --allow-private.`);
      }
    }
  }
  return parsed;
}

function finalizeResult(target, findings) {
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

export function analyzeCss152Fz(css, { target = 'styles.css', baseUrl = null } = {}) {
  const source = String(css || '');
  const noComments = source.replace(/\/\*[\s\S]*?\*\//g, maskSpan);
  const findings = [];
  const seen = new Set();
  const check = (rawUrl, kind, offset) => {
    const resolved = resolveMaybe(rawUrl, baseUrl);
    if (!resolved) return;
    const hit = matchForeignService(resolved);
    if (!hit) return;
    const key = `${hit.id}|${hit.host}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push({
      ruleId: hit.id,
      severity: hit.severity,
      category: hit.category,
      title: `Зарубежный сервис в CSS: ${hit.service} (${hit.host})`,
      article: hit.article,
      details: `${hit.details} Источник: ${kind} (${hit.cleanUrl}).`,
      fix: hit.fix,
      line: lineAt(source, offset),
    });
  };
  for (const m of noComments.matchAll(/url\(\s*['"]?(https?:\/\/[^'")\s]+)['"]?\s*\)/gi)) {
    check(m[1], 'CSS url()', m.index);
  }
  for (const m of noComments.matchAll(/@import\s+(?:url\(\s*)?['"](https?:\/\/[^'"]+)['"]/gi)) {
    check(m[1], 'CSS @import', m.index);
  }
  return finalizeResult(target, findings);
}

export function analyzeJs152Fz(js, { target = 'bundle.js' } = {}) {
  const source = String(js || '');
  const findings = [];
  const seen = new Set();
  for (const m of source.matchAll(/https?:\/\/(?:[a-z0-9._-]+@)?[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s'"`)<>\\]*)?/gi)) {
    const hit = matchForeignService(m[0]);
    if (!hit) continue;
    const key = `${hit.id}|${hit.host}`;
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({
      ruleId: hit.id,
      severity: hit.severity,
      category: hit.category,
      title: `Зарубежный эндпоинт в JS-бандле: ${hit.service} (${hit.host})`,
      article: hit.article,
      details: `${hit.details} Источник: JS-файл (${hit.cleanUrl}).`,
      fix: hit.fix,
      line: lineAt(source, m.index),
    });
  }
  return finalizeResult(target, findings);
}

export function analyzeHtml152Fz(html, { target = 'input.html', baseUrl = null } = {}) {
  const source = String(html || '');
  const noComments = maskComments(source);
  const markupOnly = maskNonMarkupBodies(noComments);
  const findings = [];
  const seenForeign = new Set();

  const checkForeignUrl = (rawUrl, sourceKind, line, { isFormAction = false, severityOverride = null } = {}) => {
    const resolved = resolveMaybe(rawUrl, baseUrl);
    if (!resolved) return;
    const hit = isFormAction ? matchForeignFormAction(resolved, baseUrl) : matchForeignService(resolved);
    if (!hit) return;
    const dedupe = `${hit.id}|${hit.host}`;
    if (seenForeign.has(dedupe)) return;
    seenForeign.add(dedupe);
    findings.push({
      ruleId: hit.id,
      severity: severityOverride || hit.severity,
      category: hit.category,
      title: `Зарубежный сервис: ${hit.service} (${hit.host})`,
      article: hit.article,
      details: `${hit.details} Источник: ${sourceKind} (${hit.cleanUrl}).`,
      fix: hit.fix,
      line,
    });
  };

  // 1. Внешние ресурсы в HTML-тегах (script, link, iframe, img, embed, object) — на noComments с замаскированными <template>
  const noTemplate = noComments.replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, maskSpan);
  const tagRe = /<(script|link|iframe|img|embed|object)\b((?:[^>"']|"[^"]*"|'[^']*')*)\/?>/gi;
  let m;
  while ((m = tagRe.exec(noTemplate))) {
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

  // 2. Внешние url(...) и @import в <style>
  const styleRe = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  while ((m = styleRe.exec(noTemplate))) {
    const line = lineAt(source, m.index);
    for (const u of m[1].matchAll(/url\(\s*['"]?(https?:\/\/[^'")\s]+)['"]?\s*\)/gi)) {
      checkForeignUrl(u[1], '<style> url()', line);
    }
    for (const u of m[1].matchAll(/@import\s+(?:url\(\s*)?['"](https?:\/\/[^'"]+)['"]/gi)) {
      checkForeignUrl(u[1], '<style> @import', line);
    }
  }

  // 3. Явные URL зарубежных трекеров во встроенных <script>
  const inlineScriptRe = /<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi;
  while ((m = inlineScriptRe.exec(noTemplate))) {
    const line = lineAt(source, m.index);
    for (const u of m[1].matchAll(/https?:\/\/(?:[a-z0-9._-]+@)?[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s'"`)<>]*)?/gi)) {
      checkForeignUrl(u[0], 'встроенный <script>', line);
    }
  }

  // 4. Глобальная ссылка на Политику обработки ПДн (строго вне <script>/<template>/<style>; ToS != Политика)
  const anchorRe = /<a\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/a>/gi;
  const policyLinks = [];
  while ((m = anchorRe.exec(markupOnly))) {
    const attrs = parseAttributes(m[1] || '');
    const text = stripTags(m[2] || '');
    const href = attrs.href || '';
    if (isPolicyAnchor(href, text, attrs.title || '')) {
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

  // 5. Проверка форм сбора ПДн (вне <script>/<template>/<style>, с form[action], sibling <span>, 156-ФЗ, реальной ссылкой политики)
  const formRe = /<form\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/form>/gi;
  let formIndex = 0;
  while ((m = formRe.exec(markupOnly))) {
    const formAttrs = parseAttributes(m[1] || '');
    const formBody = m[2] || '';
    const formLine = lineAt(source, m.index);

    if (formAttrs.action) {
      checkForeignUrl(formAttrs.action, '<form action>', formLine, { isFormAction: true });
    }

    if ((formAttrs.role || '').toLowerCase() === 'search' || /search/i.test(formAttrs.class || '')) continue;

    // Собираем текстовые подписи <label> и ссылки внутри них
    const labelsById = new Map();
    const labelBlocks = [];
    for (const lm of formBody.matchAll(/<label\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/label>/gi)) {
      const la = parseAttributes(lm[1] || '');
      const lt = stripTags(lm[2] || '');
      const hrefs = [...lm[2].matchAll(/<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)]
        .map(am => am[1] ?? am[2] ?? am[3] ?? '');
      if (la.for) labelsById.set(la.for, { text: lt, hrefs });
      labelBlocks.push({ raw: lm[0], text: lt, hrefs, start: lm.index, end: lm.index + lm[0].length });
    }

    const pdnInputs = [];
    const consentCheckboxes = [];
    for (const im of formBody.matchAll(/<(input|textarea)\b((?:[^>"']|"[^"]*"|'[^']*')*)\/?>/gi)) {
      const tag = im[1].toLowerCase();
      const ia = parseAttributes(im[2] || '');
      const type = tag === 'textarea' ? 'textarea' : (ia.type || 'text').toLowerCase();
      if (Object.hasOwn(ia, 'disabled') || Object.hasOwn(ia, 'hidden')) continue;
      if (['hidden', 'submit', 'button', 'reset', 'radio', 'range', 'color', 'search', 'file', 'image'].includes(type)) continue;

      const wrapLabel = labelBlocks.find(lb => im.index > lb.start && im.index < lb.end);
      const extLabel = ia.id ? labelsById.get(ia.id) : null;
      let siblingText = '';
      let siblingHrefs = [];
      if (!wrapLabel && !extLabel && type === 'checkbox') {
        // Immediate sibling <span>/<div>/<p> without nested inputs (prevents false positives & sibling leakage)
        const after = formBody.slice(im.index + im[0].length, im.index + im[0].length + 600);
        const sib = /^\s*<(span|div|p|small|em|strong)\b[^>]*>([\s\S]*?)<\/\1>/i.exec(after);
        if (sib && !/<(?:input|textarea|select|form)\b/i.test(sib[2])) {
          siblingText = stripTags(sib[2]);
          siblingHrefs = [...sib[2].matchAll(/<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)]
            .map(am => am[1] ?? am[2] ?? am[3] ?? '');
        }
      }

      const labelText = [
        extLabel ? extLabel.text : '',
        wrapLabel ? wrapLabel.text : '',
        siblingText,
        ia['aria-label'] || '',
        ia.name || '',
        ia.placeholder || '',
      ].join(' ');
      const labelHrefs = [...(extLabel?.hrefs || []), ...(wrapLabel?.hrefs || []), ...siblingHrefs];

      if (type === 'checkbox') {
        if (PATTERNS.consentText.test(labelText)) {
          const bundled = !PATTERNS.bundledNegation.test(labelText) &&
            (PATTERNS.bundledConsent.test(labelText) || labelHrefs.some(h => PATTERNS.bundledConsentHref.test(h)));
          consentCheckboxes.push({
            checked: Object.hasOwn(ia, 'checked'),
            required: Object.hasOwn(ia, 'required') || ia['aria-required'] === 'true',
            bundled,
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

    // Требуем реальную ссылку <a> на Политику ПДн (а не /about + случайное слово в тексте формы!)
    let hasFormPolicy = false;
    for (const am of formBody.matchAll(/<a\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/a>/gi)) {
      const aa = parseAttributes(am[1] || '');
      const at = stripTags(am[2] || '');
      if (isPolicyAnchor(aa.href || '', at, aa.title || '')) {
        hasFormPolicy = true;
        break;
      }
    }

    if (!consentCheckboxes.length) {
      findings.push({
        ruleId: 'form-missing-consent',
        severity: 'critical',
        category: 'forms',
        title: `Форма #${formIndex}: не найден отдельный чекбокс согласия на обработку ПДн`,
        article: '152-ФЗ ч. 1 ст. 9 · КоАП РФ ч. 1 / ч. 2 ст. 13.11',
        details: `Форма собирает контактные данные (${pdnInputs.slice(0, 3).join(', ')}), но не содержит чекбокса согласия с привязкой к Политике ПДн.`,
        fix: 'Добавьте пустой обязательный чекбокс <input type="checkbox" required> с отдельным текстом согласия (/consent-pdn.html) и ссылкой на Политику обработки ПДн.',
        line: formLine,
      });
    } else {
      if (consentCheckboxes.some(c => c.checked)) {
        findings.push({
          ruleId: 'form-prechecked-consent',
          severity: 'critical',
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
      if (consentCheckboxes.some(c => c.bundled)) {
        findings.push({
          ruleId: 'form-bundled-consent',
          severity: 'high',
          category: 'forms',
          title: `Форма #${formIndex}: согласие на ПДн объединено в один чекбокс с офертой, условиями или рекламой (156-ФЗ)`,
          article: '152-ФЗ ч. 1 ст. 9 (в ред. 156-ФЗ с 01.09.2025), ст. 18 38-ФЗ · КоАП РФ ч. 1 ст. 13.11',
          details: 'Один чекбокс совмещает согласие на обработку ПДн с офертой, пользовательским соглашением или рекламной рассылкой.',
          fix: 'Вынесите согласие на обработку ПДн в отдельный чекбокс и отдельный документ (/consent-pdn.html).',
          line: formLine,
        });
      }
    }

    if (!hasFormPolicy) {
      findings.push({
        ruleId: 'form-missing-policy-link',
        severity: 'high',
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
  const visibleText = stripTags(markupOnly);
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

  return finalizeResult(target, findings);
}

async function readResponseWithCap(res, limit = MAX_HTML_BYTES) {
  const lenHeader = res.headers?.get?.('content-length');
  if (lenHeader && /^\d+$/.test(lenHeader.trim()) && Number(lenHeader.trim()) > limit) {
    throw new Error(`Страница превышает лимит ${limit} байт.`);
  }
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const buf = Buffer.from(value);
        total += buf.byteLength;
        if (total > limit) {
          await reader.cancel().catch(() => {});
          throw new Error(`Страница превышает лимит ${limit} байт.`);
        }
        chunks.push(buf);
      }
    } finally {
      reader.releaseLock();
    }
    return Buffer.concat(chunks, total);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength > limit) {
    throw new Error(`Страница превышает лимит ${limit} байт.`);
  }
  return buf;
}

function decodeHtmlBytes(buf, contentType = '') {
  const head = buf.toString('latin1', 0, Math.min(buf.length, 16384));
  const match = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType + ';' + head);
  const charset = match ? match[1].trim() : '';
  if (charset) {
    try {
      return new TextDecoder(charset).decode(buf);
    } catch {
      // Fallback to utf-8 on unknown charset
    }
  }
  return new TextDecoder('utf-8').decode(buf);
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
        'user-agent': 'Mozilla/5.0 (compatible; rkn-152fz-check/2.0; +https://audit152fz.ru/)',
        accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
        'accept-language': 'ru-RU,ru;q=0.9',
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
    const contentType = res.headers?.get?.('content-type') || '';
    if (contentType && !/^(?:text\/html|application\/xhtml\+xml)\b/i.test(contentType)) {
      throw new Error(`Ожидался HTML-документ, получен Content-Type "${contentType}": ${parsed.href}`);
    }
    const buf = await readResponseWithCap(res, MAX_HTML_BYTES);
    return { url: parsed.href, status: res.status, html: decodeHtmlBytes(buf, contentType) };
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

const SCANNABLE_EXTS = new Set(['.html', '.htm', '.css', '.js', '.mjs']);

function matchesIgnorePath(targetPath, ignorePaths) {
  if (!ignorePaths?.length) return false;
  const norm = String(targetPath || '').replaceAll('\\', '/');
  return ignorePaths.some(pattern => {
    const p = String(pattern || '').trim().replaceAll('\\', '/');
    if (!p) return false;
    if (p.includes('*')) {
      const re = new RegExp(
        p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('**', '.*').replaceAll('*', '[^/]*'),
        'i'
      );
      return re.test(norm);
    }
    return norm.toLowerCase().includes(p.toLowerCase());
  });
}

async function collectScanFiles(targetPath, { ignorePaths = [] } = {}, out = []) {
  const full = resolve(targetPath);
  const info = await stat(full);
  if (info.isFile()) {
    if (!matchesIgnorePath(full, ignorePaths)) out.push(full);
    return out;
  }
  if (info.isDirectory()) {
    const entries = await readdir(full, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const child = join(full, entry.name);
      if (matchesIgnorePath(child, ignorePaths)) continue;
      if (entry.isDirectory()) await collectScanFiles(child, { ignorePaths }, out);
      else if (SCANNABLE_EXTS.has(extname(entry.name).toLowerCase())) out.push(child);
    }
  }
  return out;
}

export function filterResults(results, { ignoreRules = [], ignorePaths = [] } = {}) {
  const ignoredRuleSet = new Set(ignoreRules.map(r => String(r || '').trim().toLowerCase()).filter(Boolean));
  const out = [];
  for (const r of results) {
    if (matchesIgnorePath(r.target, ignorePaths)) continue;
    const filtered = ignoredRuleSet.size
      ? r.findings.filter(f => !ignoredRuleSet.has(String(f.ruleId || '').toLowerCase()))
      : r.findings;
    out.push({
      ...r,
      ...finalizeResult(r.target, filtered),
    });
  }
  return out;
}

export async function scanPath152Fz(targetPath, { ignorePaths = [], ignoreRules = [] } = {}) {
  const files = await collectScanFiles(targetPath, { ignorePaths });
  if (!files.length) throw new Error(`Файлы HTML/CSS/JS не найдены по пути "${targetPath}".`);
  const results = [];
  for (const file of files) {
    const content = await readFile(file, 'utf8');
    const ext = extname(file).toLowerCase();
    if (ext === '.css') results.push(analyzeCss152Fz(content, { target: file }));
    else if (ext === '.js' || ext === '.mjs') results.push(analyzeJs152Fz(content, { target: file }));
    else results.push(analyzeHtml152Fz(content, { target: file }));
  }
  return filterResults(results, { ignoreRules, ignorePaths });
}
