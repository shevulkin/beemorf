<?php
declare(strict_types=1);

/**
 * Права працівників лабораторії (сайт 1.30.0): матриця «дія × роль», яку адміністратор налаштовує в «Люди й доступи».
 *
 * - Зберігається в settings.perm_matrix як JSON {дія: [ролі]}; без запису діють початкові значення DEFAULTS.
 *   Формат простий навмисно: потім його легко вивантажити чи завантажити як JSON.
 * - Перевіряє сервер (Perm::can), інтерфейс лише показує.
 * - У матриці лише ролі працівників (Auth::STAFF). Користувачу й Селекціонеру права лабораторії не дати навіть записом у базу:
 *   can() їх відкидає завжди.
 * - Керування людьми, правами й налаштуваннями завжди лише в адміністратора (LOCKED), це не галочка.
 * - «Свій результат не підтверджую» - окреме правило в Orders::review, теж не галочка.
 */
final class Perm
{
    /** Дія => [назва простими словами, пояснення]. Порядок - як у таблиці. */
    public const ACTIONS = [
        'orders_view'    => ['Бачити всі замовлення й зразки', 'Список усіх замовлень лабораторії, хто що робить і на якому етапі.'],
        'orders_receive' => ['Приймати замовлення й зразки', 'Нове замовлення лабораторії, «Зразки отримано», виїзд, склад сімей.'],
        'orders_take'    => ['Брати дослідження собі', 'Кнопка «Взяти собі» на замовленні без виконавця.'],
        'orders_execute' => ['Виконувати дослідження', 'Можна призначити виконавцем: міряє, пише висновок, надсилає на підтвердження.'],
        'orders_assign'  => ['Призначати виконавця іншим', 'Вибрати, хто виконує, або змінити виконавця.'],
        'orders_review'  => ['Підтверджувати результат', 'Підтвердити або повернути на виправлення. Свій результат не підтверджує ніхто.'],
        'orders_issue'   => ['Видавати результат клієнту', 'Кнопка «Видати» і посилання з QR для перевірки справжності.'],
        'orders_cancel'  => ['Скасовувати замовлення', 'Скасувати замовлення до підтвердження.'],
    ];
    public const DEFAULTS = [
        'orders_view'    => ['scientist', 'expert', 'admin'],
        'orders_receive' => ['scientist', 'expert', 'admin'],
        'orders_take'    => ['scientist', 'expert', 'admin'],
        'orders_execute' => ['scientist', 'expert', 'admin'],
        'orders_assign'  => ['expert', 'admin'],
        'orders_review'  => ['expert', 'admin'],
        'orders_issue'   => ['expert', 'admin'],
        'orders_cancel'  => ['admin'],
    ];
    /** Не налаштовується: завжди лише адміністратор. */
    public const LOCKED = ['Люди, ролі й права', 'Налаштування сайту й норми рас'];

    private static ?array $m = null;

    public static function matrix(): array
    {
        if (self::$m !== null) return self::$m;
        $raw = json_decode((string)Settings::get('perm_matrix', ''), true);
        $m = [];
        foreach (self::DEFAULTS as $a => $def) {
            $roles = is_array($raw) && isset($raw[$a]) && is_array($raw[$a]) ? $raw[$a] : $def;
            $m[$a] = array_values(array_intersect(Auth::STAFF, $roles));
        }
        return self::$m = $m;
    }

    public static function roleCan(string $role, string $action): bool
    {
        return in_array($role, Auth::STAFF, true) && in_array($role, self::matrix()[$action] ?? [], true);
    }

    public static function can(string $action, ?array $u = null): bool
    {
        $u = $u ?? Auth::user();
        return $u !== null && self::roleCan((string)$u['role'], $action);
    }

    /** Дії, дозволені людині (для інтерфейсу й «Мої права»). */
    public static function mine(?array $u = null): array
    {
        $u = $u ?? Auth::user();
        return $u ? array_values(array_filter(array_keys(self::ACTIONS), fn($a) => self::roleCan((string)$u['role'], $a))) : [];
    }

    public static function describe(): array
    {
        $out = [];
        foreach (self::ACTIONS as $a => [$name, $help]) $out[] = ['key' => $a, 'name' => $name, 'help' => $help, 'roles' => self::matrix()[$a]];
        return $out;
    }

    /** Зберегти матрицю (лише адміністратор; перевіряє виклик). $in = {дія: [ролі]}. Повертає опис змін для журналу. */
    public static function save(array $in, int $by): string
    {
        $old = self::matrix(); $new = []; $diff = [];
        foreach (self::DEFAULTS as $a => $def) {
            $roles = isset($in[$a]) && is_array($in[$a]) ? array_values(array_intersect(Auth::STAFF, array_map('strval', $in[$a]))) : $old[$a];
            $new[$a] = $roles;
            foreach (array_diff($roles, $old[$a]) as $r) $diff[] = '+ ' . Auth::roleName($r) . ': ' . self::ACTIONS[$a][0];
            foreach (array_diff($old[$a], $roles) as $r) $diff[] = '− ' . Auth::roleName($r) . ': ' . self::ACTIONS[$a][0];
        }
        Settings::set('perm_matrix', json_encode($new, JSON_UNESCAPED_UNICODE), $by);
        self::$m = null;
        return $diff ? implode('; ', $diff) : '';
    }

    public static function reset(int $by): void
    {
        Settings::set('perm_matrix', null, $by);
        self::$m = null;
    }
}
