<?php
declare(strict_types=1);

/**
 * Структура бази. Назви полів узгоджено з шаблоном даних методичних рекомендацій
 * (Шаблони_даних: 1_паспорт_проби, 2_вимірювання_тіла, 3_крила_data, 4_крила_координати),
 * щоб експорт з бази й ручні таблиці лабораторії були тим самим форматом.
 *
 * Нові поля додаються в upgrade() через addColumn: міграція тільки додає, нічого не стирає.
 */
class Schema
{
    public const VERSION = 23;

    public static function createAll(): void
    {
        $t = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';

        DB::query("CREATE TABLE IF NOT EXISTS users (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            email VARCHAR(190) NOT NULL UNIQUE,
            google_sub VARCHAR(64) NULL UNIQUE,
            name VARCHAR(190) NULL,
            picture VARCHAR(500) NULL,
            role ENUM('amateur','pro','scientist','expert','admin') NOT NULL DEFAULT 'amateur',
            ui_mode ENUM('simple','full') NOT NULL DEFAULT 'simple',
            blocked TINYINT(1) NOT NULL DEFAULT 0,
            created_at DATETIME NOT NULL,
            last_login_at DATETIME NULL
        ) $t");

        // Паролів немає: вхід лише через Google. Одноразові посилання видає тільки
        // консоль сервера (bin/cli.php login-link) - для першого входу й аварійного доступу.
        DB::query("CREATE TABLE IF NOT EXISTS login_tokens (
            token_hash CHAR(64) PRIMARY KEY,
            user_id INT UNSIGNED NOT NULL,
            expires_at DATETIME NOT NULL,
            CONSTRAINT fk_token_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) $t");

        // Налаштування, які адміністратор змінює в меню «Адміністрування».
        DB::query("CREATE TABLE IF NOT EXISTS settings (
            k VARCHAR(60) PRIMARY KEY,
            v TEXT NULL,
            updated_at DATETIME NOT NULL,
            updated_by INT UNSIGNED NULL
        ) $t");

        // Журнал дій адміністраторів і керівників: хто змінив роль, налаштування, затвердив пробу.
        DB::query("CREATE TABLE IF NOT EXISTS audit_log (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            user_id INT UNSIGNED NULL,
            action VARCHAR(60) NOT NULL,
            target VARCHAR(120) NULL,
            details TEXT NULL,
            created_at DATETIME NOT NULL,
            KEY (created_at)
        ) $t");

        DB::query("CREATE TABLE IF NOT EXISTS apiaries (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            user_id INT UNSIGNED NOT NULL,
            name VARCHAR(190) NOT NULL,
            country CHAR(2) NOT NULL DEFAULT 'UA',
            region VARCHAR(120) NULL,
            locality VARCHAR(190) NULL,
            latitude DECIMAL(9,6) NULL,
            longitude DECIMAL(9,6) NULL,
            altitude_m SMALLINT NULL,
            migratory ENUM('yes','no') NULL,
            notes TEXT NULL,
            created_at DATETIME NOT NULL,
            KEY (user_id),
            CONSTRAINT fk_apiary_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) $t");

        DB::query("CREATE TABLE IF NOT EXISTS colonies (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            apiary_id INT UNSIGNED NOT NULL,
            user_id INT UNSIGNED NOT NULL,
            code VARCHAR(60) NOT NULL,
            breed_declared VARCHAR(120) NULL,
            breed_type VARCHAR(120) NULL,
            breed_type_doc VARCHAR(190) NULL,
            queen_origin VARCHAR(120) NULL,
            queen_year SMALLINT NULL,
            notes TEXT NULL,
            created_at DATETIME NOT NULL,
            KEY (apiary_id), KEY (user_id),
            CONSTRAINT fk_colony_apiary FOREIGN KEY (apiary_id) REFERENCES apiaries(id) ON DELETE CASCADE
        ) $t");

        // purpose: P = племінне дослідження (наказ 234, серпень, 50 бджіл, повний набір),
        //          O = ознайомче (лише ознаки крила, орієнтовна оцінка). Дані P і O не змішуються.
        DB::query("CREATE TABLE IF NOT EXISTS samples (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            user_id INT UNSIGNED NOT NULL,
            colony_id INT UNSIGNED NOT NULL,
            code VARCHAR(60) NOT NULL,
            purpose ENUM('P','O') NOT NULL DEFAULT 'O',
            date DATE NULL,
            caste ENUM('worker','drone') NOT NULL DEFAULT 'worker',
            n_bees SMALLINT NULL,
            source_frame VARCHAR(60) NULL,
            fixation VARCHAR(60) NULL,
            collector VARCHAR(190) NULL,
            notes TEXT NULL,
            passport JSON NULL,      -- решта полів аркуша 1_паспорт_проби (оцінки пасічника тощо)
            conclusion JSON NULL,    -- ручні поля аркуша 6_висновок_сімʼя (висновок, IdentiFly тощо)
            status ENUM('draft','submitted','approved','rejected') NOT NULL DEFAULT 'draft',
            reviewed_by INT UNSIGNED NULL,
            reviewed_at DATETIME NULL,
            created_at DATETIME NOT NULL,
            UNIQUE KEY uq_sample_code (user_id, code),
            KEY (colony_id),
            CONSTRAINT fk_sample_colony FOREIGN KEY (colony_id) REFERENCES colonies(id) ON DELETE CASCADE
        ) $t");

        // Крило: оригінал фото незмінний (sha256), координати 19 точок у пікселях
        // оригіналу, вісь y донизу (як у CSV бази Oleksa et al. 2023).
        // CI зберігається СИРИМИ довжинами: a = довга (точки 2-4), b = коротка (1-2).
        DB::query("CREATE TABLE IF NOT EXISTS wings (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            sample_id INT UNSIGNED NOT NULL,
            user_id INT UNSIGNED NOT NULL,
            bee_no SMALLINT NOT NULL,
            side ENUM('R','L') NOT NULL DEFAULT 'R',
            file_name VARCHAR(190) NOT NULL,
            orig_name VARCHAR(190) NULL,
            mime VARCHAR(40) NOT NULL,
            width INT NOT NULL,
            height INT NOT NULL,
            sha256 CHAR(64) NOT NULL,
            px_per_mm DOUBLE NULL,
            landmarks JSON NULL,
            ci_a DOUBLE NULL,
            ci_b DOUBLE NULL,
            ci_goetze DOUBLE NULL,
            ci_alpatov DOUBLE NULL,
            ds_sign TINYINT NULL,
            ds_angle DOUBLE NULL,
            centroid_px DOUBLE NULL,
            centroid_mm DOUBLE NULL,
            status ENUM('new','marked','checked') NOT NULL DEFAULT 'new',
            checked_by INT UNSIGNED NULL,
            checked_at DATETIME NULL,
            excluded TINYINT(1) NOT NULL DEFAULT 0,
            notes TEXT NULL,
            created_at DATETIME NOT NULL,
            updated_at DATETIME NULL,
            UNIQUE KEY uq_wing (sample_id, bee_no, side),
            KEY (user_id),
            CONSTRAINT fk_wing_sample FOREIGN KEY (sample_id) REFERENCES samples(id) ON DELETE CASCADE
        ) $t");

        // Вимірювання тіла (аркуш 2_вимірювання_тіла): поля описані в app/forms.json,
        // значення лежать у data як {ключ: значення}. Ознаки крила сюди не пишуться:
        // вони обчислюються з 19 точок (таблиця wings).
        DB::query("CREATE TABLE IF NOT EXISTS bee_traits (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            sample_id INT UNSIGNED NOT NULL,
            bee_no SMALLINT NOT NULL,
            data JSON NOT NULL,
            updated_at DATETIME NOT NULL,
            UNIQUE KEY uq_trait (sample_id, bee_no),
            CONSTRAINT fk_trait_sample FOREIGN KEY (sample_id) REFERENCES samples(id) ON DELETE CASCADE
        ) $t");

        // Генетичні зразки (аркуш 5_генетичні_проби).
        DB::query("CREATE TABLE IF NOT EXISTS dna_samples (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            sample_id INT UNSIGNED NOT NULL,
            dna_id VARCHAR(80) NOT NULL,
            data JSON NOT NULL,
            updated_at DATETIME NOT NULL,
            UNIQUE KEY uq_dna (sample_id, dna_id),
            CONSTRAINT fk_dna_sample FOREIGN KEY (sample_id) REFERENCES samples(id) ON DELETE CASCADE
        ) $t");

        DB::query("CREATE TABLE IF NOT EXISTS meta (
            k VARCHAR(60) PRIMARY KEY,
            v VARCHAR(255) NOT NULL
        ) $t");
    }

