// Справочник технических признаков риска по 152-ФЗ и ст. 13.11 КоАП РФ (с учётом 420-ФЗ от 30.11.2024).

export const DISCLAIMER =
  'Инструмент фиксирует технические признаки риска в публичном HTML для проверки разработчиком и юристом и не заменяет юридическое заключение или официальную проверку Роскомнадзора.';

export const SEVERITY_RANK = { critical: 4, high: 3, medium: 2, low: 1 };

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
    hosts: ['recaptcha.net', 'challenges.cloudflare.com', 'hcaptcha.com'],
    urlPatterns: [/(?:^|\.)google\.com\/recaptcha\b/i, /(?:^|\.)gstatic\.com\/recaptcha\b/i],
    article: '152-ФЗ ст. 12, ч. 5 ст. 18 · КоАП РФ ч. 1 / ч. 8 ст. 13.11',
    details: 'Зарубежный виджет капчи передаёт технические и поведенческие сигналы браузера за пределы РФ.',
    fix: 'Замените виджет на Яндекс SmartCaptcha (серверы в РФ) или серверную защиту форм (honeypot и rate limit).',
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
    service: 'Hotjar / Microsoft Clarity / Cloudflare Web Analytics',
    severity: 'critical',
    hosts: ['hotjar.com', 'hotjar.io', 'clarity.ms', 'cloudflareinsights.com'],
    article: '152-ФЗ ст. 12, ч. 5 ст. 18 · КоАП РФ ч. 1 / ч. 8 ст. 13.11',
    details: 'Зарубежный скрипт записи сессий или телеметрии обращается к иностранным серверам.',
    fix: 'Удалите зарубежный трекер и оставьте российскую аналитику с указанием в Политике ПДн.',
  },
  {
    id: 'foreign-crm-widget',
    category: 'widget',
    service: 'Зарубежный чат, форма или аналитический виджет',
    severity: 'high',
    hosts: [
      'amplitude.com', 'mixpanel.com', 'segment.io', 'segment.com',
      'intercom.io', 'crisp.chat', 'tawk.to', 'hs-scripts.com',
      'analytics.tiktok.com', 'snap.licdn.com', 'px.ads.linkedin.com',
      'typeform.com', 'tally.so',
    ],
    article: '152-ФЗ ст. 12, ч. 5 ст. 18 · КоАП РФ ч. 1 / ч. 8 ст. 13.11',
    details: 'Обнаружено подключение зарубежного виджета чата, формы или продуктовой аналитики.',
    fix: 'Отключите зарубежный виджет либо замените его российским решением с серверами в РФ.',
  },
];

export function matchForeignService(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) return null;
  const host = parsed.hostname.toLowerCase();
  const hostAndPath = host + parsed.pathname.toLowerCase();
  for (const rule of FOREIGN_SERVICES) {
    if (rule.hosts?.some(domain => host === domain || host.endsWith('.' + domain))) {
      return { ...rule, host, cleanUrl: parsed.origin + parsed.pathname };
    }
    if (rule.urlPatterns?.some(pattern => pattern.test(hostAndPath))) {
      return { ...rule, host, cleanUrl: parsed.origin + parsed.pathname };
    }
  }
  return null;
}

export const PATTERNS = {
  policyText: /(политик[\p{L}]*[^.!?\n]{0,40}(персональн|конфиденц|пдн)|обработк[\p{L}]*\s+персональн|персональных\s+данных|конфиденциальност|privacy\s*policy|personal\s*data)/iu,
  policyHref: /(privacy|policy|politika|konfid|personal[-_]?data|pdn|soglas|obrabotk)/i,
  consentText: /(соглас|даю\s+соглас|подтверждаю|ознакомлен|персональн|152[\s-]?фз|политик|конфиденц|обработк|consent|privacy|policy|agree)/iu,
  searchHint: /(^|[\s_-])(search|query|find|поиск|искать|найти)([\s_-]|$)|^[qs]$/iu,
  pdnHint: /(email|e-mail|mail|почт|tel|phone|телефон|моб|name|имя|фио|фамил|contact|контакт|client|клиент|заявк|сообщ|коммент|вопрос|обратн|звон|город|компан|инн|организац|сайт|url)/iu,
  cookieNotice: /(файл[\p{L}]*\s+cookie|cookie-файл|куки-файл|использу[\p{L}]*[^.!?\n]{0,35}(cookie|куки)|не\s+использу[\p{L}]*[^.!?\n]{0,40}(cookie|куки)|метрическ[\p{L}]*\s+(программ|сервис|данных)|продолжая\s+(использовать|пользоваться|работу)[^.!?\n]{0,60}(cookie|куки)|соглас[\p{L}]*[^.!?\n]{0,50}(cookie|куки)|принять\s+(cookie|куки)|настройки\s+(cookie|куки))/iu,
};

export function shouldFail(results, failOn = 'high') {
  const level = String(failOn || 'high').toLowerCase();
  if (level === 'none') return false;
  const threshold = SEVERITY_RANK[level];
  if (!threshold) throw new Error(`Неверный уровень --fail-on "${failOn}". Допустимо: critical, high, medium, low, none.`);
  return results.some(r => r.findings.some(f => SEVERITY_RANK[f.severity] >= threshold));
}
