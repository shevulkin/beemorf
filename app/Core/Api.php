<?php
declare(strict_types=1);

/**
 * JSON API. Маршрути описано в одному масиві, щоб їх було видно цілком
 * (і щоб з нього колись згенерувати опис OpenAPI для публічного API).
 *
 * Права: власник бачить і змінює своє; керівник і адмін бачать подані в базу
 * проби всіх і можуть перевіряти крила; змінювати чужі точки не може ніхто.
 */
class Api
{
    private const ROUTES = [
        ['GET',  '/me',                         'me'],
        ['POST', '/auth/logout',                'logout'],
        ['POST', '/me',                         'meSave'],
        ['POST', '/access/request',             'accessRequest'],

        ['GET',  '/apiaries',                   'apiaries'],
        ['POST', '/apiaries',                   'apiarySave'],
        ['POST', '/apiaries/(\d+)',             'apiarySave'],
        ['POST', '/apiaries/(\d+)/delete',      'apiaryDelete'],

        ['GET',  '/apiaries/(\d+)/colonies',    'colonies'],
        ['POST', '/colonies',                   'colonySave'],
        ['POST', '/colonies/(\d+)',             'colonySave'],
        ['POST', '/colonies/(\d+)/delete',      'colonyDelete'],
        ['POST', '/colonies/(\d+)/queen',       'colonyQueen'],
        ['GET',  '/colonies/(\d+)/analytics',   'colonyAnalytics'],
        ['GET',  '/analytics/colonies',         'familiesOverview'],

        ['GET',  '/colonies/(\d+)/samples',     'samples'],
        ['POST', '/samples',                    'sampleSave'],
        ['GET',  '/samples/(\d+)',              'sample'],
        ['POST', '/samples/(\d+)',              'sampleSave'],
        ['POST', '/samples/(\d+)/delete',       'sampleDelete'],
        ['POST', '/samples/(\d+)/submit',       'sampleSubmit'],
        ['POST', '/samples/(\d+)/review',       'sampleReview'],
        ['POST', '/samples/(\d+)/traits',       'traitsSave'],
        ['GET',  '/samples/(\d+)/export\.tps',  'exportTps'],
        ['GET',  '/samples/(\d+)/coords\.csv',  'exportCoords'],
        ['GET',  '/samples/(\d+)/sheets',       'sheets'],
        ['POST', '/samples/(\d+)/conclusion',   'conclusionSave'],
        ['POST', '/samples/(\d+)/morph',        'morphSave'],
        ['POST', '/samples/(\d+)/dna',          'dnaSave'],
        ['POST', '/samples/(\d+)/dna/delete',   'dnaDelete'],
        ['GET',  '/forms',                      'forms'],

        ['POST', '/samples/(\d+)/wings',        'wingUpload'],
        ['GET',  '/wings/(\d+)',                'wing'],
        ['GET',  '/wings/(\d+)/image',          'wingImage'],
        ['GET',  '/wings/(\d+)/thumb',          'wingThumb'],
        ['POST', '/wings/(\d+)',                'wingSave'],
        ['POST', '/wings/(\d+)/check',          'wingCheck'],
        ['POST', '/wings/(\d+)/delete',         'wingDelete'],

        ['GET',  '/review',                     'reviewQueue'],

        ['GET',  '/orders',                     'ordersList'],
        ['POST', '/orders',                     'orderCreate'],
        ['GET',  '/orders/(\d+)',               'orderGet'],
        ['POST', '/orders/(\d+)/assign',        'orderAssign'],
        ['POST', '/orders/(\d+)/release',       'orderRelease'],
        ['POST', '/orders/(\d+)/schedule',      'orderSchedule'],
        ['GET',  '/orders/(\d+)/audit',         'orderAudit'],
        ['POST', '/orders/(\d+)/family/(\d+)/assign', 'orderSampleAssign'],
        ['POST', '/orders/(\d+)/draft',         'orderDraft'],
        ['POST', '/orders/(\d+)/submit',        'orderSubmit'],
        ['POST', '/orders/(\d+)/review',        'orderReview'],
        ['POST', '/orders/(\d+)/issue',         'orderIssue'],
        ['POST', '/orders/(\d+)/revise',        'orderRevise'],
        ['POST', '/orders/(\d+)/cancel',        'orderCancel'],
        ['POST', '/orders/(\d+)/delete',        'orderDelete'],
        ['POST', '/orders/(\d+)/plan',          'orderPlan'],
        ['POST', '/orders/(\d+)/receive',       'orderReceive'],
        ['POST', '/orders/(\d+)/measure',       'orderMeasure'],
        ['POST', '/orders/(\d+)/compare',       'orderCompare'],
        ['POST', '/orders/(\d+)/folder',        'orderFolder'],
        ['POST', '/orders/(\d+)/family',        'orderFamilyAdd'],
        ['POST', '/orders/(\d+)/family/(\d+)/remove', 'orderFamilyRemove'],
        ['POST', '/orders/(\d+)/repeat',        'orderRepeat'],
        ['GET',  '/orders/find',                'orderByCode'],
        ['POST', '/orders/lab',                 'orderLab'],
        ['GET',  '/orders/archive',             'orderArchive'],
        ['GET',  '/orders/lab/clients',         'orderLabClients'],
        ['POST', '/orders/(\d+)/code',          'orderRecode'],
        ['GET',  '/orders/(\d+)/result',        'labResult'],
        ['POST', '/orders/(\d+)/link',          'orderLink'],
        ['POST', '/orders/(\d+)/link/(\d+)/revoke', 'orderLinkRevoke'],
        ['GET',  '/r/([A-Za-z0-9_-]{1,80})',    'resultOpen'],
        ['POST', '/test/enter',                 'testEnter'],
        ['POST', '/test/exit',                  'testExit'],
        ['POST', '/admin/test/clear',           'testClear'],
        ['GET',  '/reports',                    'reports'],

        ['GET',  '/admin/overview',             'adminOverview'],
        ['GET',  '/admin/settings',             'adminSettings'],
        ['POST', '/admin/settings',             'adminSettingsSave'],
        ['GET',  '/admin/norms',                'adminNorms'],
        ['POST', '/admin/norms',                'adminNormsSave'],
        ['GET',  '/admin/users',                'adminUsers'],
        ['GET',  '/admin/perms',                'adminPerms'],
        ['POST', '/admin/perms',                'adminPermsSave'],
        ['POST', '/admin/perms/reset',          'adminPermsReset'],
        ['POST', '/admin/users',                'adminUserAdd'],
        ['POST', '/admin/users/(\d+)',          'adminUserSave'],
        ['POST', '/admin/users/(\d+)/delete',   'adminUserDelete'],
        ['GET',  '/admin/audit',                'adminAudit'],
        ['GET',  '/admin/verdicts',             'adminVerdicts'],
        ['POST', '/admin/verdicts/recompute',   'adminVerdictsRecompute'],
        ['GET',  '/admin/stats',                'adminStats'],
        ['GET',  '/admin/stats/rows',           'adminStatsRows'],
        ['POST', '/admin/stats/clear',          'adminStatsClear'],
        ['POST', '/stats',                      'statsRecord'],
        ['POST', '/raw',                        'rawRecord'],
        ['GET',  '/admin/raw\.csv',             'adminRawCsv'],
        ['GET',  '/training',                   'training'],
        ['GET',  '/admin/training\.csv',        'adminTrainingCsv'],
    ];

    private const OPEN = ['me', 'logout', 'meSave', 'accessRequest', 'testExit', 'resultOpen', 'training'];   // resultOpen: результат за приватним посиланням, клієнт без входу

    public static function dispatch(string $method, string $path): void
    {
        if ($method === 'HEAD') $method = 'GET';
        // 1.45.0: загальний ліміт запитів до API з однієї адреси (3000 на годину - з запасом для пачки фото), проти автоматичного збирання.
        Stats::rateLimit('api', 3000);
        foreach (self::ROUTES as [$m, $re, $fn]) {
            if ($m === $method && preg_match('#^' . $re . '$#', $path, $mm)) {
                array_shift($mm);
                // Закритий тест: без схвалення відкриті лише вхід/вихід, свій профіль і запит на доступ.
                if (!in_array($fn, self::OPEN, true)) Auth::requireAccess();
                if (isset(Tier::ROUTES[$fn])) Tier::require(Tier::ROUTES[$fn]);   // 1.50.0: базова / розширена версія
                if ($method === 'POST') Tier::quota($fn, $mm);   // 1.50.1: обмеження нових записів на людину за добу
                if ($fn === 'resultOpen') { self::resultOpen($mm[0]); return; }   // код посилання - рядок, не число
                if (isset(Trail::WATCH[$fn]) && $method === 'POST') Trail::begin($fn, array_map('intval', $mm));   // «було / стало» для журналу
                self::$fn(...array_map('intval', $mm));
                return;
            }
        }
        api_error('Немає такої адреси API.', 404);
    }

    // ───────────────────────────────────────────── вхід ───

    private static function me(): void
    {
        $u = Auth::user();
        if ($u) { $u['role_name'] = Auth::roleName($u['role']); $u['role_name_en'] = Auth::roleName($u['role'], 'en'); $u['perms'] = Perm::mine($u);
            // «Мої права» в профілі: працівник бачить усю таблицю дій і до кого звертатися; клієнт - лише опис своєї ролі.
            if (in_array($u['role'], Auth::STAFF, true)) {
                $u['perm_list'] = array_map(fn($a) => ['key' => $a, 'name' => Perm::ACTIONS[$a][0]], array_keys(Perm::ACTIONS));
                $u['perm_locked'] = Perm::LOCKED;
                $u['admins'] = array_column(DB::all("SELECT name FROM users WHERE role = 'admin' AND blocked = 0 AND is_test = 0 AND name IS NOT NULL ORDER BY id LIMIT 3"), 'name');
            }
            $u['role_help'] = Auth::ROLE_HELP[$u['role']] ?? ''; }
        $real = Auth::real();
        $test = $u && Auth::testMode() ? ['role' => $u['role'], 'real_name' => $real['name'], 'roles' => array_map(fn($r) => ['role' => $r, 'name' => Auth::roleName($r)], Test::ROLES)] : null;
        $canTest = $real && $real['role'] === 'admin';
        json_response(['ok' => true, 'user' => $u, 'csrf' => Security::token(),
            'expired' => Auth::$expiredNow,
            'closed' => Auth::closed(), 'access' => Auth::hasAccess(), 'guest_single' => Auth::guestSingle(), 'tier' => $u ? Tier::info() : null,
            'access_pending' => Auth::isAdmin() ? (int)DB::val("SELECT COUNT(*) FROM users WHERE (access = 'pending' AND access_requested_at IS NOT NULL OR role = 'amateur' AND ext_requested_at IS NOT NULL AND access <> 'rejected') AND blocked = 0 AND is_test = 0") : 0,
            'google' => GoogleAuth::configured(),
            'test' => $test, 'can_test' => $canTest,
            'notice' => Settings::get('notice'), 'orders_on' => Orders::enabled(),
            'offline_days' => max(0, min(30, (int)(Settings::get('offline_days') ?? '3'))),
            'stats_on' => Settings::get('stats_enabled') !== '0', 'raw_on' => Settings::get('raw_enabled') !== '0',
            'algo_ver' => Wing::algoVersion(), 'norms_ver' => Settings::normsVersion(), 'versions' => Wing::versions(),
            'ua_norms' => Settings::uaNorms(),
            'limits' => ['max_upload_mb' => (int)Settings::get('max_upload_mb'),
                         'p_min_bees' => (int)Settings::get('p_min_bees'),
                         'p_min_wings' => (int)Settings::get('p_min_wings'),
                         'o_min_wings' => (int)Settings::get('o_min_wings'),
                         'hyb_th' => max(0.5, min(0.95, (float)str_replace(',', '.', (string)Settings::get('hyb_th')))),
                         'hyb_min_wings' => max(10, (int)Settings::get('hyb_min_wings'))]]);
    }

