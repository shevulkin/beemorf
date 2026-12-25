<?php
declare(strict_types=1);

/**
 * Словник полів (assets/data/forms.json), побудований з шаблону даних методичних
 * рекомендацій (BeeMorf_шаблон_даних.xlsx). Один словник для всього:
 * форм у застосунку, перевірки на сервері, друку й усіх вивантажень. Тому
 * аркуші вивантаження завжди мають ті самі колонки, що й шаблон лабораторії.
 */
class Forms
{
    private static ?array $dict = null;

    public static function dict(): array
    {
        if (self::$dict === null) {
            self::$dict = json_decode((string)file_get_contents(BEEMORF_ROOT . '/assets/data/forms.json'), true);
        }
        return self::$dict;
    }

    public static function fields(string $sheet, ?string $store = null): array
    {
        $f = self::dict()['sheets'][$sheet]['fields'] ?? [];
        return $store === null ? $f : array_values(array_filter($f, fn($x) => $x['store'] === $store));
    }

    /**
     * Межі правдоподібних значень (forms.json, plaus): ловлять помилку запису чи одиниць, це не норма раси.
     * Довжина лише язичка (proboscis_part = glossa) коротша за повний хоботок, тому для неї нижня межа менша.
     */
    public static function checkPlaus(array $data, string $who): void
    {
        foreach (self::fields('body', 'data') as $f) {
            $k = $f['key'];
            if (!isset($f['plaus'], $data[$k]) || !is_numeric($data[$k])) continue;
            [$lo, $hi] = $f['plaus'];
            if ($k === 'proboscis' && ($data['proboscis_part'] ?? '') === 'glossa') $lo = 2;
            if ($data[$k] < $lo || $data[$k] > $hi) {
                $u = $f['unit'] && !in_array($f['unit'], ['безрозмірний', 'ціле'], true) ? ' ' . $f['unit'] : '';
                throw new InvalidArgumentException("$who: «{$f['label']}» = {$data[$k]}$u, а правдоподібно від $lo до $hi$u. Перевірте число й одиниці.");
            }
        }
    }

    /**
     * Як отримано кожне значення (data._src). Змінене або нове значення без чинного автоматичного опису - вручну.
     * Автоматичний опис: {m: auto, ver: версія модуля, mmpx: мм на піксель > 0, ref: {media, frame, box ...}}; at ставить сервер.
     */
    public static function provenance(array $old, array $new, array $inSrc, int $userId): array
    {
        $prev = is_array($old['_src'] ?? null) ? $old['_src'] : [];
        $same = fn(string $k, $v) => array_key_exists($k, $old) && (string)$old[$k] === (string)$v;
        $out = [];
        foreach ($new as $k => $v) {
            if ($k === '_src') continue;
            $a = $inSrc[$k] ?? null;
            // Новий автоматичний вимір приходить без at (дату ставить сервер); збережений опис, надісланий назад, не рахується.
            if (is_array($a) && ($a['m'] ?? '') === 'auto' && !isset($a['at']) && isset($a['ver'], $a['mmpx']) && is_numeric($a['mmpx']) && $a['mmpx'] > 0
                ) {
                $out[$k] = ['m' => 'auto', 'ver' => mb_substr((string)$a['ver'], 0, 40), 'mmpx' => (float)$a['mmpx'],
                            'ref' => is_array($a['ref'] ?? null) ? array_slice($a['ref'], 0, 8) : null, 'at' => now(), 'by' => $userId];
            } elseif ($same($k, $v) && isset($prev[$k])) {
                $out[$k] = $prev[$k];
            } elseif (!$same($k, $v)) {
                $out[$k] = ['m' => 'manual', 'at' => now(), 'by' => $userId];
            } else {
                // Значення, записані до версії 1.12.0, без опису: вважаємо їх вписаними вручну, дату не вигадуємо.
                $out[$k] = ['m' => 'manual'];
            }
        }
        return $out;
    }

