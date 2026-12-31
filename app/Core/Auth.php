<?php
declare(strict_types=1);

/**
 * Облікові записи й ролі (концепція, розд. 3). Вхід лише через Google, паролів немає.
 *   гість    - без входу: розрахунок свого фото в браузері, нічого не зберігається;
 *   amateur   - Користувач / User: пасіки, сім'ї, проби, крила; простий інтерфейс;
 *   pro       - Селекціонер / Breeder: повний протокол (класичні ознаки, проби P), подання в базу;
 *   scientist - Науковець / Researcher: як селекціонер для своїх даних, плюс виконує призначені йому замовлення висновку
 *               (міряє, готує висновок); не підтверджує і не бачить чужих проб поза замовленнями;
 *   expert    - Керівник / Supervisor: бачить подані проби всіх, перевіряє точки, підтверджує або повертає з поясненням,
 *               приймає проби до еталонної бази (код 'expert' лишився з перших версій);
 *   admin     - Адміністратор / Administrator: усе, плюс меню «Адміністрування».
 */
class Auth
{
    public const ROLES = ['amateur', 'pro', 'scientist', 'expert', 'admin'];
    // Видимі назви ролей: лише тут (сайт бере їх з /me і /admin/users). Внутрішні коди не змінюються.
    public const ROLE_NAMES = ['amateur' => 'Користувач', 'pro' => 'Pro', 'scientist' => 'Науковець', 'expert' => 'Керівник', 'admin' => 'Адміністратор'];
    public const ROLE_NAMES_EN = ['amateur' => 'User', 'pro' => 'Breeder', 'scientist' => 'Researcher', 'expert' => 'Supervisor', 'admin' => 'Administrator'];
    /** Одне речення: що ця роль може (адмінка, біля вибору ролі). */
    public const ROLE_HELP = [
        'amateur'   => 'Базова версія: фото крил, результат і свій кабінет (пасіки, сімʼї, проби).',
        'pro'       => 'Усе, що Користувач, плюс те, що в Налаштуваннях позначено «Лише в Pro» (ознаки тіла, хоботок, висновок, бланки, вивантаження).',
        'scientist' => 'Як Pro для своїх даних, плюс робота лабораторії: бачить замовлення, приймає зразки, бере й виконує дослідження. Що саме - у «Права ролей».',
        'expert'    => 'Бачить подані проби всіх, підтверджує або повертає з поясненням, приймає проби до еталонної бази, видає результати. Може й сам виконувати дослідження; тоді підтверджує інший.',
        'admin'     => 'Усе на сайті: люди, доступи, налаштування, норми рас. Може й сам виконувати дослідження; тоді підтверджує інший.',
    ];
    /** Хто працює з чужими даними (строки сесії коротші, доступ під час закритого тесту завжди). */
    public const STAFF = ['scientist', 'expert', 'admin'];
    /** Повний протокол для своїх даних: проби P, подання в базу. */
    public const FULL = ['pro', 'scientist', 'expert', 'admin'];
    /** 1.45.2 (Євген, 30.12): ролі, яких не пропонуємо при виборі. З коду й бази не видаляємо, щоб можна було повернути. */
    public const HIDDEN = [];   // 1.50.0: «Селекціонер» = розширена версія, знову доступний
    public static function roleName(string $role, string $lang = 'uk'): string
    {
        return ($lang === 'en' ? self::ROLE_NAMES_EN : self::ROLE_NAMES)[$role] ?? $role;
    }
    private static ?array $user = null;
    /** Людина, що справді увійшла. У тестовому режимі $user - тестова особа, а $real - адміністратор. */
    private static ?array $real = null;
    private static bool $loaded = false;
    /** Сесію щойно закрито за строком: фронтенд покаже пояснення замість мовчазного виходу */
    public static bool $expiredNow = false;

    /*
     * Строк сесії, як у Медоїжці. Дві межі про різне: перерва (idle) закриває забутий
     * відкритий кабінет, загальний строк (absolute) обмежує вкрадену куку, навіть якщо
     * нею користуються постійно. Науковець, керівник і адмін бачать чужі дані й змінюють налаштування,
     * тому їм строки коротші. Роль береться з бази на кожному запиті, тож зниження ролі
     * чи блокування діють одразу, а не після перезаходу.
     */
    private const IDLE = 8 * 3600;
    private const ABSOLUTE = 30 * 86400;
    private const STAFF_IDLE = 3600;
    private const STAFF_ABSOLUTE = 12 * 3600;

    private static function expired(array $u): bool
    {
        $now = time();
        $started = (int)($_SESSION['auth_started'] ?? 0);
        $seen = (int)($_SESSION['auth_seen'] ?? 0);
        if ($started === 0) { $_SESSION['auth_started'] = $_SESSION['auth_seen'] = $now; return false; }
        $staff = in_array($u['role'], self::STAFF, true);
        if ($now - $seen > ($staff ? self::STAFF_IDLE : self::IDLE)) return true;
        if ($now - $started > ($staff ? self::STAFF_ABSOLUTE : self::ABSOLUTE)) return true;
        $_SESSION['auth_seen'] = $now;
        return false;
    }

