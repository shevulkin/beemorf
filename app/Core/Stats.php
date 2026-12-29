<?php
declare(strict_types=1);

/**
 * Анонімна статистика вимірів зі сторінки «Крило». Один рядок на один вимір (набір фото).
 * Не зберігаємо: IP, фото, назви файлів, пошту, id користувача, координати точок, точний час.
 * Це неперевірені дані сайту, а не наукова база: окрема таблиця, з експертною базою не змішується.
 */
class Stats
{
    /** Області України (коди ISO 3166-2:UA) і «інша країна». */
    public const REGIONS = [
        'UA-05' => 'Вінницька', 'UA-07' => 'Волинська', 'UA-12' => 'Дніпропетровська', 'UA-14' => 'Донецька', 'UA-18' => 'Житомирська',
        'UA-21' => 'Закарпатська', 'UA-23' => 'Запорізька', 'UA-26' => 'Івано-Франківська', 'UA-30' => 'Київ', 'UA-32' => 'Київська',
        'UA-35' => 'Кіровоградська', 'UA-09' => 'Луганська', 'UA-46' => 'Львівська', 'UA-48' => 'Миколаївська', 'UA-51' => 'Одеська',
        'UA-53' => 'Полтавська', 'UA-56' => 'Рівненська', 'UA-59' => 'Сумська', 'UA-61' => 'Тернопільська', 'UA-63' => 'Харківська',
        'UA-65' => 'Херсонська', 'UA-68' => 'Хмельницька', 'UA-71' => 'Черкаська', 'UA-77' => 'Чернівецька', 'UA-74' => 'Чернігівська',
        'UA-43' => 'АР Крим',
    ];
    /** Коди причин невдалих фото, які приймаємо (решта - 'other'). */
    public const FAIL_CODES = ['cropped', 'blurry', 'small', 'hind', 'overlap', 'glare', 'not_bee', 'no_wing',
                               'veins', 'shape', 'none', 'partial', 'unknown', 'bad_file', 'rough', 'edge', 'check'];
    public const RACES = ['steppe', 'carp', 'polis', 'carnica', 'macedonica', 'ligustica', 'caucasica', 'mellifera'];