    /** Перевірити й нормалізувати значення полів аркуша з указаним місцем зберігання. */
    public static function clean(string $sheet, string $store, array $in): array
    {
        $out = [];
        foreach (self::fields($sheet, $store) as $f) {
            $k = $f['key'];
            if (!array_key_exists($k, $in)) continue;
            $v = $in[$k];
            if ($v === null || (is_string($v) && trim($v) === '')) { $out[$k] = null; continue; }
            $v = is_string($v) ? trim($v) : $v;
            switch ($f['type']) {
                case 'num':
                    $n = str_replace(',', '.', (string)$v);
                    if (!is_numeric($n)) throw new InvalidArgumentException('«' . $f['label'] . '»: потрібне число.');
                    $out[$k] = (float)$n;
                    break;
                case 'int':
                    if (!preg_match('/^-?\d+$/', (string)$v)) throw new InvalidArgumentException('«' . $f['label'] . '»: потрібне ціле число.');
                    $out[$k] = (int)$v;
                    break;
                case 'date':
                    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)$v)) throw new InvalidArgumentException('«' . $f['label'] . '»: дата РРРР-ММ-ДД.');
                    $out[$k] = (string)$v;
                    break;
                case 'enum':
                    if (!in_array((string)$v, $f['options'], true)) throw new InvalidArgumentException('«' . $f['label'] . '»: невідоме значення.');
                    $out[$k] = (string)$v;
                    break;
                default:
                    $out[$k] = mb_substr((string)$v, 0, 2000);
            }
        }
        return $out;
    }

    /**
     * Усі аркуші шаблону для однієї проби: ['passport' => [рядок], 'body' => [...], ...].
     * Кожен рядок - асоціативний масив у порядку колонок шаблону.
     */
    public static function sampleSheets(int $sampleId): array
    {
        $s = DB::row('SELECT * FROM samples WHERE id = ?', [$sampleId]);
        // Зразок лабораторії не має пасіки й сімʼї: тоді беремо напис з пакета й «звідки» з замовлення.
        $c = $s['colony_id'] ? (DB::row('SELECT * FROM colonies WHERE id = ?', [$s['colony_id']]) ?: []) : [];
        $a = $c ? (DB::row('SELECT * FROM apiaries WHERE id = ?', [$c['apiary_id']]) ?: []) : [];
        if (!$c && !empty($s['order_id'])) $a = ['name' => $s['site'] ?? null, 'locality' => ($s['site_address'] ?? null) ?: DB::val('SELECT client_origin FROM orders WHERE id = ?', [$s['order_id']])];
        if (!$c) $c = ['code' => $s['client_mark'] ?? null];
        $passport = json_decode((string)$s['passport'], true) ?: [];
        $concl = json_decode((string)$s['conclusion'], true) ?: [];
        $wings = DB::all('SELECT * FROM wings WHERE sample_id = ? ORDER BY bee_no, side', [$sampleId]);
        $traits = [];
        foreach (DB::all('SELECT bee_no, data FROM bee_traits WHERE sample_id = ? ORDER BY bee_no', [$sampleId]) as $t) {
            $traits[(int)$t['bee_no']] = json_decode($t['data'], true) ?: [];
        }
        $row = fn(string $sheet, array $vals) => array_combine(
            array_column(self::fields($sheet), 'key'),
            array_map(fn($f) => $vals[$f['key']] ?? null, self::fields($sheet)));

        $res = [];
        $res['passport'] = [$row('passport', $passport + [
            'sample' => $s['code'], 'purpose' => $s['purpose'], 'date' => $s['date'], 'caste' => $s['caste'],
            'n_bees' => $s['n_bees'], 'source_frame' => $s['source_frame'], 'fixation' => $s['fixation'],
            'notes' => $s['notes'], 'collector' => $s['collector'],
            'country' => $a['country'] ?? null, 'region' => $a['region'] ?? null, 'locality' => $a['locality'] ?? null, 'apiary' => $a['name'] ?? null,
            'latitude' => isset($a['latitude']) ? (float)$a['latitude'] : null,
            'longitude' => isset($a['longitude']) ? (float)$a['longitude'] : null,
            'altitude_m' => $a['altitude_m'] ?? null, 'migratory' => $a['migratory'] ?? null,
            'colony' => $c['code'] ?? null, 'breed_type' => $c['breed_type'] ?? null, 'breed_type_doc' => $c['breed_type_doc'] ?? null,
            'breed_declared' => $c['breed_declared'] ?? null, 'queen_origin' => $c['queen_origin'] ?? null,
        ])];

        // Аркуш 2: рядок на бджолу. Ознаки правого крила (як вимагає методика) беремо з wings.
        $byBee = [];
        foreach ($wings as $w) {
            $b = (int)$w['bee_no'];
            if (!isset($byBee[$b]) || $w['side'] === 'R') $byBee[$b] = $w;
        }
        $bees = array_unique(array_merge(array_keys($byBee), array_keys($traits)));
        sort($bees);
        $res['body'] = [];
        foreach ($bees as $b) {
            $w = $byBee[$b] ?? null;
            $wv = $w ? [
                'wing_file' => $w['file_name'], 'orig_file' => $w['orig_name'], 'orig_path' => $w['rel_path'] ?? $w['archive_path'], 'wing_side' => $w['side'],
                'scale' => $w['px_per_mm'] ? round((float)$w['px_per_mm'], 3) . ' пікс/мм' : null,
                'ci_a' => $w['ci_a'], 'ci_b' => $w['ci_b'], 'ci_goetze' => $w['ci_goetze'], 'ci_alpatov' => $w['ci_alpatov'],
                'ds_sign' => $w['ds_sign'] === null ? null : ['-1' => '-', '0' => '0', '1' => '+'][(string)$w['ds_sign']],
                'ds_angle' => $w['ds_angle'],
            ] : [];
            // Виключене крило (п. 11.4): не аналізуємо лише крило; інші ознаки цієї бджоли лишаються в середніх.
            if ($w && $w['excluded']) { foreach (['ci_a', 'ci_b', 'ci_goetze', 'ci_alpatov', 'ds_sign', 'ds_angle'] as $k) $wv[$k] = null; $wv['wing_excluded'] = true; }
            $tr = $traits[$b] ?? [];
            // Індекси тіла з промірів, якщо їх не вписано вручну (методичка 09): томентуму a / b, тарзальний W / L · 100 %.
            $num = fn($k) => isset($tr[$k]) && is_numeric($tr[$k]) ? (float)$tr[$k] : null;
            if (($tr['tomentum_index'] ?? '') === '' && $num('tomentum_a') !== null && $num('tomentum_b')) $tr['tomentum_index'] = round($num('tomentum_a') / $num('tomentum_b'), 3);
            if (($tr['tarsal_index'] ?? '') === '' && $num('metatarsus_w') !== null && $num('metatarsus_l')) $tr['tarsal_index'] = round(100 * $num('metatarsus_w') / $num('metatarsus_l'), 1);
            $r1 = $row('body', $wv + $tr + ['sample' => $s['code'], 'bee' => $b]);
            if (!empty($wv['wing_excluded'])) $r1['notes'] = trim('крило виключено' . (($r1['notes'] ?? '') !== '' ? '; ' . $r1['notes'] : ''));
            $res['body'][] = $r1;
        }

        // Аркуші 3 і 4 - формат відкритої бази Oleksa et al. 2023 (Zenodo).
        $res['wings_data'] = [];
        $res['wings_coords'] = [];
        foreach ($wings as $w) {
            if (!$w['landmarks'] || $w['excluded']) continue;
            $res['wings_data'][] = $row('wings_data', [
                'file' => $w['file_name'], 'sample' => $s['code'],
                'latitude' => ($a['latitude'] ?? null) !== null ? (float)$a['latitude'] : null,
                'longitude' => ($a['longitude'] ?? null) !== null ? (float)$a['longitude'] : null,
                'date' => $s['date'] ?: null,
                'resolution' => $w['px_per_mm'] ? (int)round($w['px_per_mm'] * 1000) : null,
                'notes' => $w['notes'],
            ]);
            $cr = ['file' => $w['file_name']];
            // y від низу зображення, як у XX-raw-coordinates.csv бази Oleksa (IdentiFly).
            // Точки для вимірів (з виправленням пропорцій кадру, якщо воно було).
            if ($w['landmarks']) foreach (Wing::coordsUp($w) as $i => $p) { $cr['x' . ($i + 1)] = $p === null ? null : $p[0]; $cr['y' . ($i + 1)] = $p === null ? null : $p[1]; }
            $res['wings_coords'][] = $cr;
        }

        $res['dna'] = [];
        foreach (DB::all('SELECT dna_id, data FROM dna_samples WHERE sample_id = ? ORDER BY dna_id', [$sampleId]) as $d) {
            $res['dna'][] = $row('dna', (json_decode($d['data'], true) ?: []) + ['dna_id' => $d['dna_id'], 'sample' => $s['code']]);
        }

        // Аркуш 6: обчислені середні й частки + ручні поля висновку.
        // Як у Morph::stats: виключені бджоли (excluded = yes) не входять ні в n, ні в середні.
        $body = array_values(array_filter($res['body'], fn($r) => ($r['excluded'] ?? 'no') !== 'yes'));
        $mean = function (string $k) use ($body) {
            $v = array_values(array_filter(array_column($body, $k), fn($x) => $x !== null && $x !== ''));
            return $v ? round(array_sum($v) / count($v), 3) : null;
        };
        $okW = array_values(array_filter($body, fn($r) => ($r['ci_a'] !== null || ($r['ds_sign'] ?? null) !== null) && ($r['excluded'] ?? 'no') !== 'yes'));
        $nW = count($okW);
        $share = function (string $k, string $val, array $rows) {
            $v = array_values(array_filter(array_column($rows, $k), fn($x) => $x !== null && $x !== ''));
            return $v ? round(count(array_filter($v, fn($x) => (string)$x === $val)) / count($v) * 100, 1) : null;
        };
        $meanW = function (string $k) use ($okW) {
            $v = array_values(array_filter(array_column($okW, $k), fn($x) => $x !== null));
            return $v ? round(array_sum($v) / count($v), 3) : null;
        };
        $res['conclusion'] = [$row('conclusion', $concl + [
            'sample' => $s['code'], 'purpose' => $s['purpose'], 'n_bees' => count($body), 'n_wings' => $nW,
            'ci_a_mean' => $meanW('ci_a'), 'ci_b_mean' => $meanW('ci_b'),
            'ci_alpatov_mean' => $meanW('ci_alpatov'), 'ci_goetze_mean' => $meanW('ci_goetze'),
            'ds_pos_share' => $share('ds_sign', '+', $okW), 'ds_neg_share' => $share('ds_sign', '-', $okW),
            'wm5_curved_share' => $share('wm5_shape', 'curved', $body),
            'proboscis_mean' => (function () use ($body) { $v = array_values(array_filter(array_map(fn($r) => ($r['proboscis_part'] ?? '') === 'glossa' ? null : ($r['proboscis'] ?? null), $body), fn($x) => $x !== null && $x !== '')); return $v ? round(array_sum($v) / count($v), 3) : null; })(), 't3_transverse_mean' => $mean('t3_transverse'),
            'tomentum_index_mean' => $mean('tomentum_index'), 'hair_t5_mean' => $mean('hair_t5'),
            'sampled_on' => $s['date'] ?: substr((string)$s['created_at'], 0, 10),
            'analyzed_at' => ($t = max(array_merge([''], array_filter(array_column($wings, 'lm_at'))))) ? substr($t, 0, 16) : null,
            'algo_ver' => implode(', ', array_unique(array_map(fn($w) => $w['algo_ver'] ?: ($w['lm_source'] ? 'до 22.12.2026' : 'вручну'),
                                                   array_filter($wings, fn($w) => $w['landmarks'] && !$w['excluded'])))) ?: null,
            'norms_ver' => Settings::normsVersion(),
        ])];
        return $res;
    }
}
