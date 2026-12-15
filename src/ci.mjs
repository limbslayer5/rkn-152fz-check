import { targetLabel, validateResult } from './print.mjs';
import { SEVERITY_RANK } from './rules.mjs';

const label = '152-ФЗ';
const keys = Object.keys(SEVERITY_RANK);

// Keep only XML 1.0 characters. Lone surrogates are invalid even in attributes.
function xml(value) {
  return String(value).replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '\uFFFD')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}

function validate(results, errors) {
  if (!Array.isArray(results) || !Array.isArray(errors) || (!results.length && !errors.length)) throw new TypeError('Нет результатов проверки');
  for (const result of results) validateResult(result, keys);
  for (const error of errors) {
    if (!error || [error.target, error.message].some(v => typeof v !== 'string' || !v.trim())) throw new TypeError('Неполное описание ошибки');
  }
}

export function renderJUnit(results, errors = []) {
  validate(results, errors);
  const cases = [];
  let failures = 0;
  let index = 0;
  for (const result of [...results, ...errors]) {
    const target = targetLabel(result.target);
    // URLs with different queries may share a redacted label. GitLab needs
    // unique names even for repeated rules on the same line.
    const page = ++index + ' · ' + target;
    const test = (name, body) => cases.push('    <testcase classname="' + xml(label) + '" name="'
      + xml(page + ' · ' + name) + '" time="0">' + body + '</testcase>');
    if (index > results.length) {
      test('HTTP', '<error type="scan" message="' + xml(result.message) + '">' + xml(target) + '</error>');
    } else if (!result.findings.length) {
      test('OK', '');
    } else {
      for (const [i, finding] of result.findings.entries()) {
        failures++;
        test(finding.ruleId + ' #' + (i + 1) + ' L' + finding.line,
          '<failure type="' + xml(finding.severity) + '" message="' + xml(finding.title)
          + '">' + xml(finding.fix) + '</failure>');
      }
    }
  }
  const attrs = ' tests="' + cases.length + '" failures="' + failures + '" errors="' + errors.length + '" time="0"';
  return ['<?xml version="1.0" encoding="UTF-8"?>', '<testsuites' + attrs + '>',
    '  <testsuite name="' + xml(label) + '"' + attrs + '>', ...cases, '  </testsuite>', '</testsuites>'].join('\n');
}

export function renderBadge(results, errors = []) {
  validate(results, errors);
  const count = results.reduce((sum, page) => sum + page.total, 0);
  const message = errors.length ? 'не завершено' : count ? 'замечаний ' + count : 'без замечаний';
  const color = errors.length ? 'lightgrey' : count ? 'red' : 'brightgreen';
  return JSON.stringify({ schemaVersion: 1, label, message, color }, null, 2);
}