    public static function user(): ?array
    {
        if (self::$loaded) return self::$user;
        self::$loaded = true;
        Security::session();
        $id = (int)($_SESSION['uid'] ?? 0);
        if ($id > 0) {
            // Тестова особа (is_test = 1) увійти сама не може: лише через режим адміністратора нижче.
            self::$user = DB::row('SELECT ' . self::COLS . ' FROM users WHERE id = ? AND blocked = 0 AND is_test = 0', [$id]);
            if (!self::$user) unset($_SESSION['uid']);
            elseif (self::expired(self::$user)) { self::logout(); self::$expiredNow = true; }
        }
        self::$real = self::$user;
        // Тестовий режим «Спробувати як…»: роль у базі не змінюється. Перевіряємо на кожному запиті,
        // що в сесії справжній адміністратор, а особа справді тестова; інакше режим знімаємо.
        if (self::$user && !empty($_SESSION['test_as'])) {
            $p = self::$user['role'] === 'admin'
                ? DB::row('SELECT ' . self::COLS . " FROM users WHERE id = ? AND is_test = 1 AND blocked = 0 AND role <> 'admin'", [(int)$_SESSION['test_as']])
                : null;
            if ($p) self::$user = $p; else unset($_SESSION['test_as']);
        }
        return self::$user;
    }

    private const COLS = 'id, email, name, position, picture, role, access, access_note, access_requested_at, access_rejected_at, ext_requested_at, ext_rejected_at, ui_mode, created_at, is_test';

    /** Хто справді увійшов (у тестовому режимі - адміністратор, не тестова особа). */
    public static function real(): ?array { self::user(); return self::$real; }
    public static function testMode(): bool { $u = self::user(); return $u !== null && (int)$u['is_test'] === 1; }
    /** Чи належить запис людині з того самого «світу»: тестові особи бачать лише тестові дані, справжні люди - лише справжні. */
    public static function sameWorld(int $ownerId): bool
    {
        return (int)DB::val('SELECT is_test FROM users WHERE id = ?', [$ownerId]) === (self::testMode() ? 1 : 0);
    }
    /** SQL-умова для того самого: $col - стовпець з id власника. */
    public static function worldSql(string $col): string
    {
        return "$col IN (SELECT id FROM users WHERE is_test = " . (self::testMode() ? 1 : 0) . ')';
    }
    public static function enterTest(int $personaId): void { $_SESSION['test_as'] = $personaId; self::$loaded = false; }
    public static function exitTest(): void { unset($_SESSION['test_as']); self::$loaded = false; }

    public static function require(): array
    {
        return self::user() ?? api_error(self::$expiredNow
            ? 'Сесію закрито через перерву в роботі або закінчення строку входу. Увійдіть ще раз.'
            : 'Потрібно увійти.', 401);
    }

    public static function is(string ...$roles): bool
    {
        $u = self::user();
        return $u !== null && in_array($u['role'], $roles, true);
    }

    /** Закритий тест (налаштування closed_test): інструменти лише для схвалених. */
    public static function closed(): bool { return Settings::get('closed_test') === '1'; }
    /** Під час закритого тесту гість може перевірити одне крило (налаштування guest_single). */
    /** 1.50.0: кожен, хто увійшов через Google, одразу має базову версію (налаштування auto_basic). */
    public static function autoBasic(): bool { return Settings::get('auto_basic') !== '0'; }
    public static function guestSingle(): bool { return self::closed() && Settings::get('guest_single') === '1'; }

    /** Чи можна користуватися інструментами. Науковець, керівник і адмін мають доступ завжди. */
    public static function hasAccess(): bool
    {
        if (!self::closed()) return true;
        $u = self::user();
        if ($u !== null && self::autoBasic() && $u['access'] !== 'rejected') return true;   // 1.50.0: базова версія всім, хто увійшов
        return $u !== null && ($u['access'] === 'approved' || in_array($u['role'], self::STAFF, true));
    }

    public static function requireAccess(): void
    {
        if (self::hasAccess()) return;
        $u = self::user();
        api_error(!$u ? (self::autoBasic() ? 'Увійдіть через Google.' : 'Увійдіть через Google і надішліть запит на доступ.')
            : ($u['access'] === 'rejected' ? 'Запит на доступ відхилено.' : 'Доступ відкриється, щойно адміністратор схвалить ваш запит.'), 403);
    }

    /** Керівник (код expert) або адмін: рецензії, підтвердження, еталонна база. */
    public static function isExpert(): bool { return self::is('expert', 'admin'); }
    public static function isFull(): bool { return self::is(...self::FULL); }
    public static function isAdmin(): bool { return self::is('admin'); }

