# rkn-152fz-check

Быстрая утилита командной строки и GitHub Action для первичной технической проверки сайтов по 152-ФЗ (с учётом поправок 420-ФЗ в ст. 13.11 КоАП РФ).

Работает на чистом Node.js 20+ без внешних пакетов. Можно запускать локально по папке сборки (`dist/`, `build/`, `.html`) или по живому адресу сайта.

Нужны готовые правки? Пришлите адрес сайта в [@audit152fz_ru_bot](https://t.me/audit152fz_ru_bot?start=oss_cli). Обсудим всё в переписке.
Пробный разбор стоит 1 990 ₽. Если закажете [Фикс-пак за 14 900 ₽](https://audit152fz.ru/#pricing), зачтём 100% стоимости разбора.

## Что проверяет утилита

- Зарубежные подключения в `<script>`, `<link>`, `<iframe>`, `<img>`, `<style> url()` и встроенных скриптах: Google Analytics / Tag Manager, Google Fonts / Typekit / Bunny Fonts, reCAPTCHA / Turnstile / hCaptcha, YouTube / Vimeo, Google Ads, Meta Pixel, Hotjar, Clarity и зарубежные виджеты.
- Формы сбора контактных данных: наличие отдельного чекбокса согласия на обработку ПДн, запрет заранее проставленной галочки (`checked`), обязательность (`required`), ссылка на Политику рядом с формой.
- Публичная ссылка на Политику обработки персональных данных на странице.
- Уведомление о файлах cookie и веб-аналитике.
- Встроенная защита от SSRF: по умолчанию запросы к `localhost` и приватным IP-адресам отклоняются (для локального стенда в CI есть флаг `--allow-private`).

## Быстрый старт (CLI)

Запуск напрямую из GitHub на Node.js 20+:

```bash
npx --yes github:limbslayer5/rkn-152fz-check --url https://example.ru
```

Или из локальной копии репозитория:

```bash
node ./bin/rkn-152fz-check.mjs --url https://example.ru
node ./bin/rkn-152fz-check.mjs --file ./dist/index.html --format markdown
node ./bin/rkn-152fz-check.mjs --file ./dist --format json --out report-152fz.json --fail-on high
```

### Отчёт для клиента

```bash
node ./bin/rkn-152fz-check.mjs --file ./dist --format html --white-label --out report.html
```

Откройте `report.html` в браузере. В отчёте собрана сводка по уровням риска с номерами строк и рекомендациями. Для PDF выберите «Печать» → «Сохранить как PDF». Интернет для просмотра не нужен.

Флаг `--white-label` убирает цены и все ссылки на исполнителя. Без него предложение появится в HTML и сводке GitHub только при наличии замечаний. Сохраняйте отчёт вне папки со сборкой, чтобы исключить его из следующей проверки. Код возврата по-прежнему зависит от `--fail-on`.

### Коды возврата

- `0`: замечаний с уровнем `--fail-on` и выше не найдено.
- `1`: найдены признаки риска уровня `--fail-on` и выше (`critical` / `high` / `medium` / `low` / `none`).
- `2`: ошибка параметров запуска или сетевого запроса.

## Использование в GitHub Actions

```yaml
name: 152-FZ Technical Check
on: [pull_request]

jobs:
  check-152fz:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: limbslayer5/rkn-152fz-check@v1
        with:
          file: dist/
          fail-on: high
          format: html
          white-label: 'true'
          report-file: report.html
```

Готовый файл доступен следующим шагам задания. В сводке GitHub остаётся таблица Markdown. Допустимые значения `format` — `text`, `json`, `markdown` (также `md` или `summary`), `sarif` и `html`.

## Границы статической проверки

Утилита читает HTML-разметку за доли секунды и ловит типовые регрессии прямо в CI, но не выполняет JavaScript в браузере и не заменяет юридическое заключение. Скрипты, которые подгружают зарубежные домены динамически после рендера, видны только при реальном браузерном сканировании.

- Быстрая онлайн-проверка и заказ полного браузерного аудита с готовыми патчами: [https://audit152fz.ru/](https://audit152fz.ru/)
- Мгновенная проверка домена прямо в Telegram: [@audit152fz_ru_bot](https://t.me/audit152fz_ru_bot)

## Лицензия

MIT (см. файл [LICENSE](./LICENSE)).
