<?php
declare(strict_types=1);

/**
 * Налаштування, які адміністратор змінює в застосунку (меню «Адміністрування»).
 * Опис кожного ключа - тут, у DEFS: з нього ж будується форма в адмінці,
 * тож нове налаштування додається в одному місці.
 */
class Settings
{
    public const DEFS = [
        'google_client_id'     => ['type' => 'text',   'group' => 'Вхід через Google', 'label' => 'Client ID',
                                   'help' => 'Google Cloud Console → APIs & Services → Credentials → OAuth client ID (Web application).'],
        'google_client_secret' => ['type' => 'secret', 'group' => 'Вхід через Google', 'label' => 'Client secret',
                                   'help' => 'Зберігається в базі; у відповідях API не показується.'],
        'open_registration'    => ['type' => 'bool',   'group' => 'Доступ', 'label' => 'Нові користувачі можуть входити',
                                   'help' => 'Вимкнено: увійти можуть лише ті, хто вже є в списку користувачів.', 'default' => '1'],
        'closed_test'          => ['type' => 'bool',   'group' => 'Доступ', 'label' => 'Закритий тест: інструменти лише для схвалених користувачів',
                                   'help' => 'Увімкнено: головна сторінка й довідка відкриті всім, а розрахунок крил, кабінет і дані - лише тим, кого схвалено в «Користувачі». Нові люди входять через Google і надсилають запит на доступ.', 'default' => '1'],
        'auto_basic'           => ['type' => 'bool',   'group' => 'Доступ', 'label' => 'Кожен, хто увійшов через Google, одразу має базову версію',
                                   'help' => 'Увімкнено: без очікування схвалення (роль «Користувач»). Pro дає адміністратор роллю. Вимкнено: як закритий тест, кожного схвалюєте ви.', 'default' => '1'],
        'tier_submit' => ['type' => 'bool', 'group' => 'Базова версія і Pro', 'label' => 'Лише в Pro: Проби «P» (племінні) і подання проб у базу',
            'help' => 'Увімкнено: «Користувач» цього не має; Pro і працівники мають.', 'default' => '1'],
        'tier_traits' => ['type' => 'bool', 'group' => 'Базова версія і Pro', 'label' => 'Лише в Pro: Ознаки тіла й хоботок: вимірювання й збереження',
            'help' => 'Увімкнено: «Користувач» цього не має; Pro і працівники мають.', 'default' => '1'],
        'tier_conclusion' => ['type' => 'bool', 'group' => 'Базова версія і Pro', 'label' => 'Лише в Pro: Висновок по пробі',
            'help' => 'Увімкнено: «Користувач» цього не має; Pro і працівники мають.', 'default' => '1'],
        'tier_export' => ['type' => 'bool', 'group' => 'Базова версія і Pro', 'label' => 'Лише в Pro: Вивантаження TPS і координат точок',
            'help' => 'Увімкнено: «Користувач» цього не має; Pro і працівники мають.', 'default' => '1'],
        'tier_sheets' => ['type' => 'bool', 'group' => 'Базова версія і Pro', 'label' => 'Лише в Pro: Друк звіту, бланки й таблиці Excel',
            'help' => 'Увімкнено: «Користувач» цього не має; Pro і працівники мають.', 'default' => '1'],
        'tier_dna' => ['type' => 'bool', 'group' => 'Базова версія і Pro', 'label' => 'Лише в Pro: Дані ДНК',
            'help' => 'Увімкнено: «Користувач» цього не має; Pro і працівники мають.', 'default' => '1'],
        'quota_daily'          => ['type' => 'number', 'group' => 'Доступ', 'label' => 'Скільки нових записів людина може додати за добу',
                                   'help' => 'Пасіки, сімʼї, проби й крила разом. Працівники лабораторії без обмеження. Захист від засмічення бази.', 'default' => '500'],
        'guest_single'         => ['type' => 'bool',   'group' => 'Доступ', 'label' => 'Перевірка одного крила для всіх без входу',
                                   'help' => 'Діє лише під час закритого тесту. Увімкнено: будь-хто може перевірити одне фото одного крила й побачити показники та орієнтовну расу. Сімʼя, кілька фото, збереження, вивантаження й бланки - лише для схвалених. Індексацію не вмикає.', 'default' => '0'],
        'notify_email'         => ['type' => 'text',   'group' => 'Доступ', 'label' => 'Пошта для листів про запити на доступ',
                                   'help' => 'Порожньо: перша пошта адміністратора з config.local.php. Лист може потрапити в спам; запити завжди видно в «Адмін → Огляд».'],
        'default_role'         => ['type' => 'select', 'group' => 'Доступ', 'label' => 'Роль нового користувача',
                                   'options' => ['amateur' => Auth::ROLE_NAMES['amateur']], 'default' => 'amateur'],
        'orders_enabled'       => ['type' => 'bool',   'group' => 'Замовлення висновку', 'label' => 'Клієнти можуть замовити висновок кафедри',
                                   'help' => 'Вимкнено: кнопки «Замовити висновок» немає. Керівник, Науковець і адмін працюють із замовленнями завжди. Поки кафедра не вирішила про офіційні платні висновки, кожен висновок позначено як тестовий. Оплати ще немає.', 'default' => '0'],
        'sla_total'            => ['type' => 'number', 'group' => 'Строк замовлення', 'label' => 'Робочих годин від прийому до видачі результату',
                                   'help' => 'Відлік іде лише в робочий час. Часткова видача відлік не зупиняє. Бачать лише працівники. Для окремого замовлення строк можна змінити в самому замовленні.', 'default' => '15'],
        'sla_hours'            => ['type' => 'text',   'group' => 'Строк замовлення', 'label' => 'Робочий час (Київ)', 'help' => 'Наприклад 10:00-16:00.', 'default' => '10:00-16:00'],
        'sla_lunch'            => ['type' => 'text',   'group' => 'Строк замовлення', 'label' => 'Обід', 'help' => 'Наприклад 13:00-14:00. Порожньо - без обіду.', 'default' => '13:00-14:00'],
        'sla_weekdays'         => ['type' => 'text',   'group' => 'Строк замовлення', 'label' => 'Робочі дні тижня', 'help' => 'Номери днів: 1 - понеділок … 7 - неділя. Наприклад 1-5 або 1,2,3,4,5.', 'default' => '1-5'],
        'sla_holidays'         => ['type' => 'text',   'group' => 'Строк замовлення', 'label' => 'Неробочі дати', 'help' => 'Через кому, РРРР-ММ-ДД. Наприклад 2027-01-01, 2027-01-07.', 'default' => ''],
        'lab_name'             => ['type' => 'text',   'group' => 'Замовлення висновку', 'label' => 'Лабораторія для документів',
                                   'help' => 'Повна назва установи, де проводять дослідження. Пишеться в документах дослідження (супровідний лист, результати лабораторних досліджень).', 'default' => ''],
        'order_prefix'         => ['type' => 'text',   'group' => 'Замовлення висновку', 'label' => 'Префікс номера замовлення',
                                   'help' => 'Номер має вигляд ПРЕФІКС-РІК-0001 і щороку починається спочатку. Наявні номери не змінюються.', 'default' => 'BM'],
        'order_digits'         => ['type' => 'text',   'group' => 'Замовлення висновку', 'label' => 'Цифр у номері замовлення',
                                   'help' => 'Від 3 до 6. Наприклад, 4 дає BM-2027-0001.', 'default' => '4'],
        'notice'               => ['type' => 'textarea', 'group' => 'Сайт', 'label' => 'Оголошення вгорі сторінки',
                                   'help' => 'Наприклад, про технічні роботи. Порожнє - не показується.'],
        'seo_noindex'          => ['type' => 'bool', 'group' => 'Пошуковики', 'label' => 'Закрити сайт від пошуковиків (поки тестуємо)', 'default' => '0'],
        'stats_enabled'        => ['type' => 'bool', 'group' => 'Статистика', 'label' => 'Збирати анонімну статистику вимірів сторінки «Крило» (пробно)', 'default' => '1'],
        'raw_enabled'          => ['type' => 'bool', 'group' => 'Статистика', 'label' => 'Зберігати сирі координати точок крил зі сторінки «Крило» (методика 09, 12.1.3: для перерахунку)', 'default' => '1'],
        'offline_days'         => ['type' => 'number', 'group' => 'Робота без інтернету', 'label' => 'Скільки днів без мережі видно збережені замовлення (без контактів і адреси клієнта)', 'default' => '3',
                                   'help' => 'Відлік від останнього входу з мережею. Потім замовлення без мережі ховаються, а «Крило» й ненадіслані виміри працюють далі. 0 - не зберігати замовлення на пристрої.'],
        'max_upload_mb'        => ['type' => 'number', 'group' => 'Фото крил', 'label' => 'Найбільший розмір фото, МБ', 'default' => '15'],
        'p_min_bees'           => ['type' => 'number', 'group' => 'Методика', 'label' => 'Племінне (P): бджіл у пробі', 'default' => '50',
                                   'help' => 'Методичні рекомендації 4.4: проба P - 50 бджіл, серпень.'],
        'p_min_wings'          => ['type' => 'number', 'group' => 'Методика', 'label' => 'Племінне (P): крил для аналізу, не менше', 'default' => '20',
                                   'help' => 'Таблиця 6.1: 20 крил (не менше 10).'],
        'o_min_wings'          => ['type' => 'number', 'group' => 'Методика', 'label' => 'Ознайомче (O): крил для оцінки, не менше', 'default' => '10'],
        'hyb_th'               => ['type' => 'number', 'decimal' => true, 'group' => 'Методика', 'label' => 'Ознаки помісі: частка крил основної лінії, від якої «ознак немає»', 'default' => '0.75',
                                   'help' => 'Від 0,5 до 0,95. Менше значення - менше хибних «помісей», але слабку помісь сайт частіше пропустить (звіт 16: при 0,75 третину чистих сімей усе одно названо помісями).'],
        'hyb_min_wings'        => ['type' => 'number', 'group' => 'Методика', 'label' => 'Ознаки помісі: крил у зразку, не менше', 'default' => '30',
                                   'help' => 'Наказ 234: щонайменше 30 бджіл із сімʼї.'],
    ];

