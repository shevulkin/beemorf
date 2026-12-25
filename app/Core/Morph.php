<?php
declare(strict_types=1);

/**
 * Морфологія проби за методикою BeeMorf 09: статистика кожної ознаки (9.1) і порівняння
 * середніх з нормами рас (9.4, 9.5). Ознаки крила беруться з 19 точок, решта - з вимірювань
 * тіла по бджолах або, якщо лабораторія має лише підсумок, з ручного введення «середнє, SD, n».
 */
class Morph
{
    /**
     * Ознаки висновку. kind: num - середнє; share - частка бджіл, %; cat - словесна ознака паспорта.
     * norm - префікс полів норми (prob_min / prob_max ...). must - обовʼязкова ознака (09, 2.1.2).
     */
    public const TRAITS = [
        'ci'            => ['label' => 'Кубітальний індекс', 'unit' => '', 'kind' => 'num', 'norm' => 'ci', 'must' => true, 'd' => 2],
        'ds'            => ['label' => 'Дискоїдальне зміщення', 'unit' => '%', 'kind' => 'share', 'norm' => 'ds', 'must' => true, 'd' => 0],
        'proboscis'     => ['label' => 'Довжина хоботка', 'unit' => 'мм', 'kind' => 'num', 'norm' => 'prob', 'must' => true, 'd' => 2],
        't3_transverse' => ['label' => 'Ширина 3-го тергіта', 'unit' => 'мм', 'kind' => 'num', 'norm' => 't3', 'must' => true, 'd' => 2],
        'wm5_curved'    => ['label' => 'Вигнутий край воскового дзеркальця S5', 'unit' => '%', 'kind' => 'share', 'norm' => 'wm', 'must' => true, 'd' => 0],
        'hair_t5'       => ['label' => 'Довжина волосків T5', 'unit' => 'мм', 'kind' => 'num', 'norm' => 'hair', 'must' => false, 'd' => 3],
        'body_mass_mg'  => ['label' => 'Маса одноденної бджоли', 'unit' => 'мг', 'kind' => 'num', 'norm' => 'mass', 'must' => false, 'd' => 1],
        'wing_length'   => ['label' => 'Довжина переднього крила', 'unit' => 'мм', 'kind' => 'num', 'norm' => 'wl', 'must' => false, 'd' => 3],
        'colour'        => ['label' => 'Забарвлення', 'unit' => '', 'kind' => 'cat', 'norm' => 'colour', 'must' => false, 'd' => 0],
    ];
    /** Ознаки лише для статистики (норм рас для них методика не дає). */
    public const EXTRA = [
        'ci_a' => ['label' => 'Жилка a', 'unit' => 'пікс/мм', 'd' => 2], 'ci_b' => ['label' => 'Жилка b', 'unit' => 'пікс/мм', 'd' => 2],
        't3_longitudinal' => ['label' => 'T3 уздовж тіла', 'unit' => 'мм', 'd' => 3], 't4_longitudinal' => ['label' => 'T4 уздовж тіла', 'unit' => 'мм', 'd' => 3],
        'tomentum_index' => ['label' => 'Індекс томентуму', 'unit' => '', 'd' => 2], 'pigment_class' => ['label' => 'Пігментація, клас 0–3', 'unit' => '', 'd' => 1],
        'tarsal_index' => ['label' => 'Тарзальний індекс', 'unit' => '%', 'd' => 1], 'wing_width' => ['label' => 'Ширина крила', 'unit' => 'мм', 'd' => 3],
        's3_length' => ['label' => 'Довжина S3', 'unit' => 'мм', 'd' => 3], 's3_width' => ['label' => 'Ширина S3', 'unit' => 'мм', 'd' => 3],
    ];
    /** Що можна ввести вручну як підсумок проби: ключ => kind. */
    /** Автоматичне дискоїдальне зміщення у висновок про расу не входить (рішення 25.12.2026, див. CHANGELOG). */
    public const DS_VERDICT = false;
    public const MANUAL = ['ci_alpatov' => 'num', 'ci_goetze' => 'num', 'ds_pos' => 'share', 'ds_neg' => 'share',
        'proboscis' => 'num', 't3_transverse' => 'num', 'wm5_curved' => 'share', 'hair_t5' => 'num',
        'body_mass_mg' => 'num', 'wing_length' => 'num', 'tomentum_index' => 'num', 'tarsal_index' => 'num'];