    /** Свої налаштування: ім'я і режим інтерфейсу (простий / повний). */
    private static function meSave(): void
    {
        $u = Auth::require();
        $in = input();
        $data = [];
        if (isset($in['ui_mode'])) $data['ui_mode'] = $in['ui_mode'] === 'full' ? 'full' : 'simple';
        if (array_key_exists('name', $in)) $data['name'] = str_in($in, 'name', 190);
        if (array_key_exists('position', $in)) $data['position'] = str_in($in, 'position', 160);   // посада для документів
        if (!$data) json_response(['ok' => true]);
        DB::update('users', $data, 'id = ?', [$u['id']]);
        json_response(['ok' => true]);
    }

    /** Запит на доступ у закритому тесті: коротко хто ви і навіщо. 1.50.0: з доступом - запит на розширену версію. */
    private static function accessRequest(): void
    {
        $u = Auth::require();
        $note = str_in(input(), 'note', 500);
        if (Auth::hasAccess()) {
            if (Tier::isExt($u)) json_response(['ok' => true, 'access' => 'approved', 'ext' => true]);
            $first = empty($u['ext_requested_at']);
            if (!$first) json_response(['ok' => true, 'access' => 'approved', 'ext_requested' => true]);   // поки чекає попередня - повторно не подаємо
            DB::update('users', ['ext_requested_at' => now(), 'ext_note' => $note, 'ext_rejected_at' => null], 'id = ?', [$u['id']]);
            self::audit('access.ext', 'user:' . $u['id'], $u['email']);
            $recent = (int)DB::val("SELECT COUNT(*) FROM audit_log WHERE action = 'mail.sent' AND target = ? AND created_at >= NOW() - INTERVAL 10 MINUTE", ['user:' . $u['id']]);
            if (!$recent && $first) Mailer::accessRequest(['id' => $u['id'], 'name' => $u['name'], 'email' => $u['email'], 'access_note' => 'Заявка на Pro. ' . (string)$note, 'access_rejected_at' => null], false);
            json_response(['ok' => true, 'access' => 'approved', 'ext_requested' => true]);
        }
        $again = $u['access'] === 'rejected'; // відхилений може попросити ще раз: запит знову «чекає», адмін бачить дату відмови
        DB::update('users', ['access' => 'pending', 'access_note' => $note,
                             'access_requested_at' => $again ? now() : ($u['access_requested_at'] ?: now())], 'id = ?', [$u['id']]);
        self::audit($again ? 'access.request.again' : 'access.request', 'user:' . $u['id'], $u['email']);
        // Лист: не частіше одного на 10 хвилин від однієї людини, щоб не засипати пошту. Запит у базі - завжди.
        $recent = (int)DB::val("SELECT COUNT(*) FROM audit_log WHERE action = 'mail.sent' AND target = ? AND created_at >= NOW() - INTERVAL 10 MINUTE", ['user:' . $u['id']]);
        if (!$recent) Mailer::accessRequest(['id' => $u['id'], 'name' => $u['name'], 'email' => $u['email'], 'access_note' => $note,
                                             'access_rejected_at' => $u['access_rejected_at']], !$again && (bool)$u['access_requested_at']);
        json_response(['ok' => true, 'access' => 'pending']);
    }

    private static function logout(): void
    {
        Auth::logout();
        json_response(['ok' => true, 'csrf' => Security::token()]);
    }

    // ─────────────────────────────────────────── пасіки ───