    /**
     * Норми українських рас для підказки на сторінці «Розрахунок» (методика 09, таблиця 2.4).
     * Адміністратор редагує їх у «Адміністрування → Норми рас»; тут - початкові значення.
     * scale: alp - КІ за Алпатовим 100·b/a у %, goe - за Гетце a/b. ДЗ - частка крил з позитивним / негативним зміщенням, %.
     * near - підвиди міжнародної класифікації, з якими методика 09 (1.5.2) повʼязує расу; підказка зʼявляється, коли проба до них близька.
     */
    public const UA_NORMS_DEFAULT = [
        'races' => [
            ['id' => 'steppe', 'group' => 'ua', 'name' => 'українська', 'near' => ['macedonica']],
            ['id' => 'carp',   'group' => 'ua', 'name' => 'карпатська',         'near' => ['carnica']],
            ['id' => 'polis',  'group' => 'ua', 'name' => 'поліська',           'near' => ['mellifera']],
            // Міжнародні підвиди: довідкові значення з методики 09, додаток Е (лише те, що там є).
            ['id' => 'carnica',    'group' => 'intl', 'name' => 'A. m. carnica',    'near' => ['carnica']],
            ['id' => 'macedonica', 'group' => 'intl', 'name' => 'A. m. macedonica', 'near' => ['macedonica']],
            ['id' => 'ligustica',  'group' => 'intl', 'name' => 'A. m. ligustica',  'near' => ['ligustica']],
            ['id' => 'caucasica',  'group' => 'intl', 'name' => 'A. m. caucasica',  'near' => ['caucasia']],
            ['id' => 'mellifera',  'group' => 'intl', 'name' => 'A. m. mellifera',  'near' => ['mellifera']],
            // 1.39.0: решта підвидів із таблиць Ruttner 1988 (слайди 6-7 В. Андріюка, 2026).
            ['id' => 'cecropia',   'group' => 'intl', 'name' => 'A. m. cecropia',   'near' => ['cecropia']],
            ['id' => 'anatoliaca', 'group' => 'intl', 'name' => 'A. m. anatoliaca', 'near' => ['anatoliaca']],
            ['id' => 'iberiensis', 'group' => 'intl', 'name' => 'A. m. iberiensis', 'near' => ['iberiensis']],
            ['id' => 'siciliana',  'group' => 'intl', 'name' => 'A. m. siciliana',  'near' => ['siciliana']],
            ['id' => 'ruttneri',   'group' => 'intl', 'name' => 'A. m. ruttneri',   'near' => ['ruttneri']],
            ['id' => 'adami',      'group' => 'intl', 'name' => 'A. m. adami',      'near' => ['adami']],
            ['id' => 'cypria',     'group' => 'intl', 'name' => 'A. m. cypria',     'near' => ['cypria']],
        ],
        'sources' => [
            ['name' => 'наказ № 234/2015', 'cite' => 'Технологічні вимоги до проведення селекційно-племінної роботи в галузі бджільництва: наказ Мінагрополітики України від 19.06.2015 № 234. https://zakon.rada.gov.ua/laws/show/z0810-15', 'enabled' => true, 'scale' => 'alp', 'ranges' => [
                // 09, табл. 2.3 (додаток 1 до наказу): хоботок, T3, маса одноденної бджоли (одне число = нижня межа), забарвлення
                'steppe' => ['ci_min' => 55, 'ci_max' => 60, 'pos_min' => 80, 'prob_min' => 6.3, 'prob_max' => 6.7, 't3_min' => 4.6, 't3_max' => 5.1, 'mass_min' => 105, 'colour' => 'сірий'],
                'carp'   => ['ci_min' => 45, 'ci_max' => 50, 'pos_min' => 80, 'prob_min' => 6.3, 'prob_max' => 7.0, 't3_min' => 4.4, 't3_max' => 5.1, 'mass_min' => 110, 'colour' => 'світло-сірий'],
                'polis'  => ['ci_min' => 60, 'ci_max' => 65, 'neg_min' => 100, 'prob_min' => 5.9, 'prob_max' => 6.3, 't3_min' => 5.0, 'mass_min' => 110, 'colour' => 'темно-сірий']]],
            ['name' => 'монографія 2021', 'cite' => 'Бджільництво України: монографія / ННЦ «Ін-т бджільництва ім. П. І. Прокоповича»; за ред. В. О. Постоєнка. Київ: Ліра-К, 2021. С. 8, 82–98, 155–171.', 'enabled' => true, 'scale' => 'alp', 'ranges' => [
                // 09, табл. 2.4: хоботок; вигнутий край дзеркальця S5, % бджіл
                'steppe' => ['ci_min' => 40, 'ci_max' => 45, 'pos_min' => 80, 'neg_max' => 10, 'prob_min' => 6.3, 'prob_max' => 6.7, 'wm_max' => 90],
                'carp'   => ['ci_min' => 37, 'ci_max' => 43, 'pos_min' => 80, 'neg_max' => 5, 'prob_min' => 6.5, 'prob_max' => 6.9, 'wm_min' => 100],
                'polis'  => ['ci_min' => 54, 'ci_max' => 67, 'pos_max' => 0, 'neg_min' => 100, 'prob_min' => 5.9, 'prob_max' => 6.4, 'wm_max' => 0]]],
            ['name' => 'чинна методика', 'cite' => 'Поліщук В. П., Головецький І. І., Метлицька О. І., Скрипник В. В. Методичні рекомендації з оцінювання чистопородності бджіл та створення внутрішньопородного типу. Київ, 2009. С. 4–6.', 'enabled' => true, 'scale' => 'goe', 'ranges' => [
                'steppe' => ['ci_min' => 2.2, 'ci_max' => 2.5, 'pos_min' => 70, 'pos_max' => 90, 'prob_min' => 6.4, 'prob_max' => 6.6, 'wm_min' => 75, 'wm_max' => 90],
                'carp'   => ['ci_min' => 2.4, 'ci_max' => 2.6, 'pos_min' => 80, 'prob_min' => 6.4, 'prob_max' => 6.7, 'wm_min' => 100],
                'polis'  => ['ci_min' => 1.4, 'ci_max' => 1.9, 'neg_min' => 85, 'prob_min' => 5.9, 'prob_max' => 6.3, 'wm_max' => 0]]],
            // Ruttner 1988 [2] через Tofilski [67]: середнє ± SD КІ за Гетце для робочих бджіл (09, табл. Е.1); межі = середнє ± 1 SD.
            ['name' => 'Ruttner 1988, середнє ± SD (09, табл. Е.1)', 'cite' => 'Ruttner F. Biogeography and taxonomy of honeybees. Springer, 1988. https://doi.org/10.1007/978-3-642-72649-1; значення за Tofilski A. Cubital index, https://honeybee.drawwing.org/book/cubital-index', 'enabled' => true, 'scale' => 'goe', 'ranges' => [
                // довжина переднього крила, мм: середнє ± SD (09, табл. Е.1)
                // Хоботок, мм: середнє ± SD за Ruttner 1988, табл. 11.1, 13.1, 14.1 - як на слайді 7 В. Андріюка (2026); звірити з книгою.
                // 1.39.0: тергіти III + IV (сума ширин), мм: середнє ± SD, Ruttner 1988, табл. 11.1, 13.1, 14.1 (слайд 7). Не плутати з шириною III тергіта наказу 234.
                'carnica'    => ['ci_min' => 2.17, 'ci_max' => 3.01, 'wl_min' => 9.253, 'wl_max' => 9.553, 'prob_min' => 6.25, 'prob_max' => 6.55, 't34_min' => 4.33, 't34_max' => 4.69],
                'macedonica' => ['ci_min' => 2.18, 'ci_max' => 3.00, 'wl_min' => 9.029, 'wl_max' => 9.331, 'prob_min' => 6.31, 'prob_max' => 6.59, 't34_min' => 4.33, 't34_max' => 4.61],
                'ligustica'  => ['ci_min' => 2.14, 'ci_max' => 2.96, 'wl_min' => 9.033, 'wl_max' => 9.383, 'prob_min' => 6.23, 'prob_max' => 6.49, 't34_min' => 4.20, 't34_max' => 4.50],
                'caucasica'  => ['ci_min' => 1.85, 'ci_max' => 2.47, 'wl_min' => 9.136, 'wl_max' => 9.502, 'prob_min' => 6.86, 'prob_max' => 7.24, 't34_min' => 4.43, 't34_max' => 4.67],
                'mellifera'  => ['ci_min' => 1.56, 'ci_max' => 2.12, 'wl_min' => 9.223, 'wl_max' => 9.445, 'prob_min' => 5.90, 'prob_max' => 6.20, 't34_min' => 4.52, 't34_max' => 4.76],
                'cecropia'   => ['ci_min' => 2.54, 'ci_max' => 3.68, 'wl_min' => 9.032, 'wl_max' => 9.336, 'prob_min' => 6.38, 'prob_max' => 6.74, 't34_min' => 4.35, 't34_max' => 4.57],
                'anatoliaca' => ['ci_min' => 2.06, 'ci_max' => 2.42, 'wl_min' => 9.054, 'wl_max' => 9.322, 'prob_min' => 6.29, 'prob_max' => 6.63, 't34_min' => 4.37, 't34_max' => 4.55],
                // Лише КІ й довжина крила (слайд 6).
                'iberiensis' => ['ci_min' => 1.57, 'ci_max' => 2.11, 'wl_min' => 9.080, 'wl_max' => 9.426],
                'siciliana'  => ['ci_min' => 2.05, 'ci_max' => 2.89, 'wl_min' => 8.818, 'wl_max' => 9.134],
                'ruttneri'   => ['ci_min' => 2.17, 'ci_max' => 2.65, 'wl_min' => 8.583, 'wl_max' => 8.811],
                'adami'      => ['ci_min' => 1.71, 'ci_max' => 2.07, 'wl_min' => 9.045, 'wl_max' => 9.125],
                'cypria'     => ['ci_min' => 2.36, 'ci_max' => 3.08, 'wl_min' => 8.716, 'wl_max' => 9.014]]],
            // Племінні стандарти карніки (09, табл. Е.2): Deutscher Imkerbund 2021 [40]: середнє > 2,5; Словенія 2005 [49]: 2,4–3,0.
            ['name' => 'Стандарт карніки, Deutscher Imkerbund 2021 (09, Е.2)', 'cite' => 'Richtlinien für das Zuchtwesen des Deutschen Imkerbundes e. V., Stand 17.06.2021. https://deutscherimkerbund.de/wp-content/uploads/2024/11/zuchtrichtlinien-stand-juni-2021.pdf', 'enabled' => true, 'scale' => 'goe', 'ranges' => [
                'carnica' => ['ci_min' => 2.5]]],
            ['name' => 'Стандарт карніки, Словенія 2005 (09, Е.2)', 'cite' => 'Rejski program za kranjsko čebelo (Apis mellifera carnica). Čebelarska zveza Slovenije, Kmetijski inštitut Slovenije, 2005. https://czs.si/wp-content/uploads/2025/11/REJSKI20PROGRAM.pdf', 'enabled' => true, 'scale' => 'goe', 'ranges' => [
                'carnica' => ['ci_min' => 2.4, 'ci_max' => 3.0, 'prob_min' => 6.4, 'prob_max' => 6.8, 'hair_min' => 0.25, 'hair_max' => 0.35]]],
            // Українська: сучасні виміри еталонних кластерів (той самий спосіб, що на сайті). Наукові дані, не стандарт.
            ['name' => 'Galatyuk et al. 2023, наукові дані (не стандарт)', 'cite' => 'Galatyuk O. et al. Морфометрична характеристика бджіл української породи. Вісник БНАУ, 2023, 178(1), 74–87. https://doi.org/10.33245/2310-9289-2023-178-1-74-87', 'enabled' => true, 'scale' => 'goe', 'ranges' => [
                'steppe' => ['ci_min' => 2.16, 'ci_max' => 2.47]]],
            // Племінний стандарт темної лісової бджоли, Швейцарія: КІ за Гетце в середньому нижче 2, дискоїдальне зміщення відʼємне
            // (у середньому по сімʼї; тут - більшість бджіл з відʼємним ДЗ).
            ['name' => 'Стандарт темної лісової, apisuisse 2013', 'cite' => 'apisuisse. Herdebuchreglement für die Dunkle Biene (Apis mellifera mellifera), 14.03.2013, п. 2.3. https://apis-mellifera-mellifera.de/downloads/herdebuchreglement_2013d1.pdf', 'enabled' => true, 'scale' => 'goe', 'ranges' => [
                // Гантельний індекс < 0,923 (той самий п. 2.3); на сайті формула (1–4)/(3–6), шкала збігається з Galatyuk 2023.
                'mellifera' => ['ci_max' => 2.0, 'neg_min' => 50, 'hi_max' => 0.923]]],
            // Сіра гірська кавказька за методичними рекомендаціями 2014 [4] (09, табл. Е.4): КІ 1,8–2,0; ДЗ позитивне у 3–5 %.
            ['name' => 'Методичні рекомендації 2014, кавказька (09, Е.4)', 'cite' => 'Метлицька О. І., Поліщук В. П., Головецький І. І., Палькіна М. Д. Методичні рекомендації з морфо-генетичної ідентифікації українських бджіл. Полтава, 2014. 30 с.', 'enabled' => true, 'scale' => 'goe', 'ranges' => [
                'caucasica' => ['ci_min' => 1.8, 'ci_max' => 2.0, 'pos_min' => 3, 'pos_max' => 5, 'prob_min' => 6.7, 'prob_max' => 7.2, 'wm_min' => 100, 'mass_min' => 90, 'colour' => 'сірий']]],
        ],
    ];
    public const UA_NORM_FIELDS = ['ci_min', 'ci_max', 'pos_min', 'pos_max', 'neg_min', 'neg_max',
        'prob_min', 'prob_max', 't3_min', 't3_max', 'wm_min', 'wm_max', 'hair_min', 'hair_max', 'mass_min', 'mass_max', 'wl_min', 'wl_max', 'hi_min', 'hi_max', 't34_min', 't34_max'];
    /** Відтінок опушення (паспорт, owner_hair_shade): ті самі значення, що в бланку. */
    public const COLOURS = ['сірий', 'світло-сірий', 'темно-сірий'];
    /** Версія набору ознак у нормах: збережені адміном норми старішої версії доповнюються новими ознаками з типових. */
    public const NORMS_REV = 8;

