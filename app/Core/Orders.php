<?php
declare(strict_types=1);

/**
 * Замовлення висновку (сайт 1.16.0, схема 13).
 *
 * Як потрапляють бджоли (kind, 1.19.0): photo - лише фото крил на сайті; visit - кафедра приїздить на пасіку й відбирає
 * бджіл (ordered → visit_planned → received); post - клієнт надсилає поштою (ordered → received). Непридатний зразок: unfit,
 * клієнт бачить причину. Далі однаково: призначення виконавця, висновок, підтвердження, видача.
 * Номер дослідження code (BM-РРРР-NNNN) сталий і видимий клієнтові; сам по собі доступу не дає.
 *
 * Шлях: ordered (замовлено) → in_work (Керівник чи адмін призначив Науковця) → review (Науковець надіслав
 * на підтвердження) → approved (Керівник підтвердив) або returned (повернув з поясненням, Науковець виправляє
 * й надсилає знову) → issued (видано клієнту в кабінет). cancelled: клієнт скасував до початку роботи
 * або адмін скасував до підтвердження.
 *
 * Правила перевіряє сервер, а не лише інтерфейс:
 *   - замовляє лише Користувач або Селекціонер, на свою пробу, і лише коли в адмінці ввімкнено orders_enabled;
 *   - ніхто не підтверджує власну роботу: виконавець не підтверджує й не повертає своє замовлення, навіть
 *     якщо має роль Керівника чи адміна; клієнт теж не підтверджує своє;
 *   - підтверджений висновок не змінюється: він лежить в order_versions, виправлення лише новою версією,
 *     яка знову проходить підтвердження;
 *   - кожен крок пишеться в order_log: хто, коли, що.
 * Оплати й цін ще немає: price_cents, currency, paid_at лише місце в даних на майбутнє.
 */
class Orders
{
    public const STATUS = [
        'ordered'   => 'Замовлено',
        'visit_planned' => 'Виїзд заплановано',
        'received'  => 'Зразок отримано',
        'unfit'     => 'Зразок непридатний',
        'in_work'   => 'У роботі',
        'review'    => 'На підтвердженні',
        'returned'  => 'Повернуто на виправлення',
        'approved'  => 'Підтверджено',
        'issued'    => 'Видано',
        'cancelled' => 'Скасовано',
    ];
    public const KINDS = ['photo' => 'Лише фото крил', 'visit' => 'Виїзд на пасіку', 'post' => 'Поштою'];

    /** Позначка на кожному висновку, доки кафедра не вирішила, чи видає офіційні висновки. */
    public const DISCLAIMER = 'Тестовий висновок, не офіційний документ. Пораховано за фото крил на сайті BeeMorf і перевірено людьми, але це не висновок за наказом Мінагрополітики № 234/2015.';

    /** Час замовлень у UTC, як lm_at і час аналізу: браузер показує його за годинником людини (utcDate у app.js).
     *  helpers now() дає київський час без позначки, тож браузер додав би зсув двічі. */
    private static function utc(): string { return gmdate('Y-m-d H:i:s'); }

    /** У тестовому режимі замовлення доступні завжди, навіть якщо для клієнтів вимкнені. */
    public static function enabled(): bool { return Settings::get('orders_enabled') === '1' || Auth::testMode(); }

    private static function canOrder(): bool { return Auth::is('amateur', 'pro'); }
    private static function canExecute(string $role): bool { return in_array($role, ['scientist', 'expert'], true); }

    private static function log(int $orderId, int $userId, string $action, ?string $note = null): void
    {
        DB::insert('order_log', ['order_id' => $orderId, 'user_id' => $userId, 'action' => $action,
                                 'note' => $note, 'created_at' => self::utc()]);
    }

