<?php
declare(strict_types=1);

/**
 * Тестовий режим «Спробувати як…» для адміністратора.
 *
 * Справжня роль адміністратора в базі не змінюється. Сесія переходить на окрему тестову особу з потрібною роллю
 * (users.is_test = 1): так правила ролей діють по-справжньому, зокрема «ніхто не підтверджує власну роботу».
 * Тестові особи не входять через Google, не показуються в списку людей і статистиці, бачать лише тестові дані
 * (Auth::sameWorld / worldSql), листів не отримують. Увімкнути може лише справжній адміністратор (перевіряє сервер).
 */
class Test
{
    public const ROLES = ['amateur', 'pro', 'scientist', 'expert'];
    public const NAMES = ['amateur' => 'Тестовий клієнт', 'pro' => 'Тестовий селекціонер', 'scientist' => 'Тестовий науковець', 'expert' => 'Тестовий керівник'];

    private static function admin(): array
    {
        $r = Auth::real() ?? api_error('Потрібно увійти.', 401);
        if ($r['role'] !== 'admin' || (int)$r['is_test'] === 1) api_error('Тестовий режим лише для адміністратора.', 403);
        return $r;
    }

    /** Тестова особа з роллю (створюється один раз). Роль повертаємо, якщо її хтось змінив. */
    private static function persona(string $role): int
    {
        $email = 'test-' . $role . '@beemorf.invalid';
        $id = (int)DB::val('SELECT id FROM users WHERE email = ? AND is_test = 1', [$email]);
        if ($id) {
            DB::update('users', ['role' => $role, 'blocked' => 0, 'access' => 'approved', 'name' => self::NAMES[$role]], 'id = ?', [$id]);
            return $id;
        }
        if (DB::val('SELECT id FROM users WHERE email = ?', [$email])) throw new RuntimeException('Адреса тестової особи зайнята.');
        return DB::insert('users', ['email' => $email, 'name' => self::NAMES[$role], 'role' => $role, 'access' => 'approved',
            'is_test' => 1, 'ui_mode' => $role === 'amateur' ? 'simple' : 'full', 'created_at' => now()]);
    }

    public static function enter(): void
    {
        $r = self::admin();
        $role = (string)(input()['role'] ?? '');
        if (!in_array($role, self::ROLES, true)) throw new InvalidArgumentException('Невідома роль.');
        $id = self::persona($role);
        if (in_array($role, ['amateur', 'pro'], true)) self::demo($id, $role);
        Auth::enterTest($id);
        Api::audit('test.enter', 'user:' . $id, 'тестовий режим: ' . Auth::roleName($role));
        json_response(['ok' => true]);
    }

    public static function leave(): void
    {
        self::admin();
        if (Auth::testMode()) Api::audit('test.exit', null, 'вийшов з тестового режиму');
        Auth::exitTest();
        json_response(['ok' => true]);
    }

    /** Готова проба з 10 демо-крилами (точки еталонного крила з методичних рекомендацій, з невеликим розкидом). */
    private static function demo(int $uid, string $role): void
    {
        if (DB::val('SELECT 1 FROM samples WHERE user_id = ? LIMIT 1', [$uid])) return;
        $ap = DB::insert('apiaries', ['user_id' => $uid, 'name' => 'Тестова пасіка', 'region' => 'Київська', 'created_at' => now()]);
        $col = DB::insert('colonies', ['apiary_id' => $ap, 'user_id' => $uid, 'code' => 'Т-1', 'breed_declared' => 'карпатська',
            'queen_name' => 'Тестова матка', 'queen_year' => (int)date('Y') - 1, 'created_at' => now()]);
        $sid = DB::insert('samples', ['colony_id' => $col, 'user_id' => $uid, 'code' => 'TEST-' . date('Y') . '-T1-1',
            'purpose' => $role === 'pro' ? 'P' : 'O', 'date' => date('Y-m-d'), 'created_at' => now()]);
        $lm = [[213,137],[234,138],[289,59],[281,116],[289,198],[359,53],[408,23],[388,46],[434,78],[404,101],
               [447,133],[452,176],[467,208],[482,30],[521,68],[601,104],[640,105],[648,134],[89,68]];
        for ($b = 1; $b <= 10; $b++) {
            $p = [];
            foreach ($lm as $i => [$x, $y]) $p[] = [$x + (($b * 7 + $i * 3) % 9) - 4, $y + (($b * 5 + $i * 11) % 9) - 4];
            $sha = hash('sha256', "beemorf-demo-$uid-$b");
            DB::insert('wings', ['sample_id' => $sid, 'user_id' => $uid, 'bee_no' => $b, 'side' => 'R',
                'file_name' => sprintf('TEST-demo-%03d-R.jpg', $b), 'orig_name' => 'демо-крило', 'mime' => 'image/jpeg',
                'width' => 700, 'height' => 260, 'sha256' => $sha, 'px_per_mm' => 94.488, 'landmarks' => json_encode($p),
                'status' => 'marked', 'lm_at' => gmdate('Y-m-d H:i:s'), 'created_at' => now()] + Wing::compute($p, 94.488));
        }
    }

    /** Ідентифікатори тестових осіб (для очищення). */
    public static function ids(): array
    {
        return array_map('intval', array_column(DB::all('SELECT id FROM users WHERE is_test = 1'), 'id'));
    }
}