    public static function stat(array $vals): array
    {
        $v = array_values(array_map('floatval', array_filter($vals, fn($x) => $x !== null && $x !== '' && is_numeric($x))));
        $n = count($v);
        if (!$n) return ['n' => 0, 'mean' => null, 'sd' => null, 'cv' => null, 'min' => null, 'max' => null];
        $m = array_sum($v) / $n;
        $sd = $n > 1 ? sqrt(array_sum(array_map(fn($x) => ($x - $m) ** 2, $v)) / ($n - 1)) : null;
        return ['n' => $n, 'mean' => round($m, 4), 'sd' => $sd === null ? null : round($sd, 4),
                'cv' => $sd !== null && $m != 0 ? round(100 * $sd / abs($m), 1) : null, 'min' => min($v), 'max' => max($v)];
    }

    /** Частка значень $val серед заповнених, %. */
    private static function share(array $vals, string $val): array
    {
        $v = array_values(array_filter($vals, fn($x) => $x !== null && $x !== ''));
        $n = count($v);
        return ['n' => $n, 'share' => $n ? round(100 * count(array_filter($v, fn($x) => (string)$x === $val)) / $n, 1) : null];
    }

    /** Очищує ручний підсумок з форми: {ключ: {mean, sd, n} | {share, n}}. */
    public static function cleanManual($in): array
    {
        $out = [];
        if (!is_array($in)) return $out;
        foreach (self::MANUAL as $k => $kind) {
            $r = $in[$k] ?? null;
            if (!is_array($r)) continue;
            $o = [];
            foreach ($kind === 'num' ? ['mean', 'sd'] : ['share'] as $f) {
                $v = $r[$f] ?? '';
                if ($v === '' || $v === null) continue;
                $v = str_replace(',', '.', (string)$v);
                if (!is_numeric($v)) throw new InvalidArgumentException('Підсумок проби: значення має бути числом.');
                $o[$f] = (float)$v;
            }
            if (isset($o['share']) && ($o['share'] < 0 || $o['share'] > 100)) throw new InvalidArgumentException('Частка має бути від 0 до 100 %.');
            if (isset($o['sd']) && $o['sd'] < 0) throw new InvalidArgumentException('Стандартне відхилення не може бути відʼємним.');
            $n = $r['n'] ?? '';
            if ($n !== '' && $n !== null) {
                if (!ctype_digit((string)$n) || (int)$n < 1 || (int)$n > 10000) throw new InvalidArgumentException('n - ціле число бджіл.');
                $o['n'] = (int)$n;
            }
            if (isset($o['mean']) || isset($o['share'])) $out[$k] = $o;
        }
        return $out;
    }