    /** Версія норм, з якими пораховано висновок: редакція типових норм + відбиток збережених (адміністратор міг змінити). */
    public static function normsVersion(): string
    {
        // Номер версії типових норм; якщо адміністратор змінив норми на сайті, додається відбиток зміненої таблиці.
        $cur = self::uaNorms(); unset($cur['rev']);
        $def = self::UA_NORMS_DEFAULT; unset($def['rev']);
        $same = json_encode($cur['sources'] ?? null) === json_encode($def['sources'] ?? null);
        return Wing::versions()['norms'] . ($same ? '' : '+змін.' . substr(md5(json_encode($cur)), 0, 6));
    }

    /** 1.50.11 (Євген): раса зветься лише «українська» - збережені раніше назви з другим словом показуємо без нього (у базі не переписуємо). */
    public static function uaNorms(): array
    {
        $n = self::uaNormsRaw();
        foreach ($n['races'] as &$r) if (isset($r['name']) && ($r['id'] ?? '') === 'steppe') $r['name'] = 'українська';
        unset($r);
        return $n;
    }
    private static function uaNormsRaw(): array
    {
        $raw = self::all()['ua_norms'] ?? '';
        $j = $raw !== '' ? json_decode($raw, true) : null;
        if (!is_array($j) || !isset($j['races'], $j['sources'])) return self::UA_NORMS_DEFAULT + ['rev' => self::NORMS_REV];
        $rev0 = (int)($j['rev'] ?? 1);
        if ($rev0 < self::NORMS_REV) {
            // Доповнюємо лише ті ознаки, яких у збережених нормах ще не було; зміни адміністратора не чіпаємо.
            $def = [];
            foreach (self::UA_NORMS_DEFAULT['sources'] as $d) $def[$d['name']] = $d['ranges'];
            foreach ($j['sources'] as &$src) {
                foreach ($def[$src['name']] ?? [] as $rid => $g) {
                    if (!isset($src['ranges'][$rid])) { $src['ranges'][$rid] = $g; continue; } // нова раса - уся норма, з КІ
                    foreach ($g as $k => $v) {
                        if (in_array($k, ['ci_min', 'ci_max', 'pos_min', 'pos_max', 'neg_min', 'neg_max'], true)) continue;
                        if (!isset($src['ranges'][$rid][$k])) $src['ranges'][$rid][$k] = $v;
                    }
                }
            }
            unset($src);
            // Rev 7+: нові раси (підвиди) з типових норм, яких у збережених ще немає (за id).
            $rids = array_column($j['races'], 'id');
            foreach (self::UA_NORMS_DEFAULT['races'] as $r) if (!in_array($r['id'], $rids, true)) $j['races'][] = $r;
            // Rev 3+: нові джерела з типових норм, яких у збережених ще немає (за назвою).
            $have = array_column($j['sources'], 'name');
            foreach (self::UA_NORMS_DEFAULT['sources'] as $d) if (!in_array($d['name'], $have, true)) $j['sources'][] = $d;
            // Rev 8 (сайт 1.44.0, Євген 29.12): основна норма КІ українських рас - методичні рекомендації 2009. Джерело вмикаємо
            // і ставимо його межі КІ з коду; решта ознак і решта правок адміністратора лишаються. Збережений рядок у базі
            // не переписуємо: це й є попередня версія, а «Норми рас» показують уже нові числа.
            if ($rev0 < 8) {
                $met = null;
                foreach (self::UA_NORMS_DEFAULT['sources'] as $d) if ($d['name'] === 'чинна методика') $met = $d;
                foreach ($j['sources'] as &$src) {
                    if ($met === null || $src['name'] !== 'чинна методика') continue;
                    $src['enabled'] = true; $src['scale'] = 'goe';
                    foreach ($met['ranges'] as $rid => $g) { $src['ranges'][$rid]['ci_min'] = $g['ci_min']; $src['ranges'][$rid]['ci_max'] = $g['ci_max']; }
                }
                unset($src);
            }
            $j['rev'] = self::NORMS_REV;
        }
        return $j;
    }

