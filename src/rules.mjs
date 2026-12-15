// Справочник технических признаков риска по 152-ФЗ, 156-ФЗ, 23-ФЗ и ст. 13.11 КоАП РФ (с учётом 420-ФЗ от 30.11.2024).

export const DISCLAIMER =
  'Инструмент фиксирует технические признаки риска в публичном HTML/CSS/JS для проверки разработчиком и юристом и не заменяет юридическое заключение или официальную проверку Роскомнадзора.';

export const SEVERITY_RANK = { critical: 4, high: 3, medium: 2, low: 1 };

const CHAT_PROVIDERS = {
  'intercom.io': 'Intercom',
  'intercomcdn.com': 'Intercom',
  'intercom.com': 'Intercom',
  'zendesk.com': 'Zendesk',
  'zdassets.com': 'Zendesk',
  'zopim.com': 'Zendesk',
  'hubspot.com': 'HubSpot',
  'hubspot.net': 'HubSpot',
  'hs-scripts.com': 'HubSpot',
  'hs-messages.com': 'HubSpot',
  'usemessages.com': 'HubSpot',
  'tawk.to': 'Tawk.to',
};

export const FOREIGN_SERVICES = [
  {
    id: 'foreign-analytics-ga',
    category: 'analytics',
    service: 'Google Analytics',
    severity: 'critical',
    hosts: ['google-analytics.com', 'analytics.google.com', 'ssl.google-analytics.com'],
    article: '152-ФЗ ст. 12, ч. 5 ст. 18 · КоАП РФ ч. 1 / ч. 8 ст. 13.11',
    details: 'Подключение домена Google Analytics может передавать IP-адрес и cookie-идентификаторы посетителя на зарубежные серверы.',
    fix: 'Отключите Google Analytics и используйте российскую веб-аналитику (например, Яндекс Метрику) с отражением в Политике ПДн.',
  },
  {
    id: 'foreign-gtm',
    category: 'analytics',
    service: 'Google Tag Manager',
    severity: 'critical',
    hosts: ['googletagmanager.com'],
    article: '152-ФЗ ст. 12, ч. 5 ст. 18 · КоАП РФ ч. 1 / ч. 8 ст. 13.11',
    details: 'Контейнер Google Tag Manager обращается к серверам Google при загрузке страницы.',
    fix: 'Вынесите российские счётчики напрямую в шаблон сайта и уберите googletagmanager.com.',
  },
  {
    id: 'foreign-fonts',
    category: 'fonts',
    service: 'Зарубежные веб-шрифты (Google Fonts / Typekit / Bunny)',
    severity: 'high',
    hosts: ['fonts.googleapis.com', 'fonts.gstatic.com', 'use.typekit.net', 'fonts.bunny.net'],
    article: '152-ФЗ ст. 12, ч. 5 ст. 18 · КоАП РФ ч. 1 ст. 13.11',
    details: 'Загрузка шрифтов с зарубежных доменов отправляет IP-адрес и заголовки браузера за пределы РФ.',
    fix: 'Разместите файлы .woff2 локально на сервере в РФ и подключите через @font-face либо используйте системные шрифты.',
  },
  {
    id: 'foreign-captcha',
    category: 'captcha',
    service: 'Зарубежная капча (reCAPTCHA / Turnstile / hCaptcha)',
    severity: 'critical',
    markers: {
      'h-captcha': 'hCaptcha',
      'cf-turnstile': 'Cloudflare Turnstile',
      'g-recaptcha': 'Google reCAPTCHA',
    },
    hosts: ['recaptcha.net', 'recaptcha.google.com', 'recaptchaenterprise.googleapis.com', 'hcaptcha.com'],
    urlPatterns: [
      /^(?:[\w-]+\.)*(?:google|gstatic)\.com\/recaptcha(?:\/|$)/i,
      /^challenges\.cloudflare\.com\/(?:cdn-cgi\/challenge-platform\/[^?#]*\/)?turnstile(?:\/|$)/i,
    ],
    article: '152-ФЗ ст. 12, ч. 5 ст. 18 · КоАП РФ ст. 13.11 (с учётом 420-ФЗ)',
    details: 'Найден адрес зарубежной капчи. При загрузке виджета поставщик может получать IP-адрес и сведения о браузере.',
    fix: 'Проверьте сетевые запросы капчи, состав данных и место обработки. При необходимости замените виджет серверной защитой формы.',
  },
  {
    id: 'foreign-video-embed',
    category: 'embed',
    service: 'Встроенное видео YouTube / Vimeo',
    severity: 'high',
    hosts: ['youtube.com', 'youtu.be', 'youtube-nocookie.com', 'ytimg.com', 'vimeo.com', 'player.vimeo.com'],
    article: '152-ФЗ ст. 12 · КоАП РФ ч. 1 ст. 13.11',
    details: 'Прямой iframe видеоплеера обращается к зарубежным серверам сразу при открытии страницы.',
    fix: 'Перенесите видео на VK Видео / RuTube или замените iframe на локальную картинку-превью с загрузкой по клику.',
  },
  {
    id: 'foreign-maps',
    category: 'maps',
    service: 'Google Maps Embed / API',
    severity: 'high',
    hosts: ['maps.googleapis.com', 'maps.gstatic.com'],
    urlPatterns: [/(?:^|\.)google\.com\/maps\/embed\b/i, /(?:^|\.)maps\.google\.com\b/i],
    article: '152-ФЗ ст. 12, ч. 5 ст. 18 · КоАП РФ ч. 1 ст. 13.11',
    details: 'Карта Google Maps отправляет IP-адрес и параметры устройства посетителя на зарубежные серверы Google.',
    fix: 'Замените Google Maps на Яндекс Карты (Конструктор карт / JS API в РФ) или 2ГИС.',
  },
  {
    id: 'foreign-form',
    category: 'form',
    service: 'Google Forms / Formspree / зарубежный обработчик форм',
    severity: 'critical',
    hosts: [
      'formspree.io', 'forms.gle', 'typeform.com', 'tally.so',
      'jotform.com', 'wufoo.com', 'formstack.com', 'hsforms.com',
      'list-manage.com', 'mailchimp.com', 'getresponse.com', 'airtable.com',
    ],
    urlPatterns: [/(?:^|\.)docs\.google\.com\/forms\b/i],
    article: '152-ФЗ ч. 5 ст. 18 (23-ФЗ локализация), ст. 12 · КоАП РФ ч. 1 / ч. 8 ст. 13.11',
    details: 'Форма передаёт персональные данные напрямую на зарубежный сервис сбора заявок.',
    fix: 'Перенесите приём заявок на собственный сервер в РФ, Яндекс Формы или российскую CRM (Битрикс24 / amoCRM РФ).',
  },
  {
    id: 'foreign-cdn',
    category: 'cdn',
    service: 'Зарубежный CDN (cdnjs / jsDelivr / unpkg / jQuery / FontAwesome)',
    severity: 'high',
    hosts: ['cdnjs.cloudflare.com', 'cdn.jsdelivr.net', 'unpkg.com', 'code.jquery.com', 'kit.fontawesome.com'],
    article: '152-ФЗ ст. 12, ч. 5 ст. 18 · КоАП РФ ч. 1 ст. 13.11',
    details: 'Подключение JS/CSS/иконок с зарубежного CDN отправляет IP-адрес и заголовки браузера на иностранные серверы.',
    fix: 'Скачайте используемые библиотеки локально на свой хостинг в РФ и подключайте их со своего домена.',
  },
  {
    id: 'foreign-wp-leak',
    category: 'cms-leak',
    service: 'Утечка WordPress / Automattic (Gravatar / Jetpack / s.w.org)',
    severity: 'high',
    hosts: ['stats.wp.com', 's.w.org', 'gravatar.com', 'i0.wp.com', 'i1.wp.com', 'i2.wp.com'],
    article: '152-ФЗ ст. 12, ч. 5 ст. 18 · КоАП РФ ч. 1 ст. 13.11',
    details: 'Стандартные компоненты WordPress/Jetpack обращаются к зарубежным серверам Automattic.',
    fix: 'Отключите wp-emoji (s.w.org), Gravatar и Jetpack CDN/Stats в functions.php и храните медиафайлы в РФ.',
  },
  {
    id: 'foreign-ads-google',
    category: 'ads',
    service: 'Google Ads / DoubleClick',
    severity: 'critical',
    hosts: ['doubleclick.net', 'googlesyndication.com', 'googleadservices.com'],
    article: '152-ФЗ ст. 12, ч. 5 ст. 18 · КоАП РФ ч. 1 / ч. 8 ст. 13.11',
    details: 'На странице остались рекламные теги Google Ads или DoubleClick.',
    fix: 'Удалите устаревшие скрипты Google Ads / DoubleClick из шаблона и очистите кэш.',
  },
  {
    id: 'foreign-meta-pixel',
    category: 'ads',
    service: 'Meta Pixel / Facebook SDK',
    severity: 'critical',
    hosts: ['connect.facebook.net', 'pixel.facebook.com'],
    urlPatterns: [/(?:^|\.)facebook\.com\/tr\b/i],
    article: '152-ФЗ ст. 12 · КоАП РФ ч. 1 ст. 13.11',
    details: 'На странице найдены подключения Meta Pixel / Facebook SDK (деятельность Meta запрещена в РФ).',
    fix: 'Удалите код fbevents.js и любые обращения к connect.facebook.net из всех шаблонов сайта.',
  },
  {
    id: 'foreign-session-replay',
    category: 'analytics',
    service: 'Hotjar / Microsoft Clarity',
    severity: 'critical',
    hosts: ['hotjar.com', 'hotjar.io', 'clarity.ms'],
    article: '152-ФЗ ст. 12, ч. 5 ст. 18 · КоАП РФ ч. 1 / ч. 8 ст. 13.11',
    details: 'Зарубежный скрипт записи сессий обращается к иностранным серверам.',
    fix: 'Удалите зарубежный трекер и оставьте российскую аналитику с указанием в Политике ПДн.',
  },
  {
    id: 'foreign-cloudflare-analytics',
    category: 'analytics',
    service: 'Cloudflare Web Analytics',
    severity: 'high',
    hosts: ['cloudflareinsights.com'],
    article: '152-ФЗ ст. 12 · КоАП РФ ч. 1 ст. 13.11',
    details: 'Скрипт Cloudflare Web Analytics отправляет телеметрию визита на зарубежные серверы Cloudflare.',
    fix: 'Отключите Cloudflare Web Analytics в панели Cloudflare и удалите beacon.min.js.',
  },
  {
    id: 'foreign-telemetry',
    category: 'telemetry',
    service: 'Sentry / Firebase (зарубежная телеметрия / БД)',
    severity: 'high',
    hosts: ['sentry.io', 'firebaseio.com', 'firebasedatabase.app', 'firebaseapp.com'],
    article: '152-ФЗ ст. 12, ч. 5 ст. 18 · КоАП РФ ч. 1 / ч. 8 ст. 13.11',
    details: 'Клиентский код отправляет ошибки или данные сессии на зарубежные серверы Sentry или Firebase.',
    fix: 'Перенесите мониторинг ошибок на self-hosted сервер в РФ и базу данных в российский ЦОД.',
  },
  {
    id: 'foreign-crm-widget',
    category: 'widget',
    service: 'Зарубежный чат, виджет или аналитика (Elfsight / Calendly / Zendesk / LiveChat / Intercom / HubSpot / Tawk.to)',
    severity: 'high',
    hosts: [
      ...Object.keys(CHAT_PROVIDERS),
      'elfsight.com', 'calendly.com', 'livechatinc.com',
      'amplitude.com', 'mixpanel.com', 'segment.io', 'segment.com',
      'crisp.chat',
      'analytics.tiktok.com', 'snap.licdn.com', 'px.ads.linkedin.com',
    ],
    article: '152-ФЗ ст. 12, ч. 5 ст. 18 · КоАП РФ ст. 13.11 (с учётом 420-ФЗ)',
    details: 'Найден адрес поставщика зарубежного виджета или аналитики. В зависимости от настроек ему могут быть доступны идентификаторы посетителя и сообщения чата.',
    fix: 'Проверьте сетевые запросы, получателей сообщений и расположение баз данных. При необходимости ограничьте загрузку виджета или замените его.',
  },
];

const FOREIGN_FORM_ACTION_HOSTS = [
  'amazonaws.com', 'herokuapp.com', 'netlify.app', 'vercel.app', 'workers.dev',
  'appspot.com', 'web.app', 'azurewebsites.net', 'squarespace.com', 'wixsite.com', 'webflow.io',
];

export function matchForeignService(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl).startsWith('//') ? 'https:' + rawUrl : rawUrl);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) return null;
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  const hostAndPath = host + parsed.pathname.toLowerCase();
  for (const rule of FOREIGN_SERVICES) {
    const domain = rule.hosts?.find(d => host === d || host.endsWith('.' + d));
    if (!domain && !rule.urlPatterns?.some(pattern => pattern.test(hostAndPath))) continue;
    let service = rule.service;
    if (rule.id === 'foreign-crm-widget' && CHAT_PROVIDERS[domain]) service = CHAT_PROVIDERS[domain];
    if (rule.id === 'foreign-captcha') {
      service = domain === 'hcaptcha.com' ? rule.markers['h-captcha']
        : host === 'challenges.cloudflare.com' ? rule.markers['cf-turnstile'] : rule.markers['g-recaptcha'];
    }
    // Пути скриптов чата нередко содержат идентификатор аккаунта.
    const cleanUrl = ['widget', 'captcha'].includes(rule.category) ? parsed.origin : parsed.origin + parsed.pathname;
    return { ...rule, service, host, cleanUrl };
  }
  return null;
}

