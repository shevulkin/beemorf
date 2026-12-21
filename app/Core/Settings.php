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

    /**
     * Норми українських рас для підказки на сторінці «Розрахунок» (методика 09, таблиця 2.4).
     * Адміністратор редагує їх у «Адміністрування → Норми рас»; тут - початкові значення.
     * scale: alp - КІ за Алпатовим 100·b/a у %, goe - за Гетце a/b. ДЗ - частка крил з позитивним / негативним зміщенням, %.
     * near - підвиди міжнародної класифікації, з якими методика 09 (1.5.2) повʼязує расу; підказка зʼявляється, коли проба до них близька.
     */
    public const UA_NORMS_DEFAULT = [
        'races' => [
            ['id' => 'steppe', 'group' => 'ua', 'name' => 'українська степова', 'near' => ['macedonica']],
            ['id' => 'carp',   'group' => 'ua', 'name' => 'карпатська',         'near' => ['carnica']],
            ['id' => 'polis',  'group' => 'ua', 'name' => 'поліська',           'near' => ['mellifera']],
            // Міжнародні підвиди: довідкові значення з методики 09, додаток Е (лише те, що там є).
            ['id' => 'carnica',    'group' => 'intl', 'name' => 'A. m. carnica',    'near' => ['carnica']],
            ['id' => 'macedonica', 'group' => 'intl', 'name' => 'A. m. macedonica', 'near' => ['macedonica']],
            ['id' => 'ligustica',  'group' => 'intl', 'name' => 'A. m. ligustica',  'near' => ['ligustica']],
            ['id' => 'caucasica',  'group' => 'intl', 'name' => 'A. m. caucasica',  'near' => ['caucasia']],
            ['id' => 'mellifera',  'group' => 'intl', 'name' => 'A. m. mellifera',  'near' => ['mellifera']],
        ],
        'sources' => [
            ['name' => 'наказ № 234/2015', 'cite' => 'Технологічні вимоги до проведення селекційно-племінної роботи в галузі бджільництва: наказ Мінагрополітики України від 19.06.2015 № 234. https://zakon.rada.gov.ua/laws/show/z0810-15', 'enabled' => true, 'scale' => 'alp', 'ranges' => [
                'steppe' => ['ci_min' => 55, 'ci_max' => 60, 'pos_min' => 80],
                'carp'   => ['ci_min' => 45, 'ci_max' => 50, 'pos_min' => 80],
                'polis'  => ['ci_min' => 60, 'ci_max' => 65, 'neg_min' => 100]]],
            ['name' => 'монографія 2021', 'cite' => 'Бджільництво України: монографія / ННЦ «Ін-т бджільництва ім. П. І. Прокоповича»; за ред. В. О. Постоєнка. Київ: Ліра-К, 2021. С. 8, 82–98, 155–171.', 'enabled' => true, 'scale' => 'alp', 'ranges' => [
                'steppe' => ['ci_min' => 40, 'ci_max' => 45, 'pos_min' => 80, 'neg_max' => 10],
                'carp'   => ['ci_min' => 37, 'ci_max' => 43, 'pos_min' => 80, 'neg_max' => 5],
                'polis'  => ['ci_min' => 54, 'ci_max' => 67, 'pos_max' => 0, 'neg_min' => 100]]],
            ['name' => 'чинна методика', 'cite' => 'Поліщук В. П., Головецький І. І., Метлицька О. І., Скрипник В. В. Методичні рекомендації з оцінювання чистопородності бджіл та створення внутрішньопородного типу. Київ, 2009. С. 4–6.', 'enabled' => true, 'scale' => 'goe', 'ranges' => [
                'steppe' => ['ci_min' => 2.2, 'ci_max' => 2.5, 'pos_min' => 70, 'pos_max' => 90],
                'carp'   => ['ci_min' => 2.4, 'ci_max' => 2.6, 'pos_min' => 80],
                'polis'  => ['ci_min' => 1.4, 'ci_max' => 1.9, 'neg_min' => 85]]],
            // Ruttner 1988 [2] через Tofilski [67]: середнє ± SD КІ за Гетце для робочих бджіл (09, табл. Е.1); межі = середнє ± 1 SD.
            ['name' => 'Ruttner 1988, середнє ± SD (09, табл. Е.1)', 'cite' => 'Ruttner F. Biogeography and taxonomy of honeybees. Springer, 1988. https://doi.org/10.1007/978-3-642-72649-1; значення за Tofilski A. Cubital index, https://honeybee.drawwing.org/book/cubital-index', 'enabled' => true, 'scale' => 'goe', 'ranges' => [
                'carnica'    => ['ci_min' => 2.17, 'ci_max' => 3.01],
                'macedonica' => ['ci_min' => 2.18, 'ci_max' => 3.00],
                'ligustica'  => ['ci_min' => 2.14, 'ci_max' => 2.96],
                'caucasica'  => ['ci_min' => 1.85, 'ci_max' => 2.47],
                'mellifera'  => ['ci_min' => 1.56, 'ci_max' => 2.12]]],
            // Племінні стандарти карніки (09, табл. Е.2): Deutscher Imkerbund 2021 [40]: середнє > 2,5; Словенія 2005 [49]: 2,4–3,0.
            ['name' => 'Стандарт карніки, Deutscher Imkerbund 2021 (09, Е.2)', 'cite' => 'Richtlinien für das Zuchtwesen des Deutschen Imkerbundes e. V., Stand 17.06.2021. https://deutscherimkerbund.de/wp-content/uploads/2024/11/zuchtrichtlinien-stand-juni-2021.pdf', 'enabled' => true, 'scale' => 'goe', 'ranges' => [
                'carnica' => ['ci_min' => 2.5]]],
            ['name' => 'Стандарт карніки, Словенія 2005 (09, Е.2)', 'cite' => 'Rejski program za kranjsko čebelo (Apis mellifera carnica). Čebelarska zveza Slovenije, Kmetijski inštitut Slovenije, 2005. https://czs.si/wp-content/uploads/2025/11/REJSKI20PROGRAM.pdf', 'enabled' => true, 'scale' => 'goe', 'ranges' => [
                'carnica' => ['ci_min' => 2.4, 'ci_max' => 3.0]]],
            // Сіра гірська кавказька за методичними рекомендаціями 2014 [4] (09, табл. Е.4): КІ 1,8–2,0; ДЗ позитивне у 3–5 %.
            ['name' => 'Методичні рекомендації 2014, кавказька (09, Е.4)', 'cite' => 'Метлицька О. І., Поліщук В. П., Головецький І. І., Палькіна М. Д. Методичні рекомендації з морфо-генетичної ідентифікації українських бджіл. Полтава, 2014. 30 с.', 'enabled' => true, 'scale' => 'goe', 'ranges' => [
                'caucasica' => ['ci_min' => 1.8, 'ci_max' => 2.0, 'pos_min' => 3, 'pos_max' => 5]]],
        ],
    ];
    public const UA_NORM_FIELDS = ['ci_min', 'ci_max', 'pos_min', 'pos_max', 'neg_min', 'neg_max'];

    public static function uaNorms(): array
    {
        $raw = self::all()['ua_norms'] ?? '';
        $j = $raw !== '' ? json_decode($raw, true) : null;
        return is_array($j) && isset($j['races'], $j['sources']) ? $j : self::UA_NORMS_DEFAULT;
    }

    /** Перевіряє й очищує норми з адмінки; кидає InvalidArgumentException з поясненням. */
    public static function cleanUaNorms($in): array
    {
        if (!is_array($in) || !isset($in['races'], $in['sources']) || !is_array($in['races']) || !is_array($in['sources']))
            throw new InvalidArgumentException('Норми: потрібні раси й джерела.');
        $races = []; $ids = [];
        foreach ($in['races'] as $r) {
            $id = preg_replace('/[^a-z0-9_]/', '', strtolower((string)($r['id'] ?? '')));
            $name = trim((string)($r['name'] ?? ''));
            if ($name === '') continue;
            if ($id === '' || isset($ids[$id])) $id = 'r' . (count($ids) + 1);
            $near = array_values(array_filter(array_map(fn($x) => preg_replace('/[^a-z]/', '', strtolower(trim((string)$x))), (array)($r['near'] ?? []))));
            $races[] = ['id' => $id, 'group' => ($r['group'] ?? '') === 'intl' ? 'intl' : 'ua', 'name' => mb_substr($name, 0, 80), 'near' => $near];
            $ids[$id] = true;
        }
        if (!$races) throw new InvalidArgumentException('Норми: потрібна хоча б одна раса.');
        $sources = [];
        foreach ($in['sources'] as $s) {
            $name = trim((string)($s['name'] ?? ''));
            if ($name === '') continue;
            $scale = ($s['scale'] ?? '') === 'goe' ? 'goe' : 'alp';
            $ranges = [];
            foreach ($ids as $id => $_) {
                $r = $s['ranges'][$id] ?? [];
                $o = [];
                foreach (self::UA_NORM_FIELDS as $f) {
                    $v = $r[$f] ?? '';
                    if ($v === '' || $v === null) continue;
                    if (!is_numeric($v)) throw new InvalidArgumentException('«' . $name . '»: ' . $f . ' має бути числом.');
                    $o[$f] = (float)$v;
                }
                if (isset($o['ci_min'], $o['ci_max']) && $o['ci_min'] > $o['ci_max'])
                    throw new InvalidArgumentException('«' . $name . '»: нижня межа КІ більша за верхню.');
                if ($o) $ranges[$id] = $o;
            }
            $sources[] = ['name' => mb_substr($name, 0, 120), 'cite' => mb_substr(trim((string)($s['cite'] ?? '')), 0, 600), 'enabled' => !empty($s['enabled']), 'scale' => $scale, 'ranges' => $ranges];
        }
        return ['races' => $races, 'sources' => $sources];
    }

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
