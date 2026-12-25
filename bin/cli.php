<?php
declare(strict_types=1);
/**
 * Службові команди BeeMorf (локально і в cPanel → Terminal):
 *   php bin/cli.php migrate                 створити базу (локально) і таблиці
 *   php bin/cli.php images                  ілюстрації сайту (PNG/JPG в assets) у WebP
 *   php bin/cli.php status                  що є в базі
 *   php bin/cli.php users                   список користувачів
 *   php bin/cli.php grant <пошта> <роль>    роль: amateur | pro | expert | admin
 *                                           (якщо людини ще немає, вона додається і отримає роль при першому вході через Google)
 *   php bin/cli.php login-link <пошта>      одноразове посилання входу на 15 хв
 *   php bin/cli.php verdict-diff            які проби отримають інший підсумок за поточними правилами (лише читає)
 *   php bin/cli.php recompute               перерахувати індекси всіх крил і середні проб із сирих точок
 *                                           (після зміни формул чи норм; сирі дані не змінюються)
 *                                           (поки Google не налаштовано, або для аварійного доступу)
 */
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
define('BEEMORF_ROOT', dirname(__DIR__));
require BEEMORF_ROOT . '/app/Core/bootstrap.php';

$cmd = $argv[1] ?? 'help';
try {
    switch ($cmd) {
        case 'migrate':
            if (cfg('env') === 'dev' && !DB::ensureDatabase()) {
                exit("Не вдалося створити базу «" . cfg('db.database') . "». Чи запущено MySQL у XAMPP?\n");
            }
            Schema::createAll();
            Schema::upgrade();
            echo "Таблиці створено/оновлено, схема " . Schema::VERSION . ", база " . cfg('db.database') . "\n";
            break;

        case 'images':
            // Ілюстрації сайту в WebP (як у Медоїжці): PNG/JPG з assets → .webp поруч. Запускається й під час деплою.
            foreach (Images::optimizeSite(BEEMORF_ROOT) as [$f, $was, $now])
                printf("%s: %d КБ → %d КБ WebP\n", $f, $was / 1024, $now / 1024);
            echo "Готово.\n";
            break;
        case 'status':
            foreach (['users', 'apiaries', 'colonies', 'samples', 'wings', 'bee_traits', 'dna_samples'] as $t) {
                printf("  %-12s %d\n", $t, DB::val("SELECT COUNT(*) FROM `$t`"));
            }
            echo '  Google OAuth: ' . (GoogleAuth::configured() ? 'налаштовано' : 'НЕ налаштовано') . "\n";
            break;

        case 'users':
            foreach (DB::all('SELECT id, email, role, blocked, last_login_at FROM users ORDER BY id') as $u) {
                printf("  %4d  %-40s %-8s %s%s\n", $u['id'], $u['email'], $u['role'], $u['last_login_at'] ?? '-', $u['blocked'] ? '  ЗАБЛОКОВАНО' : '');
            }
            break;

        case 'grant':
            $email = mb_strtolower(trim($argv[2] ?? ''));
            $role = $argv[3] ?? 'admin';
            if (!filter_var($email, FILTER_VALIDATE_EMAIL) || !in_array($role, Auth::ROLES, true)) exit("Використання: grant <пошта> <amateur|pro|scientist|expert|admin>\n");
            $id = DB::val('SELECT id FROM users WHERE email = ?', [$email]);
            if ($id) DB::update('users', ['role' => $role, 'ui_mode' => $role === 'amateur' ? 'simple' : 'full'], 'id = ?', [$id]);
            else $id = DB::insert('users', ['email' => $email, 'role' => $role, 'ui_mode' => $role === 'amateur' ? 'simple' : 'full', 'created_at' => now()]);
            echo "$email → $role (id $id)\n";
            break;

        case 'verdict-diff':
            // Лише читає: у яких проб збережений підсумок (summary_cache) відрізняється від порахованого зараз.
            // Запускати перед оновленням, що змінює правила висновку; нічого не записує.
            $nd = 0;
            foreach (DB::all('SELECT id, code, summary_cache, morph_manual FROM samples ORDER BY id') as $s) {
                $old = json_decode((string)($s['summary_cache'] ?? ''), true);
                if (!is_array($old) || !isset($old['verdict'])) continue;
                $new = Morph::forSample(Forms::sampleSheets((int)$s['id']), json_decode((string)($s['morph_manual'] ?? ''), true) ?: []);
                $sig = function ($v) { $o = []; foreach ($v as $src) foreach ($src['races'] as $r) $o[] = $src['name'] . '|' . $r['id'] . ':' . $r['k'] . '/' . $r['n']; return $o; };
                $a = $sig($old['verdict']); $b = $sig($new['verdict']);
                if ($a === $b) continue;
                $nd++;
                echo ($s['code'] ?: '#' . $s['id']) . ': ' . implode(', ', array_slice(array_diff($a, $b), 0, 6)) . "  →  " . implode(', ', array_slice(array_diff($b, $a), 0, 6)) . "\n";
            }
            echo "Проб зі зміненим підсумком: $nd\n";
            break;
        case 'recompute':
            // Сирі дані (точки, розміри, масштаб) - джерело правди. Усе похідне в wings і summary_cache - лише кеш.
            $n = 0; $last = 0;
            do {
                $rows = DB::all('SELECT id, landmarks, px_per_mm, aspect_fix FROM wings WHERE id > ? AND landmarks IS NOT NULL ORDER BY id LIMIT 1000', [$last]);
                foreach ($rows as $w) {
                    $last = (int)$w['id'];
                    $lm = json_decode((string)$w['landmarks'], true);
                    if (!Wing::valid($lm)) continue;
                    DB::update('wings', Wing::compute($lm, $w['px_per_mm'] !== null ? (float)$w['px_per_mm'] : null, $w['aspect_fix']), 'id = ?', [$w['id']]);
                    $n++;
                }
            } while ($rows);
            DB::query('UPDATE samples SET summary_cache = NULL');
            DB::query('DELETE FROM stats_daily WHERE day < CURDATE()');
            echo "Перераховано крил: $n. Середні проб і підсумки статистики порахуються заново при відкритті.\n";
            break;

        case 'login-link':
            $email = mb_strtolower(trim($argv[2] ?? ''));
            $id = DB::val('SELECT id FROM users WHERE email = ?', [$email]);
            if (!$id) exit("Немає користувача $email. Спершу: php bin/cli.php grant $email admin\n");
            $base = rtrim((string)($argv[3] ?? (cfg('env') === 'dev' ? 'http://localhost/beemorf' : cfg('public_url'))), '/');
            echo $base . '/auth/token/' . Auth::makeLoginToken((int)$id) . "\n(діє 15 хвилин, один раз)\n";
            break;

        default:
            echo preg_replace('/^.*?\*\s?/m', '', explode('*/', explode('/**', file_get_contents(__FILE__))[1])[0]);
    }
} catch (PDOException $e) {
    exit('Помилка бази: ' . $e->getMessage() . "\nЧи запущено MySQL і чи правильні доступи в config.local.php?\n");
}