    /**
     * Статистика ознак проби. Дані по бджолах мають перевагу; ручний підсумок - лише коли по бджолах порожньо.
     * Повертає [ключ => ['mean'|'share', 'sd', 'n', 'cv', 'from' => bees|manual]].
     */
    public static function stats(array $sheets, array $manual): array
    {
        $body = $sheets['body'] ?? [];
        $okW = array_values(array_filter($body, fn($r) => (($r['ci_a'] ?? null) !== null || ($r['ds_sign'] ?? null) !== null) && ($r['excluded'] ?? 'no') !== 'yes'));
        $okB = array_values(array_filter($body, fn($r) => ($r['excluded'] ?? 'no') !== 'yes'));
        $col = fn(array $rows, string $k) => array_map(fn($r) => $r[$k] ?? null, $rows);
        $pick = function (string $k, array $bees, string $kind) use ($manual) {
            if ($bees['n'] > 0) return $bees + ['from' => 'bees'];
            $m = $manual[$k] ?? null;
            if (!$m) return $bees + ['from' => null];
            return $kind === 'num'
                ? ['n' => $m['n'] ?? null, 'mean' => $m['mean'] ?? null, 'sd' => $m['sd'] ?? null,
                   'cv' => isset($m['sd'], $m['mean']) && $m['mean'] != 0 ? round(100 * $m['sd'] / abs($m['mean']), 1) : null, 'from' => 'manual']
                : ['n' => $m['n'] ?? null, 'share' => $m['share'] ?? null, 'from' => 'manual'];
        };
        $s = [];
        $s['ci_alpatov'] = $pick('ci_alpatov', self::stat($col($okW, 'ci_alpatov')), 'num');
        $s['ci_goetze'] = $pick('ci_goetze', self::stat($col($okW, 'ci_goetze')), 'num');
        // Дискоїдальне зміщення: внесене вручну (мікроскоп) має перевагу й іде у висновок. Автоматичне з крил показуємо
        // з позначкою «попередньо», але у висновок про расу не беремо, доки не вибрано вершину кута й межу нуля (DS_VERDICT).
        $dsMan = !empty($manual['ds_pos']) || !empty($manual['ds_neg']);
        $s['ds_pos'] = $dsMan ? $pick('ds_pos', ['n' => 0, 'share' => null], 'share') : $pick('ds_pos', self::share($col($okW, 'ds_sign'), '+'), 'share');
        $s['ds_neg'] = $dsMan ? $pick('ds_neg', ['n' => 0, 'share' => null], 'share') : $pick('ds_neg', self::share($col($okW, 'ds_sign'), '-'), 'share');
        $s['wm5_curved'] = $pick('wm5_curved', self::share($col($okB, 'wm5_shape'), 'curved'), 'share');
        // Лише язичок (п. 8.5.5) коротший за весь хоботок: з нормою хоботка не порівнюємо, показуємо окремо.
        $full = array_values(array_filter($okB, fn($r) => ($r['proboscis_part'] ?? '') !== 'glossa'));
        $gl = array_values(array_filter($okB, fn($r) => ($r['proboscis_part'] ?? '') === 'glossa'));
        foreach (['proboscis', 't3_transverse', 'hair_t5', 'body_mass_mg', 'wing_length', 'tomentum_index', 'tarsal_index'] as $k)
            $s[$k] = $pick($k, self::stat($col($k === 'proboscis' ? $full : $okB, $k)), 'num');
        if ($gl) $s['glossa'] = self::stat($col($gl, 'proboscis')) + ['from' => 'bees'];
        foreach (self::EXTRA as $k => $_) if (!isset($s[$k])) $s[$k] = self::stat($col($k === 'ci_a' || $k === 'ci_b' ? $okW : $okB, $k)) + ['from' => 'bees'];
        $s['colour'] = ['value' => $sheets['passport'][0]['owner_hair_shade'] ?? null];
        return $s;
    }

    private static function fmt(?float $v, int $d): string
    {
        return $v === null ? '…' : str_replace('.', ',', (string)round($v, $d));
    }

    /** Число межі норми: «7,0», «2,4», «9,253» (не менше одного знака після коми, якщо d > 0). */
    private static function nf(float $v, int $d): string
    {
        $t = number_format($v, $d, ',', '');
        if ($d > 0) { $t = rtrim(rtrim($t, '0'), ','); if (!str_contains($t, ',')) $t .= ',0'; }
        return $t;
    }

    /** Текст норми однієї ознаки, наприклад «6,3–6,7» або «≥ 80 %». */
    private static function normText(string $p, array $g, int $d, string $u): string
    {
        $lo = $g[$p . '_min'] ?? null; $hi = $g[$p . '_max'] ?? null;
        if ($u === '%' && $lo !== null && $lo >= 100) return '100 %';
        if ($u === '%' && $hi !== null && $hi <= 0 && $lo === null) return '0 %';
        $u = $u ? ' ' . $u : '';
        if ($lo !== null && $hi !== null) return $lo == $hi ? self::nf($lo, $d) . $u : self::nf($lo, $d) . '–' . self::nf($hi, $d) . $u;
        if ($lo !== null) return '≥ ' . self::nf($lo, $d) . $u;
        if ($hi !== null) return '≤ ' . self::nf($hi, $d) . $u;
        return '';
    }

    private static function inRange(?float $v, array $g, string $p): ?bool
    {
        $lo = $g[$p . '_min'] ?? null; $hi = $g[$p . '_max'] ?? null;
        if ($lo === null && $hi === null) return null;      // норми немає
        if ($v === null) return null;                       // ознаку не досліджено
        $e = 1e-6;
        return ($lo === null || $v >= $lo - $e) && ($hi === null || $v <= $hi + $e);
    }

