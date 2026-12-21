# BeeMorf

Вебзастосунок для дослідження морфології медоносної бджоли за методичними рекомендаціями BeeMorf (крило, тіло, висновок про породу):
19 точок правого переднього крила (Nawrocka et al. 2018, IdentiFly), класичні ознаки за наказом
Мінагрополітики № 234/2015, облік пасіка → сімʼя → проба → бджола, генетичні зразки, висновки,
протоколи й звіти. Бойова адреса: **https://beemorf.medoizhka.com**.

Чистий PHP 8.1+ і MySQL/MariaDB без залежностей (як bofu, medoizhka, data-pollen). Python на
сервері не потрібен: розрахунки по крилу, Excel і друк виконуються в браузері користувача.

## Що вміє

- **Швидкий розрахунок без входу**: фото крила → 19 точок → кубітальний індекс (Гетце і Алпатов,
  сирі a і b), дискоїдальне зміщення (знак і кут), розмір центроїда; TPS і CSV. Фото не покидає пристрій,
  працює й без мережі.
- **Кабінет**: пасіки (GPS з телефона), сімʼї, проби P/O, фото крил пачками або з камери, редактор
  точок під палець (лупа, жести) і мишу (стрілки, Ctrl+Z).
- **Уся морфологія методики 09**: крило автоматично, ознаки тіла (хоботок, тергіти, дзеркальце S5, томентум,
  волоски, пігментація, ноги, маса) по бджолах або підсумком «середнє, SD, n» як у бланку; статистика
  ознак (середнє, SD, CV, n); **висновок за сукупністю ознак**: для кожного джерела норм (наказ № 234/2015,
  монографія 2021, чинна методика, додаток Е) раса, якій проба відповідає за найбільшою кількістю ознак,
  і таблиця «в нормі / поза нормою» (`app/Core/Morph.php`, норми в «Адміністрування → Норми рас»).
- **Фото крил не зберігаються на сервері**: браузер ставить точки, рахує SHA-256 і надсилає лише мініатюру
  WebP (480 пікс.), точки, розміри й шлях до оригіналу в архіві. Виправити точки можна, відкривши той самий
  файл з диска: BeeMorf звіряє хеш.
- **Два режими інтерфейсу**: простий (аматор: основні поля, пояснення результату) і повний (професіонал).
- **Вивантаження**: TPS (IdentiFly, MorphoJ, tpsRelw), CSV координат у форматі відкритої бази
  Oleksa et al. 2023, XLSX/CSV з колонками шаблону методики (з вибором колонок).
- **Документи**: форми наказу № 234/2015 (Д.1 результати лабораторних досліджень, Д.2 відомість),
  супровідний лист, етикетки 2,5 × 2,5 см, паспорти, робочий журнал, журнал калібрування,
  памʼятка; історія сімей за роками.
- **Ролі**: аматор, професіонал, експерт (рецензія проб, перевірка крил), адміністратор
  (налаштування, користувачі, журнал дій). Вхід **лише через Google**, паролів немає.
- **PWA**: встановлюється з браузера на Android, iPhone і ПК.
- **SEO**: публічні сторінки мають справжні адреси (`/`, `/quick`, `/criteria`, `/help`) і серверні title,
  description, canonical, Open Graph, JSON-LD, `robots.txt`, `sitemap.xml`; решта адрес віддає 404.
  Особисті розділи живуть за `#` і не індексуються. Поки тестуєте, у налаштуваннях є «Закрити сайт від
  пошуковиків». Англійську версію додамо окремими адресами `/en/...` з hreflang (`app/Core/Seo.php`).
- **Зображення**: ілюстрації в `assets` автоматично конвертуються у WebP під час деплою
  (`php bin/cli.php images`), як у Медоїжці.

## Структура

```
index.php                 вхідна точка
app/Core/App.php          маршрути: /api/* (JSON), /auth/* (Google), решта - оболонка застосунку
app/Core/Api.php          усе API в одному місці (список маршрутів угорі файлу)
app/Core/Schema.php       таблиці (міграції лише додають)
app/Core/Forms.php        словник полів → аркуші шаблону для друку й експорту
app/Core/Wing.php         розрахунки з 19 точок (дзеркало assets/js/wing.js)
assets/data/forms.json    словник полів, зібраний з шаблону даних методики (BeeMorf_шаблон_даних.xlsx)
assets/js/app.js          інтерфейс (маршрути в #хеші)
assets/js/editor.js       редактор точок на canvas
assets/js/xlsx.js         генерація Excel у браузері
bin/cli.php               службові команди
sw.js, manifest.webmanifest   PWA
```

## Локально (XAMPP)

1. XAMPP Control Panel → Start для Apache і MySQL.
2. `config.local.php` (є зразок `config.local.example.php`): для XAMPP root без пароля, `env => dev`.
3. `php bin/cli.php migrate` - створює базу `beemorf` і таблиці.
4. Перший вхід, поки Google не налаштовано: `php bin/cli.php grant ваша@пошта admin`, потім
   `php bin/cli.php login-link ваша@пошта` і відкрити видане посилання (діє 15 хв, один раз).
5. http://localhost/beemorf/

Перевірка розрахунків на еталонному крилі: `php bin/test-wing.php` і `node bin/test-wing.js`.

## Вхід через Google

Google Cloud Console → APIs & Services → Credentials → Create credentials → OAuth client ID → Web application.
Authorized redirect URIs:

```
https://beemorf.medoizhka.com/auth/google/callback
http://localhost/beemorf/auth/google/callback
```

Client ID і secret вписати в застосунку: Адміністрування → Налаштування (або в `config.local.php`, ключ `google`).
Пошти з `admin_emails` у `config.local.php` стають адміністраторами при першому вході.

## Розгортання (cPanel, як medoizhka і nubip)

1. cPanel → **Domains**: піддомен `beemorf.medoizhka.com`, Document Root `public_html/beemorf`.
   Увімкнути SSL (без HTTPS не працюють Google-вхід і встановлення PWA).
2. cPanel → **MySQL Databases**: база й користувач з ALL PRIVILEGES.
3. cPanel → **Git Version Control** → Create → Clone URL `https://github.com/shevulkin/beemorf.git`, Repository Path `/home/nikaspro/repositories/beemorf` (не в public_html).
4. У `~/public_html/beemorf/` створити `config.local.php` за зразком (доступи до бази, `admin_emails`).
5. **Manage → Pull or Deploy → Deploy HEAD Commit**. `.cpanel.yml` копіює код у `public_html/beemorf`
   і виконує `php bin/cli.php migrate`.
6. Перед пушем: `sh bin/check-secrets.sh` (хук `.githooks/pre-push` запускає її сам; увімкнути: `git config core.hooksPath .githooks`).
7. Далі кожна зміна: коміт і push у GitHub → cPanel → Update from Remote → Deploy HEAD Commit.

У `storage/wings/` на сервері лежать лише мініатюри крил (у git не потрапляють); оригінали фото зберігаються
поза сайтом, в архіві, шлях до них записано в крилі. Резервну копію `storage/wings` робити разом із базою.
Масштаб: одне крило = один рядок (точки в одному полі JSON), середні й висновок проби зберігаються
в `samples.summary_cache` і скидаються при змінах; індекси за пробою, власником, статусом і датою.
