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
        $get = function (string $f): string {
            $h = @fopen(BEEMORF_ROOT . '/assets/data/' . $f, 'rb');
            if (!$h) return '?';
            $head = (string)fread($h, 200); fclose($h);
            return preg_match('/"version"\s*:\s*"([^"]{1,20})"/', $head, $m) ? $m[1] : '?';
        };
        // Номер версії + дати моделей (як «збірка»): 1.0.0+t2026-12-21.n2026-12-22
        return $v = self::versions()['recognition'] . '+t' . $get('wing_model.json') . '.n' . $get('wing_nn.json');
    }

    /** @param array $lm [[x,y], ...] 19 пар у пікселях */
    public static function valid(?array $lm): bool
    {
        if (!is_array($lm) || count($lm) !== self::N) return false;
        foreach ($lm as $p) {
            if (!is_array($p) || count($p) !== 2 || !is_numeric($p[0]) || !is_numeric($p[1])) return false;
        }
        return true;
    }

    private static function d(array $p, array $q): float { return hypot($p[0] - $q[0], $p[1] - $q[1]); }

    /**
     * @return array{ci_a: float, ci_b: float, ci_goetze: float, ci_alpatov: float,
     *               ds_sign: int, ds_angle: float, centroid_px: float, centroid_mm: ?float}
     */
    public static function compute(array $lm, ?float $pxPerMm = null): array
    {
        $P = fn(int $i) => [(float)$lm[$i - 1][0], (float)$lm[$i - 1][1]];

        // Кубітальний індекс: a = 2-4 (довга жилка), b = 1-2 (коротка), методика 8.2.
        $a = self::d($P(2), $P(4));
        $b = self::d($P(1), $P(2));

        // Розмір центроїда: корінь із суми квадратів відстаней до центру (Bookstein 1991).
        $cx = 0; $cy = 0;
        foreach ($lm as $p) { $cx += $p[0]; $cy += $p[1]; }
        $cx /= self::N; $cy /= self::N;
        $ss = 0;
        foreach ($lm as $p) $ss += ($p[0] - $cx) ** 2 + ($p[1] - $cy) ** 2;
        $cs = sqrt($ss);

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
            'ci_a'        => round($a, 3),
            'ci_b'        => round($b, 3),
            'ci_goetze'   => $b > 0 ? round($a / $b, 3) : null,
            'ci_alpatov'  => $a > 0 ? round($b / $a * 100, 2) : null,
            'ds_sign'     => $sign,
            'ds_angle'    => round($angle, 2),
            'centroid_px' => round($cs, 3),
            'centroid_mm' => $pxPerMm ? round($cs / $pxPerMm, 4) : null,
        ];
    }
}