export function matchForeignFormAction(rawAction, baseUrl = null) {
  let resolved = rawAction;
  if (baseUrl) {
    try { resolved = new URL(rawAction, baseUrl).href; } catch { return null; }
  }
  const matched = matchForeignService(resolved);
  if (matched) return matched;
  let parsed;
  try {
    parsed = new URL(resolved);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) return null;
  if (baseUrl) {
    try {
      if (parsed.origin === new URL(baseUrl).origin) return null;
    } catch { /* ignore */ }
  }
  const host = parsed.hostname.toLowerCase();
  if (FOREIGN_FORM_ACTION_HOSTS.some(domain => host === domain || host.endsWith('.' + domain))) {
    return {
      id: 'foreign-form',
      category: 'form',
      service: 'Внешний зарубежный обработчик формы (form[action])',
      severity: 'critical',
      host,
      cleanUrl: parsed.origin + parsed.pathname,
      article: '152-ФЗ ч. 5 ст. 18 (23-ФЗ локализация), ст. 12 · КоАП РФ ч. 1 / ч. 8 ст. 13.11',
      details: 'Форма отправляет данные напрямую на зарубежный облачный обработчик.',
      fix: 'Перенесите приёмщик формы на российский сервер/хостинг в РФ.',
    };
  }
  return null;
}

