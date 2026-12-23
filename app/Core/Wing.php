<?php
declare(strict_types=1);

/**
 * Розрахунки з 19 точок крила (нумерація IdentiFly, Nawrocka et al. 2018).
 *
 * Ту саму математику виконує браузер (assets/js/wing.js), щоб людина бачила результат
 * одразу, без сервера. Сервер перераховує при збереженні: у базу йдуть значення,
 * обчислені однаково для всіх, а не те, що прислав клієнт. Розрахунок дешевий
 * (кілька десятків операцій), сервер він не навантажує.
 *
 * Обидві реалізації перевіряються на одному еталоні: bin/test-wing.php і
 * bin/test-wing.js (крило AT-0001-031-003678-R з бази Oleksa et al. 2023,
 * у методичних рекомендаціях a = 51,9 пікс., b = 21,0 пікс., КІ(Г) = 2,47).
 */
class Wing
{
    public const N = 19;

    /** Версія модуля автоматичних точок (шаблон + нейромережа), з якою поставлено точки. Зберігається біля крила,
     *  щоб виміри до й після оновлення розпізнавання можна було чесно порівнювати. */
    /** Версії модулів (assets/data/versions.json, правило MAJOR.MINOR.PATCH описане в CHANGELOG.md). */
    public static function versions(): array
    {
        static $v = null;
        if ($v === null) $v = (json_decode((string)@file_get_contents(BEEMORF_ROOT . '/assets/data/versions.json'), true) ?: []) + ['site' => '?', 'recognition' => '?', 'formulas' => '?', 'norms' => '?'];
        return $v;
    }

    public static function algoVersion(): string
    {
        static $v = null;
        if ($v !== null) return $v;
        // Номер моделі: "semver" у кінці файлу (з 2.0.0), інакше дата "version" на початку. Читаємо лише краї файлу.
        $get = function (string $f): string {
            $p = BEEMORF_ROOT . '/assets/data/' . $f;
            $h = @fopen($p, 'rb');
            if (!$h) return '?';
            $head = (string)fread($h, 200);
            fseek($h, max(0, (int)@filesize($p) - 200)); $tail = (string)fread($h, 200); fclose($h);
            if (preg_match('/"semver"\s*:\s*"([^"]{1,20})"/', $tail, $m)) return $m[1];
            // 3.0: після "semver" іде ще ключ ciRefine (ваги мережі), тож шукаємо в усьому файлі (≈ 0,5 МБ, раз на запит).
            if (preg_match('/"semver"\s*:\s*"([^"]{1,20})"/', (string)@file_get_contents($p), $m)) return $m[1];
            return preg_match('/"version"\s*:\s*"([^"]{1,20})"/', $head, $m) ? $m[1] : '?';
        };
        // Версія auto.js + версії моделей (як «збірка»): 2.0.0+m2.0.0.n1.0.0.r1.0.0 (до 2.0.0 були дати: 1.0.0+t2026-12-21.n2026-12-22)
        return $v = self::versions()['recognition'] . '+m' . $get('wing_model.json') . '.n' . $get('wing_nn.json') . '.r' . $get('wing_ref.json');
    }

    /** @param array $lm [[x,y], ...] 19 пар у пікселях */
    /** 19 позицій; точка поза кадром (неповне крило) = null, але хоча б 10 точок мають бути. */
    public static function valid(?array $lm): bool
    {
        if (!is_array($lm) || count($lm) !== self::N || !array_is_list($lm)) return false;
        $n = 0;
        foreach ($lm as $p) {
            if ($p === null) continue;
            if (!is_array($p) || count($p) !== 2 || !is_numeric($p[0] ?? null) || !is_numeric($p[1] ?? null)) return false;
            $n++;
        }
        return $n >= 10;
    }

    /** Округлити точки, null лишити (точка поза кадром). */
    public static function clean(array $lm): array
    {
        return array_map(fn($p) => $p === null ? null : [round((float)$p[0], 2), round((float)$p[1], 2)], $lm);
    }

    /**
     * Виправлення пропорцій кадру (auto.js 2.1): фото 4:3, збережене як 16:9, стискаємо по осі x або y.
     * Зберігаємо як "x:1.333333". Сирі точки лишаються на зображенні, для вимірів - measure().
     */
    public static function aspect($a): ?string
    {
        if (is_string($a) && preg_match('/^([xy]):(\d{1,2}(?:\.\d{1,8})?)$/', trim($a), $m)) { $axis = $m[1]; $f = (float)$m[2]; }
        elseif (is_array($a) && in_array($a['axis'] ?? null, ['x', 'y'], true) && is_numeric($a['factor'] ?? null)) { $axis = $a['axis']; $f = (float)$a['factor']; }
        else return null;
        return $f >= 1.01 && $f <= 4 ? $axis . ':' . rtrim(rtrim(sprintf('%.6f', $f), '0'), '.') : null;
    }

    /** Точки для вимірів: як BMAuto.toMeasure (центр пікселя, ділення на коефіцієнт по осі). */
    public static function measure(array $lm, ?string $asp): array
    {
        if (!$asp || !preg_match('/^([xy]):([\d.]+)$/', $asp, $m)) return $lm;
        $fx = $m[1] === 'x' ? 1 / (float)$m[2] : 1.0; $fy = $m[1] === 'y' ? 1 / (float)$m[2] : 1.0;
        return array_map(fn($p) => $p === null ? null : [round(($p[0] + 0.5) * $fx - 0.5, 2), round(($p[1] + 0.5) * $fy - 0.5, 2)], $lm);
    }