    /**
     * Порівняння з нормами кожного ввімкненого джерела для кожної раси.
     * Для раси: checks (ознака, значення проби, норма, ok: true|false|null), k - у нормі, n - перевірено,
     * missing - ознаки з нормою, яких у пробі немає.
     */
    public static function verdict(array $st, array $norms): array
    {
        $out = [];
        foreach ($norms['sources'] as $src) {
            if (empty($src['enabled'])) continue;
            $goe = ($src['scale'] ?? 'alp') === 'goe';
            $races = [];
            foreach ($norms['races'] as $race) {
                $g = $src['ranges'][$race['id']] ?? null;
                if (!$g) continue;
                $checks = []; $k = 0; $n = 0; $missing = [];
                foreach (self::TRAITS as $tk => $t) {
                    $p = $t['norm'];
                    if ($tk === 'ci') {
                        $ci = $st[$goe ? 'ci_goetze' : 'ci_alpatov'];
                        $val = $ci['mean']; $d = $goe ? 2 : 1; $u = $goe ? '' : '%';
                        $ok = self::inRange($val, $g, 'ci'); $norm = self::normText('ci', $g, $goe ? 2 : 0, $u);
                        $vt = self::fmt($val, $d) . ($goe ? ' (за Гетце)' : ' % (за Алпатовим)');
                    } elseif ($tk === 'ds') {
                        $pos = $st['ds_pos']['share']; $neg = $st['ds_neg']['share'];
                        $hasN = array_filter(['pos_min', 'pos_max', 'neg_min', 'neg_max'], fn($f) => isset($g[$f]));
                        if (!$hasN) continue;
                        $ok = $pos === null ? null : (self::inRange($pos, $g, 'pos') !== false && self::inRange($neg, $g, 'neg') !== false);
                        $parts = [];
                        if ($x = self::normText('pos', $g, 0, '%')) $parts[] = '+ ' . $x;
                        if ($x = self::normText('neg', $g, 0, '%')) $parts[] = (($g['neg_min'] ?? 0) >= 100 ? 'тільки −' : '− ' . $x);
                        $norm = implode('; ', $parts);
                        $vt = $pos === null ? '…' : '+ ' . self::fmt($pos, 0) . ' %, − ' . self::fmt($neg, 0) . ' %';
                        if ($pos !== null && !self::DS_VERDICT && ($st['ds_pos']['from'] ?? '') === 'bees') {
                            // Автоматичне ДЗ: показуємо, але не зараховуємо ні в «відповідає», ні в «бракує».
                            $checks[] = ['trait' => $tk, 'label' => $t['label'], 'must' => false, 'value' => $vt . ' (автоматично, попередньо)', 'norm' => $norm, 'ok' => null, 'pre' => true];
                            continue;
                        }
                    } elseif ($t['kind'] === 'cat') {
                        if (empty($g['colour'])) continue;
                        $val = $st['colour']['value'] ?? null;
                        $ok = $val ? $val === $g['colour'] : null;
                        $norm = $g['colour']; $vt = $val ?: '…';
                    } else {
                        $sv = $st[$tk] ?? [];
                        $val = $t['kind'] === 'share' ? ($sv['share'] ?? null) : ($sv['mean'] ?? null);
                        $ok = self::inRange($val, $g, $p);
                        $norm = self::normText($p, $g, $t['d'] > 2 ? $t['d'] : ($t['kind'] === 'share' ? 0 : 1), $t['unit']);
                        if ($norm === '') continue;
                        $vt = self::fmt($val, $t['d']) . ($t['unit'] ? ' ' . $t['unit'] : '');
                    }
                    if ($tk === 'ci' && $norm === '') continue;
                    if ($ok === null) { $missing[] = $t['label']; }
                    else { $n++; if ($ok) $k++; }
                    $checks[] = ['trait' => $tk, 'label' => $t['label'], 'must' => $t['must'], 'value' => $vt, 'norm' => $norm, 'ok' => $ok];
                }
                if ($checks) $races[] = ['id' => $race['id'], 'name' => $race['name'], 'group' => $race['group'] ?? 'ua',
                                         'k' => $k, 'n' => $n, 'missing' => $missing, 'checks' => $checks];
            }
            if ($races) $out[] = ['name' => $src['name'], 'scale' => $goe ? 'goe' : 'alp', 'races' => $races];
        }
        return $out;
    }

    /** Повний блок для сторінки проби й експорту. */
    public static function forSample(array $sheets, array $manual): array
    {
        $st = self::stats($sheets, $manual);
        $mustMissing = [];
        foreach (self::TRAITS as $k => $t) {
            if (!$t['must']) continue;
            $has = match ($k) {
                'ci' => $st['ci_alpatov']['mean'] !== null,
                'ds' => $st['ds_pos']['share'] !== null,
                default => ($st[$k]['mean'] ?? $st[$k]['share'] ?? null) !== null,
            };
            if (!$has) $mustMissing[] = $t['label'];
        }
        return ['stats' => $st, 'verdict' => self::verdict($st, Settings::uaNorms()), 'must_missing' => $mustMissing];
    }

