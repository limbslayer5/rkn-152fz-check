import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeCss152Fz, analyzeHtml152Fz, analyzeJs152Fz, filterResults } from '../src/scanner.mjs';
import { matchForeignService } from '../src/rules.mjs';

const policy = '<a href="/privacy">Политика обработки ПДн</a>';
const agreement = '<label><input type="checkbox" required>Даю согласие на обработку персональных данных</label>';
const terms = '<label><input type="checkbox" name="agree" checked>Согласен с публичной офертой</label>';
const form = (html, field = '<input type="email">') => `<form>${field}${html}</form>`;
const findings = html => analyzeHtml152Fz(html).findings.filter(f => f.category !== 'cookies');
const ids = html => findings(html).map(f => f.ruleId);
const consentIds = html => ids(form(html + policy));

test('оферта не заменяет согласие на обработку данных', () => {
  assert.deepEqual(consentIds(terms), ['form-missing-consent']);
  assert.deepEqual(consentIds('<label><input type="checkbox" name="consent">Согласен с условиями покупки</label>'),
    ['form-missing-consent']);
});

test('ознакомление с политикой и подписка на рассылку не выражают согласие на обработку данных', () => {
  const acknowledgement = '<label><input type="checkbox" required>Ознакомлен с Политикой обработки ПДн</label>';
  const subscribe = '<label><input type="checkbox" required>Даю согласие на рассылку</label>';
  assert.deepEqual(consentIds(acknowledgement + subscribe), ['form-missing-consent']);
});

test('принятие политики без согласия на обработку и явный отказ требуют проверки основания', () => {
  const checkbox = text => `<label><input type="checkbox" required>${text}</label>`;
  assert.deepEqual(consentIds(checkbox('Я согласен с политикой обработки персональных данных')), ['form-missing-consent']);
  assert.deepEqual(consentIds(checkbox('Я не даю согласия на обработку ПДн')), ['form-missing-consent']);
  assert.deepEqual(consentIds(checkbox('Я согласен на обработку ПДн в соответствии с политикой обработки ПДн')), []);
});

test('предварительный выбор оферты не влияет на отдельное согласие на ПДн', () => {
  assert.deepEqual(consentIds(terms + agreement), []);
  assert.deepEqual(consentIds(agreement + terms), []);
});

test('один чекбокс с офертой и обработкой ПДн даёт одну находку по 156-ФЗ', () => {
  const [hit, ...rest] = findings(form(`
    <label><input type="checkbox" required>
    Принимаю публичную оферту и даю согласие на обработку ПДн</label>${policy}`));
  assert.equal(hit.ruleId, 'form-bundled-consent');
  assert.match(hit.article, /156-ФЗ/);
  assert.deepEqual(rest, []);
});

test('label[for] связывает условия и согласие с нужными полями независимо от порядка', () => {
  const fields = '<input id="p" type="checkbox" required><input id="t" type="checkbox" checked>';
  const p = '<label for="p">Даю согласие на обработку ПДн</label>';
  const t = '<label for="t">Согласен с условиями сервиса</label>';
  assert.deepEqual(consentIds(t + fields + p), []);
  assert.deepEqual(consentIds(fields + p.replace('</label>', ' и принимаю <a href="/offer">документ</a></label>') + t),
    ['form-bundled-consent']);
});

test('ссылка на отдельное согласие не заменяет ссылку на политику', () => {
  const html = form('<label><input type="checkbox" required>Даю <a href="/consent-pdn.html">согласие</a></label>');
  assert.deepEqual(ids(html), ['missing-privacy-policy', 'form-missing-policy-link']);
});

test('подписи непосредственно после чекбоксов не объединяются', () => {
  const p = '<input type="checkbox" required>Я согласен на обработку ПДн';
  const t = '<input type="checkbox" checked>Принимаю оферту';
  assert.deepEqual(consentIds(p + t), []);
  assert.deepEqual(consentIds(p + ' и <a href="/terms">условия</a>'), ['form-bundled-consent']);
});

test('отрицание рассылки не скрывает принятие оферты', () => {
  const label = extra => agreement.replace('</label>', ` ${extra} без рассылок</label>`);
  assert.deepEqual(consentIds(label('')), []);
  assert.deepEqual(consentIds(label('и принимаю оферту')), ['form-bundled-consent']);
});

test('ссылка на файл в downloads не считается согласием на рекламу', () => {
  assert.deepEqual(consentIds(agreement.replace('</label>', '<a href="/downloads/pdn.pdf">PDF</a></label>')), []);
});