    /** Перевіряє й очищує норми з адмінки; кидає InvalidArgumentException з поясненням. */
    public static function cleanUaNorms($in): array
    {
        if (!is_array($in) || !isset($in['races'], $in['sources']) || !is_array($in['races']) || !is_array($in['sources']))
            throw new InvalidArgumentException('Норми: потрібні раси й джерела.');
        $races = []; $ids = [];
        foreach ($in['races'] as $r) {
            $id = preg_replace('/[^a-z0-9_]/', '', strtolower((string)($r['id'] ?? '')));
            $name = trim((string)($r['name'] ?? ''));
            if ($name === '') continue;
            if ($id === '' || isset($ids[$id])) $id = 'r' . (count($ids) + 1);
            $near = array_values(array_filter(array_map(fn($x) => preg_replace('/[^a-z]/', '', strtolower(trim((string)$x))), (array)($r['near'] ?? []))));
            $races[] = ['id' => $id, 'group' => ($r['group'] ?? '') === 'intl' ? 'intl' : 'ua', 'name' => mb_substr($name, 0, 80), 'near' => $near];
            $ids[$id] = true;
        }
        if (!$races) throw new InvalidArgumentException('Норми: потрібна хоча б одна раса.');
        $sources = [];
        foreach ($in['sources'] as $s) {
            $name = trim((string)($s['name'] ?? ''));
            if ($name === '') continue;
            $scale = ($s['scale'] ?? '') === 'goe' ? 'goe' : 'alp';
            $ranges = [];
            foreach ($ids as $id => $_) {
                $r = $s['ranges'][$id] ?? [];
                $o = [];
                foreach (self::UA_NORM_FIELDS as $f) {
                    $v = $r[$f] ?? '';
                    if ($v === '' || $v === null) continue;
                    if (!is_numeric($v)) throw new InvalidArgumentException('«' . $name . '»: ' . $f . ' має бути числом.');
                    $o[$f] = (float)$v;
                }
                foreach (['ci', 'pos', 'neg', 'prob', 't3', 'wm', 'hair', 'mass', 'wl'] as $k) {
                    if (isset($o[$k . '_min'], $o[$k . '_max']) && $o[$k . '_min'] > $o[$k . '_max'])
                        throw new InvalidArgumentException('«' . $name . '»: нижня межа більша за верхню (' . $k . ').');
                }
                if (in_array($r['colour'] ?? '', self::COLOURS, true)) $o['colour'] = $r['colour'];
                if ($o) $ranges[$id] = $o;
            }
            $sources[] = ['name' => mb_substr($name, 0, 120), 'cite' => mb_substr(trim((string)($s['cite'] ?? '')), 0, 600), 'enabled' => !empty($s['enabled']), 'scale' => $scale, 'ranges' => $ranges];
        }
        return ['rev' => self::NORMS_REV, 'races' => $races, 'sources' => $sources];
    }

    private static ?array $cache = null;

    public static function all(): array
    {
        if (self::$cache === null) {
            self::$cache = [];
            try {
                foreach (DB::all('SELECT k, v FROM settings') as $r) self::$cache[$r['k']] = $r['v'];
            } catch (Throwable $e) { /* база ще не створена */ }
        }
        return self::$cache;
    }

    public static function get(string $key, ?string $default = null): ?string
    {
        $all = self::all();
        if (isset($all[$key]) && $all[$key] !== '') return $all[$key];
        return $default ?? (self::DEFS[$key]['default'] ?? null);
    }

    public static function set(string $key, ?string $value, ?int $by): void
    {
        DB::query('REPLACE INTO settings (k, v, updated_at, updated_by) VALUES (?, ?, ?, ?)', [$key, $value, now(), $by]);
        self::$cache = null;
    }

    /** Значення для адмінки: секрети не віддаються, лише ознака «задано». */
    public static function forAdmin(): array
    {
        $out = [];
        foreach (self::DEFS as $k => $d) {
            $v = self::get($k);
            $out[] = $d + ['key' => $k, 'value' => $d['type'] === 'secret' ? '' : $v,
                           'is_set' => $v !== null && $v !== ''];
        }
        return $out;
    }
}