    /** Змінити стан, лише якщо він ще той, який бачила людина (два вікна одночасно не зіпсують даних). */
    private static function move(int $id, array $from, array $data): void
    {
        $in = implode(',', array_fill(0, count($from), '?'));
        $sets = []; $p = [];
        foreach ($data + ['updated_at' => self::utc()] as $k => $v) { $sets[] = "`$k` = ?"; $p[] = $v; }
        $n = DB::query('UPDATE orders SET ' . implode(', ', $sets) . " WHERE id = ? AND status IN ($in)", array_merge($p, [$id], $from))->rowCount();
        if ($n !== 1) {
            $now = (string)DB::val('SELECT status FROM orders WHERE id = ?', [$id]);
            throw new InvalidArgumentException('Зараз цього зробити не можна: замовлення в стані «' . (self::STATUS[$now] ?? $now) . '». Якщо сторінка була відкрита давно, оновіть її.');
        }
    }

    private static function load(int $id): array
    {
        $o = DB::row('SELECT * FROM orders WHERE id = ?', [$id]) ?? api_error('Замовлення не знайдено.', 404);
        // Тестові замовлення існують лише в тестовому режимі, справжні - лише поза ним (для кожної дії).
        if (!Auth::sameWorld((int)$o['client_id'])) api_error('Замовлення не знайдено.', 404);
        return $o;
    }

    /** Хто що бачить: клієнт своє, Науковець призначене йому, Керівник і адмін усе. */
    private static function visible(array $o, array $u): bool
    {
        return (int)$o['client_id'] === (int)$u['id'] || (int)$o['scientist_id'] === (int)$u['id'] || (Auth::isExpert() && Auth::sameWorld((int)$o['client_id']));
    }

    /** Чи може людина бачити пробу через замовлення (для Науковця, якому її призначено). */
    public static function grantsSample(int $sampleId, array $u): bool
    {
        if (Auth::isExpert()) return (bool)DB::val("SELECT 1 FROM orders o WHERE o.sample_id = ? AND o.status <> 'cancelled' AND " . Auth::worldSql('o.client_id') . " LIMIT 1", [$sampleId]);
        return (bool)DB::val("SELECT 1 FROM orders WHERE sample_id = ? AND scientist_id = ? AND status <> 'cancelled' LIMIT 1", [$sampleId, $u['id']]);
    }

    public static function list(): void
    {
        $u = Auth::require();
        $sql = "SELECT o.id, o.code, o.kind, o.status, o.ver, o.created_at, o.updated_at, o.client_id, o.scientist_id, s.code AS sample_code,
                       c.name AS client_name, sc.name AS scientist_name
                FROM orders o LEFT JOIN samples s ON s.id = o.sample_id JOIN users c ON c.id = o.client_id
                LEFT JOIN users sc ON sc.id = o.scientist_id";
        if (Auth::isExpert()) $items = DB::all("$sql WHERE " . Auth::worldSql('o.client_id') . " ORDER BY FIELD(o.status,'ordered','review','returned','in_work','approved','issued','cancelled'), o.id DESC LIMIT 500");
        else $items = DB::all("$sql WHERE o.client_id = ? OR o.scientist_id = ? ORDER BY o.id DESC LIMIT 500", [$u['id'], $u['id']]);
        foreach ($items as &$i) {
            $i['role'] = (int)$i['client_id'] === (int)$u['id'] ? 'client' : ((int)$i['scientist_id'] === (int)$u['id'] ? 'scientist' : 'staff');
            if ($i['role'] === 'client') unset($i['client_name']);
        }
        unset($i);
        json_response(['ok' => true, 'items' => $items, 'statuses' => self::STATUS, 'enabled' => self::enabled(), 'can_order' => self::canOrder()]);
    }