    public static function startSession(int $userId): void
    {
        Security::session();
        session_regenerate_id(true);
        $_SESSION['uid'] = $userId;
        unset($_SESSION['test_as']);
        $_SESSION['auth_started'] = $_SESSION['auth_seen'] = time();
        unset($_SESSION['csrf']);
        DB::update('users', ['last_login_at' => now()], 'id = ?', [$userId]);
        // Вхід - у журнал для перевірки (1.32.0): лише хто й коли, без токенів і адреси. 1.45.0: і редакція умов, прийнятих при вході.
        try { DB::insert('audit_log', ['user_id' => $userId, 'action' => 'login', 'target' => null, 'details' => json_encode(['terms' => Seo::TERMS_V]), 'created_at' => now()]); } catch (Throwable $e) { error_log('login audit: ' . $e->getMessage()); }
        self::$loaded = false;
    }

    /**
     * Вхід за профілем Google. Повертає id або текст відмови.
     * Шукаємо спершу за google_sub (незмінний id Google), потім за поштою:
     * так адміністратор може заздалегідь додати людину за поштою й дати їй роль.
     */
    public static function fromGoogle(array $p): int|string
    {
        $u = DB::row('SELECT * FROM users WHERE google_sub = ?', [$p['sub']])
          ?? DB::row('SELECT * FROM users WHERE email = ? AND google_sub IS NULL', [$p['email']]);
        if ($u) {
            if ($u['blocked']) return 'Доступ для цього облікового запису закрито.';
            if (!empty($u['is_test'])) return 'Це тестовий обліковий запис, через Google у нього не увійти.';
            DB::update('users', ['google_sub' => $p['sub'], 'email' => $p['email'],
                                 'name' => $u['name'] ?: $p['name'], 'picture' => $p['picture']], 'id = ?', [$u['id']]);
            $id = (int)$u['id'];
        } else {
            // У закритому тесті нового користувача створюємо завжди, але з доступом 'pending': так він може надіслати запит.
            if (Settings::get('open_registration') !== '1' && !self::closed()) return 'Реєстрацію нових користувачів зараз закрито.';
            $role = 'amateur';   // 1.45.2: нові люди - завжди «Користувач» («Селекціонер» прихований)
            $id = DB::insert('users', [
                'email' => $p['email'], 'google_sub' => $p['sub'], 'name' => $p['name'], 'picture' => $p['picture'],
                'role' => $role, 'access' => self::closed() && !self::autoBasic() ? 'pending' : 'approved',
                // Вхід у закритому тесті - це вже запит: адмін бачить його одразу, навіть якщо людина не натисне «Попросити доступ».
                'access_requested_at' => self::closed() && !self::autoBasic() ? now() : null, 'ui_mode' => $role === 'pro' ? 'full' : 'simple', 'created_at' => now(),
            ]);
        }
        if (!$u && self::closed() && !self::autoBasic() && !in_array($p['email'], array_map('mb_strtolower', (array)cfg('admin_emails', [])), true)) {
            Mailer::accessRequest(['id' => $id, 'name' => $p['name'], 'email' => $p['email']]);
        }
        // Перший адміністратор: пошти з config.local.php → admin_emails.
        if (in_array($p['email'], array_map('mb_strtolower', (array)cfg('admin_emails', [])), true)) {
            DB::update('users', ['role' => 'admin', 'ui_mode' => 'full'], 'id = ? AND role <> ?', [$id, 'admin']);
            DB::update('users', ['access' => 'approved'], 'id = ?', [$id]);
        }
        return $id;
    }

    /** Одноразове посилання входу, яке видає лише консоль сервера. */
    public static function makeLoginToken(int $userId, int $minutes = 15): string
    {
        $token = bin2hex(random_bytes(24));
        DB::query('DELETE FROM login_tokens WHERE expires_at < NOW()');
        DB::insert('login_tokens', ['token_hash' => hash('sha256', $token), 'user_id' => $userId,
                                    'expires_at' => date('Y-m-d H:i:s', time() + $minutes * 60)]);
        return $token;
    }

    public static function useLoginToken(string $token): ?int
    {
        if (!preg_match('/^[a-f0-9]{48}$/', $token)) return null;
        $h = hash('sha256', $token);
        $row = DB::row('SELECT user_id FROM login_tokens WHERE token_hash = ? AND expires_at >= NOW()', [$h]);
        DB::query('DELETE FROM login_tokens WHERE token_hash = ?', [$h]);
        return $row ? (int)$row['user_id'] : null;
    }

    public static function logout(): void
    {
        Security::session();
        $_SESSION = [];
        session_regenerate_id(true);
        self::$user = null;
        self::$loaded = true;
    }
}