test('учитываются прежние проверки checked и required, неактивные поля игнорируются', () => {
  assert.deepEqual(consentIds(agreement.replace('required', 'checked')),
    ['form-prechecked-consent', 'form-consent-not-required']);
  assert.deepEqual(consentIds(agreement.replace('required', 'disabled required')), ['form-missing-consent']);
  assert.deepEqual(consentIds(`<div hidden>${agreement}</div>`), ['form-missing-consent']);
});

test('контекст чекбоксов и ссылка внутри первой формы не переходят во вторую', () => {
  const html = `${form(agreement + policy)}\n${form(terms)}`;
  const hits = findings(html);
  assert.deepEqual(hits.map(h => h.ruleId), ['form-missing-consent', 'form-missing-policy-link']);
  assert.ok(hits.every(h => h.line === 2 && h.title.includes('#2')));
});

test('форма с полем autocomplete или id распознаётся без типа email', () => {
  const html = form(policy, '<input autocomplete="tel">') +
    form(policy, '<input id="email">').replace('<form>', '<form class="research">');
  assert.deepEqual(ids(html), ['form-missing-consent', 'form-missing-consent']);
});

test('поиск, пустая форма, комментарий, шаблон и отключённые поля не инициируют проверки ПДн', () => {
  const inert = form('', '<input name="email" type="hidden"><input type="tel" disabled><input type="search">');
  assert.deepEqual(ids(`${policy}${inert}<form></form><!-- ${form('')} --><template>${form('')}</template>`), []);
});

test('ссылка в футере удовлетворяет глобальной проверке, требуется проверка доступности у формы', () => {
  assert.deepEqual(ids(`${form(agreement)}<footer>${policy}</footer>`), ['form-missing-policy-link']);
});

test('видимая подпись непосредственно до или после формы засчитывается', () => {
  assert.deepEqual(ids(`<p>${policy}</p>\n${form(agreement)}`), []);
  assert.deepEqual(ids(`${form(agreement)}\n<small>Ознакомьтесь с документом ${policy}</small>`), []);
});

test('скрытые ссылки, включая вложенные в скрытые контейнеры, не засчитываются', () => {
  for (const attr of ['hidden', 'aria-hidden="TRUE"', 'style="display: none !important;"',
    'style="color:black; visibility: hidden"', 'style="opacity:0"']) {
    const expected = ['missing-privacy-policy', 'form-missing-policy-link'];
    assert.deepEqual(ids(form(agreement + policy.replace('<a ', `<a ${attr} `))), expected);
    assert.deepEqual(ids(form(agreement + `<div ${attr}><div>${policy}</div></div>`)), expected);
  }
  assert.deepEqual(ids(form(agreement + `<div aria-hidden="false" style="opacity:0.5">${policy}</div>`)), []);
});

test('пустой якорь, заглушки и скрытый текст не считаются видимой политикой', () => {
  const links = '<a href="/privacy"></a><a href="#">Политика ПДн</a><a href="javascript:void(0)">Политика ПДн</a>' +
    '<a href="/privacy"><span hidden>Документ</span></a><a href="/cookie-policy">Политика cookie</a>';
  assert.deepEqual(ids(form(agreement + links)), ['missing-privacy-policy', 'form-missing-policy-link']);
});

test('HTML не включается в диагностические поля, имена и значения полей не выводятся', () => {
  const hits = findings(form('', '<input type="email" name="fixture-field" value="fixture-value">'));
  assert.ok(hits.length > 0);
  assert.ok(!JSON.stringify(hits).includes('fixture-'));
});

for (const [provider, host] of [
  ['Intercom', 'widget.intercom.io'], ['Intercom', 'js.intercomcdn.com'],
  ['Zendesk', 'static.zdassets.com'], ['Zendesk', 'v2.zopim.com'],
  ['HubSpot', 'js-eu1.hs-scripts.com'], ['HubSpot', 'api.hubspot.com'],
  ['HubSpot', 'js.usemessages.com'], ['Tawk.to', 'embed.tawk.to'],
]) {
  test(`распознаётся ${provider} на ${host}, повторные ссылки на хост объединяются`, () => {
    const hits = findings(`${policy}\n<script src="//${host}/fixture-id?key=fixture-key"></script>
      <iframe src="https://${host}/other"></iframe>`);
    assert.deepEqual(hits.map(h => h.ruleId), ['foreign-crm-widget']);
    assert.ok(hits[0].title.includes(provider));
    assert.equal(hits[0].line, 2);
    assert.match(hits[0].article, /420-ФЗ/);
    assert.ok(!JSON.stringify(hits).includes('fixture-'));
  });
}