    public static function get(int $id): void
    {
        $u = Auth::require();
        $o = self::load($id);
        if (!self::visible($o, $u)) api_error('Замовлення не знайдено.', 404);
        $me = (int)$u['id'];
        $isClient = (int)$o['client_id'] === $me;
        $isSci = (int)$o['scientist_id'] === $me;
        $staff = Auth::isExpert();
        $s = DB::row('SELECT id, code, purpose, date FROM samples WHERE id = ?', [$o['sample_id']]);
        $vers = DB::all('SELECT v.ver, v.text, v.snapshot, v.approved_at, v.issued_at, a.name AS author, r.name AS approver
                         FROM order_versions v LEFT JOIN users a ON a.id = v.author_id LEFT JOIN users r ON r.id = v.approved_by
                         WHERE v.order_id = ? ORDER BY v.ver DESC', [$id]);
        foreach ($vers as &$v) $v['snapshot'] = json_decode((string)$v['snapshot'], true);
        unset($v);
        // Клієнт бачить лише видані версії; чернетка й внутрішні пояснення лишаються в команди.
        if ($isClient && !$staff && !$isSci) $vers = array_values(array_filter($vers, fn($v) => $v['issued_at'] !== null));
        $log = DB::all('SELECT l.action, l.note, l.created_at, u.name, u.role FROM order_log l LEFT JOIN users u ON u.id = l.user_id
                        WHERE l.order_id = ? ORDER BY l.id', [$id]);
        if ($isClient && !$staff && !$isSci) {
            // Клієнтові: кроки й дати, без імен і внутрішніх приміток.
            $log = array_map(fn($l) => ['action' => $l['action'], 'created_at' => $l['created_at'],
                                        'note' => in_array($l['action'], ['ordered', 'cancelled', 'visit_planned', 'visit_moved', 'received', 'unfit'], true) ? $l['note'] : null], $log);
        } else {
            foreach ($log as &$l) { $l['role_name'] = $l['role'] ? Auth::roleName($l['role']) : null; unset($l['role']); }
            unset($l);
        }
        $out = ['id' => (int)$o['id'], 'code' => $o['code'], 'kind' => $o['kind'], 'kind_name' => self::KINDS[$o['kind']] ?? $o['kind'],
                'request' => json_decode((string)$o['request'], true), 'visit' => json_decode((string)$o['visit'], true),
                'received' => json_decode((string)$o['received'], true), 'status' => $o['status'], 'ver' => (int)$o['ver'], 'note' => $o['note'],
                'created_at' => $o['created_at'], 'updated_at' => $o['updated_at'], 'sample' => $s];
        if (!$isClient || $staff || $isSci) {
            $out += ['text' => $o['text'], 'return_note' => $o['return_note'], 'scientist_id' => $o['scientist_id'] ? (int)$o['scientist_id'] : null,
                     'scientist_name' => $o['scientist_id'] ? DB::val('SELECT name FROM users WHERE id = ?', [$o['scientist_id']]) : null,
                     'client_name' => DB::val('SELECT name FROM users WHERE id = ?', [$o['client_id']])];
        }
        $can = [
            'delete'  => Auth::isAdmin() && $o['status'] === 'cancelled',
            'cancel'  => ($isClient && in_array($o['status'], self::CLIENT_CANCEL, true)) || (Auth::isAdmin() && in_array($o['status'], self::ADMIN_CANCEL, true)),
            'assign'  => $staff && in_array($o['status'], self::assignFrom($o), true),
            'plan'    => $staff && $o['kind'] === 'visit' && in_array($o['status'], ['ordered', 'visit_planned'], true),
            'receive' => $staff && in_array($o['status'], self::receiveFrom($o), true),
            'write'   => $isSci && in_array($o['status'], ['in_work', 'returned'], true),
            'review'  => $staff && $o['status'] === 'review' && !$isSci && !$isClient,
            'issue'   => $staff && $o['status'] === 'approved',
            'revise'  => ($staff || $isSci) && in_array($o['status'], ['approved', 'issued'], true),
        ];
        $resp = ['ok' => true, 'order' => $out, 'versions' => $vers, 'log' => $log, 'can' => $can,
                 'statuses' => self::STATUS, 'disclaimer' => self::DISCLAIMER,
                 'own_work' => $staff && $isSci && $o['status'] === 'review'];
        if ($can['assign']) {
            $resp['scientists'] = DB::all("SELECT id, name, role FROM users WHERE role IN ('scientist','expert') AND blocked = 0 AND id <> ? AND is_test = " . (Auth::testMode() ? 1 : 0) . " ORDER BY role DESC, name", [$o['client_id']]);
            foreach ($resp['scientists'] as &$x) { $x['role_name'] = Auth::roleName($x['role']); unset($x['role']); }
            unset($x);
        }
        if ($o['status'] === 'review' || $can['write']) $resp['summary'] = self::snapshot((int)$o['sample_id']);
        json_response($resp);
    }

    /** Знімок показників проби в мить подання на підтвердження: щоб висновок не «поплив», якщо проба зміниться. */
    private static function snapshot(int $sampleId): array
    {
        $r = Forms::sampleSheets($sampleId)['conclusion'][0] ?? [];
        $keep = ['sample', 'purpose', 'n_bees', 'n_wings', 'ci_alpatov_mean', 'ci_goetze_mean', 'ds_pos_share', 'ds_neg_share',
                 'proboscis_mean', 't3_transverse_mean', 'sampled_on', 'analyzed_at', 'algo_ver'];
        return array_intersect_key($r, array_flip($keep));
    }

    public static function create(): void
    {
        $u = Auth::require();
        if (!self::enabled()) api_error('Замовлення висновку поки вимкнено.', 403);
        if (!self::canOrder()) api_error('Замовити висновок може Користувач або Селекціонер.', 403);
        $in = input();
        $sid = (int)($in['sample_id'] ?? 0);
        $s = DB::row('SELECT id, user_id, code FROM samples WHERE id = ? AND user_id = ?', [$sid, $u['id']]) ?? api_error('Пробу не знайдено.', 404);
        $kind = in_array($in['kind'] ?? 'photo', ['photo', 'visit', 'post'], true) ? ($in['kind'] ?? 'photo') : 'photo';
        $t = fn(string $k, int $n) => trim(mb_substr((string)($in[$k] ?? ''), 0, $n));
        $req = null;
        if ($kind === 'photo') {
            if (!(int)DB::val('SELECT COUNT(*) FROM wings WHERE sample_id = ? AND landmarks IS NOT NULL AND excluded = 0', [$sid]))
                throw new InvalidArgumentException('У пробі ще немає розпізнаних крил. Додайте фото або оберіть «Приїдьте на пасіку» чи «Надішлю поштою».');
        } elseif ($kind === 'visit') {
            $req = ['address' => $t('address', 300), 'contact' => $t('contact', 200), 'dates' => $t('dates', 200),
                    'families' => max(1, min(500, (int)($in['families'] ?? 1)))];
            if (mb_strlen($req['address']) < 5) throw new InvalidArgumentException('Вкажіть адресу пасіки.');
            if (mb_strlen($req['contact']) < 5) throw new InvalidArgumentException('Вкажіть, як з вами звʼязатися (телефон).');
        } else {
            $req = ['parcel' => $t('parcel', 60), 'carrier' => $t('carrier', 60)];
        }
        if (DB::val("SELECT 1 FROM orders WHERE sample_id = ? AND status NOT IN ('issued','cancelled') LIMIT 1", [$sid]))
            throw new InvalidArgumentException('На цю пробу вже є замовлення в роботі.');
        $note = trim(mb_substr((string)($in['note'] ?? ''), 0, 1000)) ?: null;
        $id = DB::tx(function () use ($u, $sid, $note, $kind, $req) {
            $id = DB::insert('orders', ['client_id' => $u['id'], 'sample_id' => $sid, 'note' => $note, 'status' => 'ordered',
                                        'kind' => $kind, 'request' => $req ? json_encode($req, JSON_UNESCAPED_UNICODE) : null,
                                        'ver' => 1, 'created_at' => self::utc(), 'updated_at' => self::utc()]);
            DB::update('orders', ['code' => sprintf('BM-%s-%04d', gmdate('Y'), $id)], 'id = ?', [$id]);
            self::log($id, (int)$u['id'], 'ordered', trim(self::KINDS[$kind] . ($note ? '. ' . $note : '')));
            return $id;
        });
        json_response(['ok' => true, 'id' => $id]);
    }

    /** Клієнт скасовує, доки кафедра не взялася за роботу; адмін - до підтвердження. */
    private const CLIENT_CANCEL = ['ordered', 'visit_planned', 'unfit'];
    private const ADMIN_CANCEL = ['ordered', 'visit_planned', 'received', 'unfit', 'in_work', 'returned', 'review'];

    /** Звідки можна призначити виконавця: фото одразу, бджіл - лише після приймання зразка. */
    private static function assignFrom(array $o): array
    {
        return array_merge([$o['kind'] === 'photo' ? 'ordered' : 'received'], ['in_work', 'returned']);
    }
    /** Звідки можна позначити «Зразок отримано» (або непридатний): після виїзду, з пошти, або повторно після непридатного. */
    private static function receiveFrom(array $o): array
    {
        return match ($o['kind']) { 'visit' => ['ordered', 'visit_planned', 'unfit'], 'post' => ['ordered', 'unfit'], default => [] };
    }

    private static function dateIn($v, bool $future): string
    {
        $d = (string)$v;
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $d) || !strtotime($d)) throw new InvalidArgumentException('Дата у форматі РРРР-ММ-ДД.');
        if (!$future && $d > date('Y-m-d')) throw new InvalidArgumentException('Дата не може бути в майбутньому.');
        return $d;
    }