    public static function createTable(): void
    {
        DB::query("CREATE TABLE IF NOT EXISTS stats_runs (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            run_key CHAR(32) NOT NULL,           -- випадковий ключ виміру з браузера: оновлення того самого виміру не множить рядки
            set_hash CHAR(32) NOT NULL,          -- хеш набору фото: повторне сканування тих самих фото не додає рядок
            day DATE NOT NULL,
            country CHAR(2) NULL,                -- приблизно, з часового поясу браузера (без IP)
            region VARCHAR(8) NULL,              -- лише в зареєстрованих: з області їхньої пасіки
            device ENUM('mobile','tablet','desktop') NOT NULL DEFAULT 'desktop',
            who ENUM('guest','user') NOT NULL DEFAULT 'guest', -- лише ознака «увійшов чи ні», без id і без звʼязку з пробами
            n_photos SMALLINT UNSIGNED NOT NULL,
            n_ok SMALLINT UNSIGNED NOT NULL,     -- увійшли в результат
            n_check SMALLINT UNSIGNED NOT NULL,  -- з них орієнтовні (перевірити точки)
            n_fail SMALLINT UNSIGNED NOT NULL,   -- не розпізнано або не увійшли
            fails JSON NULL,                     -- {код причини: кількість}
            ci_mean DECIMAL(5,3) NULL,
            alp_mean DECIMAL(5,2) NULL,
            races JSON NULL,                     -- раси, усім нормам яких відповідає середнє
            site_ver VARCHAR(16) NULL,
            UNIQUE KEY uq_stats_run (run_key),
            KEY ix_stats_set (set_hash),
            KEY ix_stats_day (day),
            KEY ix_stats_region (region, day)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    }

    /** Приймання одного виміру. Значення перевіряються й обрізаються; сміття відкидається. */
    public static function record(array $in): void
    {
        $hex = fn($v) => is_string($v) && preg_match('/^[a-f0-9]{32}$/', $v) ? $v : null;
        $run = $hex($in['run'] ?? null); $set = $hex($in['set'] ?? null);
        if (!$run || !$set) api_error('Некоректні дані.', 422);
        $int = fn($k, $max) => max(0, min($max, (int)($in[$k] ?? 0)));
        $n = $int('n_photos', 2000); $ok = $int('n_ok', 2000); $chk = $int('n_check', 2000); $fail = $int('n_fail', 2000);
        if ($n < 1 || $ok + $fail > $n || $chk > $ok) api_error('Некоректні дані.', 422);
        $fails = [];
        foreach ((array)($in['fails'] ?? []) as $k => $v) {
            $k = (string)$k; $k = in_array($k, self::FAIL_CODES, true) ? $k : 'other';
            $fails[$k] = ($fails[$k] ?? 0) + max(0, min(2000, (int)$v));
        }
        $races = array_values(array_intersect(self::RACES, array_map('strval', (array)($in['races'] ?? []))));
        $ci = isset($in['ci']) && is_numeric($in['ci']) && $in['ci'] > 0.5 && $in['ci'] < 10 ? round((float)$in['ci'], 3) : null;
        $alp = isset($in['alp']) && is_numeric($in['alp']) && $in['alp'] > 10 && $in['alp'] < 95 ? round((float)$in['alp'], 2) : null;
        // Країна - приблизно з часового поясу браузера; IP не використовуємо й не зберігаємо.
        $country = self::countryOfTz((string)($in['tz'] ?? ''));
        // Область - лише для зареєстрованих, з області їхньої пасіки (вказують самі в кабінеті). Для гостей не визначаємо.
        $region = null;
        if ($u = Auth::user()) {
            foreach (DB::all('SELECT region FROM apiaries WHERE user_id = ? AND region IS NOT NULL ORDER BY id DESC', [$u['id']]) as $a) {
                if ($region = self::regionCode((string)$a['region'])) break;
            }
            if ($region) $country = substr($region, 0, 2);
        }
        $device = in_array($in['device'] ?? '', ['mobile', 'tablet', 'desktop'], true) ? $in['device'] : 'desktop';
        $ver = preg_match('/^[\w.\-]{1,16}$/', (string)($in['ver'] ?? '')) ? (string)$in['ver'] : null;

        // Гість чи зареєстрований визначає сервер за сесією; id користувача не зберігаємо.
        $who = $u ? 'user' : 'guest';
        self::rateLimit();
        // Той самий набір фото вже записано іншим виміром: не додаємо (повторне сканування).
        $dup = DB::val('SELECT COUNT(*) FROM stats_runs WHERE set_hash = ? AND run_key <> ?', [$set, $run]);
        if ($dup) return;
        // Вимір, записаний у попередній день, змінився: підсумок того дня перераховується при наступному відкритті панелі.
        $old = DB::val('SELECT day FROM stats_runs WHERE run_key = ?', [$run]);
        if ($old && $old < date('Y-m-d')) DB::query('DELETE FROM stats_daily WHERE day = ?', [$old]);
        DB::query('INSERT INTO stats_runs (run_key, set_hash, day, country, region, device, who, n_photos, n_ok, n_check, n_fail, fails, ci_mean, alp_mean, races, site_ver)
                   VALUES (?, ?, CURDATE(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                   ON DUPLICATE KEY UPDATE set_hash = VALUES(set_hash), country = VALUES(country), region = VALUES(region), n_photos = VALUES(n_photos), n_ok = VALUES(n_ok),
                   n_check = VALUES(n_check), n_fail = VALUES(n_fail), fails = VALUES(fails), ci_mean = VALUES(ci_mean), alp_mean = VALUES(alp_mean),
                   races = VALUES(races), site_ver = VALUES(site_ver)',
            [$run, $set, $country, $region, $device, $who, $n, $ok, $chk, $fail, $fails ? json_encode($fails) : null, $ci, $alp,
             $races ? json_encode($races) : null, $ver]);
    }

    /** Країна за часовим поясом (вбудований довідник PHP). */
    public static function countryOfTz(string $tz): ?string
    {
        if (!preg_match('#^[A-Za-z_]+(/[A-Za-z0-9_\-+]+){1,2}$#', $tz)) return null;
        if ($tz === 'Europe/Kiev') $tz = 'Europe/Kyiv';
        static $map = null;
        if ($map === null) {
            $map = [];
            foreach ((new DateTimeZone('UTC'))->getLocation() !== false ? DateTimeZone::listIdentifiers() : [] as $id) {
                $loc = (new DateTimeZone($id))->getLocation();
                if ($loc && !empty($loc['country_code']) && $loc['country_code'] !== '??') $map[$id] = $loc['country_code'];
            }
        }
        $c = $map[$tz] ?? null;
        return $c && preg_match('/^[A-Z]{2}$/', $c) ? $c : null;
    }

    /** Код області з вільного тексту поля «Область» пасіки («Закарпатська обл.», «м. Київ», «Kyiv»...). */
    public static function regionCode(string $s): ?string
    {
        $s = mb_strtolower(trim($s));
        if ($s === '') return null;
        if (preg_match('/^(м\.?\s*)?київ$|^kyiv( city)?$|^kiev$/u', $s)) return 'UA-30';
        foreach (self::REGIONS as $code => $name) {
            $code = (string)$code;
            $stem = mb_substr(mb_strtolower($name), 0, max(5, mb_strlen($name) - 3));
            if ($code !== 'UA-30' && mb_strpos($s, $stem) !== false) return $code;
        }
        return null;
    }

    /** Обмеження частоти: 120 записів на годину з однієї адреси. IP у базу не пишемо:
     *  лише лічильник у файлі під солоним хешем, який змінюється щодня, файли старші за добу видаляються. */
    public static function rateLimit(string $bucket = '', int $max = 120): void
    {
        $dir = BEEMORF_ROOT . '/storage/ratelimit' . ($bucket !== '' ? '/' . preg_replace('/\W/', '', $bucket) : '');
        if (!is_dir($dir)) @mkdir($dir, 0775, true);
        $sf = $dir . '/.salt';
        if (!is_file($sf)) @file_put_contents($sf, bin2hex(random_bytes(16)));
        $salt = (string)@file_get_contents($sf) . date('Y-m-d');
        $f = $dir . '/' . substr(hash('sha256', $salt . ($_SERVER['REMOTE_ADDR'] ?? '')), 0, 24);
        $hour = date('YmdH');
        $raw = @file_get_contents($f);
        [$h, $c] = $raw ? array_pad(explode(':', $raw), 2, 0) : [$hour, 0];
        $c = $h === $hour ? (int)$c + 1 : 1;
        if ($c > $max) api_error('Забагато запитів. Спробуйте за годину.', 429);
        @file_put_contents($f, $hour . ':' . $c, LOCK_EX);
        if (random_int(1, 50) === 1) foreach (glob($dir . '/[0-9a-f]*') ?: [] as $g) if (@filemtime($g) < time() - 86400) @unlink($g);
    }

    /** Умова відбору за фільтрами панелі. */
    private static function where(array $q): array
    {
        $w = ['1=1']; $p = [];
        if (!empty($q['from']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $q['from'])) { $w[] = 'day >= ?'; $p[] = $q['from']; }
        if (!empty($q['to']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $q['to'])) { $w[] = 'day <= ?'; $p[] = $q['to']; }
        if (!empty($q['region'])) {
            if ($q['region'] === 'none') $w[] = 'region IS NULL';
            elseif (array_key_exists($q['region'], self::REGIONS)) { $w[] = 'region = ?'; $p[] = $q['region']; }
        }
        if (!empty($q['device']) && in_array($q['device'], ['mobile', 'tablet', 'desktop'], true)) { $w[] = 'device = ?'; $p[] = $q['device']; }
        if (!empty($q['country']) && preg_match('/^[A-Z]{2}$/', $q['country'])) { $w[] = 'country = ?'; $p[] = $q['country']; }
        if (!empty($q['who']) && in_array($q['who'], ['guest', 'user'], true)) { $w[] = 'who = ?'; $p[] = $q['who']; }
        return [implode(' AND ', $w), $p];
    }

    /** Денні підсумки: панель читає їх, а не сирі рядки, тож швидкість не залежить від кількості вимірів.
     *  Минулі дні рахуються раз (і наново, якщо вимір того дня змінився), сьогодні перераховується при кожному відкритті. */
    public static function createDaily(): void
    {
        DB::query("CREATE TABLE IF NOT EXISTS stats_daily (
            day DATE NOT NULL,
            country CHAR(2) NOT NULL DEFAULT '',
            region VARCHAR(8) NOT NULL DEFAULT '',
            device ENUM('mobile','tablet','desktop') NOT NULL,
            who ENUM('guest','user') NOT NULL,
            runs INT UNSIGNED NOT NULL, photos INT UNSIGNED NOT NULL, ok INT UNSIGNED NOT NULL, chk INT UNSIGNED NOT NULL, fail INT UNSIGNED NOT NULL,
            ci_sum DOUBLE NOT NULL DEFAULT 0, ci_n INT UNSIGNED NOT NULL DEFAULT 0,
            sizes JSON NULL, ci_bins JSON NULL, fails JSON NULL, races JSON NULL,
            PRIMARY KEY (day, country, region, device, who)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    }

    private static function sizeBin(int $n): string
    {
        return $n === 1 ? '1' : ($n < 5 ? '2–4' : ($n < 10 ? '5–9' : ($n < 20 ? '10–19' : ($n < 30 ? '20–29' : '30+'))));
    }

    /** Перерахувати підсумки одного дня. */
    private static function rollDay(string $day): void
    {
        $g = [];
        $st = DB::query('SELECT country, region, device, who, n_photos, n_ok, n_check, n_fail, fails, ci_mean, races FROM stats_runs WHERE day = ?', [$day]);
        while ($r = $st->fetch()) {
            $k = ($r['country'] ?? '') . '|' . ($r['region'] ?? '') . '|' . $r['device'] . '|' . $r['who'];
            $o = &$g[$k];
            if ($o === null) $o = ['country' => (string)($r['country'] ?? ''), 'region' => (string)($r['region'] ?? ''), 'device' => $r['device'], 'who' => $r['who'],
                                   'runs' => 0, 'photos' => 0, 'ok' => 0, 'chk' => 0, 'fail' => 0, 'ci_sum' => 0.0, 'ci_n' => 0, 'sizes' => [], 'ci_bins' => [], 'fails' => [], 'races' => []];
            $o['runs']++; $o['photos'] += (int)$r['n_photos']; $o['ok'] += (int)$r['n_ok']; $o['chk'] += (int)$r['n_check']; $o['fail'] += (int)$r['n_fail'];
            $sb = self::sizeBin((int)$r['n_photos']); $o['sizes'][$sb] = ($o['sizes'][$sb] ?? 0) + 1;
            if ($r['ci_mean'] !== null) {
                $o['ci_sum'] += (float)$r['ci_mean']; $o['ci_n']++;
                $cb = number_format(floor((float)$r['ci_mean'] * 10) / 10, 1, '.', ''); $o['ci_bins'][$cb] = ($o['ci_bins'][$cb] ?? 0) + 1;
            }
            foreach ((array)json_decode((string)$r['fails'], true) as $fk => $fv) $o['fails'][$fk] = ($o['fails'][$fk] ?? 0) + (int)$fv;
            foreach ((array)json_decode((string)$r['races'], true) as $rk) $o['races'][$rk] = ($o['races'][$rk] ?? 0) + 1;
            unset($o);
        }
        DB::query('DELETE FROM stats_daily WHERE day = ?', [$day]);
        foreach ($g as $o) {
            DB::query('INSERT INTO stats_daily (day, country, region, device, who, runs, photos, ok, chk, fail, ci_sum, ci_n, sizes, ci_bins, fails, races)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [$day, $o['country'], $o['region'], $o['device'], $o['who'], $o['runs'], $o['photos'], $o['ok'], $o['chk'], $o['fail'], $o['ci_sum'], $o['ci_n'],
                 json_encode($o['sizes']), json_encode($o['ci_bins']), json_encode($o['fails']), json_encode($o['races'])]);
        }
    }

    /** Дорахувати дні, яких ще немає в підсумках, і сьогоднішній день. */
    private static function ensureDaily(): void
    {
        $todo = DB::all("SELECT r.day FROM (SELECT DISTINCT day FROM stats_runs WHERE day < CURDATE()) r
                         LEFT JOIN (SELECT DISTINCT day FROM stats_daily) d ON d.day = r.day WHERE d.day IS NULL");
        foreach ($todo as $t) self::rollDay((string)$t['day']);
        self::rollDay(date('Y-m-d'));
    }

    /** Зведення для панелі адміністратора (з денних підсумків). */
    public static function summary(array $q): array
    {
        self::ensureDaily();
        $q2 = $q; if (($q2['region'] ?? '') === 'none') $q2['region'] = '';
        [$w, $p] = self::where($q2);
        if (($q['region'] ?? '') === 'none') $w .= " AND region = ''";
        $safe = self::safeRegions();
        $tot = ['runs' => 0, 'photos' => 0, 'ok' => 0, 'chk' => 0, 'fail' => 0, 'ci' => null];
        $days = []; $countries = []; $regions = []; $devices = []; $who = []; $sizes = []; $ci = []; $fails = []; $races = []; $ciS = 0.0; $ciN = 0;
        $add = function (array &$m, string $k, array $o) {
            $m[$k] = $m[$k] ?? ['runs' => 0, 'photos' => 0, 'fail' => 0, 'ci_sum' => 0.0, 'ci_n' => 0];
            $m[$k]['runs'] += (int)$o['runs']; $m[$k]['photos'] += (int)$o['photos']; $m[$k]['fail'] += (int)$o['fail'];
            $m[$k]['ci_sum'] += (float)$o['ci_sum']; $m[$k]['ci_n'] += (int)$o['ci_n'];
        };
        $st = DB::query("SELECT * FROM stats_daily WHERE $w", $p);
        while ($o = $st->fetch()) {
            foreach (['runs', 'photos', 'ok', 'chk', 'fail'] as $k) $tot[$k] += (int)$o[$k];
            $ciS += (float)$o['ci_sum']; $ciN += (int)$o['ci_n'];
            $add($days, (string)$o['day'], $o); $add($countries, (string)$o['country'], $o);
            if ($o['region'] !== '') $add($regions, isset($safe[$o['region']]) ? $o['region'] : 'other', $o);
            $devices[$o['device']] = ($devices[$o['device']] ?? 0) + (int)$o['runs'];
            $who[$o['who']] = ($who[$o['who']] ?? 0) + (int)$o['runs'];
            foreach ((array)json_decode((string)$o['sizes'], true) as $k => $v) $sizes[$k] = ($sizes[$k] ?? 0) + $v;
            foreach ((array)json_decode((string)$o['ci_bins'], true) as $k => $v) $ci[$k] = ($ci[$k] ?? 0) + $v;
            foreach ((array)json_decode((string)$o['fails'], true) as $k => $v) $fails[$k] = ($fails[$k] ?? 0) + $v;
            foreach ((array)json_decode((string)$o['races'], true) as $k => $v) $races[$k] = ($races[$k] ?? 0) + $v;
        }
        $tot['ci'] = $ciN ? $ciS / $ciN : null;
        $list = function (array $m, string $key) {
            $out = [];
            foreach ($m as $k => $o) $out[] = [$key => $k === '' ? null : (string)$k, 'runs' => $o['runs'], 'photos' => $o['photos'], 'fail' => $o['fail'], 'ci' => $o['ci_n'] ? $o['ci_sum'] / $o['ci_n'] : null];
            return $out;
        };
        ksort($days); ksort($ci, SORT_NUMERIC); arsort($fails); arsort($races);
        $byRuns = fn($a, $b) => $b['runs'] <=> $a['runs'];
        $c = $list($countries, 'country'); usort($c, $byRuns);
        $r = $list($regions, 'region'); usort($r, $byRuns);
        return ['totals' => $tot, 'days' => $list($days, 'day'), 'regions' => $r, 'countries' => $c,
                'devices' => array_map(fn($k, $v) => ['device' => $k, 'runs' => $v], array_keys($devices), $devices),
                'who' => array_map(fn($k, $v) => ['who' => $k, 'runs' => $v], array_keys($who), $who),
                'sizes' => array_map(fn($k, $v) => ['b' => (string)$k, 'runs' => $v], array_keys($sizes), $sizes),
                'ci' => array_map(fn($k, $v) => ['b' => (string)$k, 'runs' => $v], array_keys($ci), $ci),
                'fails' => $fails, 'races' => $races, 'region_names' => self::REGIONS];
    }

    /** Області, де пасіки мають щонайменше 3 різних користувачі. */
    private static function safeRegions(): array
    {
        $cnt = [];
        foreach (DB::all('SELECT DISTINCT user_id, region FROM apiaries WHERE region IS NOT NULL AND user_id NOT IN (SELECT id FROM users WHERE is_test = 1)') as $a) {
            $c = self::regionCode((string)$a['region']);
            if ($c) $cnt[$c][$a['user_id']] = 1;
        }
        return array_filter(array_map('count', $cnt), fn($n) => $n >= 3);
    }

    /** Рядки для експорту (без внутрішніх ключів). */
    public static function rows(array $q): array
    {
        [$w, $p] = self::where($q);
        $safe = self::safeRegions();
        $rows = DB::all("SELECT day, country, region, device, who, n_photos, n_ok, n_check, n_fail, fails, ci_mean, alp_mean, races, site_ver
                        FROM stats_runs WHERE $w ORDER BY day DESC, id DESC LIMIT 100000", $p);
        foreach ($rows as &$r) if ($r['region'] !== null && !isset($safe[$r['region']])) $r['region'] = 'other';
        return $rows;
    }
}
