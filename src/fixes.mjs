// Only authored examples. Never interpolate markup, identifiers or URLs from a scan.
const examples = {
  'form-missing-consent': [
    '<button>Отправить</button>',
    '<label><input type="checkbox" name="pdn" required> Даю согласие на обработку персональных данных</label><button>Отправить</button>',
  ],
  'form-consent-not-required': [
    '<label><input type="checkbox" name="pdn"> Даю согласие на обработку персональных данных</label>',
    '<label><input type="checkbox" name="pdn" required> Даю согласие на обработку персональных данных</label>',
  ],
  'form-prechecked-consent': [
    '<label><input type="checkbox" name="pdn" required checked> Даю согласие на обработку персональных данных</label>',
    '<label><input type="checkbox" name="pdn" required> Даю согласие на обработку персональных данных</label>',
  ],
  'form-bundled-consent': [
    '<label><input type="checkbox" name="pdn" required> Даю согласие на обработку персональных данных и на рассылку</label>',
    '<label><input type="checkbox" name="pdn" required> Даю согласие на обработку персональных данных</label><label><input type="checkbox" name="news"> Хочу получать рассылку</label>',
  ],
  'missing-privacy-policy': [
    '<span>Политика обработки персональных данных</span>',
    '<a href="https://privacy.example.org/">Политика обработки персональных данных</a>',
  ],
  'form-missing-policy-link': [
    '<button>Отправить</button>',
    '<a href="https://privacy.example.org/">Политика обработки персональных данных</a><button>Отправить</button>',
  ],
  'missing-cookie-notice': [
    '<footer>Магазин</footer>',
    '<footer>Мы используем файлы cookie для сохранения корзины. <a href="#cookies">Настройки cookie</a></footer>',
  ],
  'foreign-fonts': [
    '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">',
    '<style>body{font-family:system-ui,sans-serif}</style>',
  ],
  'foreign-form': [
    '<form method="post" action="https://formspree.io/"><button>Отправить</button></form>',
    '<form method="post"><button>Отправить</button></form>',
  ],
  'foreign-captcha': [
    '<script src="https://www.google.com/recaptcha/api.js"></script>',
    '<!-- Проверяйте частоту заявок на сервере. --><input name="website_check" hidden autocomplete="off">',
  ],
  'foreign-maps': [
    '<iframe title="Карта" src="https://maps.google.com/"></iframe>',
    '<a href="https://maps.google.com/" rel="noreferrer">Открыть карту на внешнем сайте</a>',
  ],
  'foreign-video-embed': [
    '<iframe title="Видео" src="https://www.youtube.com/"></iframe>',
    '<a rel="noreferrer" href="https://www.youtube.com/">Перейти на видеосервис</a>',
  ],
  'foreign-analytics-ga': [
    '<script src="https://www.google-analytics.com/analytics.js"></script>',
    '<!-- Подключение www.google-analytics.com и его инициализация удалены. -->',
  ],
  'foreign-gtm': [
    '<script src="https://www.googletagmanager.com/gtm.js"></script>',
    '<!-- Подключение www.googletagmanager.com и его инициализация удалены. -->',
  ],
  'foreign-ads-google': [
    '<script src="https://www.googleadservices.com/pagead/conversion.js"></script>',
    '<!-- Подключение www.googleadservices.com и его инициализация удалены. -->',
  ],
  'foreign-meta-pixel': [
    '<script src="https://connect.facebook.net/en_US/fbevents.js"></script>',
    '<!-- Подключение connect.facebook.net и его инициализация удалены. -->',
  ],
  'foreign-session-replay': [
    '<script src="https://static.hotjar.com/c/hotjar.js"></script>',
    '<!-- Подключение static.hotjar.com и его инициализация удалены. -->',
  ],
  'foreign-cloudflare-analytics': [
    '<script src="https://static.cloudflareinsights.com/beacon.min.js"></script>',
    '<!-- Подключение static.cloudflareinsights.com и его инициализация удалены. -->',
  ],
};

export const intro = 'До → После. По одному примеру на правило. Замените адреса на свои, укажите действующую политику вместо privacy.example.org и проверьте обработку на сервере. Файлы не изменены.';
export const before = 'До';
export const after = 'После';

export function suggestions(results) {
  const matched = new Map();
  for (const { findings } of results) {
    for (const { ruleId } of findings) {
      if (Object.hasOwn(examples, ruleId)) matched.set(ruleId, examples[ruleId]);
    }
  }
  return matched;
}

export function appendSuggestions(lines, results, markdown = false) {
  const items = suggestions(results);
  if (!items.size) return;
  lines.push('', intro);
  for (const [id, [oldCode, newCode]] of items) {
    lines.push('', markdown ? '**' + id + '**' : id);
    if (markdown) lines.push('```text');
    lines.push(before + ': ' + oldCode, after + ': ' + newCode);
    if (markdown) lines.push('```');
  }
}