    /** Розмір кадру після виправлення пропорцій: [ширина, висота]. */
    public static function measureSize(float $w, float $h, ?string $asp): array
    {
        if (!$asp || !preg_match('/^([xy]):([\d.]+)$/', $asp, $m)) return [$w, $h];
        return $m[1] === 'x' ? [round($w / (float)$m[2], 2), $h] : [$w, round($h / (float)$m[2], 2)];
    }

    /** Координати для експорту (CSV, TPS, Excel): точки для вимірів, y від низу кадру; null = точка поза кадром. */
    public static function coordsUp(array $w): array
    {
        $asp = $w['aspect_fix'] ?? null;
        [, $h] = self::measureSize((float)$w['width'], (float)$w['height'], $asp);
        return array_map(fn($p) => $p === null ? null : [$p[0], round($h - $p[1], 2)], self::measure(json_decode((string)$w['landmarks'], true) ?: [], $asp));
    }

    /** Чи всі наявні точки в межах фото. */
    public static function inside(array $lm, int $w, int $h): bool
    {
        foreach ($lm as $p) if ($p !== null && ($p[0] < 0 || $p[1] < 0 || $p[0] > $w || $p[1] > $h)) return false;
        return true;
    }

    private static function d(array $p, array $q): float { return hypot($p[0] - $q[0], $p[1] - $q[1]); }

    /**
     * @return array{ci_a: float, ci_b: float, ci_goetze: float, ci_alpatov: float,
     *               ds_sign: int, ds_angle: float, centroid_px: float, centroid_mm: ?float}
     */
    public static function compute(array $lm, ?float $pxPerMm = null, ?string $asp = null): array
    {
        $lm = self::measure($lm, $asp);
        $P = fn(int $i) => [(float)$lm[$i - 1][0], (float)$lm[$i - 1][1]];
        $has = function (int ...$ids) use ($lm) { foreach ($ids as $i) if (($lm[$i - 1] ?? null) === null) return false; return true; };
        $pts = array_values(array_filter($lm, fn($p) => $p !== null));
        $full = count($pts) === self::N;

        // Кубітальний індекс: a = 2-4 (довга жилка), b = 1-2 (коротка), методика 8.2. Без цих точок - не рахуємо.
        $ciOk = $has(1, 2, 4);
        $a = $ciOk ? self::d($P(2), $P(4)) : null;
        $b = $ciOk ? self::d($P(1), $P(2)) : null;

        // Розмір центроїда: корінь із суми квадратів відстаней до центру (Bookstein 1991). Неповне крило: центр за наявними, розміру немає.
        $cx = 0; $cy = 0;
        foreach ($pts as $p) { $cx += $p[0]; $cy += $p[1]; }
        $cx /= max(1, count($pts)); $cy /= max(1, count($pts));
        $ss = 0;
        foreach ($pts as $p) $ss += ($p[0] - $cx) ** 2 + ($p[1] - $cy) ** 2;
        $cs = $full ? sqrt($ss) : null;
        if (!$has(3, 5, 7, 19)) {
            return ['ci_a' => $a === null ? null : round($a, 3), 'ci_b' => $b === null ? null : round($b, 3),
                    'ci_goetze' => $b > 0 ? round($a / $b, 3) : null, 'ci_alpatov' => $a > 0 ? round($b / $a * 100, 2) : null,
                    'ds_sign' => null, 'ds_angle' => null, 'centroid_px' => null, 'centroid_mm' => null];
        }

        // Дискоїдальне зміщення (методика 8.3.4): лінія через точки 19 і 7,
        // перпендикуляр через точку 3, бік і кут точки 5.
        // Напрям «до верхівки» визначаємо з самих точок, а не з орієнтації фото:
        // верхівковий кінець радіальної комірки той, що далі від центру конфігурації.
        // Тому результат не залежить від того, чи крило дзеркальне, чи повернуте.
        $p7 = $P(7); $p19 = $P(19);
        [$from, $to] = self::d($p7, [$cx, $cy]) < self::d($p19, [$cx, $cy]) ? [$p7, $p19] : [$p19, $p7];
        $len = self::d($from, $to) ?: 1.0;
        $u = [($to[0] - $from[0]) / $len, ($to[1] - $from[1]) / $len];
        $v = [$P(5)[0] - $P(3)[0], $P(5)[1] - $P(3)[1]];
        $along  = $v[0] * $u[0] + $v[1] * $u[1];          // уздовж радіальної комірки, + до верхівки
        $across = abs($v[0] * -$u[1] + $v[1] * $u[0]);    // відстань від лінії
        $angle  = rad2deg(atan2($along, $across));
        $sign   = abs($angle) < 0.05 ? 0 : ($angle > 0 ? 1 : -1);

        return [
            'ci_a'        => $a === null ? null : round($a, 3),
            'ci_b'        => $b === null ? null : round($b, 3),
            'ci_goetze'   => $b > 0 ? round($a / $b, 3) : null,
            'ci_alpatov'  => $a > 0 ? round($b / $a * 100, 2) : null,
            'ds_sign'     => $sign,
            'ds_angle'    => round($angle, 2),
            'centroid_px' => $cs === null ? null : round($cs, 3),
            'centroid_mm' => $pxPerMm && $cs !== null ? round($cs / $pxPerMm, 4) : null,
        ];
    }
}
