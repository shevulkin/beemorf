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
    private static function rateLimit(): void
    {
        $dir = BEEMORF_ROOT . '/storage/ratelimit';
        if (!is_dir($dir)) @mkdir($dir, 0775, true);
        $sf = $dir . '/.salt';
        if (!is_file($sf)) @file_put_contents($sf, bin2hex(random_bytes(16)));
        $salt = (string)@file_get_contents($sf) . date('Y-m-d');
        $f = $dir . '/' . substr(hash('sha256', $salt . ($_SERVER['REMOTE_ADDR'] ?? '')), 0, 24);
        $hour = date('YmdH');
        $raw = @file_get_contents($f);
        [$h, $c] = $raw ? array_pad(explode(':', $raw), 2, 0) : [$hour, 0];
        $c = $h === $hour ? (int)$c + 1 : 1;
        if ($c > 120) api_error('Забагато запитів.', 429);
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

    /** Зведення для панелі адміністратора. */
    public static function summary(array $q): array
    {
        [$w, $p] = self::where($q);
        $tot = DB::row("SELECT COUNT(*) runs, COALESCE(SUM(n_photos),0) photos, COALESCE(SUM(n_ok),0) ok, COALESCE(SUM(n_check),0) chk,
                        COALESCE(SUM(n_fail),0) fail, AVG(ci_mean) ci FROM stats_runs WHERE $w", $p);
        $days = DB::all("SELECT day, COUNT(*) runs, SUM(n_photos) photos, SUM(n_fail) fail FROM stats_runs WHERE $w GROUP BY day ORDER BY day", $p);
        $countries = DB::all("SELECT country, COUNT(*) runs, AVG(ci_mean) ci FROM stats_runs WHERE $w GROUP BY country ORDER BY runs DESC", $p);
        // Області: лише від зареєстрованих. Область, де пасіки мають менше ніж 3 користувачі, не показуємо окремо (щоб не виказати людину).
        $safe = self::safeRegions();
        $regions = [];
        foreach (DB::all("SELECT region, COUNT(*) runs, SUM(n_photos) photos, AVG(ci_mean) ci FROM stats_runs WHERE $w AND region IS NOT NULL GROUP BY region", $p) as $r) {
            $k = isset($safe[$r['region']]) ? $r['region'] : 'other';
            $o = $regions[$k] ?? ['region' => $k, 'runs' => 0, 'photos' => 0, 'ci_sum' => 0.0, 'ci_n' => 0];
            $o['runs'] += (int)$r['runs']; $o['photos'] += (int)$r['photos'];
            if ($r['ci'] !== null) { $o['ci_sum'] += (float)$r['ci'] * (int)$r['runs']; $o['ci_n'] += (int)$r['runs']; }
            $regions[$k] = $o;
        }
        $regions = array_values(array_map(fn($o) => ['region' => $o['region'], 'runs' => $o['runs'], 'photos' => $o['photos'], 'ci' => $o['ci_n'] ? $o['ci_sum'] / $o['ci_n'] : null], $regions));
        usort($regions, fn($a, $b) => $b['runs'] <=> $a['runs']);
        $devices = DB::all("SELECT device, COUNT(*) runs FROM stats_runs WHERE $w GROUP BY device", $p);
        $who = DB::all("SELECT who, COUNT(*) runs FROM stats_runs WHERE $w GROUP BY who", $p);
        $sizes = DB::all("SELECT CASE WHEN n_photos = 1 THEN '1' WHEN n_photos < 5 THEN '2–4' WHEN n_photos < 10 THEN '5–9'
                          WHEN n_photos < 20 THEN '10–19' WHEN n_photos < 30 THEN '20–29' ELSE '30+' END b, COUNT(*) runs
                          FROM stats_runs WHERE $w GROUP BY b", $p);
        $ci = DB::all("SELECT ROUND(FLOOR(ci_mean * 10) / 10, 1) b, COUNT(*) runs FROM stats_runs WHERE $w AND ci_mean IS NOT NULL GROUP BY b ORDER BY b", $p);
        $fails = []; $races = []; $raceReg = [];
        foreach (DB::all("SELECT region, fails, races FROM stats_runs WHERE $w AND (fails IS NOT NULL OR races IS NOT NULL)", $p) as $r) {
            foreach ((array)json_decode((string)$r['fails'], true) as $k => $v) $fails[$k] = ($fails[$k] ?? 0) + (int)$v;
            foreach ((array)json_decode((string)$r['races'], true) as $k) {
                $races[$k] = ($races[$k] ?? 0) + 1;
                $rg = $r['region'] === null ? 'none' : (isset($safe[$r['region']]) ? $r['region'] : 'other');
                $raceReg[$rg][$k] = ($raceReg[$rg][$k] ?? 0) + 1;
            }
        }
        arsort($fails); arsort($races);
        return ['totals' => $tot, 'days' => $days, 'regions' => $regions, 'countries' => $countries, 'devices' => $devices, 'who' => $who, 'sizes' => $sizes, 'ci' => $ci,
                'fails' => $fails, 'races' => $races, 'race_regions' => $raceReg, 'region_names' => self::REGIONS];
    }

    /** Області, де пасіки мають щонайменше 3 різних користувачі. */
    private static function safeRegions(): array
    {
        $cnt = [];
        foreach (DB::all('SELECT DISTINCT user_id, region FROM apiaries WHERE region IS NOT NULL') as $a) {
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