    private static function apiaries(): void
    {
        $u = Auth::require();
        json_response(['ok' => true, 'items' => DB::all(
            'SELECT a.*, (SELECT COUNT(*) FROM colonies c WHERE c.apiary_id = a.id) AS n_colonies
             FROM apiaries a WHERE a.user_id = ? ORDER BY a.name', [$u['id']])]);
    }

    private static function apiarySave(int $id = 0): void
    {
        $u = Auth::require();
        $in = input();
        $data = [
            'name'       => str_in($in, 'name', 190),
            'region'     => str_in($in, 'region', 120),
            'locality'   => str_in($in, 'locality', 190),
            'latitude'   => num_in($in, 'latitude'),
            'longitude'  => num_in($in, 'longitude'),
            'altitude_m' => ($v = num_in($in, 'altitude_m')) === null ? null : (int)$v,
            'migratory'  => in_array($in['migratory'] ?? null, ['yes', 'no'], true) ? $in['migratory'] : null,
            'notes'      => str_in($in, 'notes', 5000),
        ];
        if (!$data['name']) throw new InvalidArgumentException('Вкажіть назву пасіки.');
        if ($data['latitude'] !== null && abs($data['latitude']) > 90) throw new InvalidArgumentException('Широта поза межами.');
        if ($data['longitude'] !== null && abs($data['longitude']) > 180) throw new InvalidArgumentException('Довгота поза межами.');
        if ($id) {
            self::own('apiaries', $id, $u);
            DB::update('apiaries', $data, 'id = ?', [$id]);
        } else {
            $id = DB::insert('apiaries', $data + ['user_id' => $u['id'], 'created_at' => now()]);
        }
        json_response(['ok' => true, 'item' => DB::row('SELECT * FROM apiaries WHERE id = ?', [$id])]);
    }

    private static function apiaryDelete(int $id): void
    {
        $u = Auth::require();
        self::own('apiaries', $id, $u);
        if (Orders::holdsSamples('s.colony_id IN (SELECT id FROM colonies WHERE apiary_id = ?)', [$id])) throw new InvalidArgumentException(self::HELD);
        self::deleteFilesWhere('s.colony_id IN (SELECT id FROM colonies WHERE apiary_id = ?)', [$id]);
        DB::query('DELETE FROM apiaries WHERE id = ?', [$id]);
        RawLog::markDeleted((int)$u['id']);
        json_response(['ok' => true]);
    }

    // ───────────────────────────────────────────── сім'ї ───

    private static function colonies(int $apiaryId): void
    {
        $u = Auth::require();
        $apiary = self::own('apiaries', $apiaryId, $u);
        json_response(['ok' => true, 'apiary' => $apiary, 'items' => DB::all(
            'SELECT c.*, (SELECT COUNT(*) FROM samples s WHERE s.colony_id = c.id) AS n_samples
             FROM colonies c WHERE c.apiary_id = ? ORDER BY c.code', [$apiaryId])]);
    }

    private static function colonySave(int $id = 0): void
    {
        $u = Auth::require();
        $in = input();
        $data = [
            'code'           => str_in($in, 'code', 60),
            'breed_declared' => str_in($in, 'breed_declared', 120),
            'breed_type'     => str_in($in, 'breed_type', 120),
            'breed_type_doc' => str_in($in, 'breed_type_doc', 190),
            'queen_origin'   => str_in($in, 'queen_origin', 120),
            'queen_year'     => ($v = num_in($in, 'queen_year')) === null ? null : (int)$v,
            'queen_beebreed' => str_in($in, 'queen_beebreed', 40),
            'queen_name'     => str_in($in, 'queen_name', 120),
            'queen_since'    => self::dateIn($in, 'queen_since'),
            'notes'          => str_in($in, 'notes', 5000),
        ];
        self::queenIn($in, $data);
        if (!$data['code']) throw new InvalidArgumentException("Вкажіть номер сім'ї.");
        if ($id) {
            self::own('colonies', $id, $u);
            // 1.44.0: поля, яких форма не надіслала (у простому режимі їх не видно), не стираємо.
            $data = self::sent($data, $in, ['queen_name' => 'queen', 'queen_beebreed' => 'queen']);
            DB::update('colonies', $data, 'id = ?', [$id]);
        } else {
            $apiaryId = (int)($in['apiary_id'] ?? 0);
            self::own('apiaries', $apiaryId, $u);
            // Сімʼя, створена без інтернету: якщо на пасіці вже є сімʼя з таким номером (додали з іншого пристрою чи раніше),
            // не створюємо другу мовчки. Людина вирішує: це та сама сімʼя чи інший номер.
            if (SyncOps::active() && empty($in['allow_same_code'])) {
                $norm = fn($v) => mb_strtolower(preg_replace('/[\s№#-]+/u', '', (string)$v));
                foreach (DB::all('SELECT * FROM colonies WHERE apiary_id = ?', [$apiaryId]) as $c)
                    if ($norm($c['code']) === $norm($data['code']))
                        api_error("На пасіці вже є сімʼя № {$c['code']}.", 409, ['code' => 'conflict', 'conflict' => 'colony_code', 'existing' => $c]);
            }
            $id = DB::insert('colonies', $data + ['apiary_id' => $apiaryId, 'user_id' => $u['id'], 'created_at' => now()]);
        }
        json_response(['ok' => true, 'item' => DB::row('SELECT * FROM colonies WHERE id = ?', [$id])]);
    }

    /** Одне поле форми «Матка: імʼя або номер» (queen) розкладаємо на queen_name і queen_beebreed.
     *  Старі клієнти, що шлють поля окремо, працюють як раніше. */
    /** Лише ті поля, які клієнт справді надіслав (alias: поле даних => ключ форми). */
    private static function sent(array $data, array $in, array $alias): array
    {
        return array_filter($data, fn($v, $k) => array_key_exists($k, $in) || (isset($alias[$k]) && array_key_exists($alias[$k], $in)), ARRAY_FILTER_USE_BOTH);
    }

    private static function queenIn(array $in, array &$data): void
    {
        if (!array_key_exists('queen', $in)) return;
        [$data['queen_name'], $data['queen_beebreed']] = Family::splitQueen((string)$in['queen'], !empty($in['queen_bb_off']));
    }

    private static function dateIn(array $in, string $k): ?string
    {
        $d = str_in($in, $k, 10);
        if ($d === null) return null;
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $d) || !strtotime($d)) throw new InvalidArgumentException('Дата у форматі РРРР-ММ-ДД.');
        if ($d > date('Y-m-d', time() + 86400)) throw new InvalidArgumentException('Дата не може бути в майбутньому.');
        return $d;
    }

    /** Нова матка в сімʼї: попередня йде в історію, рахунок бджіл починається заново. */
    private static function colonyQueen(int $id): void
    {
        $u = Auth::require();
        $c = self::own('colonies', $id, $u);
        $in = input();
        $q = ['queen_beebreed' => str_in($in, 'queen_beebreed', 40), 'queen_name' => str_in($in, 'queen_name', 120),
            'queen_year' => ($v = num_in($in, 'queen_year')) === null ? null : (int)$v, 'queen_origin' => str_in($in, 'queen_origin', 120),
            'queen_since' => self::dateIn($in, 'queen_since')];
        self::queenIn($in, $q);
        Family::replaceQueen($c, $q, (int)$u['id']);
        self::audit('colony.queen', 'colony:' . $id);
        json_response(['ok' => true, 'item' => DB::row('SELECT * FROM colonies WHERE id = ?', [$id])]);
    }

    private static function colonyAnalytics(int $id): void
    {
        $u = Auth::require();
        $c = self::own('colonies', $id, $u);
        $a = DB::row('SELECT id, name FROM apiaries WHERE id = ?', [$c['apiary_id']]);
        json_response(['ok' => true, 'colony' => $c, 'apiary' => $a] + Family::colony($c));
    }

    private static function familiesOverview(): void
    {
        $u = Auth::require();
        json_response(['ok' => true, 'items' => Family::overview((int)$u['id']), 'min_bees' => Family::MIN_BEES]);
    }

    private static function colonyDelete(int $id): void
    {
        $u = Auth::require();
        self::own('colonies', $id, $u);
        if (Orders::holdsSamples('s.colony_id = ?', [$id])) throw new InvalidArgumentException(self::HELD);
        self::deleteFilesWhere('s.colony_id = ?', [$id]);
        DB::query('DELETE FROM colonies WHERE id = ?', [$id]);
        RawLog::markDeleted((int)$u['id']);
        json_response(['ok' => true]);
    }

    // ───────────────────────────────────────────── проби ───

    private static function samples(int $colonyId): void
    {
        $u = Auth::require();
        $colony = self::own('colonies', $colonyId, $u);
        $apiary = DB::row('SELECT id, name FROM apiaries WHERE id = ?', [$colony['apiary_id']]);
        json_response(['ok' => true, 'colony' => $colony, 'apiary' => $apiary, 'items' => DB::all(
            'SELECT s.*, (SELECT COUNT(*) FROM wings w WHERE w.sample_id = s.id) AS n_wings,
                    (SELECT MAX(w.lm_at) FROM wings w WHERE w.sample_id = s.id) AS analyzed_at
             FROM samples s WHERE s.colony_id = ? ORDER BY COALESCE(s.date, DATE(s.created_at)) DESC, s.id DESC', [$colonyId])]);
    }

    private static function sampleSave(int $id = 0): void
    {
        $u = Auth::require();
        $in = input();
        $purpose = ($in['purpose'] ?? 'O') === 'P' ? 'P' : 'O';
        if ($purpose === 'P' && !Tier::can('submit')) {
            api_error('Племінне дослідження (P) доступне в Pro. Оберіть ознайомче (O) або подайте заявку на Pro.', 403, ['code' => 'tier', 'feature' => 'submit']);
        }
        $date = str_in($in, 'date', 10);
        if ($date !== null && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) throw new InvalidArgumentException('Дата у форматі РРРР-ММ-ДД.');
        if ($date !== null && $date > date('Y-m-d', time() + 86400)) throw new InvalidArgumentException('Дата відбору бджіл не може бути в майбутньому.');
        // Дата відбору необовʼязкова: не вказали — вважаємо, що бджіл відібрали в день створення проби.
        if ($date === null && !$id) $date = date('Y-m-d');
        $data = [
            'code'         => str_in($in, 'code', 60),
            'purpose'      => $purpose,
            'date'         => $date,
            'caste'        => ($in['caste'] ?? 'worker') === 'drone' ? 'drone' : 'worker',
            'n_bees'       => ($v = num_in($in, 'n_bees')) === null ? null : (int)$v,
            'source_frame' => str_in($in, 'source_frame', 60),
            'fixation'     => str_in($in, 'fixation', 60),
            'collector'    => str_in($in, 'collector', 190),
            'notes'        => str_in($in, 'notes', 5000),
        ];
        if (!$data['code']) throw new InvalidArgumentException('Вкажіть код проби (наприклад, UA-ZK-0001).');
        if (isset($in['passport']) && is_array($in['passport'])) {
            $p = array_filter(Forms::clean('passport', 'passport', $in['passport']), fn($v) => $v !== null);
            $data['passport'] = $p ? json_encode($p, JSON_UNESCAPED_UNICODE) : null;
        }
        try {
            if ($id) {
                $s = self::own('samples', $id, $u);
                if ($s['status'] === 'approved') throw new InvalidArgumentException('Затверджену пробу змінювати не можна.');
                $data = self::sent($data, $in, []);   // 1.44.0: приховані в простому режимі поля не стираємо
                DB::update('samples', $data, 'id = ?', [$id]);
            } else {
                $colonyId = (int)($in['colony_id'] ?? 0);
                self::own('colonies', $colonyId, $u);
                $id = DB::insert('samples', $data + ['colony_id' => $colonyId, 'user_id' => $u['id'], 'created_at' => now()]);
            }
        } catch (PDOException $e) {
            if ($e->getCode() === '23000') {
                if (SyncOps::active()) api_error('Проба з кодом ' . $data['code'] . ' у вас уже є.', 409, ['code' => 'conflict', 'conflict' => 'sample_code',
                    'existing' => DB::row('SELECT id, code, colony_id, date FROM samples WHERE user_id = ? AND code = ?', [$u['id'], $data['code']])]);
                throw new InvalidArgumentException('Проба з таким кодом у вас уже є.');
            }
            throw $e;
        }
        Morph::invalidate((int)$id);
        json_response(['ok' => true, 'item' => DB::row('SELECT * FROM samples WHERE id = ?', [$id])]);
    }

    private static function sample(int $id): void
    {
        $u = Auth::require();
        $s = self::readable($id, $u);
        $wings = DB::all('SELECT id, bee_no, side, file_name, orig_name, sha256, width, height, px_per_mm, landmarks, aspect_fix, lm_source, lm_at, algo_ver, ci_a, ci_b, ci_goetze,
                          ci_alpatov, ds_sign, ds_angle, centroid_px, centroid_mm, status, excluded, notes, archive_path, frame, user_id
                          FROM wings WHERE sample_id = ? ORDER BY bee_no, side', [$id]);
        foreach ($wings as &$w) {
            $w['landmarks'] = $w['landmarks'] ? json_decode($w['landmarks'], true) : null;
            // 1.37.0: мініатюра є - сторінка проби показує точки на фото крила (як у DeepWings).
            $w['has_thumb'] = is_file(self::thumbFile($w));
            unset($w['user_id']);
        }
        unset($w);
        $traits = [];
        foreach (DB::all('SELECT bee_no, data FROM bee_traits WHERE sample_id = ? ORDER BY bee_no', [$id]) as $t) {
            $traits[] = ['bee_no' => (int)$t['bee_no']] + (json_decode($t['data'], true) ?: []);
        }
        $dna = [];
        foreach (DB::all('SELECT dna_id, data FROM dna_samples WHERE sample_id = ? ORDER BY dna_id', [$id]) as $d) {
            $dna[] = ['dna_id' => $d['dna_id']] + (json_decode($d['data'], true) ?: []);
        }
        $s['passport'] = json_decode((string)$s['passport'], true) ?: (object)[];
        $s['conclusion'] = json_decode((string)$s['conclusion'], true) ?: (object)[];
        $manual = json_decode((string)($s['morph_manual'] ?? ''), true) ?: [];
        $s['morph_manual'] = $manual ?: (object)[];
        $cache = $s['summary_cache'] ?? null; unset($s['summary_cache']);
        $sheets = Forms::sampleSheets($id);
        $colony = $s['colony_id'] ? DB::row('SELECT * FROM colonies WHERE id = ?', [$s['colony_id']]) : null;
        $apiary = $colony ? DB::row('SELECT * FROM apiaries WHERE id = ?', [$colony['apiary_id']]) : null;
        if (!$colony && $s['order_id']) $s['lab_order'] = DB::row('SELECT id, code FROM orders WHERE id = ?', [$s['order_id']]);
        // Селекційна лінія й походження чинної матки (1.35.0): показуємо в підсумку, лише якщо їх записали.
        $queen = $colony ? DB::row('SELECT line, origin, breed FROM queens WHERE colony_id = ? AND removed_at IS NULL ORDER BY id DESC LIMIT 1', [$colony['id']]) : null;
        json_response(['ok' => true, 'sample' => $s, 'colony' => $colony, 'apiary' => $apiary, 'queen' => $queen,
                       'wings' => $wings, 'traits' => $traits, 'dna' => $dna,
                       'summary' => $sheets['conclusion'][0], 'morph' => Morph::cached($id, $cache, $sheets, $manual),
                       'can_edit' => (int)$s['user_id'] === (int)$u['id'] && $s['status'] !== 'approved',
                       'can_wings' => Orders::canMeasure($id, $u) && $s['status'] !== 'approved']);
    }

    private static function sampleDelete(int $id): void
    {
        $u = Auth::require();
        $s = self::own('samples', $id, $u);
        if ($s['status'] === 'approved') throw new InvalidArgumentException('Затверджену пробу видаляє лише адміністратор.');
        if (Orders::holdsSamples('s.id = ?', [$id])) throw new InvalidArgumentException(self::HELD);
        self::deleteFilesWhere('s.id = ?', [$id]);
        DB::query('DELETE FROM samples WHERE id = ?', [$id]);
        RawLog::markDeleted((int)$u['id']);
        json_response(['ok' => true]);
    }

    /** Подати пробу в базу: лише селекціонер, лише коли всі крила розмічені. */
    private static function sampleSubmit(int $id): void
    {
        $u = Auth::require();
        $s = self::own('samples', $id, $u);
        Tier::require('submit');
        $n = (int)DB::val('SELECT COUNT(*) FROM wings WHERE sample_id = ?', [$id]);
        $unmarked = (int)DB::val('SELECT COUNT(*) FROM wings WHERE sample_id = ? AND landmarks IS NULL AND excluded = 0', [$id]);
        if ($n === 0) throw new InvalidArgumentException('У пробі немає жодного крила.');
        if ($unmarked > 0) throw new InvalidArgumentException("Не розмічено крил: $unmarked.");
        if (!in_array($s['status'], ['draft', 'rejected'], true)) throw new InvalidArgumentException('Пробу вже подано.');
        DB::update('samples', ['status' => 'submitted'], 'id = ?', [$id]);
        json_response(['ok' => true]);
    }

    private static function sampleReview(int $id): void
    {
        $u = Auth::require();
        if (!Auth::isExpert()) api_error('Лише для керівника й адміністратора.', 403);
        $s = DB::row('SELECT * FROM samples WHERE id = ?', [$id]) ?? api_error('Пробу не знайдено.', 404);
        if (!Auth::sameWorld((int)$s['user_id'])) api_error('Пробу не знайдено.', 404);
        if ($s['status'] !== 'submitted') throw new InvalidArgumentException('Проба не очікує рецензії.');
        $decision = (input()['decision'] ?? '') === 'approve' ? 'approved' : 'rejected';
        DB::update('samples', ['status' => $decision, 'reviewed_by' => $u['id'], 'reviewed_at' => now()], 'id = ?', [$id]);
        self::audit('sample.' . $decision, 'sample:' . $id, $s['code']);
        json_response(['ok' => true, 'status' => $decision]);
    }

    // Замовлення висновку: уся логіка й права в Orders.php.
    private static function ordersList(): void { Orders::list(); }
    private static function orderCreate(): void { Orders::create(); }
    private static function orderGet(int $id): void { Orders::get($id); }
    private static function orderAssign(int $id): void { Orders::assign($id); }
    private static function orderRelease(int $id): void { Orders::release($id); }
    private static function orderSchedule(int $id): void { Orders::schedule($id); }
    /** «Звіт для перевірки» (1.31.0): одне замовлення з усім ланцюжком у CSV - історія, версії, зразки, хто міряв і підтвердив, версії розпізнавання. */
    private static function orderAudit(int $id): void
    {
        $rows = Orders::auditRows($id);
        // Захист від формул у Excel: значення на = + - @ починаємо з апострофа.
        $rows = array_map(fn($r) => array_map(fn($v) => is_string($v) && $v !== '' && strpbrk($v[0], '=+-@') !== false ? "'" . $v : $v, $r), $rows);
        self::download('audit-' . preg_replace('/[^A-Za-z0-9-]/', '', (string)($rows[1][1] ?? $id)) . '.csv', 'text/csv', self::csv($rows));
    }
    private static function orderSampleAssign(int $id, int $sid): void { Orders::sampleAssign($id, $sid); }
    private static function orderDraft(int $id): void { Orders::draft($id); }
    private static function orderSubmit(int $id): void { Orders::submit($id); }
    private static function orderReview(int $id): void { Orders::review($id); }
    private static function orderIssue(int $id): void { Orders::issue($id); }
    private static function orderRevise(int $id): void { Orders::revise($id); }
    private static function orderCancel(int $id): void { Orders::cancel($id); }
    private static function orderDelete(int $id): void { Orders::delete($id); }
    private static function orderPlan(int $id): void { Orders::plan($id); }
    private static function orderReceive(int $id): void { Orders::receive($id); }
    private static function orderMeasure(int $id): void { Orders::measure($id); }
    private static function orderCompare(int $id): void { Orders::compare($id); }
    private static function orderFolder(int $id): void { Orders::folder($id); }
    private static function orderFamilyAdd(int $id): void { Orders::familyAdd($id); }
    private static function orderFamilyRemove(int $id, int $sid): void { Orders::familyRemove($id, $sid); }
    private static function orderRepeat(int $id): void { Orders::repeat($id); }
    private static function orderLab(): void { Orders::labCreate(); }
    private static function orderArchive(): void { Orders::archive(); }
    private static function orderLabClients(): void { Orders::labClients(); }
    private static function orderRecode(int $id): void { Orders::recode($id); }
    private static function orderLink(int $id): void { ResultLinks::create($id); }
    private static function orderLinkRevoke(int $id, int $lid): void { ResultLinks::revoke($id, $lid); }
    private static function labResult(int $id): void { ResultLinks::staffDoc($id); }
    private static function resultOpen(string $t): void { ResultLinks::open($t); }
    private static function orderByCode(): void { Orders::byCode(substr((string)($_GET['code'] ?? ''), 0, 40)); }

    // Тестовий режим «Спробувати як…» (Test.php).
    private static function testEnter(): void { Test::enter(); }
    private static function testExit(): void { Test::leave(); }

    /** Стерти всі тестові дані: проби, крила, фото, замовлення тестових осіб. Самі особи лишаються. Лише справжній адмін. */
    private static function testClear(): void
    {
        $r = Auth::real() ?? api_error('Потрібно увійти.', 401);
        if ($r['role'] !== 'admin' || Auth::testMode()) api_error('Спершу поверніться до себе: очищення робить адміністратор.', 403);
        $ids = Test::ids();
        if (!$ids) json_response(['ok' => true, 'deleted' => 0]);
        $in = implode(',', $ids);
        $n = (int)DB::val("SELECT COUNT(*) FROM samples WHERE user_id IN ($in)");
        DB::tx(function () use ($in) {
            $o = "SELECT id FROM orders WHERE client_id IN ($in) OR (client_id IS NULL AND is_test = 1)";
            // Зразки тестових замовлень лабораторії (без власника) - разом із замовленнями.
            DB::query("DELETE FROM samples WHERE user_id IS NULL AND order_id IN ($o)");
            DB::query("DELETE FROM order_log WHERE order_id IN ($o)");
            DB::query("DELETE FROM order_families WHERE order_id IN ($o)");
            DB::query("DELETE FROM order_versions WHERE order_id IN ($o)");
            DB::query("DELETE FROM orders WHERE client_id IN ($in) OR (client_id IS NULL AND is_test = 1)");
        });
        self::deleteFilesWhere("s.user_id IN ($in)", []);
        DB::query("DELETE FROM apiaries WHERE user_id IN ($in)");
        foreach ($ids as $id) RawLog::purgeUser($id);
        self::audit('test.clear', null, "стерто тестові дані: проб $n");
        json_response(['ok' => true, 'deleted' => $n]);
    }

    private const HELD = 'Ця проба має замовлення висновку кафедри, тож видалити її зараз не можна. Якщо замовлення вже не потрібне, попросіть адміністратора його скасувати.';

    private static function reviewQueue(): void
    {
        Auth::require();
        if (!Auth::isExpert()) api_error('Лише для керівника й адміністратора.', 403);
        json_response(['ok' => true, 'items' => DB::all(
            "SELECT s.id, s.code, s.purpose, s.date, s.status, u.email, u.name,
                    (SELECT COUNT(*) FROM wings w WHERE w.sample_id = s.id) AS n_wings
             FROM samples s JOIN users u ON u.id = s.user_id
             WHERE s.status = 'submitted' AND " . Auth::worldSql('s.user_id') . " ORDER BY s.id")]);
    }

    private static function editableSample(int $id): array
    {
        $u = Auth::require();
        $s = self::own('samples', $id, $u);
        if ($s['status'] === 'approved') throw new InvalidArgumentException('Затверджену пробу змінювати не можна.');
        return $s;
    }

    /**
     * Вимірювання тіла однієї бджоли (аркуш 2). Порожні значення не зберігаються.
     * Біля значень лежить data._src = {ключ: {m: manual|auto, at, by | ver, mmpx, ref}}: як отримано значення.
     * Вручну: сервер ставить m=manual сам для кожного зміненого значення. Автоматично (модуль вимірювання препаратів,
     * ще не зроблено): клієнт передає _src[ключ] = {m: auto, ver, mmpx, ref}; без версії модуля й масштабу не приймається.
     */
    private static function traitsSave(int $id): void
    {
        $u = Auth::require();
        self::editableSample($id);
        $in = input();
        $bee = (int)($in['bee'] ?? $in['bee_no'] ?? 0);
        if ($bee < 1 || $bee > 500) throw new InvalidArgumentException('Номер бджоли від 1 до 500.');
        $data = array_filter(Forms::clean('body', 'data', $in), fn($v) => $v !== null);
        Forms::checkPlaus($data, "Бджола $bee");
        $old = DB::all('SELECT data FROM bee_traits WHERE sample_id = ? AND bee_no = ?', [$id, $bee]);
        $old = $old ? (json_decode($old[0]['data'], true) ?: []) : [];
        $data['_src'] = Forms::provenance($old, $data, is_array($in['_src'] ?? null) ? $in['_src'] : [], (int)$u['id']);
        if (!$data['_src']) unset($data['_src']);
        if (!array_diff(array_keys($data), ['_src'])) {
            DB::query('DELETE FROM bee_traits WHERE sample_id = ? AND bee_no = ?', [$id, $bee]);
        } else {
            DB::query('INSERT INTO bee_traits (sample_id, bee_no, data, updated_at) VALUES (?, ?, ?, ?)
                       ON DUPLICATE KEY UPDATE data = VALUES(data), updated_at = VALUES(updated_at)',
                [$id, $bee, json_encode($data, JSON_UNESCAPED_UNICODE), now()]);
        }
        Morph::invalidate($id);
        json_response(['ok' => true]);
    }

    private static function conclusionSave(int $id): void
    {
        self::editableSample($id);
        $data = array_filter(Forms::clean('conclusion', 'conclusion', input()), fn($v) => $v !== null);
        DB::update('samples', ['conclusion' => $data ? json_encode($data, JSON_UNESCAPED_UNICODE) : null], 'id = ?', [$id]);
        json_response(['ok' => true]);
    }

    /** Підсумок проби «як у бланку»: середнє, SD, n для ознак, які лабораторія виміряла без запису по бджолах. */
    private static function morphSave(int $id): void
    {
        self::editableSample($id);
        $m = Morph::cleanManual(input()['manual'] ?? []);
        DB::update('samples', ['morph_manual' => $m ? json_encode($m, JSON_UNESCAPED_UNICODE) : null, 'summary_cache' => null], 'id = ?', [$id]);
        json_response(['ok' => true]);
    }

    private static function dnaSave(int $id): void
    {
        $s = self::editableSample($id);
        $in = input();
        $dnaId = str_in($in, 'dna_id', 80);
        if (!$dnaId) {
            $n = (int)DB::val('SELECT COUNT(*) FROM dna_samples WHERE sample_id = ?', [$id]) + 1;
            $dnaId = $s['code'] . '-DNA' . $n;
        }
        $data = array_filter(Forms::clean('dna', 'data', $in), fn($v) => $v !== null);
        DB::query('INSERT INTO dna_samples (sample_id, dna_id, data, updated_at) VALUES (?, ?, ?, ?)
                   ON DUPLICATE KEY UPDATE data = VALUES(data), updated_at = VALUES(updated_at)',
            [$id, $dnaId, json_encode($data, JSON_UNESCAPED_UNICODE), now()]);
        json_response(['ok' => true, 'dna_id' => $dnaId]);
    }

    private static function dnaDelete(int $id): void
    {
        self::editableSample($id);
        DB::query('DELETE FROM dna_samples WHERE sample_id = ? AND dna_id = ?', [$id, (string)(input()['dna_id'] ?? '')]);
        json_response(['ok' => true]);
    }

    /** Усі аркуші шаблону для проби: з них застосунок будує друк, CSV і XLSX. */
    private static function sheets(int $id): void
    {
        $u = Auth::require();
        self::readable($id, $u);
        json_response(['ok' => true, 'sheets' => Forms::sampleSheets($id)]);
    }

    /**
     * Дані для документів і звітів: по одному рядку на пробу (паспорт + підсумок + висновок),
     * з фільтром за пасікою й роком. З них застосунок друкує форми наказу № 234/2015 (додаток Д),
     * супровідний лист, етикетки й будує історію сімей за роками.
     */
    private static function reports(): void
    {
        $u = Auth::require();
        $where = ['s.user_id = ?'];
        $p = [$u['id']];
        if (!empty($_GET['apiary_id'])) { $where[] = 'c.apiary_id = ?'; $p[] = (int)$_GET['apiary_id']; }
        if (!empty($_GET['year'])) { $where[] = 'YEAR(s.date) = ?'; $p[] = (int)$_GET['year']; }
        if (!empty($_GET['colony_id'])) { $where[] = 's.colony_id = ?'; $p[] = (int)$_GET['colony_id']; }
        $rows = DB::all('SELECT s.id, s.colony_id, c.apiary_id, s.status FROM samples s JOIN colonies c ON c.id = s.colony_id
                         WHERE ' . implode(' AND ', $where) . ' ORDER BY s.date, c.code', $p);
        $items = [];
        foreach ($rows as $r) {
            $sh = Forms::sampleSheets((int)$r['id']);
            $bm = array_values(array_filter(array_column($sh['body'], 'body_mass_mg'), fn($x) => $x !== null));
            $pc = array_values(array_filter(array_column($sh['body'], 'pigment_class'), fn($x) => $x !== null));
            $items[] = ['id' => (int)$r['id'], 'colony_id' => (int)$r['colony_id'], 'apiary_id' => (int)$r['apiary_id'], 'status' => $r['status'],
                        'passport' => $sh['passport'][0], 'conclusion' => $sh['conclusion'][0],
                        'body_mass_mean' => $bm ? round(array_sum($bm) / count($bm), 1) : null,
                        'pigment_mean' => $pc ? round(array_sum($pc) / count($pc), 2) : null,
                        'ds_zero_share' => $sh['conclusion'][0]['n_wings'] ? round(100 - (float)$sh['conclusion'][0]['ds_pos_share'] - (float)$sh['conclusion'][0]['ds_neg_share'], 1) : null,
                        'n_dna' => count($sh['dna'])];
        }
        $years = DB::all('SELECT DISTINCT YEAR(s.date) AS y FROM samples s WHERE s.user_id = ? AND s.date IS NOT NULL ORDER BY y DESC', [$u['id']]);
        $apiaries = DB::all('SELECT id, name, region, locality FROM apiaries WHERE user_id = ? ORDER BY name', [$u['id']]);
        json_response(['ok' => true, 'items' => $items, 'years' => array_map('intval', array_column($years, 'y')),
                       'apiaries' => $apiaries, 'owner' => ['name' => $u['name'], 'email' => $u['email']]]);
    }

    private static function forms(): void
    {
        json_response(['ok' => true] + Forms::dict());
    }

    // ───────────────────────────────────────────── крила ───

    /** Шлях до фото в архівній теці (мережева шара, диск): лише текст, сайт туди не звертається. */
    private static function archivePath($v): ?string
    {
        $v = trim(str_replace("\0", '', (string)$v));
        if ($v === '') return null;
        if (mb_strlen($v) > 500 || preg_match('/[\x00-\x1F<>"]/', $v)) throw new InvalidArgumentException('Шлях в архіві: до 500 знаків, без службових символів.');
        return $v;
    }

    /**
     * Нове крило. Оригінал фото на сервер не надходить: браузер сам ставить точки, рахує SHA-256
     * і надсилає лише мініатюру WebP, розміри, хеш, назву файлу, шлях в архіві і точки.
     */
    private static function wingUpload(int $sampleId): void
    {
        $u = Auth::require();
        // Фото крил додає власник проби або Науковець, якому доручено дослідження (кафедра фотографує бджіл сама).
        $s = Orders::canMeasure($sampleId, $u) ? DB::row('SELECT * FROM samples WHERE id = ?', [$sampleId]) : self::own('samples', $sampleId, $u);
        if ($s['status'] === 'approved') throw new InvalidArgumentException('Затверджену пробу змінювати не можна.');
        $in = input();
        $sha = strtolower((string)($in['sha256'] ?? ''));
        if (!preg_match('/^[0-9a-f]{64}$/', $sha)) throw new InvalidArgumentException('Потрібен SHA-256 фото.');
        $width = (int)($in['width'] ?? 0); $height = (int)($in['height'] ?? 0);
        if ($width < 50 || $height < 50 || $width > 30000 || $height > 30000) throw new InvalidArgumentException('Розміри фото поза межами.');
        $mime = (string)($in['mime'] ?? '');
        $ext = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp', 'image/tiff' => 'tif'][$mime] ?? null;
        if (!$ext) throw new InvalidArgumentException('Потрібне фото JPG, PNG, WebP або TIFF.');
        $side = ($in['side'] ?? 'R') === 'L' ? 'L' : 'R';
        $bee = (int)($in['bee_no'] ?? 0);
        if ($bee < 1) $bee = (int)DB::val('SELECT COALESCE(MAX(bee_no), 0) + 1 FROM wings WHERE sample_id = ? AND side = ?', [$sampleId, $side]);
        $ppm = num_in($in, 'px_per_mm');
        if ($ppm !== null && ($ppm < 1 || $ppm > 100000)) throw new InvalidArgumentException('Масштаб поза межами.');
        // Крило зі скельця: номер К і рамка на фото. Одне фото може дати кілька крил, кожне зі своїм номером.
        $frame = self::frameIn($in['frame'] ?? null, $width, $height);
        // Те саме фото (за вмістом, SHA-256) у пробі вдруге не додаємо: дубль спотворив би середні. Для скельця - те саме фото й той самий номер К.
        $dup = $frame
            ? DB::row("SELECT bee_no, side FROM wings WHERE sample_id = ? AND sha256 = ? AND (frame IS NULL OR JSON_UNQUOTE(JSON_EXTRACT(frame, '$.n')) = ?) LIMIT 1", [$sampleId, $sha, (string)$frame['n']])
            : DB::row('SELECT bee_no, side FROM wings WHERE sample_id = ? AND sha256 = ? LIMIT 1', [$sampleId, $sha]);
        if ($dup) throw new InvalidArgumentException(($frame ? 'Крило ' . $frame['l'] . ' з цього фото' : 'Це фото') . ' вже є в пробі (бджола ' . (int)$dup['bee_no'] . ', ' . ($dup['side'] === 'L' ? 'ліве' : 'праве') . ' крило).');

        // Назва файлу за методикою: <проба>-<рік>-<бджола>-<бік>.<розш>
        $year = $s['date'] ? substr($s['date'], 0, 4) : date('Y');
        $name = preg_replace('/[^A-Za-z0-9_-]+/', '_', $s['code']) . "-$year-" . sprintf('%03d', $bee) . "-$side.$ext";
        $row = ['sample_id' => $sampleId, 'user_id' => $u['id'], 'bee_no' => $bee, 'side' => $side,
                'file_name' => $name, 'orig_name' => mb_substr(basename(str_replace('\\', '/', (string)($in['orig_name'] ?? ''))), 0, 190) ?: null,
                'mime' => $mime, 'width' => $width, 'height' => $height, 'sha256' => $sha,
                'px_per_mm' => $ppm, 'archive_path' => self::archivePath($in['archive_path'] ?? ''),
                'rel_path' => ($rp = trim(ltrim(str_replace('\\', '/', (string)($in['rel_path'] ?? '')), '/'))) === '' ? null : mb_substr($rp, 0, 500),
                'frame' => $frame ? json_encode($frame, JSON_UNESCAPED_UNICODE) : null,
                'created_at' => now()];

        $lm = isset($in['landmarks']) && $in['landmarks'] !== '' ? json_decode((string)$in['landmarks'], true) : null;
        if ($lm !== null) {
            if (!Wing::valid($lm)) throw new InvalidArgumentException('Потрібно 19 позицій точок (точка поза кадром = null), щонайменше 10 точок.');
            if (!Wing::inside($lm, $width, $height)) throw new InvalidArgumentException('Точка поза межами фото.');
            $lm = Wing::clean($lm);
            $src = in_array($in['lm_source'] ?? null, ['auto', 'check'], true) ? $in['lm_source'] : null;
            $asp = Wing::aspect($in['aspect_fix'] ?? null);
            $row += ['landmarks' => json_encode($lm), 'aspect_fix' => $asp, 'status' => 'marked', 'lm_source' => $src,
                     'lm_at' => gmdate('Y-m-d H:i:s'), 'algo_ver' => $src ? Wing::algoVersion() : null] + Wing::compute($lm, $ppm, $asp);
        }
        $t = $_FILES['thumb'] ?? null;
        $thumb = self::thumbFile(['user_id' => $u['id'], 'sha256' => $sha, 'frame' => $row['frame']]);
        if ($t && ($t['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_OK && !is_file($thumb)) Images::thumbFromUpload($t['tmp_name'], $thumb);
        try {
            $id = DB::insert('wings', $row);
            Morph::invalidate($sampleId);
            if (!empty($row['landmarks'])) RawLog::wing(['id' => $id] + $row, 'auto');
        } catch (PDOException $e) {
            if ($e->getCode() === '23000') throw new InvalidArgumentException("Бджола № $bee ($side) у цій пробі вже має фото.");
            throw $e;
        }
        json_response(['ok' => true, 'id' => $id]);
    }

    /** Рамка крила на фото скельця: номер 1-999 і прямокутник у межах фото. Повертає null, якщо рамки немає. */
    private static function frameIn($v, int $w, int $h): ?array
    {
        if ($v === null || $v === '') return null;
        $f = is_array($v) ? $v : json_decode((string)$v, true);
        $n = (int)($f['n'] ?? 0); $b = $f['box'] ?? null;
        if ($n < 1 || $n > 999 || !is_array($b) || count($b) !== 4) throw new InvalidArgumentException('Неправильна рамка крила.');
        $b = array_map('floatval', array_values($b));
        if ($b[0] < 0 || $b[1] < 0 || $b[2] > $w || $b[3] > $h || $b[2] - $b[0] < 10 || $b[3] - $b[1] < 10) throw new InvalidArgumentException('Рамка крила поза фото.');
        return ['l' => 'К' . $n, 'n' => $n, 'box' => array_map(fn($x) => round($x, 1), $b)];
    }

    /** Крило в чужій пробі (додане Науковцем) він змінює лише поки триває дослідження. */
    private static function wingMine(array $w, array $u): bool
    {
        $owner = (int)DB::val('SELECT user_id FROM samples WHERE id = ?', [$w['sample_id']]);
        return $owner === (int)$u['id'] || Orders::canMeasure((int)$w['sample_id'], $u);
    }

    private static function wingRow(int $id, array $u): array
    {
        $w = DB::row('SELECT * FROM wings WHERE id = ?', [$id]) ?? api_error('Крило не знайдено.', 404);
        self::readable((int)$w['sample_id'], $u);
        return $w;
    }

    private static function wing(int $id): void
    {
        $u = Auth::require();
        $w = self::wingRow($id, $u);
        $w['landmarks'] = $w['landmarks'] ? json_decode($w['landmarks'], true) : null;
        $s = DB::row('SELECT id, code, status, user_id FROM samples WHERE id = ?', [$w['sample_id']]);
        // Хеш потрібен браузеру, щоб перевірити, що для виправлення точок відкрито саме той файл з диска.
        $w['has_original'] = is_file(self::wingFile($w));
        $w['has_thumb'] = is_file(self::thumbFile($w));
        json_response(['ok' => true, 'wing' => $w, 'sample' => $s,
                       'can_edit' => (int)$w['user_id'] === (int)$u['id'] && $s['status'] !== 'approved',
                       'can_check' => Auth::isExpert()]);
    }

    /** Оригінал, завантажений до 2026-12 (тепер оригінали не зберігаються). */
    private static function wingFile(array $w): string
    {
        return cfg('wings_dir') . '/' . (int)$w['user_id'] . '/' . $w['sha256'] . '.' . pathinfo($w['file_name'], PATHINFO_EXTENSION);
    }

    private static function thumbFile(array $w): string
    {
        $f = !empty($w['frame']) ? json_decode((string)$w['frame'], true) : null;
        return cfg('wings_dir') . '/' . (int)$w['user_id'] . '/' . $w['sha256'] . ($f && !empty($f['n']) ? '-f' . (int)$f['n'] : '') . '-t.webp';
    }

    private static function sendFile(string $file, string $mime, string $name): never
    {
        header('Content-Type: ' . $mime);
        header('Content-Length: ' . filesize($file));
        // Назва файлу = хеш вмісту, тож браузер може тримати його скільки завгодно.
        header('Cache-Control: private, max-age=31536000, immutable');
        header('X-Content-Type-Options: nosniff');
        header('Content-Disposition: inline; filename="' . preg_replace('/[^A-Za-z0-9._-]/', '_', $name) . '"');
        readfile($file);
        exit;
    }

    private static function wingImage(int $id): void
    {
        $u = Auth::require();
        $w = self::wingRow($id, $u);
        $file = self::wingFile($w);
        if (!is_file($file)) api_error('Оригінал фото на сервері не зберігається. Відкрийте файл з диска.', 404);
        self::sendFile($file, $w['mime'], $w['file_name']);
    }

    private static function wingThumb(int $id): void
    {
        $u = Auth::require();
        $w = self::wingRow($id, $u);
        $t = self::thumbFile($w);
        if (!is_file($t)) {
            // Старі крила мають оригінал: робимо з нього мініатюру один раз.
            $o = self::wingFile($w);
            if (!is_file($o)) api_error('Мініатюри немає.', 404);
            @ini_set('memory_limit', '512M');
            $im = @imagecreatefromstring((string)file_get_contents($o));
            if (!$im) self::sendFile($o, $w['mime'], $w['file_name']);
            $k = min(1, Images::THUMB_SIDE / max(imagesx($im), imagesy($im)));
            $d = imagecreatetruecolor(max(1, (int)round(imagesx($im) * $k)), max(1, (int)round(imagesy($im) * $k)));
            imagecopyresampled($d, $im, 0, 0, 0, 0, imagesx($d), imagesy($d), imagesx($im), imagesy($im));
            imagewebp($d, $t, Images::THUMB_QUALITY);
            imagedestroy($im); imagedestroy($d);
        }
        self::sendFile($t, 'image/webp', pathinfo($w['file_name'], PATHINFO_FILENAME) . '-thumb.webp');
    }

    private static function wingSave(int $id): void
    {
        $u = Auth::require();
        $w = self::wingRow($id, $u);
        if ((int)$w['user_id'] !== (int)$u['id'] || !self::wingMine($w, $u)) api_error('Змінювати точки може лише власник.', 403);
        $s = DB::row('SELECT status FROM samples WHERE id = ?', [$w['sample_id']]);
        if ($s['status'] === 'approved') throw new InvalidArgumentException('Затверджену пробу змінювати не можна.');

        $in = input();
        $data = ['updated_at' => now()];
        if (array_key_exists('px_per_mm', $in)) {
            $ppm = num_in($in, 'px_per_mm');
            if ($ppm !== null && ($ppm < 1 || $ppm > 100000)) throw new InvalidArgumentException('Масштаб поза межами.');
            $data['px_per_mm'] = $ppm;
        }
        if (isset($in['side'])) $data['side'] = $in['side'] === 'L' ? 'L' : 'R';
        if (isset($in['bee_no']) && (int)$in['bee_no'] > 0) $data['bee_no'] = (int)$in['bee_no'];
        if (array_key_exists('notes', $in)) $data['notes'] = str_in($in, 'notes', 5000);
        if (array_key_exists('archive_path', $in)) $data['archive_path'] = self::archivePath($in['archive_path']);
        if (isset($in['excluded'])) $data['excluded'] = $in['excluded'] ? 1 : 0;

        $ppm = array_key_exists('px_per_mm', $data) ? $data['px_per_mm'] : ($w['px_per_mm'] !== null ? (float)$w['px_per_mm'] : null);
        if (array_key_exists('landmarks', $in)) {
            $lm = $in['landmarks'];
            if ($lm === null) {
                $data += ['landmarks' => null, 'aspect_fix' => null, 'lm_source' => null, 'lm_at' => null, 'algo_ver' => null, 'ci_a' => null, 'ci_b' => null, 'ci_goetze' => null, 'ci_alpatov' => null,
                          'ds_sign' => null, 'ds_angle' => null, 'centroid_px' => null, 'centroid_mm' => null, 'status' => 'new'];
            } else {
                if (!Wing::valid($lm)) throw new InvalidArgumentException('Потрібно 19 позицій точок (точка поза кадром = null), щонайменше 10 точок.');
                if (!Wing::inside($lm, (int)$w['width'], (int)$w['height'])) throw new InvalidArgumentException('Точка поза межами фото.');
                $lm = Wing::clean($lm);
                $data['landmarks'] = json_encode($lm);
                // Автоматика сама каже, чи надійно; будь-яке збереження з редактора = вручну/виправлено.
                $data['lm_source'] = in_array($in['lm_source'] ?? null, ['auto', 'check'], true) ? $in['lm_source'] : null;
                $data['lm_at'] = gmdate('Y-m-d H:i:s');
                $data['algo_ver'] = $data['lm_source'] ? Wing::algoVersion() : null;
                // Пропорції кадру: нове значення від розпізнавання, інакше те, що вже було у крила.
                $data['aspect_fix'] = array_key_exists('aspect_fix', $in) ? Wing::aspect($in['aspect_fix']) : ($w['aspect_fix'] ?? null);
                $data += Wing::compute($lm, $ppm, $data['aspect_fix']);
                // Будь-яка зміна точок скасовує перевірку керівника.
                $data['status'] = 'marked';
                $data['checked_by'] = null;
                $data['checked_at'] = null;
            }
        } elseif ($w['landmarks'] && array_key_exists('px_per_mm', $data)) {
            $data += Wing::compute(json_decode($w['landmarks'], true), $ppm, $w['aspect_fix'] ?? null);
        }
        try {
            DB::update('wings', $data, 'id = ?', [$id]);
        } catch (PDOException $e) {
            if ($e->getCode() === '23000') throw new InvalidArgumentException('Такий номер бджоли й бік уже зайняті.');
            throw $e;
        }
        $row = DB::row('SELECT * FROM wings WHERE id = ?', [$id]);
        // Кожна зміна точок іде в журнал сирих даних окремим записом: попередні точки не губляться.
        if (array_key_exists('landmarks', $in)) RawLog::wing($row, $row['landmarks'] ? ($row['lm_source'] ? 'auto' : 'edit') : 'clear');
        $row['landmarks'] = $row['landmarks'] ? json_decode($row['landmarks'], true) : null;
        unset($row['sha256']);
        Morph::invalidate((int)$w['sample_id']);
        json_response(['ok' => true, 'wing' => $row]);
    }

    private static function wingCheck(int $id): void
    {
        $u = Auth::require();
        if (!Auth::isExpert()) api_error('Перевіряти крила може керівник.', 403);
        $w = self::wingRow($id, $u);
        if (!$w['landmarks']) throw new InvalidArgumentException('Крило ще не розмічене.');
        DB::update('wings', ['status' => 'checked', 'checked_by' => $u['id'], 'checked_at' => now()], 'id = ?', [$id]);
        json_response(['ok' => true]);
    }

    private static function wingDelete(int $id): void
    {
        $u = Auth::require();
        $w = self::wingRow($id, $u);
        if ((int)$w['user_id'] !== (int)$u['id'] || !self::wingMine($w, $u)) api_error('Видаляти може лише власник.', 403);
        // Знімок перед видаленням: координати лишаються в журналі сирих даних.
        RawLog::wing(DB::row('SELECT * FROM wings WHERE id = ?', [$id]), 'delete');
        self::deleteFilesWhere('w.id = ?', [$id], true);
        DB::query('DELETE FROM wings WHERE id = ?', [$id]);
        RawLog::markDeleted((int)$u['id']);
        Morph::invalidate((int)$w['sample_id']);
        json_response(['ok' => true]);
    }

    // ──────────────────────────────────────────── експорт ───

    private static function exportRows(int $id): array
    {
        $u = Auth::require();
        $s = self::readable($id, $u);
        $wings = DB::all('SELECT * FROM wings WHERE sample_id = ? AND landmarks IS NOT NULL ORDER BY bee_no, side', [$id]);
        return [$s, $wings];
    }

    private static function download(string $name, string $mime, string $body): never
    {
        header("Content-Type: $mime; charset=utf-8");
        header('Content-Disposition: attachment; filename="' . $name . '"');
        header('Cache-Control: no-store');
        echo $body;
        exit;
    }

    /**
     * TPS (формат tpsDig, Rohlf). Вісь y у TPS іде знизу вгору, тому y = висота - y.
     * SCALE - міліметрів на піксель. IdentiFly і MorphoJ читають цей файл напряму.
     */
    private static function exportTps(int $id): void
    {
        [$s, $wings] = self::exportRows($id);
        $out = '';
        foreach ($wings as $w) {
            $out .= "LM=19\n";
            foreach (Wing::coordsUp($w) as $p) $out .= $p === null ? "-1 -1\n" : sprintf("%.2f %.2f\n", $p[0], $p[1]); // -1 -1: точка поза кадром
            $out .= 'IMAGE=' . $w['file_name'] . "\n";
            $out .= 'ID=' . $w['id'] . "\n";
            if ($w['px_per_mm']) $out .= 'SCALE=' . sprintf('%.8f', 1 / $w['px_per_mm']) . "\n";
        }
        self::download($s['code'] . '.tps', 'text/plain', $out);
    }

    /** Координати як у XX-raw-coordinates.csv бази Oleksa et al. 2023 (шаблон 4_крила_координати). */
    private static function exportCoords(int $id): void
    {
        [$s, $wings] = self::exportRows($id);
        $h = ['file'];
        for ($i = 1; $i <= 19; $i++) { $h[] = "x$i"; $h[] = "y$i"; }
        $rows = [$h];
        foreach ($wings as $w) {
            $r = [$w['file_name']];
            foreach (Wing::coordsUp($w) as $p) { $r[] = $p === null ? '' : $p[0]; $r[] = $p === null ? '' : $p[1]; }
            $rows[] = $r;
        }
        // Як у файлах бази: усі значення в лапках, без BOM, y від низу зображення.
        $out = '';
        foreach ($rows as $r) $out .= implode(',', array_map(fn($v) => '"' . str_replace('"', '""', (string)$v) . '"', $r)) . "\n";
        self::download($s['code'] . '-raw-coordinates.csv', 'text/csv', $out);
    }

    /** CSV з BOM: Excel в українській локалі інакше показує кирилицю кракозябрами. */
    private static function csv(array $rows): string
    {
        $fh = fopen('php://temp', 'w+');
        fwrite($fh, "\xEF\xBB\xBF");
        foreach ($rows as $r) fputcsv($fh, array_map(fn($v) => $v === null ? '' : (string)$v, $r));
        rewind($fh);
        return (string)stream_get_contents($fh);
    }

    // ──────────────────────────────────────── адміністрування ───

    private static function admin(): array
    {
        $u = Auth::require();
        if (!Auth::isAdmin()) api_error('Лише для адміністраторів.', 403);
        return $u;
    }

    public static function audit(string $action, ?string $target = null, ?string $details = null): void
    {
        // У тестовому режимі в журнал іде справжній адміністратор з позначкою, від чийого імені діяв.
        $u = Auth::real();
        if (Auth::testMode() && !str_starts_with($action, 'test.')) $details = '[тестовий режим: ' . Auth::user()['name'] . '] ' . (string)$details;
        DB::insert('audit_log', ['user_id' => $u['id'] ?? null, 'action' => $action, 'target' => $target,
                                 'details' => $details, 'app_ver' => Trail::ver(), 'created_at' => now()]);
    }

    private static function adminOverview(): void
    {
        self::admin();
        $c = fn(string $sql) => (int)DB::val($sql);
        $real = 'user_id NOT IN (SELECT id FROM users WHERE is_test = 1)';   // тестові дані в статистику не йдуть
        $bytes = 0;
        $dir = cfg('wings_dir');
        if (is_dir($dir)) {
            foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS)) as $f) $bytes += $f->getSize();
        }
        json_response(['ok' => true, 'stats' => [
            // 1.38.0: «Користувачів» - лише з доступом і не заблоковані; відхилені й заблоковані окремо (увійти вони не можуть).
            'users' => $c("SELECT COUNT(*) FROM users WHERE is_test = 0 AND blocked = 0 AND " . (Auth::closed() ? "(access = 'approved' OR role = 'admin')" : "access <> 'rejected'")),
            'users_all' => $c('SELECT COUNT(*) FROM users WHERE is_test = 0'),
            'users_7d' => $c("SELECT COUNT(*) FROM users WHERE is_test = 0 AND blocked = 0 AND last_login_at >= NOW() - INTERVAL 7 DAY"),
            'access_pending' => $c("SELECT COUNT(*) FROM users WHERE access = 'pending' AND access_requested_at IS NOT NULL"),
            'apiaries' => $c('SELECT COUNT(*) FROM apiaries WHERE user_id NOT IN (SELECT id FROM users WHERE is_test = 1)'),
            'colonies' => $c('SELECT COUNT(*) FROM colonies'),
            'samples' => $c("SELECT COUNT(*) FROM samples WHERE $real"),
            'samples_submitted' => $c("SELECT COUNT(*) FROM samples WHERE status = 'submitted' AND $real"),
            'samples_approved' => $c("SELECT COUNT(*) FROM samples WHERE status = 'approved' AND $real"),
            // Крила зразків лабораторії (без власника) рахуємо окремо: дані пасічників і лабораторії не змішуються.
            'wings' => $c("SELECT COUNT(*) FROM wings WHERE $real AND sample_id NOT IN (SELECT id FROM samples WHERE user_id IS NULL)"),
            'wings_marked' => $c("SELECT COUNT(*) FROM wings WHERE landmarks IS NOT NULL AND $real AND sample_id NOT IN (SELECT id FROM samples WHERE user_id IS NULL)"),
            'lab_orders' => $c("SELECT COUNT(*) FROM orders WHERE source = 'lab' AND is_test = 0"),
            'lab_samples' => $c("SELECT COUNT(*) FROM samples s JOIN orders o ON o.id = s.order_id WHERE s.user_id IS NULL AND o.is_test = 0"),
            'test_rows' => $c('SELECT COUNT(*) FROM samples WHERE user_id IN (SELECT id FROM users WHERE is_test = 1)') + $c('SELECT COUNT(*) FROM orders WHERE client_id IN (SELECT id FROM users WHERE is_test = 1)'),
            'storage_mb' => round($bytes / 1048576, 1),
        ], 'system' => [
            'php' => PHP_VERSION,
            'db' => (string)DB::val('SELECT VERSION()'),
            'schema' => (string)DB::val("SELECT v FROM meta WHERE k = 'schema_version'"),
            'upload_max_filesize' => ini_get('upload_max_filesize'),
            'post_max_size' => ini_get('post_max_size'),
            'google_redirect_uri' => GoogleAuth::redirectUri(),
            'curl' => extension_loaded('curl'),
            'gd' => extension_loaded('gd'),
        ]]);
    }

    /** Анонімна статистика вимірів: приймання (без входу) і зведення для адміністратора. */
    private static function statsRecord(): void
    {
        if (Auth::testMode() || Settings::get('stats_enabled') === '0' || !Schema::ready() || !DB::val("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'stats_runs'")) json_response(['ok' => true]);
        Stats::record(input());
        json_response(['ok' => true]);
    }

    /** Сирі координати зі сторінки «Крило»: зберігаються завжди, коли сайт це дозволяє (налаштування raw_enabled). */
    private static function rawRecord(): void
    {
        // Лише для зареєстрованих: у гостя сирі дані лишаються в браузері й у файлі вивантаження.
        $u = Auth::user();
        if (!$u || Settings::get('raw_enabled') === '0' || !Schema::ready()) json_response(['ok' => true, 'saved' => 0]);
        Stats::rateLimit();
        json_response(['ok' => true, 'saved' => RawLog::quick(input(), (int)$u['id'])]);
    }

    /** 1.48.0: «На чому навчений BeeMorf» - відкрито всім; повний перелік джерел лише адміністраторові. */
    private static function training(): void
    {
        json_response(['ok' => true] + Training::info(Auth::isAdmin()));
    }

    private static function adminTrainingCsv(): void
    {
        self::admin();
        self::audit('training.export');
        self::download('beemorf-training-sources-' . date('Y-m-d') . '.csv', 'text/csv', self::csv(Training::csvRows()));
    }

    private static function adminRawCsv(): void
    {
        self::admin();
        self::audit('raw.export');
        self::download('beemorf-raw-landmarks-' . date('Y-m-d') . '.csv', 'text/csv', RawLog::csv($_GET['from'] ?? null, $_GET['to'] ?? null));
    }

    private static function statsQuery(): array
    {
        return ['from' => (string)($_GET['from'] ?? ''), 'to' => (string)($_GET['to'] ?? ''), 'region' => (string)($_GET['region'] ?? ''), 'device' => (string)($_GET['device'] ?? ''), 'who' => (string)($_GET['who'] ?? ''), 'country' => (string)($_GET['country'] ?? '')];
    }

    private static function adminStats(): void
    {
        self::admin();
        json_response(['ok' => true] + Stats::summary(self::statsQuery()));
    }

    private static function adminStatsRows(): void
    {
        self::admin();
        json_response(['ok' => true, 'rows' => Stats::rows(self::statsQuery()), 'region_names' => Stats::REGIONS]);
    }

    private static function adminStatsClear(): void
    {
        self::admin();
        if ((string)(input()['confirm'] ?? '') !== 'yes') api_error('Потрібне підтвердження.', 422);
        $n = (int)DB::val('SELECT COUNT(*) FROM stats_runs');
        DB::query('TRUNCATE TABLE stats_runs');
        DB::query('TRUNCATE TABLE stats_daily');
        self::audit('stats.clear', null, 'рядків: ' . $n);
        json_response(['ok' => true, 'deleted' => $n]);
    }

    private static function adminSettings(): void
    {
        self::admin();
        json_response(['ok' => true, 'items' => Settings::forAdmin()]);
    }

    /** Норми українських рас для підказки (методика 09, таблиця 2.4): читання, збереження, скидання. */
    private static function adminNorms(): void
    {
        self::admin();
        json_response(['ok' => true, 'norms' => Settings::uaNorms(), 'defaults' => Settings::UA_NORMS_DEFAULT, 'prev' => self::normsPrevInfo()]);
    }

    /** Попередня копія норм (перед останнім збереженням, скиданням чи скасуванням): коли й хто. */
    private static function normsPrevInfo(): ?array
    {
        $r = DB::row("SELECT updated_at, updated_by FROM settings WHERE k = 'ua_norms_prev' AND v IS NOT NULL AND v <> ''");
        if (!$r) return null;
        return ['at' => $r['updated_at'], 'by' => $r['updated_by'] ? DB::val('SELECT name FROM users WHERE id = ?', [$r['updated_by']]) : null];
    }

    private static function adminNormsSave(): void
    {
        $u = self::admin();
        $in = input();
        // Перед будь-якою зміною зберігаємо, що було (і власні норми, і «типові з коду» = порожньо), щоб зміну можна було скасувати.
        $cur = (string)(DB::val("SELECT v FROM settings WHERE k = 'ua_norms'") ?? '');
        if (!empty($in['undo'])) {
            $prev = DB::val("SELECT v FROM settings WHERE k = 'ua_norms_prev' AND v IS NOT NULL AND v <> ''");
            if ($prev === null) throw new InvalidArgumentException('Попередньої копії норм немає.');
            Settings::set('ua_norms', $prev === '-' ? '' : (string)$prev, (int)$u['id']);
            Settings::set('ua_norms_prev', $cur === '' ? '-' : $cur, (int)$u['id']);
            self::audit('settings', null, 'ua_norms: скасовано останню зміну');
        } elseif (!empty($in['reset'])) {
            Settings::set('ua_norms_prev', $cur === '' ? '-' : $cur, (int)$u['id']);
            Settings::set('ua_norms', '', (int)$u['id']); self::audit('settings', null, 'ua_norms: скинуто до методики 09');
        } else {
            Settings::set('ua_norms_prev', $cur === '' ? '-' : $cur, (int)$u['id']);
            $n = Settings::cleanUaNorms($in['norms'] ?? null);
            Settings::set('ua_norms', json_encode($n, JSON_UNESCAPED_UNICODE), (int)$u['id']);
            self::audit('settings', null, 'ua_norms');
        }
        DB::query('UPDATE samples SET summary_cache = NULL');   // вердикти залежать від норм
        json_response(['ok' => true, 'norms' => Settings::uaNorms(), 'prev' => self::normsPrevInfo()]);
    }

    private static function adminSettingsSave(): void
    {
        $u = self::admin();
        $in = input();
        $changed = [];
        foreach (Settings::DEFS as $k => $d) {
            if (!array_key_exists($k, $in)) continue;
            $v = $in[$k];
            if ($d['type'] === 'secret' && ($v === '' || $v === null)) continue;   // порожнє = не змінювати
            if ($d['type'] === 'bool') $v = $v ? '1' : '0';
            elseif ($d['type'] === 'number') {
                if (!empty($d['decimal'])) $v = str_replace(',', '.', (string)$v);
                if (!is_numeric($v) || $v < 0) throw new InvalidArgumentException('«' . $d['label'] . '»: потрібне число.');
                $v = !empty($d['decimal']) ? (string)(float)str_replace(',', '.', (string)$v) : (string)(int)$v;
            } elseif ($d['type'] === 'select') {
                if (!isset($d['options'][$v])) throw new InvalidArgumentException('«' . $d['label'] . '»: невідоме значення.');
            } else $v = trim((string)$v);
            Settings::set($k, $v, (int)$u['id']);
            $changed[] = $k;
        }
        if ($changed) self::audit('settings', null, implode(', ', $changed));
        json_response(['ok' => true, 'items' => Settings::forAdmin()]);
    }

    /** Матриця прав (1.30.0): ролі працівників × дії; журнал змін - з audit_log. */
    private static function adminPerms(): void
    {
        self::admin();
        $roles = []; foreach (Auth::STAFF as $r) $roles[] = ['role' => $r, 'name' => Auth::roleName($r)];
        $log = DB::all("SELECT a.created_at, a.action, a.details, u.name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
                        WHERE a.action IN ('perm.save','perm.reset') ORDER BY a.id DESC LIMIT 30");
        json_response(['ok' => true, 'roles' => $roles, 'actions' => Perm::describe(), 'defaults' => Perm::DEFAULTS, 'locked' => Perm::LOCKED,
                       'custom' => Settings::get('perm_matrix', '') !== '', 'log' => $log]);
    }
    private static function adminPermsSave(): void
    {
        $me = self::admin();
        if (Auth::testMode()) api_error('У тестовому режимі права не змінюються.', 403);
        $m = input()['matrix'] ?? null;
        if (!is_array($m)) throw new InvalidArgumentException('Немає матриці.');
        $diff = Perm::save($m, (int)$me['id']);
        if ($diff !== '') self::audit('perm.save', 'perm_matrix', $diff);
        json_response(['ok' => true, 'changed' => $diff !== '']);
    }
    private static function adminPermsReset(): void
    {
        $me = self::admin();
        if (Auth::testMode()) api_error('У тестовому режимі права не змінюються.', 403);
        Perm::reset((int)$me['id']);
        self::audit('perm.reset', 'perm_matrix', 'повернуто початкові');
        json_response(['ok' => true]);
    }

    private static function adminUsers(): void
    {
        self::admin();
        $q = '%' . trim((string)($_GET['q'] ?? '')) . '%';
        json_response(['ok' => true, 'roles' => Auth::ROLE_NAMES, 'roles_all' => Auth::ROLE_NAMES, 'role_help' => Auth::ROLE_HELP, 'me' => (int)Auth::user()['id'], 'items' => DB::all(
            'SELECT u.id, u.email, u.name, u.role, u.access, u.access_note, u.access_requested_at, u.ext_requested_at, u.ext_note, u.access_rejected_at, u.blocked, u.created_at, u.last_login_at, u.google_sub IS NOT NULL AS has_google,
                    (SELECT COUNT(*) FROM samples s WHERE s.user_id = u.id) AS n_samples,
                    (SELECT COUNT(*) FROM wings w WHERE w.user_id = u.id) AS n_wings,
                    (SELECT COUNT(*) FROM apiaries a WHERE a.user_id = u.id) AS n_apiaries
             FROM users u WHERE u.is_test = 0 AND (u.email LIKE ? OR u.name LIKE ?)
             ORDER BY (u.access = \'pending\' AND u.access_requested_at IS NOT NULL OR u.ext_requested_at IS NOT NULL AND u.role = \'amateur\') DESC, u.id DESC LIMIT 500', [$q, $q]),
            'closed' => Auth::closed(), 'auto_basic' => Auth::autoBasic()]);
    }

    /** Додати людину заздалегідь за поштою (наприклад, керівника чи науковця): роль діє з першого входу через Google. */
    private static function adminUserAdd(): void
    {
        self::admin();
        $in = input();
        $email = mb_strtolower(trim((string)($in['email'] ?? '')));
        $role = (string)($in['role'] ?? 'amateur');
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) throw new InvalidArgumentException('Невірна адреса пошти.');
        if (!in_array($role, Auth::ROLES, true)) throw new InvalidArgumentException('Невідома роль.');
        if (DB::val('SELECT id FROM users WHERE email = ?', [$email])) throw new InvalidArgumentException('Така пошта вже є.');
        $id = DB::insert('users', ['email' => $email, 'name' => str_in($in, 'name', 190), 'role' => $role,
                                   'ui_mode' => $role === 'amateur' ? 'simple' : 'full', 'created_at' => now()]);
        self::audit('user.add', 'user:' . $id, "$email $role");
        json_response(['ok' => true, 'id' => $id]);
    }

    private static function adminUserSave(int $id): void
    {
        $me = self::admin();
        $in = input();
        $u = DB::row('SELECT * FROM users WHERE id = ? AND is_test = 0', [$id]) ?? api_error('Користувача не знайдено.', 404);
        $data = [];
        if (isset($in['role'])) {
            if (!in_array($in['role'], Auth::ROLES, true)) throw new InvalidArgumentException('Невідома роль.');
            if ($id === (int)$me['id'] && $in['role'] !== 'admin') throw new InvalidArgumentException('Не можна зняти роль адміністратора із себе.');
            // 1.50.0: «Селекціонер» знову доступний - це розширена версія. Дали її - запит на розширену знято.
            $data['role'] = $in['role'];
            if ($in['role'] !== 'amateur') $data['ext_requested_at'] = null;
        }
        if (isset($in['access'])) {
            if (!in_array($in['access'], ['pending', 'approved', 'rejected'], true)) throw new InvalidArgumentException('Невідомий стан доступу.');
            if ($id === (int)$me['id'] && $in['access'] !== 'approved') throw new InvalidArgumentException('Не можна закрити доступ собі.');
            $data['access'] = $in['access'];
            if ($in['access'] === 'rejected') $data['access_rejected_at'] = now();
        }
        if (($in['ext'] ?? '') === 'reject') { $data['ext_requested_at'] = null; $data['ext_rejected_at'] = now(); }   // 1.50.0: заявку на Pro відхилено
        if (isset($in['blocked'])) {
            if ($id === (int)$me['id']) throw new InvalidArgumentException('Не можна заблокувати себе.');
            $data['blocked'] = $in['blocked'] ? 1 : 0;
        }
        if (!$data) throw new InvalidArgumentException('Нічого не змінено.');
        DB::update('users', $data, 'id = ?', [$id]);
        self::audit('user.update', 'user:' . $id, $u['email'] . ' ' . json_encode($data, JSON_UNESCAPED_UNICODE));
        // 1.45.1 (Євген, 30.12): щойно доступ відкрито, людині лист «можна входити» з посиланням на сайт.
        $mailed = null;
        if (($data['access'] ?? '') === 'approved' && $u['access'] !== 'approved' && empty($u['blocked'])) $mailed = Mailer::accessGranted($u);
        json_response(['ok' => true, 'mailed' => $mailed]);
    }

    /** Прибрати зі списку людину без жодних даних (наприклад, відхилений запит). Людей з пасіками, пробами чи крилами не видаляємо. */
    private static function adminUserDelete(int $id): void
    {
        $me = self::admin();
        if ($id === (int)$me['id']) throw new InvalidArgumentException('Не можна видалити себе.');
        $u = DB::row('SELECT id, email, role FROM users WHERE id = ? AND is_test = 0', [$id]) ?? api_error('Користувача не знайдено.', 404);
        if ($u['role'] === 'admin') throw new InvalidArgumentException('Спершу змініть роль адміністратора.');
        foreach (['apiaries', 'samples', 'wings'] as $t) {
            if ($t === 'samples' && (int)DB::val('SELECT COUNT(*) FROM orders WHERE client_id = ? OR scientist_id = ?', [$id, $id])) throw new InvalidArgumentException('Людина повʼязана із замовленнями висновку, тому її не видаляємо. Можна заблокувати.');
            if ((int)DB::val("SELECT COUNT(*) FROM `$t` WHERE user_id = ?", [$id])) throw new InvalidArgumentException('У людини є дані (пасіки, проби чи крила), тому її не видаляємо. Можна заблокувати.');
        }
        DB::query('DELETE FROM users WHERE id = ?', [$id]);
        self::audit('user.delete', 'user:' . $id, $u['email']);
        json_response(['ok' => true]);
    }

    private static function adminVerdicts(): void
    {
        self::admin();
        json_response(['ok' => true, 'rule' => Morph::RULE, 'items' => array_map(fn($d) => ['id' => $d['id'], 'code' => $d['code'], 'calc_at' => $d['calc_at'], 'was' => $d['was'], 'will' => $d['will']], Morph::ruleDiff())]);
    }

    private static function adminVerdictsRecompute(): void
    {
        self::admin();
        if (Auth::testMode()) api_error('У тестовому режимі перерахунок вимкнено.', 403);
        $n = Morph::recomputeRule();
        self::audit('verdict.recompute_all', Morph::RULE, 'проб перераховано: ' . $n);
        json_response(['ok' => true, 'n' => $n]);
    }

    private static function adminAudit(): void
    {
        self::admin();
        json_response(['ok' => true, 'items' => DB::all(
            'SELECT a.*, u.email FROM audit_log a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 200')]);
    }

    // ──────────────────────────────────────────── права ───

    /** Рядок, що належить користувачу, або 404 (не 403: чужі id не підтверджуємо). */
    private static function own(string $table, int $id, array $u): array
    {
        $row = DB::row("SELECT * FROM `$table` WHERE id = ? AND user_id = ?", [$id, $u['id']]);
        if (!$row) api_error('Не знайдено.', 404);
        return $row;
    }

    /** Пробу бачить власник, а подану чи затверджену також керівник і адмін. */
    private static function readable(int $sampleId, array $u): array
    {
        $s = DB::row('SELECT * FROM samples WHERE id = ?', [$sampleId]);
        if (!$s) api_error('Пробу не знайдено.', 404);
        if ($s['user_id'] !== null && (int)$s['user_id'] === (int)$u['id']) return $s;
        if (Auth::isExpert() && $s['status'] !== 'draft' && Auth::sameWorld((int)$s['user_id'])) return $s;
        // Проба із замовлення висновку: її бачать призначений Науковець, Керівник і адмін (лише перегляд).
        if (Orders::grantsSample($sampleId, $u)) return $s;
        api_error('Пробу не знайдено.', 404);
    }

    /** Видалити файли фото крил, на які більше ніщо не посилається. */
    private static function deleteFilesWhere(string $where, array $params, bool $byWing = false): void
    {
        $sql = $byWing
            ? "SELECT w.id, w.user_id, w.sha256, w.file_name, w.frame FROM wings w WHERE $where"
            : "SELECT w.id, w.user_id, w.sha256, w.file_name, w.frame FROM wings w JOIN samples s ON s.id = w.sample_id WHERE $where";
        foreach (DB::all($sql, $params) as $w) {
            $others = (int)DB::val('SELECT COUNT(*) FROM wings WHERE sha256 = ? AND user_id = ? AND id <> ?', [$w['sha256'], $w['user_id'], $w['id']]);
            if ($others === 0) @unlink(self::wingFile($w));
            // Мініатюра крила скельця своя для кожного номера К.
            $same = (int)DB::val('SELECT COUNT(*) FROM wings WHERE sha256 = ? AND user_id = ? AND id <> ? AND (frame <=> ?)', [$w['sha256'], $w['user_id'], $w['id'], $w['frame']]);
            if ($same === 0) @unlink(self::thumbFile($w));
        }
    }
}