    /** Запланувати (чи перенести) виїзд на пасіку. */
    public static function plan(int $id): void
    {
        $u = Auth::require();
        if (!Auth::isExpert()) api_error('Виїзд планує Керівник або адміністратор.', 403);
        $o = self::load($id);
        if ($o['kind'] !== 'visit') throw new InvalidArgumentException('Це замовлення без виїзду.');
        $in = input();
        $v = ['date' => self::dateIn($in['date'] ?? '', true), 'who' => trim(mb_substr((string)($in['who'] ?? ''), 0, 200)),
              'note' => trim(mb_substr((string)($in['note'] ?? ''), 0, 1000)) ?: null];
        if (mb_strlen($v['who']) < 2) throw new InvalidArgumentException('Вкажіть, хто їде.');
        $again = $o['status'] === 'visit_planned';
        DB::tx(function () use ($id, $v, $u, $again) {
            self::move($id, ['ordered', 'visit_planned'], ['status' => 'visit_planned', 'visit' => json_encode($v, JSON_UNESCAPED_UNICODE)]);
            self::log($id, (int)$u['id'], $again ? 'visit_moved' : 'visit_planned', $v['date'] . ', ' . $v['who'] . ($v['note'] ? '. ' . $v['note'] : ''));
        });
        json_response(['ok' => true]);
    }