export const PATTERNS = {
  policyText: /(политик\p{L}*[^.!?\n]{0,50}(персональн|конфиденц|пдн)|конфиденциальност|privacy\s*policy|personal\s*data\s*policy)/iu,
  policyHref: /(privacy|policy|politika|konfid|personal[-_]?data|obrabotk[-_]?pdn|obrabotk[-_]?personal|(?<!consent[-_])(?<!soglasie[-_])\bpdn\b)/i,
  nonPolicyHref: /(polzovatelsk|user[-_]?agreement|terms[-_]?of|oferta|public[-_]?offer|consent|soglasie|cookies?[-_]?policy)/i,
  nonPolicyText: /(?:пользовательское\s+соглашение|публичная\s+оферта|оферта|условия\s+использования|согласи[ея]\s+на\s+обработку|политик\p{L}*[^.]{0,30}cookie)/iu,
  consentText: /(?:согласи[еяю]|соглас(?:ен|на|ны)|соглашаюсь|разрешаю|(?:^|[^a-z])(?:consent|agree)(?![a-z]))/iu,
  policyMention: /(?:политик\p{L}*\s+(?:в\s+отношении\s+)?(?:обработк\p{L}*\s+)?(?:персональн\p{L}*\s+данн\p{L}*|пдн|данн\p{L}*)|personal\s+data\s+policy)/giu,
  consentDenial: /(?:^|\s)не\s+(?:даю\s+)?(?:согласи[еяю]|соглас(?:ен|на|ны)|соглашаюсь|разрешаю)/giu,
  consentSubject: /(?:пдн|персональн\p{L}*\s+данн|обработк\p{L}*\s+(?:моих\s+)?данн|personal[\s_-]*data|data[\s_-]*processing|152[\s-]?фз)/iu,
  consentReference: /(?:consent|soglasie)[-_/]?(?:pdn|personal|obrabotk|na[-_]obrabotk)|(?:pdn|personal[-_]?data)[-_]?consent/i,
  bundledConsent: /(?:оферт|пользовательск\p{L}*\s+соглашени|услови\p{L}*\s+(?:использовани|сервис|оферт|договор|продаж|покупк|заказ)|правил\p{L}*\s+(?:сайта|сервиса|продаж)|реклам|маркетинг|рассылк|terms\s+(?:of\s+(?:use|service)|(?:and|&)\s+conditions))/iu,
  bundledConsentHref: /(?:^|[/.#_-])(?:polzovatelsk\w*|user[-_]?agreement|terms|oferta|offer|ads|reklama|marketing)(?:[/.?#_-]|$)/i,
  bundledNegation: /(?:не\s+(?:является|распространяется|даёт|включает)[^.!?\n]{0,40}?(?:реклам|рассылк|оферт)|без\s+(?:реклам|рассыл))\p{L}*(?:\s+рассылк\p{L}*)?/iu,
  searchHint: /(^|[\s_-])(search|query|find|поиск|искать|найти|promo|coupon|промокод|купон|qty|quantity|count|sum|amount|price|calc|калькулятор|filter|sort|captcha)([\s_-]|$)|^[qs]$/iu,
  pdnHint: /(email|e-mail|mail|почт|tel|phone|телефон|моб|name|имя|фио|фамил|contact|контакт|client|клиент|заявк|сообщ|коммент|вопрос|обратн|звон|город|компан|инн|организац|сайт|url|telegram|whatsapp)/iu,
  cookieNotice: /(файл[\p{L}]*\s+cookie|cookie-файл|куки-файл|использу[\p{L}]*[^.!?\n]{0,35}(cookie|куки)|не\s+использу[\p{L}]*[^.!?\n]{0,40}(cookie|куки)|метрическ[\p{L}]*\s+(программ|сервис|данных)|продолжая\s+(использовать|пользоваться|работу)[^.!?\n]{0,60}(cookie|куки)|соглас[\p{L}]*[^.!?\n]{0,50}(cookie|куки)|принять\s+(cookie|куки)|настройки\s+(cookie|куки))/iu,
};

export function shouldFail(results, failOn = 'high') {
  const level = String(failOn || 'high').toLowerCase();
  if (level === 'none') return false;
  const threshold = SEVERITY_RANK[level];
  if (!threshold) throw new Error(`Неверный уровень --fail-on "${failOn}". Допустимо: critical, high, medium, low, none.`);
  return results.some(r => r.findings.some(f => SEVERITY_RANK[f.severity] >= threshold));
}