    public static function upgrade(): void
    {
        // v2: як поставлено точки: auto (автоматично, надійно), check (автоматично, перевірити), null (вручну або виправлено).
        self::addColumn('wings', 'lm_source', "VARCHAR(8) NULL AFTER landmarks");
        // v4 (номер 3 зайнятий гілкою обліку маток): морфологія методики 09 і фото без зберігання оригіналів.
        self::addColumn('samples', 'morph_manual', "JSON NULL");      // підсумок «середнє, SD, n» без запису по бджолах
        self::addColumn('samples', 'summary_cache', "JSON NULL");     // середні й вердикт: рахуються раз, скидаються при змінах
        self::addColumn('wings', 'archive_path', "VARCHAR(500) NULL"); // де лежить оригінал фото (архівна шара), сайт туди не звертається
        // Масштаб: десятки мільйонів крил. Усі вибірки йдуть за пробою, сімʼєю, пасікою, власником, статусом і датою.
        self::addIndex('samples', 'ix_samples_status', '(status, id)');
        self::addIndex('samples', 'ix_samples_date', '(date)');
        self::addIndex('wings', 'ix_wings_user_sha', '(user_id, sha256)');
        // v5: анонімна статистика вимірів сторінки «Крило» (окремо від експертної бази).
        Stats::createTable();
        Stats::createDaily();
        self::addColumn('stats_runs', 'who', "ENUM('guest','user') NOT NULL DEFAULT 'guest' AFTER device");
        self::addColumn('stats_runs', 'country', "CHAR(2) NULL AFTER day");
        self::addIndex('stats_runs', 'ix_stats_country', '(country, day)');
        // v6: дати й версії біля кожного аналізу. Дата відбору бджіл = samples.date (як і було).
        self::addColumn('wings', 'lm_at', "DATETIME NULL AFTER lm_source");        // коли поставлено точки, UTC
        self::addColumn('wings', 'algo_ver', "VARCHAR(40) NULL AFTER lm_at");      // версія автоматичних точок; NULL = вручну або до v6
        self::addColumn('samples', 'norms_ver', "VARCHAR(20) NULL");               // версія норм останнього розрахунку висновку
        // Наявні крила: дата точок = остання зміна крила, з київського часу в UTC (літо -3 год, зима -2 год, приблизно).
        DB::query("UPDATE wings SET lm_at = DATE_SUB(COALESCE(updated_at, created_at), INTERVAL IF(MONTH(COALESCE(updated_at, created_at)) BETWEEN 4 AND 10, 3, 2) HOUR)
                   WHERE lm_at IS NULL AND landmarks IS NOT NULL");
        // v7: сімʼя привʼязана до матки (BeeBreed ID або своя назва, рік, дата підсадки); попередні матки в colony_queens.
        self::addColumn('colonies', 'queen_beebreed', "VARCHAR(40) NULL AFTER queen_year");
        self::addColumn('colonies', 'queen_name', "VARCHAR(120) NULL AFTER queen_beebreed");
        self::addColumn('colonies', 'queen_since', "DATE NULL AFTER queen_name");
        Family::createTable();
        // v8: журнал сирих даних крил (методика 09, 12.1.3): точки ніколи не губляться; відносний шлях фото в доданій папці.
        RawLog::createTable();
        self::addColumn('lm_log', 'deleted_at', "DATETIME NULL AFTER rejected");
        RawLog::purge();
        self::addColumn('wings', 'rel_path', "VARCHAR(500) NULL AFTER orig_name");
        // Наявні крила з точками: перший запис журналу, щоб історія починалась з поточного стану.
        if (!DB::val("SELECT 1 FROM lm_log WHERE src = 'cabinet' LIMIT 1")) {
            DB::query("INSERT INTO lm_log (at, src, action, wing_id, sample_id, user_id, sha256, file_name, rel_path, width, height, px_per_mm, landmarks, lm_source, algo_ver, rejected)
                       SELECT COALESCE(lm_at, UTC_TIMESTAMP()), 'cabinet', IF(lm_source IS NULL, 'edit', 'auto'), id, sample_id, user_id, sha256, COALESCE(orig_name, file_name), rel_path,
                              width, height, px_per_mm, landmarks, lm_source, algo_ver, IF(excluded = 1, 'excluded', NULL)
                       FROM wings WHERE landmarks IS NOT NULL");
        }
        // v9: виправлення пропорцій кадру (auto.js 2.1): "x:1.333333"; сирі точки на зображенні, виміри - після виправлення.
        self::addColumn('wings', 'aspect_fix', "VARCHAR(16) NULL AFTER landmarks");
        self::addColumn('lm_log', 'aspect_fix', "VARCHAR(16) NULL AFTER landmarks");
        // v10: закритий тест. Наявні користувачі отримують 'approved' (DEFAULT), тож доступ ні в кого не зникає.
        self::addColumn('users', 'access', "ENUM('pending','approved','rejected') NOT NULL DEFAULT 'approved' AFTER role");
        self::addColumn('users', 'access_note', "VARCHAR(500) NULL AFTER access");
        self::addColumn('users', 'access_requested_at', "DATETIME NULL AFTER access_note");
        // v11: коли запит відхилили - адмін бачить це при повторному запиті.
        self::addColumn('users', 'access_rejected_at', "DATETIME NULL AFTER access_requested_at");
        // 1.6.0 записувала запит лише після кнопки «Попросити доступ»; хто тільки увійшов, в адмінці не було видно.
        DB::query("UPDATE users SET access_requested_at = COALESCE(last_login_at, created_at) WHERE access = 'pending' AND access_requested_at IS NULL");
        // v16: посада людини для документів (хто підтвердив висновок). Лише новий стовпець.
        self::addColumn('users', 'position', "VARCHAR(160) NULL AFTER name");
        // v14: тестові особи для режиму «Спробувати як…» (Test.php). Наявні люди лишаються is_test = 0.
        self::addColumn('users', 'is_test', "TINYINT(1) NOT NULL DEFAULT 0 AFTER blocked");
        // v13: замовлення висновку (Orders.php). Нові таблиці, наявних даних не торкаються.
        self::createOrders();
        // v15: як потрапляють бджоли (фото / виїзд на пасіку / пошта), виїзд, приймання зразка, сталий номер дослідження.
        // Лише нові стовпці й нові значення ENUM: наявні замовлення лишаються як були (kind = photo).
        self::addColumn('orders', 'code', "VARCHAR(20) NULL AFTER id");
        if (!DB::val("SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND INDEX_NAME = 'uq_order_code'"))
            DB::query('ALTER TABLE orders ADD UNIQUE KEY uq_order_code (code)');
        self::addColumn('orders', 'kind', "ENUM('photo','visit','post') NOT NULL DEFAULT 'photo' AFTER note");
        if (str_contains((string)DB::val("SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'kind'"), "'bees'"))
            DB::query("ALTER TABLE orders MODIFY kind ENUM('photo','visit','post') NOT NULL DEFAULT 'photo'");   // лише локальна чернетка 1.19
        self::addColumn('orders', 'request', "JSON NULL AFTER kind");
        self::addColumn('orders', 'visit', "JSON NULL AFTER request");
        self::addColumn('orders', 'received', "JSON NULL AFTER visit");
        self::addColumn('orders', 'compare', "VARCHAR(30) NULL AFTER received");
        if (!str_contains((string)DB::val("SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'status'"), "'visit_planned'"))
            DB::query("ALTER TABLE orders MODIFY status ENUM('ordered','visit_planned','received','unfit','in_work','review','returned','approved','issued','cancelled') NOT NULL DEFAULT 'ordered'");
        DB::query("UPDATE orders SET code = CONCAT('BM-', YEAR(created_at), '-', LPAD(id, 4, '0')) WHERE code IS NULL");
        // v16: посилання на папку з фото дослідження в хмарі (фото на сервері не зберігаємо). Видно лише команді.
        self::addColumn('orders', 'photo_folder', "VARCHAR(500) NULL AFTER compare");
        // v17: кілька сімей в одному замовленні (кожна сімʼя - своя проба) і повторне дослідження. Нова таблиця й новий стовпець;
        // кожне наявне замовлення переноситься туди одним рядком, orders.sample_id / received / compare лишаються як були.
        DB::query("CREATE TABLE IF NOT EXISTS order_families (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            order_id INT UNSIGNED NOT NULL,
            sample_id INT UNSIGNED NOT NULL,
            sort SMALLINT UNSIGNED NOT NULL DEFAULT 1,
            received JSON NULL,
            compare VARCHAR(30) NULL,
            created_at DATETIME NOT NULL,
            UNIQUE KEY uq_order_family (order_id, sample_id), KEY (sample_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        DB::query("INSERT IGNORE INTO order_families (order_id, sample_id, sort, received, compare, created_at)
                   SELECT id, sample_id, 1, received, compare, created_at FROM orders
                   WHERE NOT EXISTS (SELECT 1 FROM order_families f WHERE f.order_id = orders.id)");
        self::addColumn('orders', 'prev_id', "INT UNSIGNED NULL AFTER code");
        // v12: роль «Науковець» (scientist). Лише додаємо значення в ENUM: наявні ролі й записи не змінюються.
        if (!str_contains((string)DB::val("SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'role'"), "'scientist'"))
            DB::query("ALTER TABLE users MODIFY role ENUM('amateur','pro','scientist','expert','admin') NOT NULL DEFAULT 'amateur'");
        // v18: ключі змін з пристрою (робота без інтернету). Повтор того самого ключа після обриву звʼязку повертає
        // збережену відповідь і не створює дубль. Лише нова таблиця; повторний запуск нічого не змінює.
        DB::query("CREATE TABLE IF NOT EXISTS sync_ops (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            user_id INT UNSIGNED NOT NULL,
            op_key VARCHAR(64) NOT NULL,
            path VARCHAR(190) NOT NULL,
            status VARCHAR(8) NOT NULL DEFAULT 'done',
            result JSON NULL,
            created_at DATETIME NOT NULL,
            UNIQUE KEY uq_sync_op (user_id, op_key), KEY (created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        // v19: замовлення лабораторії. Клієнт лише текстом (без облікового запису), зразок без пасіки й сімʼї.
        // Лише нові стовпці й послаблення NOT NULL: наявні записи не змінюються (is_test переноситься з власника).
        self::addColumn('orders', 'source', "ENUM('cabinet','lab') NOT NULL DEFAULT 'cabinet' AFTER code");
        self::addColumn('orders', 'client_name', "VARCHAR(190) NULL AFTER client_id");
        self::addColumn('orders', 'client_contact', "VARCHAR(190) NULL AFTER client_name");
        self::addColumn('orders', 'client_origin', "VARCHAR(190) NULL AFTER client_contact");
        if (!self::hasColumn('orders', 'is_test')) {
            DB::query("ALTER TABLE orders ADD COLUMN is_test TINYINT(1) NOT NULL DEFAULT 0 AFTER source");
            DB::query("UPDATE orders o JOIN users u ON u.id = o.client_id SET o.is_test = u.is_test");
        }
        if (self::notNull('orders', 'client_id')) DB::query("ALTER TABLE orders MODIFY client_id INT UNSIGNED NULL");
        if (self::notNull('samples', 'user_id')) DB::query("ALTER TABLE samples MODIFY user_id INT UNSIGNED NULL");
        if (self::notNull('samples', 'colony_id')) DB::query("ALTER TABLE samples MODIFY colony_id INT UNSIGNED NULL");
        self::addColumn('samples', 'order_id', "INT UNSIGNED NULL AFTER colony_id");
        self::addColumn('samples', 'client_mark', "VARCHAR(120) NULL AFTER code");
        self::addColumn('samples', 'queen_ref', "VARCHAR(60) NULL AFTER client_mark");
        self::addColumn('samples', 'queen_year', "SMALLINT NULL AFTER queen_ref");
        // Номер матки точно як у супровідному документі (queen_ref) і окремо для порівняння: без пробілів і крапок, великими літерами.
        self::addColumn('samples', 'queen_norm', "VARCHAR(60) NULL AFTER queen_year");
        // Місце відбору зразка лабораторії (одне замовлення може мати кілька пасік з різними адресами) - лише текст.
        self::addColumn('samples', 'site', "VARCHAR(120) NULL AFTER queen_year");
        self::addColumn('samples', 'site_address', "VARCHAR(255) NULL AFTER site");
        if (!DB::val("SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'samples' AND INDEX_NAME = 'k_sample_order'"))
            DB::query("ALTER TABLE samples ADD KEY k_sample_order (order_id)");
        // Приватне посилання на виданий результат: у базі лише хеш коду, сам код бачить тільки той, хто видає.
        DB::query("CREATE TABLE IF NOT EXISTS result_links (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            order_id INT UNSIGNED NOT NULL,
            token_hash CHAR(64) NOT NULL UNIQUE,
            created_by INT UNSIGNED NOT NULL,
            created_at DATETIME NOT NULL,
            revoked_at DATETIME NULL,
            revoked_by INT UNSIGNED NULL,
            views INT UNSIGNED NOT NULL DEFAULT 0,
            last_view_at DATETIME NULL,
            KEY (order_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        // v20: кілька крил з одного фото скельця. frame = {"l": "К3", "n": 3, "box": [x0, y0, x1, y1]} у пікселях фото; NULL - одне крило на фото.
        self::addColumn('wings', 'frame', "JSON NULL AFTER rel_path");
        // v20: видача частинами - які зразки замовлення входять у поточну версію результату; NULL - усі.
        self::addColumn('orders', 'ready', "JSON NULL AFTER text");
        // v21 (1.31.0): виконавець і підтвердження окремого зразка; хто підтвердив висновок; коли замовлення ввійшло в етап (строки).
        // Лише нові колонки з NULL: старі замовлення працюють як раніше (зразки - у виконавця замовлення).
        self::addColumn('order_families', 'scientist_id', "INT UNSIGNED NULL AFTER compare");
        self::addColumn('order_families', 'approved_by', "INT UNSIGNED NULL AFTER scientist_id");
        self::addColumn('order_families', 'approved_at', "DATETIME NULL AFTER approved_by");
        self::addColumn('orders', 'text_ok_by', "INT UNSIGNED NULL AFTER ready");
        // Строк замовлення: від прийому (stage_at - коли прийнято) до повної видачі; sla_hours - свій строк для окремого замовлення.
        if (!self::hasColumn('orders', 'stage_at')) {
            self::addColumn('orders', 'stage_at', "DATETIME NULL AFTER updated_at");
            DB::query("UPDATE orders SET stage_at = created_at WHERE stage_at IS NULL AND status NOT IN ('ordered','visit_planned')");
        }
        self::addColumn('orders', 'sla_hours', "SMALLINT UNSIGNED NULL AFTER stage_at");
        self::addColumn('orders', 'plan_from', "DATE NULL AFTER sla_hours");   // «Почати роботу»: строк рахується від цієї дати
        // v22 (1.32.0): журнал «було / стало» для перевірки - стара й нова значення, проба, версія програми. Лише нові колонки.
        self::addColumn('audit_log', 'sample_id', "INT UNSIGNED NULL AFTER target");
        self::addColumn('audit_log', 'old_val', "MEDIUMTEXT NULL AFTER details");
        self::addColumn('audit_log', 'new_val', "MEDIUMTEXT NULL AFTER old_val");
        self::addColumn('audit_log', 'app_ver', "VARCHAR(80) NULL AFTER new_val");
        self::addIndex('audit_log', 'k_audit_sample', '(sample_id)');
        // v23 (1.50.0): заявка на розширену версію. Лише нові колонки. Хто мав доступ до 1.50.0 (схвалений «Користувач»),
        // отримує «Селекціонер» (розширену), щоб права не зменшились; один раз, позначка в meta, запис у журналі.
        self::addColumn('users', 'ext_requested_at', "DATETIME NULL AFTER access_rejected_at");
        self::addColumn('users', 'ext_note', "VARCHAR(500) NULL AFTER ext_requested_at");
        self::addColumn('users', 'ext_rejected_at', "DATETIME NULL AFTER ext_note");
        if (!DB::val("SELECT v FROM meta WHERE k = 'tier_grandfathered'")) {
            $ids = DB::all("SELECT id, email FROM users WHERE role = 'amateur' AND access = 'approved' AND is_test = 0");
            foreach ($ids as $r) {
                DB::query("UPDATE users SET role = 'pro' WHERE id = ?", [$r['id']]);
                DB::query("INSERT INTO audit_log (user_id, action, target, details, created_at) VALUES (NULL, 'user.tier.keep', ?, ?, ?)", ['user:' . $r['id'], $r['email'] . ' Користувач → Pro (права до 1.50.0 збережено)', now()]);
            }
            DB::query("REPLACE INTO meta (k, v) VALUES ('tier_grandfathered', ?)", [now() . ' ' . count($ids)]);
        }
        DB::query("REPLACE INTO meta (k, v) VALUES ('schema_version', ?)", [(string)self::VERSION]);
    }

    /** Замовлення висновку, незмінні підтверджені версії й журнал кроків. Ціна й оплата: лише місце на майбутнє. */
    public static function createOrders(): void
    {
        $t = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
        DB::query("CREATE TABLE IF NOT EXISTS orders (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            client_id INT UNSIGNED NOT NULL,
            sample_id INT UNSIGNED NOT NULL,
            note VARCHAR(1000) NULL,
            status ENUM('ordered','in_work','review','returned','approved','issued','cancelled') NOT NULL DEFAULT 'ordered',
            scientist_id INT UNSIGNED NULL,
            text MEDIUMTEXT NULL,
            ver INT UNSIGNED NOT NULL DEFAULT 1,
            return_note VARCHAR(1000) NULL,
            price_cents INT UNSIGNED NULL,
            currency CHAR(3) NULL,
            paid_at DATETIME NULL,
            created_at DATETIME NOT NULL,
            updated_at DATETIME NOT NULL,
            KEY (client_id), KEY (scientist_id), KEY (sample_id), KEY (status)
        ) $t");
        DB::query("CREATE TABLE IF NOT EXISTS order_versions (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            order_id INT UNSIGNED NOT NULL,
            ver INT UNSIGNED NOT NULL,
            text MEDIUMTEXT NOT NULL,
            snapshot JSON NULL,
            author_id INT UNSIGNED NULL,
            approved_by INT UNSIGNED NOT NULL,
            approved_at DATETIME NOT NULL,
            issued_at DATETIME NULL,
            UNIQUE KEY uq_order_ver (order_id, ver)
        ) $t");
        DB::query("CREATE TABLE IF NOT EXISTS order_log (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            order_id INT UNSIGNED NOT NULL,
            user_id INT UNSIGNED NULL,
            action VARCHAR(20) NOT NULL,
            note VARCHAR(1000) NULL,
            created_at DATETIME NOT NULL,
            KEY (order_id)
        ) $t");
    }

    public static function hasColumn(string $table, string $col): bool
    {
        return (bool)DB::val('SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?', [$table, $col]);
    }

    public static function notNull(string $table, string $col): bool
    {
        return DB::val('SELECT IS_NULLABLE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?', [$table, $col]) === 'NO';
    }

    public static function addColumn(string $table, string $col, string $def): void
    {
        $has = DB::val('SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
                        AND TABLE_NAME = ? AND COLUMN_NAME = ?', [$table, $col]);
        if (!$has) DB::query("ALTER TABLE `$table` ADD COLUMN `$col` $def");
    }

    public static function addIndex(string $table, string $name, string $cols): void
    {
        $has = DB::val('SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE()
                        AND TABLE_NAME = ? AND INDEX_NAME = ?', [$table, $name]);
        if (!$has) DB::query("ALTER TABLE `$table` ADD INDEX `$name` $cols");
    }

    public static function ready(): bool
    {
        try { DB::val('SELECT 1 FROM meta LIMIT 1'); return true; }
        catch (Throwable $e) { return false; }
    }
}
