# rkn-152fz-check

Быстрая утилита командной строки и GitHub Action для первичной технической проверки сайтов по 152-ФЗ (с учётом поправок 420-ФЗ в ст. 13.11 КоАП РФ).

Работает на чистом Node.js 20+ без внешних пакетов. Можно запускать локально по папке сборки (`dist/`, `build/`, `.html`) или по живому адресу сайта.

Нужны готовые правки? Пришлите адрес сайта в [@audit152fz_ru_bot](https://t.me/audit152fz_ru_bot?start=oss_cli). Обсудим всё в переписке.
Пробный разбор стоит 1 990 ₽. Если закажете [Фикс-пак за 14 900 ₽](https://audit152fz.ru/#pricing), зачтём 100% стоимости разбора.

## Что проверяет утилита

- Зарубежные подключения в `<script>`, `<link>`, `<iframe>`, `<img>`, `<style> url()` и встроенных скриптах: Google Analytics / Tag Manager, Google Fonts / Typekit / Bunny Fonts, reCAPTCHA / Turnstile / hCaptcha, YouTube / Vimeo, Google Ads, Meta Pixel, Hotjar, Clarity и зарубежные виджеты Intercom, Zendesk, HubSpot и Tawk.to.
- В каждой форме с контактными данными сканер ищет отдельный чекбокс согласия на обработку ПДн. Он отмечает заранее проставленную галочку, отсутствие `required` и объединение согласия с офертой или рекламой (`form-bundled-consent`).
- Публичная ссылка на Политику обработки персональных данных на странице.
- Уведомление о файлах cookie и веб-аналитике.
- Встроенная защита от SSRF: по умолчанию запросы к `localhost` и приватным IP-адресам отклоняются (для локального стенда в CI есть флаг `--allow-private`).

### Как читать замечания

[Статья 9 закона о персональных данных](https://www.consultant.ru/document/cons_doc_LAW_61801/6c94959bc017ac80140621762d2ac59f6006b08c/) в редакции 156-ФЗ требует оформлять согласие отдельно от других подтверждаемых документов. Чекбокс служит техническим ориентиром для случаев, когда основанием обработки является согласие. 420-ФЗ изменил [ответственность по ст. 13.11 КоАП РФ](https://www.consultant.ru/document/cons_doc_LAW_34661/1f421640c6775ff67079ebde06a7d2f6d17b96db/).

Для проверки [доступности политики](https://www.consultant.ru/document/cons_doc_LAW_61801/eeeebe22bf738fd65bb66b95cc278911ae2525ee/) есть два сигнала. `missing-privacy-policy` относится ко всей странице. `form-missing-policy-link` проверяет видимую ссылку внутри формы или в соседней подписи. Ссылка только в подвале не закрывает вторую проверку. Сканер учитывает скрытые элементы и встроенные стили, но не загружает внешний CSS.

При срабатывании `foreign-crm-widget` или `foreign-captcha` проверьте фактические запросы, получателей и состав данных. Класс виджета капчи с атрибутом `data-sitekey` тоже служит поводом для проверки. Сама разметка не доказывает передачу данных.

## Быстрый старт (CLI)

Запускайте напрямую на Node.js 20+ через `npx` или из локальной копии пакета:

```bash
npx --yes github:limbslayer5/rkn-152fz-check --url https://example.ru
npx --yes github:limbslayer5/rkn-152fz-check --file ./dist/index.html --format markdown
npx --yes github:limbslayer5/rkn-152fz-check --file ./dist --format json --out report-152fz.json --fail-on high
npx --yes github:limbslayer5/rkn-152fz-check --file ./dist --format sarif --out privacy.sarif
npx --yes github:limbslayer5/rkn-152fz-check --file ./dist --format pr-comment --white-label --out comment.md
```

### Отчёт для клиента

```bash
npx --yes github:limbslayer5/rkn-152fz-check --file ./dist --format html --white-label --out report.html
```

Откройте `report.html` в браузере. В отчёте собрана сводка по уровням риска с номерами строк и рекомендациями. Для PDF выберите «Печать» → «Сохранить как PDF». Интернет для просмотра не нужен.

Флаг `--white-label` убирает цены и все ссылки на исполнителя. Без него предложение появится в HTML и сводке GitHub только при наличии замечаний. Сохраняйте отчёт вне папки со сборкой, чтобы исключить его из следующей проверки. Код возврата по-прежнему зависит от `--fail-on`.

### Коды возврата

- `0`: замечаний с уровнем `--fail-on` и выше не найдено.
- `1`: найдены признаки риска уровня `--fail-on` и выше (`critical` / `high` / `medium` / `low` / `none`).
- `2`: ошибка параметров запуска или сетевого запроса.

## Проверка для агентств

Передайте сканеру карту сайта (файлом или ссылкой) либо текстовый файл, где в каждой строке один публичный URL. Пустые строки и строки с `#` в начале он пропустит, а повторы одной страницы с разными якорями посчитает один раз.

```sh
npx --yes github:limbslayer5/rkn-152fz-check --sitemap https://example.org/sitemap.xml --max-pages 10 --suggest-fixes --format html --out audit.html
npx --yes github:limbslayer5/rkn-152fz-check --sitemap sitemap.xml --format html --out review.html
npx --yes github:limbslayer5/rkn-152fz-check --urls urls.txt --brand-name "Студия Маяк" --brand-logo studio.png --client-name "Книжная лавка" --suggest-fixes --format html --out client.html
```

Чтобы получить PDF, откройте отчёт, выберите «Печать / Сохранить в PDF» и отключите колонтитулы, иначе в файл попадёт локальный путь. С `--brand-name` в отчёте будет бренд агентства, а не наш. Логотип можно взять из локального PNG или JPEG до 512 КиБ, он встроится прямо в отчёт.

По умолчанию проверяется до 10 страниц, максимум 100. Карт читается не больше 16, вложенность индексов до трёх уровней. Локальный индекс может ссылаться на XML в своей папке или на публичные адреса HTTP(S). Перед каждым запросом проверяются DNS и редиректы, частные адреса блокируются, на ответ даётся 15 секунд. Страницы, которые не открылись, попадают в отдельный блок. Параметры и якоря ссылок в HTML и отчётах для CI скрыты. `--allow-private` нужен только для доверенных локальных стендов.

`--suggest-fixes` добавляет к поддерживаемым правилам короткий пример исправления во всех форматах отчёта. Файлы сайта сканер не трогает, так что сверьте пример со своей разметкой. [Проверка за 1 990 ₽](https://audit152fz.ru/#pricing) на 100% засчитывается в стоимость пакета правок за 14 900 ₽ с повторной проверкой за 48 часов. [Написать боту](https://t.me/audit152fz_ru_bot?start=oss_cli).

Для GitHub Actions достаточно добавить `suggest-fixes: 'true'` в блок `with`. Код выхода зависит от порога `--fail-on`. Если страницу не удалось проверить, код выхода равен 2 даже при `--fail-on none`.

## GitLab CI и Bitbucket Pipelines

Подставьте адрес своей публичной страницы. Сохраняйте отчёт и при ошибке проверки.

**.gitlab-ci.yml**

```yaml
audit_152fz:
  image: node:22
  script:
    - npx --yes github:limbslayer5/rkn-152fz-check --url https://example.org/ --junit test-reports/audit.xml --badge-json badge.json
  artifacts:
    when: always
    reports:
      junit: test-reports/audit.xml
    paths:
      - test-reports/audit.xml
      - badge.json
```

**bitbucket-pipelines.yml**

```yaml
image: node:22
pipelines:
  default:
    - step:
        name: Проверка сайта
        script:
          - npx --yes github:limbslayer5/rkn-152fz-check --url https://example.org/ --junit test-reports/audit.xml --badge-json badge.json
        artifacts:
          - test-reports/audit.xml
          - badge.json
```

Замечания попадают в JUnit как `failure`, а страницы, которые не удалось проверить, как `error`. Для значка в README откройте публичный доступ только к `badge.json` по постоянному адресу HTTPS и замените адрес примера в ссылке Shields.

```md
![Проверка по 152-ФЗ](https://img.shields.io/endpoint?url=https%3A%2F%2Fexample.org%2Fbadge.json)
```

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

Готовый файл доступен следующим шагам задания. Параметр `format` принимает `sarif`, `pr-comment`, `html`, `json`, `md` (также `markdown` или `summary`) и `text`. По умолчанию CLI выводит текст, а Action записывает Markdown в сводку задания.

### Комментарий к пул-реквесту

Вместо шага с HTML можно сохранить короткую сводку.

```yaml
- uses: limbslayer5/rkn-152fz-check@v1
  with:
    file: public/
    format: pr-comment
    report-file: comment.md
    white-label: 'true'
```

Тот же текст появится в сводке задания. Сканер ничего не публикует в GitHub. Статус учитывает порог `fail-on`. При `none` замечания остаются в таблице, а проверка проходит. В таблице до пяти правил по убыванию риска, число срабатываний и место первого примера. Для первого критического замечания есть фрагмент исправления. Перед применением сверьте адреса, текст согласия и логику сервера. Режим `white-label` убирает ссылку на Фикс-пак.

### SARIF 2.1.0 и GitHub Code Scanning

Для [загрузки отчёта](https://docs.github.com/en/code-security/how-tos/find-and-fix-code-vulnerabilities/integrate-with-existing-tools/upload-sarif-file) включите Code Scanning и используйте следующий вариант задания. Замените `public/` на папку с файлами, которые отслеживает Git. Условие на шаге загрузки позволяет передать отчёт даже при превышении порога риска.

```yaml
name: 152-FZ Code Scanning
on: [pull_request]
permissions:
  contents: read
  security-events: write
  actions: read
jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: limbslayer5/rkn-152fz-check@v1
        id: scan
        with:
          file: public/
          format: sarif
          report-file: privacy.sarif
      - uses: github/codeql-action/upload-sarif@v4
        if: ${{ !cancelled() && steps.scan.outputs.report-path != '' }}
        with:
          sarif_file: ${{ steps.scan.outputs.report-path }}
          category: rkn-152fz
```

В отчёте указаны пути от корня репозитория и номера строк, начиная с единицы. При проверке URL сохраняются домен и путь без данных входа, параметров и фрагмента. Для URL и файлов сборки вне Git привязка замечаний к строкам коммита может быть недоступна.

## Границы статической проверки

Утилита читает HTML-разметку за доли секунды и ловит типовые регрессии прямо в CI, но не выполняет JavaScript в браузере и не заменяет юридическое заключение. Скрипты, которые подгружают зарубежные домены динамически после рендера, видны только при реальном браузерном сканировании.

- Быстрая онлайн-проверка и заказ полного браузерного аудита с готовыми патчами: [https://audit152fz.ru/](https://audit152fz.ru/)
- Мгновенная проверка домена прямо в Telegram: [@audit152fz_ru_bot](https://t.me/audit152fz_ru_bot)

## Лицензия

MIT (см. файл [LICENSE](./LICENSE)).