    /** Зразок відібрано на пасіці чи посилку отримано: дата, хто, вулик/сімʼя, кількість, придатність. */
    public static function receive(int $id): void
    {
        $u = Auth::require();
        if (!Auth::isExpert()) api_error('Приймання позначає Керівник або адміністратор.', 403);
        $o = self::load($id);
        $from = self::receiveFrom($o);
        if (!$from) throw new InvalidArgumentException('У цьому замовленні бджіл не надсилають: лише фото.');
        $in = input();
        $fit = ($in['fit'] ?? '') === 'no' ? 'no' : 'yes';
        $r = ['date' => self::dateIn($in['date'] ?? '', false), 'by' => trim(mb_substr((string)($in['by'] ?? ''), 0, 200)),
              'hive' => trim(mb_substr((string)($in['hive'] ?? ''), 0, 200)) ?: null, 'n_bees' => max(0, min(5000, (int)($in['n_bees'] ?? 0))),
              'fit' => $fit, 'note' => trim(mb_substr((string)($in['note'] ?? ''), 0, 1000)) ?: null, 'by_id' => (int)(Auth::real()['id'] ?? $u['id'])];
        if (mb_strlen($r['by']) < 2) throw new InvalidArgumentException($o['kind'] === 'visit' ? 'Вкажіть, хто відібрав бджіл.' : 'Вкажіть, хто прийняв посилку.');
        if ($fit === 'no' && mb_strlen((string)$r['note']) < 5) throw new InvalidArgumentException('Напишіть, чому зразок непридатний: клієнт побачить це пояснення.');
        if ($fit === 'yes' && $r['n_bees'] < 1) throw new InvalidArgumentException('Вкажіть кількість бджіл.');
        DB::tx(function () use ($id, $r, $u, $from, $fit) {
            self::move($id, $from, ['status' => $fit === 'yes' ? 'received' : 'unfit', 'received' => json_encode($r, JSON_UNESCAPED_UNICODE)]);
            self::log($id, (int)$u['id'], $fit === 'yes' ? 'received' : 'unfit',
                $r['date'] . ', бджіл ' . $r['n_bees'] . ($r['hive'] ? ', ' . $r['hive'] : '') . ($r['note'] ? '. ' . $r['note'] : ''));
        });
        json_response(['ok' => true]);
    }

