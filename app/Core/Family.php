<?php
declare(strict_types=1);

/**
 * Аналітика своїх бджолиних сімей у кабінеті. Сімʼя привʼязана до матки: коли матку замінили,
 * рахунок бджіл і середні починаються заново (бджоли нової матки - інша генетика).
 * Рахуємо за крилами: кубітальний індекс і дискоїдальне зміщення. Висновок про расу - за тим самим правилом,
 * що й на сторінці «Крило»: раса відповідає, лише коли збігаються всі її міжнародні норми КІ;
 * для українських рас основна норма КІ - методичні рекомендації 2009 (з 1.44.0; наказ № 234/2015 - поруч, 'order'), для інших - міжнародні джерела.
 */
class Family
{
    /** Скільки бджіл однієї сімʼї потрібно для висновку за нормами (той самий поріг, що на сторінці «Крило»). */
    public const MIN_BEES = 20;

    public static function createTable(): void
    {
        DB::query("CREATE TABLE IF NOT EXISTS colony_queens (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            colony_id INT UNSIGNED NOT NULL,
            user_id INT UNSIGNED NOT NULL,
            beebreed_id VARCHAR(40) NULL,
            name VARCHAR(120) NULL,
            year SMALLINT NULL,
            origin VARCHAR(120) NULL,
            since DATE NULL,
            until DATE NOT NULL,
            created_at DATETIME NOT NULL,
            KEY (colony_id, until),
            CONSTRAINT fk_cq_colony FOREIGN KEY (colony_id) REFERENCES colonies(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    }

    /** Слова про розмір вибірки: однакові в кабінеті, на сторінці проби й у звітах. */
    public static function sizeWords(int $n): array
    {
        $min = self::MIN_BEES;
        if ($n <= 0) return ['k' => 'none', 't' => 'ще немає виміряних бджіл'];
        if ($n === 1) return ['k' => 'low', 't' => '1 бджола: лише орієнтовно'];
        if ($n < $min) return ['k' => 'low', 't' => "$n із $min: замало для висновку, додайте ще " . ($min - $n)];
        return ['k' => 'ok', 't' => "$n: вибірка достатня"];
    }

    /** Замінити матку: поточна йде в історію, нова діє з дати підсадки. */
    public static function replaceQueen(array $colony, array $new, int $userId): void
    {
        $since = $new['queen_since'] ?? null;
        if (!$since) throw new InvalidArgumentException('Вкажіть дату підсадки нової матки.');
        if ($colony['queen_since'] && $since <= $colony['queen_since']) throw new InvalidArgumentException('Дата підсадки нової матки має бути пізніше, ніж попередньої.');
        DB::insert('colony_queens', ['colony_id' => $colony['id'], 'user_id' => $userId, 'beebreed_id' => $colony['queen_beebreed'],
            'name' => $colony['queen_name'], 'year' => $colony['queen_year'], 'origin' => $colony['queen_origin'],
            'since' => $colony['queen_since'], 'until' => date('Y-m-d', strtotime($since . ' -1 day')), 'created_at' => now()]);
        DB::update('colonies', ['queen_beebreed' => $new['queen_beebreed'] ?? null, 'queen_name' => $new['queen_name'] ?? null,
            'queen_year' => $new['queen_year'] ?? null, 'queen_origin' => $new['queen_origin'] ?? null, 'queen_since' => $since], 'id = ?', [$colony['id']]);
    }

    /** Періоди маток сімʼї: від найновішої. Проба належить матці, якщо дата відбору бджіл у її періоді. */
    private static function periods(array $c): array
    {
        $p = [['current' => true, 'beebreed_id' => $c['queen_beebreed'], 'name' => $c['queen_name'], 'year' => $c['queen_year'],
               'origin' => $c['queen_origin'], 'since' => $c['queen_since'], 'until' => null]];
        foreach (DB::all('SELECT beebreed_id, name, year, origin, since, until FROM colony_queens WHERE colony_id = ? ORDER BY until DESC', [$c['id']]) as $q)
            $p[] = ['current' => false] + $q;
        return $p;
    }

    private static function inPeriod(string $day, array $p): bool
    {
        return (!$p['since'] || $day >= $p['since']) && (!$p['until'] || $day <= $p['until']);
    }

    /** Середні за крилами й висновок за нормами для набору крил. */
    private static function pool(array $wings): array
    {
        $bees = [];
        $body = [];
        foreach ($wings as $w) {
            $bees[$w['sample_id'] . ':' . $w['bee_no']] = 1;
            $body[] = ['ci_a' => $w['ci_a'], 'ci_alpatov' => $w['ci_alpatov'], 'ci_goetze' => $w['ci_goetze'],
                       'ds_sign' => $w['ds_sign'] === null ? null : ((int)$w['ds_sign'] > 0 ? '+' : ((int)$w['ds_sign'] < 0 ? '-' : '0')), 'excluded' => 'no'];
        }
        $st = Morph::stats(['body' => $body, 'passport' => [[]]], []);
        $n = count($bees);
        $ver = Morph::verdict($st, Settings::uaNorms());
        // Висновок за КІ, як на сторінці «Крило» (raceInd у app.js): для українських рас основна норма - наказ № 234/2015,
        // для інших рас - міжнародні джерела. Показник пройдено, якщо КІ в межах усіх норм основного джерела.
        $grp = [];
        foreach (Settings::uaNorms()['races'] as $rc) $grp[$rc['id']] = $rc['group'] ?? 'ua';
        $acc = [];
        foreach ($ver as $src) {
            $off = (bool)preg_match('/234\/2015/u', $src['name']);
            $met = $src['name'] === 'чинна методика';   // 1.44.0: основна норма КІ українських рас - методичні рекомендації 2009
            foreach ($src['races'] as $r) {
                foreach ($r['checks'] as $ch) {
                    if ($ch['trait'] !== 'ci' || $ch['ok'] === null) continue;
                    $acc[$r['id']]['name'] = $r['name'];
                    $acc[$r['id']][$off ? 'off' : 'oth'][] = (bool)$ch['ok'];
                    if ($met) $acc[$r['id']]['met'][] = (bool)$ch['ok'];
                }
            }
        }
        $races = [];
        foreach ($acc as $id => $a) {
            $ua = ($grp[$id] ?? 'ua') !== 'intl';
            $main = $ua && !empty($a['met']) ? $a['met'] : ($ua && !empty($a['off']) ? $a['off'] : ($a['oth'] ?? []));
            $ok = $main && !in_array(false, $main, true);
            $races[$id] = ['id' => $id, 'name' => $a['name'], 'met' => $main ? ($ok ? 1 : 0) : 0, 'total' => $main ? 1 : 0,
                           'order' => isset($a['off']) ? !in_array(false, $a['off'], true) : null];
        }
        $fit = array_values(array_filter($races, fn($r) => $r['total'] > 0 && $r['met'] === $r['total']));
        return ['n_bees' => $n, 'n_wings' => count($body), 'size' => self::sizeWords($n),
                'ci' => $st['ci_goetze']['mean'], 'ci_sd' => $st['ci_goetze']['sd'], 'ci_alp' => $st['ci_alpatov']['mean'],
                'ds_pos' => $st['ds_pos']['share'], 'ds_neg' => $st['ds_neg']['share'],
                'races' => array_values($races), 'fit' => $n >= self::MIN_BEES ? array_column($fit, 'name') : [],
                'fit_prelim' => array_column($fit, 'name')];
    }

    /** Повна аналітика однієї сімʼї (лише власника). */
    public static function colony(array $c): array
    {
        $samples = DB::all('SELECT s.id, s.code, s.purpose, s.status, COALESCE(s.date, DATE(s.created_at)) AS day,
                                   (SELECT MAX(w.lm_at) FROM wings w WHERE w.sample_id = s.id) AS analyzed_at
                            FROM samples s WHERE s.colony_id = ? ORDER BY day, s.id', [$c['id']]);
        $wings = [];
        if ($samples) {
            $ids = implode(',', array_map(fn($s) => (int)$s['id'], $samples));
            foreach (DB::all("SELECT sample_id, bee_no, ci_a, ci_alpatov, ci_goetze, ds_sign FROM wings
                              WHERE sample_id IN ($ids) AND landmarks IS NOT NULL AND excluded = 0 AND ci_goetze IS NOT NULL") as $w)
                $wings[(int)$w['sample_id']][] = $w;
        }
        $out = [];
        foreach (self::periods($c) as $p) {
            $ps = []; $pw = [];
            foreach ($samples as $s) {
                if (!self::inPeriod((string)$s['day'], $p)) continue;
                $sw = $wings[(int)$s['id']] ?? [];
                $pool = self::pool($sw);
                $ps[] = ['id' => (int)$s['id'], 'code' => $s['code'], 'purpose' => $s['purpose'], 'status' => $s['status'], 'day' => $s['day'],
                         'analyzed_at' => $s['analyzed_at'], 'n_bees' => $pool['n_bees'], 'ci' => $pool['ci'], 'ds_pos' => $pool['ds_pos'], 'ds_neg' => $pool['ds_neg']];
                $pw = array_merge($pw, $sw);
            }
            $out[] = $p + ['samples' => $ps, 'total' => self::pool($pw)];
        }
        return ['periods' => $out, 'min_bees' => self::MIN_BEES];
    }

    /** Короткий підсумок усіх сімей власника для кабінету (поточна матка). */
    public static function overview(int $userId): array
    {
        $cols = DB::all('SELECT c.*, a.name AS apiary_name FROM colonies c JOIN apiaries a ON a.id = c.apiary_id WHERE c.user_id = ? ORDER BY a.name, c.code', [$userId]);
        if (!$cols) return [];
        $agg = [];
        foreach (DB::all("SELECT s.colony_id, COUNT(DISTINCT w.sample_id, w.bee_no) n_bees, AVG(w.ci_goetze) ci, MAX(w.lm_at) last_at
                          FROM samples s JOIN colonies c ON c.id = s.colony_id
                          JOIN wings w ON w.sample_id = s.id AND w.landmarks IS NOT NULL AND w.excluded = 0 AND w.ci_goetze IS NOT NULL
                          WHERE s.user_id = ? AND (c.queen_since IS NULL OR COALESCE(s.date, DATE(s.created_at)) >= c.queen_since)
                          GROUP BY s.colony_id", [$userId]) as $r) $agg[(int)$r['colony_id']] = $r;
        $out = [];
        foreach ($cols as $c) {
            $a = $agg[(int)$c['id']] ?? null;
            $n = $a ? (int)$a['n_bees'] : 0;
            $out[] = ['id' => (int)$c['id'], 'code' => $c['code'], 'apiary' => $c['apiary_name'], 'apiary_id' => (int)$c['apiary_id'],
                      'queen' => trim(implode(' · ', array_filter([$c['queen_beebreed'], $c['queen_name'], $c['queen_year']])) ?: ''),
                      'n_bees' => $n, 'size' => self::sizeWords($n), 'ci' => $a ? (float)$a['ci'] : null, 'last_at' => $a['last_at'] ?? null];
        }
        return $out;
    }

    /** Номер BeeBreed: країна (2 літери) і 4 числа, останнє рік; між ними дефіс, пробіл або скісна. Напр. DE-4-12-7-2014. */
    public const BEEBREED_RE = '~(?<![A-Za-z])([A-Za-z]{2})[-\s/]+(\d{1,4})[-\s/]+(\d{1,5})[-\s/]+(\d{1,6})[-\s/]+((?:19|20)\d{2})(?!\d)~u';

    /**
     * Одне поле «Матка: імʼя або номер» → імʼя і номер BeeBreed окремо. Якщо людина прибрала позначку
     * «це номер BeeBreed» ($noBB), увесь текст іде в імʼя.
     * @return array{0:?string,1:?string} [queen_name, queen_beebreed]
     */
    public static function splitQueen(string $text, bool $noBB = false): array
    {
        $text = trim(preg_replace('/\s+/u', ' ', $text));
        if ($text === '') return [null, null];
        if ($noBB || !preg_match(self::BEEBREED_RE, $text, $m)) return [mb_substr($text, 0, 120), null];
        $bb = strtoupper($m[1]) . '-' . (int)$m[2] . '-' . (int)$m[3] . '-' . (int)$m[4] . '-' . $m[5];
        $name = trim(str_replace($m[0], ' ', $text), " \t·,;-");
        return [$name !== '' ? mb_substr($name, 0, 120) : null, $bb];
    }
}
