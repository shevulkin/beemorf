<?php
declare(strict_types=1);

/**
 * Налаштування, які адміністратор змінює в застосунку (меню «Адміністрування»).
 * Опис кожного ключа - тут, у DEFS: з нього ж будується форма в адмінці,
 * тож нове налаштування додається в одному місці.
 */
class Settings
{
    public const DEFS = [
        'google_client_id'     => ['type' => 'text',   'group' => 'Вхід через Google', 'label' => 'Client ID',
                                   'help' => 'Google Cloud Console → APIs & Services → Credentials → OAuth client ID (Web application).'],
        'google_client_secret' => ['type' => 'secret', 'group' => 'Вхід через Google', 'label' => 'Client secret',
                                   'help' => 'Зберігається в базі; у відповідях API не показується.'],
        'open_registration'    => ['type' => 'bool',   'group' => 'Доступ', 'label' => 'Нові користувачі можуть входити',
                                   'help' => 'Вимкнено: увійти можуть лише ті, хто вже є в списку користувачів.', 'default' => '1'],
        'default_role'         => ['type' => 'select', 'group' => 'Доступ', 'label' => 'Роль нового користувача',
                                   'options' => ['amateur' => 'Аматор', 'pro' => 'Професіонал'], 'default' => 'amateur'],
        'notice'               => ['type' => 'textarea', 'group' => 'Сайт', 'label' => 'Оголошення вгорі сторінки',
                                   'help' => 'Наприклад, про технічні роботи. Порожнє - не показується.'],
        'max_upload_mb'        => ['type' => 'number', 'group' => 'Фото крил', 'label' => 'Найбільший розмір фото, МБ', 'default' => '15'],
        'p_min_bees'           => ['type' => 'number', 'group' => 'Методика', 'label' => 'Племінне (P): бджіл у пробі', 'default' => '50',
                                   'help' => 'Методичні рекомендації 4.4: проба P - 50 бджіл, серпень.'],
        'p_min_wings'          => ['type' => 'number', 'group' => 'Методика', 'label' => 'Племінне (P): крил для аналізу, не менше', 'default' => '20',
                                   'help' => 'Таблиця 6.1: 20 крил (не менше 10).'],
        'o_min_wings'          => ['type' => 'number', 'group' => 'Методика', 'label' => 'Ознайомче (O): крил для оцінки, не менше', 'default' => '10'],
    ];

    private static ?array $cache = null;

    public static function all(): array
    {
        if (self::$cache === null) {
            self::$cache = [];
            try {
                foreach (DB::all('SELECT k, v FROM settings') as $r) self::$cache[$r['k']] = $r['v'];
            } catch (Throwable $e) { /* база ще не створена */ }
        }
        return self::$cache;
    }

    public static function get(string $key, ?string $default = null): ?string
    {
        $all = self::all();
        if (isset($all[$key]) && $all[$key] !== '') return $all[$key];
        return $default ?? (self::DEFS[$key]['default'] ?? null);
    }

    public static function set(string $key, ?string $value, ?int $by): void
    {
        DB::query('REPLACE INTO settings (k, v, updated_at, updated_by) VALUES (?, ?, ?, ?)', [$key, $value, now(), $by]);
        self::$cache = null;
    }

    /** Значення для адмінки: секрети не віддаються, лише ознака «задано». */
    public static function forAdmin(): array
    {
        $out = [];
        foreach (self::DEFS as $k => $d) {
            $v = self::get($k);
            $out[] = $d + ['key' => $k, 'value' => $d['type'] === 'secret' ? '' : $v,
                           'is_set' => $v !== null && $v !== ''];
        }
        return $out;
    }
}