    public static function assign(int $id): void
    {
        $u = Auth::require();
        if (!Auth::isExpert()) api_error('Призначає Керівник або адміністратор.', 403);
        $o = self::load($id);
        $sid = (int)(input()['scientist_id'] ?? 0);
        $sc = DB::row('SELECT id, name, role FROM users WHERE id = ? AND blocked = 0 AND is_test = ?', [$sid, Auth::testMode() ? 1 : 0]);
        if (!$sc || !self::canExecute($sc['role'])) throw new InvalidArgumentException('Оберіть Науковця або Керівника.');
        if ((int)$sc['id'] === (int)$o['client_id']) throw new InvalidArgumentException('Клієнт не може виконувати власне замовлення.');
        DB::tx(function () use ($id, $o, $sc, $u) {
            self::move($id, self::assignFrom($o), ['scientist_id' => $sc['id'],
                        'status' => in_array($o['status'], ['ordered', 'received'], true) ? 'in_work' : $o['status']]);
            self::log($id, (int)$u['id'], 'assigned', $sc['name']);
        });
        json_response(['ok' => true]);
    }

    private static function mine(int $id, array $u): array
    {
        $o = self::load($id);
        if ((int)$o['scientist_id'] !== (int)$u['id']) api_error('Це замовлення призначено іншій людині.', 403);
        return $o;
    }

    public static function draft(int $id): void
    {
        $u = Auth::require();
        self::mine($id, $u);
        $text = trim(mb_substr((string)(input()['text'] ?? ''), 0, 20000));
        self::move($id, ['in_work', 'returned'], ['text' => $text]);
        json_response(['ok' => true]);
    }

    public static function submit(int $id): void
    {
        $u = Auth::require();
        $o = self::mine($id, $u);
        $text = trim(mb_substr((string)(input()['text'] ?? $o['text'] ?? ''), 0, 20000));
        if (mb_strlen($text) < 20) throw new InvalidArgumentException('Напишіть висновок (хоча б одне речення).');
        DB::tx(function () use ($id, $text, $u) {
            self::move($id, ['in_work', 'returned'], ['text' => $text, 'status' => 'review', 'return_note' => null]);
            self::log($id, (int)$u['id'], 'submitted');
        });
        json_response(['ok' => true]);
    }

    public static function review(int $id): void
    {
        $u = Auth::require();
        if (!Auth::isExpert()) api_error('Підтверджує Керівник або адміністратор.', 403);
        $o = self::load($id);
        if ((int)$o['scientist_id'] === (int)$u['id']) api_error('Власну роботу підтверджує інша людина.', 403);
        if ((int)$o['client_id'] === (int)$u['id']) api_error('Власне замовлення підтверджує інша людина.', 403);
        $in = input();
        if (($in['decision'] ?? '') === 'approve') {
            DB::tx(function () use ($id, $o, $u) {
                self::move($id, ['review'], ['status' => 'approved']);
                DB::insert('order_versions', ['order_id' => $id, 'ver' => (int)$o['ver'], 'text' => (string)$o['text'],
                    'snapshot' => json_encode(self::snapshot((int)$o['sample_id']), JSON_UNESCAPED_UNICODE),
                    'author_id' => $o['scientist_id'], 'approved_by' => $u['id'], 'approved_at' => self::utc()]);
                self::log($id, (int)$u['id'], 'approved', 'версія ' . $o['ver']);
            });
        } else {
            $note = trim(mb_substr((string)($in['note'] ?? ''), 0, 1000));
            if (mb_strlen($note) < 5) throw new InvalidArgumentException('Напишіть, що треба виправити.');
            DB::tx(function () use ($id, $note, $u) {
                self::move($id, ['review'], ['status' => 'returned', 'return_note' => $note]);
                self::log($id, (int)$u['id'], 'returned', $note);
            });
        }
        json_response(['ok' => true]);
    }