for (const [provider, url] of [
  ['hCaptcha', 'https://js.hcaptcha.com/1/api.js'],
  ['Turnstile', 'https://challenges.cloudflare.com/turnstile/v0/api.js'],
  ['reCAPTCHA', 'https://www.google.com/recaptcha/enterprise.js'],
  ['reCAPTCHA', 'https://www.gstatic.com/recaptcha/releases/v1/recaptcha.js'],
  ['reCAPTCHA', 'https://www.recaptcha.net/recaptcha/api.js'],
]) {
  test(`распознаётся ${provider} на ${new URL(url).hostname}`, () => {
    const hit = matchForeignService(url);
    assert.equal(hit.id, 'foreign-captcha');
    assert.ok(hit.service.includes(provider));
    assert.match(hit.article, /420-ФЗ/);
    assert.deepEqual(ids(`${policy}<script src="${url}"></script>`), ['foreign-captcha']);
  });
}

test('класс капчи с data-sitekey распознаётся даже без адреса загрузчика, значение ключа не выводится', () => {
  for (const [marker, provider] of [['g-recaptcha', 'reCAPTCHA'], ['cf-turnstile', 'Turnstile'], ['h-captcha', 'hCaptcha']]) {
    const widget = `<div data-sitekey="fixture-sitekey" class="widget ${marker}"></div>`;
    const hits = findings(`${policy}\n${widget}${widget}`);
    assert.deepEqual(hits.map(h => h.ruleId), ['foreign-captcha']);
    assert.equal(hits[0].line, 2);
    assert.ok(hits[0].title.includes(provider));
    assert.ok(!JSON.stringify(hits).includes('fixture-sitekey'));
  }
});

test('маркеры капчи без ключа, со схожим классом и в неактивной разметке пропускаются', () => {
  const widget = '<div class="h-captcha" data-sitekey="fixture-sitekey"></div>';
  assert.deepEqual(ids(`${policy}
    <div class="g-recaptcha"></div><div class="cf-turnstile-demo" data-sitekey="fixture"></div>
    <button disabled class="h-captcha" data-sitekey="fixture">Далее</button>
    <section hidden>${widget}</section><div inert>${widget}</div><template>${widget}</template>
    <script>const text = '${widget}';</script>`), []);
});

test('URL капчи вместе с разметкой дают одну находку по скрипту', () => {
  const html = `${policy}\n<div class="cf-turnstile" data-sitekey="fixture"></div>
    <script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script>`;
  const hits = findings(html);
  assert.deepEqual(hits.map(h => h.ruleId), ['foreign-captcha']);
  assert.equal(hits[0].line, 3);
});

test('чужие поддомены, похожие пути и прочие ресурсы Cloudflare не считаются капчей или чатом', () => {
  for (const url of [
    'https://intercom.io.example.org/widget', 'https://notzendesk.com/', 'https://embed.tawk.to.example.org/',
    'https://www.google.com/recaptcha-demo', 'https://example.org/a.google.com/recaptcha/api.js',
    'https://hcaptcha.com.example.org/', 'https://challenges.cloudflare.com/cdn-cgi/challenge-platform/test',
    'https://smartcaptcha.yandexcloud.net/captcha.js', 'https://example.org/?url=https://www.hcaptcha.com/',
  ]) assert.equal(matchForeignService(url), null);
});

test('обычная ссылка, комментарий и неактивный шаблон не являются подключением виджета', () => {
  assert.deepEqual(ids(`${policy}<a href="https://www.hubspot.com/">Справка</a>
    <!-- <script src="https://js.hcaptcha.com/1/api.js"></script> -->
    <template><iframe src="https://embed.tawk.to/widget"></iframe></template>`), []);
});

test('адреса без протокола обнаруживаются во встроенном скрипте и отдельных JS и CSS', () => {
  const script = 'widget.src = "//widget.intercom.io/widget/123";';
  assert.deepEqual(ids(`${policy}<script>${script}</script>`), ['foreign-crm-widget']);
  assert.deepEqual(analyzeJs152Fz(script).findings.map(f => f.ruleId), ['foreign-crm-widget']);
  assert.deepEqual(analyzeCss152Fz('@import "//js.hcaptcha.com/style.css"').findings.map(f => f.ruleId),
    ['foreign-captcha']);
});

test('существующие ID фильтруют каждую категорию независимо', () => {
  const result = analyzeHtml152Fz(`${form(terms)}<script src="https://widget.intercom.io/widget"></script>
    <script src="https://js.hcaptcha.com/1/api.js"></script>`);
  const ignored = ['foreign-crm-widget', 'form-missing-consent', 'form-missing-policy-link'];
  const [filtered] = filterResults([result], { ignoreRules: ignored });
  assert.deepEqual(filtered.findings.map(f => f.ruleId).sort(),
    ['foreign-captcha', 'missing-cookie-notice', 'missing-privacy-policy']);
});