    /** Скидає збережені середні й вердикт проби: викликається після кожної зміни крил, ознак чи паспорта. */
    public static function invalidate(int $sampleId): void
    {
        DB::query('UPDATE samples SET summary_cache = NULL WHERE id = ?', [$sampleId]);
    }

    /** Повертає збережений результат або рахує й зберігає його (списки й звіти читають готове поле). */
    /** Правило висновку. Змінили, що входить у висновок (як ДЗ 25.12.2026), - змінюйте RULE: старі підсумки позначаться, а
        адміністратор побачить «було → стане» і сам натисне «Перерахувати» (Адміністрування → Огляд). */
    public const RULE = '2026-12-25-ds';

    /** Короткий підпис вердикту для порівняння: джерело | раса: k/n. */
    public static function sig(array $verdict): array
    {
        $o = [];
        foreach ($verdict as $src) foreach ($src['races'] as $r) $o[] = $src['name'] . ' | ' . $r['name'] . ': ' . $r['k'] . ' з ' . $r['n'];
        return $o;
    }

    private static function save(int $sampleId, array $r): array
    {
        $r['norms_ver'] = Settings::normsVersion();
        $r['calc_at'] = gmdate('Y-m-d\\TH:i:s\\Z');
        $r['rule'] = self::RULE;
        DB::query('UPDATE samples SET summary_cache = ?, norms_ver = ? WHERE id = ?', [json_encode($r, JSON_UNESCAPED_UNICODE), $r['norms_ver'], $sampleId]);
        return $r;
    }

    public static function cached(int $sampleId, ?string $cache, array $sheets, array $manual): array
    {
        $c = $cache ? json_decode($cache, true) : null;
        if (is_array($c) && isset($c['stats']) && ($c['rule'] ?? '') === self::RULE) return $c;
        $r = self::forSample($sheets, $manual);
        if (!is_array($c) || !isset($c['stats'])) return self::save($sampleId, $r);
        // Підсумок пораховано за старим правилом. Висновок той самий - тихо оновлюємо; інший - лишаємо старий з позначкою,
        // доки адміністратор не перерахує (самі не перераховуємо).
        if (self::sig($c['verdict'] ?? []) === self::sig($r['verdict'])) return self::save($sampleId, $r);
        return $c + ['old_rule' => true];
    }

    /** Проби, чий збережений підсумок за новим правилом був би іншим. Лише читає. */
    public static function ruleDiff(): array
    {
        $out = [];
        foreach (DB::all("SELECT id, code, summary_cache, morph_manual FROM samples WHERE summary_cache IS NOT NULL AND summary_cache NOT LIKE ?", ['%"rule":"' . self::RULE . '"%']) as $s) {
            $c = json_decode((string)$s['summary_cache'], true);
            if (!is_array($c) || !isset($c['verdict'])) continue;
            $r = self::forSample(Forms::sampleSheets((int)$s['id']), json_decode((string)($s['morph_manual'] ?? ''), true) ?: []);
            $a = self::sig($c['verdict']); $b = self::sig($r['verdict']);
            if ($a === $b) continue;
            $out[] = ['id' => (int)$s['id'], 'code' => $s['code'], 'calc_at' => $c['calc_at'] ?? null,
                      'was' => array_values(array_diff($a, $b)), 'will' => array_values(array_diff($b, $a)), 'new' => $r, 'old' => $c];
        }
        return $out;
    }

    /** Перерахунок за новим правилом (кнопка адміністратора). Старий підсумок з датою - у журнал дій. */
    public static function recomputeRule(): int
    {
        $n = 0;
        foreach (self::ruleDiff() as $d) {
            Api::audit('verdict.recompute', 'sample ' . ($d['code'] ?: '#' . $d['id']), json_encode(['rule' => self::RULE, 'old_calc_at' => $d['calc_at'],
                'old' => $d['was'], 'new' => $d['will'], 'old_verdict' => $d['old']['verdict'] ?? null], JSON_UNESCAPED_UNICODE));
            self::save($d['id'], $d['new']);
            $n++;
        }
        return $n;
    }
}