    public static function issue(int $id): void
    {
        $u = Auth::require();
        if (!Auth::isExpert()) api_error('Видає Керівник або адміністратор.', 403);
        $o = self::load($id);
        DB::tx(function () use ($id, $o, $u) {
            self::move($id, ['approved'], ['status' => 'issued']);
            DB::query('UPDATE order_versions SET issued_at = ? WHERE order_id = ? AND ver = ? AND issued_at IS NULL', [self::utc(), $id, $o['ver']]);
            self::log($id, (int)$u['id'], 'issued', 'версія ' . $o['ver']);
        });
        json_response(['ok' => true]);
    }

    /** Виправити підтверджений висновок: стара версія лишається як була, нова знову проходить підтвердження. */
    public static function revise(int $id): void
    {
        $u = Auth::require();
        $o = self::load($id);
        if (!Auth::isExpert() && (int)$o['scientist_id'] !== (int)$u['id']) api_error('Немає прав на це замовлення.', 403);
        $note = trim(mb_substr((string)(input()['note'] ?? ''), 0, 1000));
        if (mb_strlen($note) < 5) throw new InvalidArgumentException('Напишіть, чому потрібна нова версія.');
        DB::tx(function () use ($id, $o, $u, $note) {
            self::move($id, ['approved', 'issued'], ['status' => 'in_work', 'ver' => (int)$o['ver'] + 1, 'return_note' => $note]);
            self::log($id, (int)$u['id'], 'revised', 'версія ' . ((int)$o['ver'] + 1) . ': ' . $note);
        });
        json_response(['ok' => true]);
    }

    public static function cancel(int $id): void
    {
        $u = Auth::require();
        $o = self::load($id);
        $isClient = (int)$o['client_id'] === (int)$u['id'];
        if ($isClient && !Auth::isAdmin()) $from = self::CLIENT_CANCEL;
        elseif (Auth::isAdmin()) $from = self::ADMIN_CANCEL;
        else api_error('Немає прав на це замовлення.', 403);
        $note = trim(mb_substr((string)(input()['note'] ?? ''), 0, 1000)) ?: null;
        DB::tx(function () use ($id, $from, $u, $note) {
            self::move($id, $from, ['status' => 'cancelled']);
            self::log($id, (int)$u['id'], 'cancelled', $note);
        });
        json_response(['ok' => true]);
    }

    /** Чи тримає замовлення пробу: поки воно не скасоване, пробу (сімʼю, пасіку) видалити не можна,
     *  бо висновок посилається на її фото й точки. $where про samples s. */
    public static function holdsSamples(string $where, array $params): bool
    {
        if (!Schema::ready() || !DB::val("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders'")) return false;
        return (bool)DB::val("SELECT 1 FROM orders o JOIN samples s ON s.id = o.sample_id WHERE o.status <> 'cancelled' AND ($where) LIMIT 1", $params);
    }

    /** Видалити скасоване замовлення (наприклад, тестове): лише адміністратор, з записом у журнал. */
    public static function delete(int $id): void
    {
        $u = Auth::require();
        if (!Auth::isAdmin()) api_error('Видаляти замовлення може лише адміністратор.', 403);
        $o = self::load($id);
        if ($o['status'] !== 'cancelled') throw new InvalidArgumentException('Видалити можна лише скасоване замовлення. Спершу натисніть «Скасувати замовлення».');
        DB::tx(function () use ($id) {
            DB::query('DELETE FROM order_log WHERE order_id = ?', [$id]);
            DB::query('DELETE FROM order_versions WHERE order_id = ?', [$id]);
            DB::query('DELETE FROM orders WHERE id = ?', [$id]);
        });
        Api::audit('order.delete', 'order:' . $id, 'проба ' . $o['sample_id']);
        json_response(['ok' => true]);
    }
}
