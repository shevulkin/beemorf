<?php
declare(strict_types=1);

/**
 * Журнал змін даних лабораторії «було / стало» (1.32.0), для перевірки.
 *
 * Перед зміною (Api::dispatch) знімаємо стан обʼєкта, після успішної відповіді - ще раз, і в audit_log пишемо лише те, що змінилось:
 * хто, коли (час сервера, UTC), що, над чим, старе й нове значення, версія сайту й розпізнавання.
 * Пишемо для проб, що входять у замовлення (робота лабораторії); власні проби пасічника поза замовленням не журналюємо.
 * Журнал лише доповнюється: на сайті немає способу змінити чи видалити запис. Паролів і токенів тут немає (їх на сайті й немає),
 * телефону й адреси клієнта не пишемо.
 */
final class Trail
{
    /** Обробник API => що знімаємо: s - проба за першим аргументом, w - крило за першим аргументом, o - проби замовлення. */
    public const WATCH = ['sampleSave' => 's', 'traitsSave' => 's', 'morphSave' => 's', 'conclusionSave' => 's', 'dnaSave' => 's', 'dnaDelete' => 's',
                          'wingUpload' => 's', 'wingSave' => 'w', 'wingDelete' => 'w', 'wingCheck' => 'w', 'orderMeasure' => 'o', 'sampleReview' => 's'];
    private static array $cur = [];

    public static function begin(string $fn, array $args): void
    {
        $kind = self::WATCH[$fn] ?? null; $id = (int)($args[0] ?? 0);
        if (!$kind || !$id) return;
        try {
            $before = self::snap($kind, $id);
            if ($before === null && $kind !== 's') return;
            $sid = $kind === 'w' ? (int)($before['sample_id'] ?? 0) : ($kind === 's' ? $id : 0);
            if ($kind !== 'o' && !self::lab($sid)) return;
            if ($kind === 'o' && !Schema::ready()) return;
            self::$cur = [$fn, $kind, $id, $before, $sid];
            register_shutdown_function([self::class, 'end']);
        } catch (Throwable $e) { error_log('trail: ' . $e->getMessage()); }
    }

    public static function end(): void
    {
        if (!self::$cur) return;
        [$fn, $kind, $id, $before, $sid] = self::$cur; self::$cur = [];
        try {
            if (http_response_code() >= 400) return;
            $after = self::snap($kind, $id);
            [$old, $new] = self::diff($before ?? [], $after ?? []);
            if (!$old && !$new) return;
            $u = Auth::real();
            $det = Auth::testMode() ? '[тестовий режим: ' . (Auth::user()['name'] ?? '') . ']' : null;
            DB::insert('audit_log', ['user_id' => $u['id'] ?? null, 'action' => 'lab.' . $fn, 'target' => ($kind === 'w' ? 'wing:' : ($kind === 'o' ? 'order:' : 'sample:')) . $id,
                'details' => $det, 'sample_id' => $sid ?: null, 'old_val' => json_encode($old, JSON_UNESCAPED_UNICODE), 'new_val' => json_encode($new, JSON_UNESCAPED_UNICODE),
                'app_ver' => self::ver(), 'created_at' => now()]);
        } catch (Throwable $e) { error_log('trail: ' . $e->getMessage()); }
    }

    /** Проба входить у замовлення (будь-якого стану). */
    private static function lab(int $sid): bool
    {
        return $sid > 0 && (bool)DB::val('SELECT 1 FROM order_families WHERE sample_id = ? LIMIT 1', [$sid]);
    }

    private static function snap(string $kind, int $id): ?array
    {
        if ($kind === 'w') {
            $w = DB::row('SELECT id, sample_id, bee_no, side, landmarks, px_per_mm, frame, lm_source, algo_ver, ci_goetze, ds_angle, status, checked_by, excluded, notes, sha256 FROM wings WHERE id = ?', [$id]);
            if ($w) foreach (['landmarks', 'frame'] as $k) $w[$k] = json_decode((string)$w[$k], true);
            return $w;
        }
        if ($kind === 'o') {
            $out = [];
            foreach (DB::all('SELECT sample_id FROM order_families WHERE order_id = ?', [$id]) as $f) $out['s' . $f['sample_id']] = self::sample((int)$f['sample_id'], false);
            return $out;
        }
        return self::sample($id, true);
    }

    private static function sample(int $id, bool $wings): ?array
    {
        $s = DB::row('SELECT id, code, client_mark, queen_ref, queen_year, queen_norm, site, purpose, date, caste, n_bees, fixation, collector, notes, passport, conclusion, status, reviewed_by, morph_manual
                      FROM samples WHERE id = ?', [$id]);
        if (!$s) return null;
        foreach (['passport', 'conclusion', 'morph_manual'] as $k) $s[$k] = json_decode((string)$s[$k], true);
        $s['bees'] = [];
        foreach (DB::all('SELECT bee_no, data FROM bee_traits WHERE sample_id = ? ORDER BY bee_no', [$id]) as $b) $s['bees'][$b['bee_no']] = json_decode((string)$b['data'], true);
        $s['dna'] = array_column(DB::all('SELECT dna_id FROM dna_samples WHERE sample_id = ?', [$id]), 'dna_id');
        if ($wings) {
            $s['wings'] = [];
            foreach (DB::all('SELECT id, bee_no, excluded, landmarks IS NOT NULL AS has_lm, algo_ver FROM wings WHERE sample_id = ? ORDER BY id', [$id]) as $w)
                $s['wings'][$w['id']] = ['bee' => (int)$w['bee_no'], 'excluded' => (int)$w['excluded'], 'points' => (int)$w['has_lm'], 'algo' => $w['algo_ver']];
        }
        return $s;
    }

    /** Лише змінене, з вкладеністю. */
    private static function diff(array $a, array $b): array
    {
        $o = []; $n = [];
        foreach (array_unique(array_merge(array_keys($a), array_keys($b))) as $k) {
            $x = $a[$k] ?? null; $y = $b[$k] ?? null;
            if (is_array($x) && is_array($y) && array_keys($x) !== range(0, count($x) - 1)) {
                [$ox, $ny] = self::diff($x, $y);
                if ($ox || $ny) { $o[$k] = $ox; $n[$k] = $ny; }
            } elseif (json_encode($x) !== json_encode($y)) { $o[$k] = $x; $n[$k] = $y; }
        }
        return [$o, $n];
    }

    public static function ver(): string
    {
        static $v = null;
        if ($v === null) {
            $j = json_decode((string)@file_get_contents(dirname(__DIR__, 2) . '/assets/data/versions.json'), true) ?: [];
            $v = 'сайт ' . ($j['site'] ?? '?') . ', розпізнавання ' . ($j['recognition'] ?? '?') . ', формули ' . ($j['formulas'] ?? '?');
        }
        return $v;
    }
}
