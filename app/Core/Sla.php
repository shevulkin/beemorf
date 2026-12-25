<?php
declare(strict_types=1);

/**
 * Строк замовлення (1.31.0): один на все замовлення, від прийому до повної видачі результату (типово 15 робочих годин).
 * Налаштування в «Налаштування» → «Строк замовлення»; рахуємо за київським часом лише робочі години, без обіду, вихідних і неробочих дат.
 * Початок - orders.stage_at (коли замовлення прийнято; ставить Orders::move). Свій строк окремого замовлення - orders.sla_hours.
 */
final class Sla
{
    public const STAGES = ['new', 'work', 'review', 'issue'];
    private static ?array $c = null;

    public static function stage(string $status): ?string
    {
        return ['ordered' => 'new', 'visit_planned' => 'new', 'received' => 'new', 'unfit' => 'new', 'in_work' => 'work', 'returned' => 'work',
                'review' => 'review', 'approved' => 'issue'][$status] ?? null;
    }

    private static function hm(string $s): ?int
    {
        return preg_match('/^(\d{1,2}):(\d{2})$/', trim($s), $m) ? (int)$m[1] * 60 + (int)$m[2] : null;
    }

    public static function conf(): array
    {
        if (self::$c) return self::$c;
        $total = max(0, min(2000, (int)Settings::get('sla_total')));
        [$a, $b] = array_pad(explode('-', (string)Settings::get('sla_hours')), 2, '');
        $from = self::hm($a) ?? 600; $to = self::hm($b) ?? 960; if ($to <= $from) { $from = 600; $to = 960; }
        [$la, $lb] = array_pad(explode('-', (string)Settings::get('sla_lunch')), 2, '');
        $l1 = self::hm($la); $l2 = self::hm($lb);
        $lunch = $l1 !== null && $l2 !== null && $l2 > $l1 ? [max($from, $l1), min($to, $l2)] : null;
        $wd = [];
        foreach (preg_split('/[\s,;]+/', (string)Settings::get('sla_weekdays'), -1, PREG_SPLIT_NO_EMPTY) as $p) {
            if (preg_match('/^([1-7])-([1-7])$/', $p, $m)) for ($i = (int)$m[1]; $i <= (int)$m[2]; $i++) $wd[$i] = true;
            elseif (preg_match('/^[1-7]$/', $p)) $wd[(int)$p] = true;
        }
        if (!$wd) $wd = [1 => true, 2 => true, 3 => true, 4 => true, 5 => true];
        preg_match_all('/\d{4}-\d{2}-\d{2}/', (string)Settings::get('sla_holidays'), $hm);
        $perDay = $to - $from - ($lunch ? max(0, $lunch[1] - $lunch[0]) : 0);
        return self::$c = ['total' => $total, 'from' => $from, 'to' => $to, 'lunch' => $lunch, 'wd' => $wd, 'hol' => array_flip($hm[0]), 'per_day' => max(1, $perDay)];
    }

    /** Робочих хвилин між двома моментами UTC ('Y-m-d H:i:s'). */
    public static function worked(string $fromUtc, ?string $toUtc = null): int
    {
        $c = self::conf(); $tz = new DateTimeZone('Europe/Kyiv');
        $a = (new DateTimeImmutable($fromUtc, new DateTimeZone('UTC')))->setTimezone($tz);
        $b = (new DateTimeImmutable($toUtc ?? 'now', new DateTimeZone('UTC')))->setTimezone($tz);
        if ($b <= $a) return 0;
        $sum = 0; $day = $a->setTime(0, 0);
        for ($i = 0; $i < 400 && $day <= $b; $i++, $day = $day->modify('+1 day')) {
            if (!isset($c['wd'][(int)$day->format('N')]) || isset($c['hol'][$day->format('Y-m-d')])) continue;
            $s = $day->format('Y-m-d') === $a->format('Y-m-d') ? (int)$a->format('G') * 60 + (int)$a->format('i') : 0;
            $e = $day->format('Y-m-d') === $b->format('Y-m-d') ? (int)$b->format('G') * 60 + (int)$b->format('i') : 1440;
            $seg = fn($x, $y) => max(0, min($e, $y) - max($s, $x));
            $sum += $seg($c['from'], $c['to']) - ($c['lunch'] ? $seg($c['lunch'][0], $c['lunch'][1]) : 0);
        }
        return $sum;
    }

    /** Скільки робочих хвилин лишилось (мінус - прострочено). null - строку немає (ще не прийнято або вже видано). */
    public static function left(array $o): ?array
    {
        if (!self::stage((string)$o['status']) || empty($o['stage_at'])) return null;
        $c = self::conf();
        $h = $o['sla_hours'] !== null && $o['sla_hours'] !== '' ? (int)$o['sla_hours'] : $c['total'];
        if ($h <= 0) return null;
        $from = (string)$o['stage_at'];
        if (!empty($o['plan_from'])) {   // заплановано: відлік від дати «Почати роботу», якщо вона пізніше прийому
            $pf = (new DateTimeImmutable($o['plan_from'] . ' 00:00', new DateTimeZone('Europe/Kyiv')))->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
            if ($pf > $from) $from = $pf;
        }
        return ['left' => $h * 60 - self::worked($from), 'day' => $c['per_day'], 'hours' => $h, 'own' => $o['sla_hours'] !== null];
    }
}
