<?php
declare(strict_types=1);

/**
 * Базова й розширена версія (сайт 1.50.0, Євген 31.12: «по умовчанню мінімальні права, а платні тільки після того, як я підтверджу»;
 * «дам роль»).
 *
 * - Рівень - це роль: «Користувач» (amateur) = базова версія, «Селекціонер» (pro) і працівники = розширена.
 * - Що саме лише в розширеній, адміністратор позначає в Налаштуваннях (група «Базова і розширена версія»): tier_<функція> = '1'.
 *   Початково в розширеній: ознаки тіла й хоботок, висновок, бланки, вивантаження, ДНК, проби «P» (Євген погодив 31.12).
 *   Тим, хто мав доступ до 1.50.0, права не зменшуємо: Schema v23 дає їм роль «Селекціонер».
 * - Перевіряє сервер (Api::dispatch за назвою дії й Tier::can у коді), інтерфейс лише показує.
 * - Замовлення лабораторії сюди не входять: клієнтське замовлення вмикає лише налаштування orders_enabled (вимкнене), решта - працівники лабораторії за Perm.
 * - Оплати на сайті немає: розширену версію дає адміністратор роллю.
 */
final class Tier
{
    /** Функція => [назва, чи в розширеній за замовчуванням]. */
    public const FEATURES = [
        'submit'     => ['Проби «P» (племінні) і подання проб у базу', '1'],
        'traits'     => ['Ознаки тіла й хоботок: вимірювання й збереження', '1'],
        'conclusion' => ['Висновок по пробі', '1'],
        'export'     => ['Вивантаження TPS і координат точок', '1'],
        'sheets'     => ['Друк звіту, бланки й таблиці Excel', '1'],
        'dna'        => ['Дані ДНК', '1'],
        'norms'      => ['Числа норм рас у порівнянні й власний список рас', '1'],   // 1.50.12 (Євген): базова й гість бачать смуги без чисел
    ];
    /** Дія API => функція. */
    public const ROUTES = [
        'sampleSubmit' => 'submit', 'traitsSave' => 'traits', 'morphSave' => 'traits', 'conclusionSave' => 'conclusion',
        'exportTps' => 'export', 'exportCoords' => 'export', 'sheets' => 'sheets',
        'dnaSave' => 'dna', 'dnaDelete' => 'dna',
    ];

    public static function isExt(?array $u = null): bool
    {
        $u = $u ?? Auth::user();
        return $u !== null && in_array((string)$u['role'], Auth::FULL, true);
    }

    public static function extOnly(string $f): bool
    {
        if (!isset(self::FEATURES[$f])) return false;
        $v = Settings::get('tier_' . $f);
        return ($v === null || $v === '' ? self::FEATURES[$f][1] : $v) === '1';
    }

    public static function can(string $f, ?array $u = null): bool { return !self::extOnly($f) || self::isExt($u); }

    public static function require(string $f): void
    {
        if (self::can($f)) return;
        $u = Auth::user();
        api_error('Це доступно в Pro. ' . (!empty($u['ext_requested_at']) ? 'Запит уже надіслано, адміністратор відповість.' : 'Попросіть доступ, і адміністратор його відкриє.'),
            403, ['code' => 'tier', 'feature' => $f, 'requested' => !empty($u['ext_requested_at'])]);
    }

    /** 1.50.1: скільки нових записів (пасіки, сімʼї, проби, крила) може створити людина за добу. Працівники без обмеження. */
    public const QUOTA_ROUTES = ['apiarySave' => 'apiaries', 'colonySave' => 'colonies', 'sampleSave' => 'samples', 'wingUpload' => 'wings'];
    public static function quota(string $fn, array $args): void
    {
        $u = Auth::user();
        if (!$u || !isset(self::QUOTA_ROUTES[$fn]) || in_array((string)$u['role'], Auth::STAFF, true)) return;
        if ($fn !== 'wingUpload' && $args) return;   // зміна наявного запису, не новий
        $max = max(10, (int)(Settings::get('quota_daily') ?? '500'));
        $n = 0;
        foreach (self::QUOTA_ROUTES as $t) $n += (int)DB::val("SELECT COUNT(*) FROM `$t` WHERE user_id = ? AND created_at >= NOW() - INTERVAL 1 DAY", [$u['id']]);
        if ($n >= $max) api_error("За добу можна додати до $max записів (пасіки, сімʼї, проби, крила). Спробуйте завтра або напишіть адміністраторові.", 429, ['code' => 'quota']);
    }

    /** Для інтерфейсу (/me). */
    public static function info(?array $u = null): array
    {
        $u = $u ?? Auth::user();
        $locked = [];
        foreach (self::FEATURES as $f => $_) if (!self::can($f, $u)) $locked[] = $f;
        return ['ext' => self::isExt($u), 'locked' => $locked, 'requested' => !empty($u['ext_requested_at']), 'rejected' => $u['ext_rejected_at'] ?? null,
                'names' => array_map(fn($x) => $x[0], self::FEATURES)];
    }

    /** Налаштування для Settings::DEFS (група «Базова і розширена версія»). */
    public static function settingDefs(): array
    {
        $out = [];
        foreach (self::FEATURES as $f => [$name, $def])
            $out['tier_' . $f] = ['type' => 'bool', 'group' => 'Базова версія і Pro', 'label' => 'Лише в Pro: ' . $name,
                                  'help' => 'Увімкнено: «Користувач» цього не має; Pro і працівники мають.', 'default' => $def];
        return $out;
    }
}
