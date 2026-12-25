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
    /** Як зразки потрапили до лабораторії (замовлення лабораторії, received.how). */
    public const LAB_HOW = ['self' => 'Відібрали самі на пасіці', 'post' => 'Надіслали', 'brought' => 'Принесли'];

    /** Позначка на кожному висновку, доки кафедра не вирішила, чи видає офіційні висновки. */
    public const DISCLAIMER = 'Тестовий висновок, не офіційний документ. Пораховано за фото крил на сайті BeeMorf і перевірено людьми, але це не висновок за наказом Мінагрополітики № 234/2015.';

    /** Час замовлень у UTC, як lm_at і час аналізу: браузер показує його за годинником людини (utcDate у app.js).
     *  helpers now() дає київський час без позначки, тож браузер додав би зсув двічі. */
    private static function utc(): string { return gmdate('Y-m-d H:i:s'); }

    /** У тестовому режимі замовлення доступні завжди, навіть якщо для клієнтів вимкнені. */
    public static function enabled(): bool { return Settings::get('orders_enabled') === '1' || Auth::testMode(); }

    private static function canOrder(): bool { return Auth::is('amateur', 'pro'); }
    // Хто може бути виконавцем - за матрицею прав (1.30.0, Perm): за замовчуванням усі працівники лабораторії.
    private static function canExecute(string $role): bool { return Perm::roleCan($role, 'orders_execute'); }

    private static function log(int $orderId, int $userId, string $action, ?string $note = null): void
    {
        DB::insert('order_log', ['order_id' => $orderId, 'user_id' => $userId, 'action' => $action,
                                 'note' => $note, 'created_at' => self::utc()]);
    }

    /** Змінити стан, лише якщо він ще той, який бачила людина (два вікна одночасно не зіпсують даних). */
    private static function move(int $id, array $from, array $data, string $extra = ''): void
    {
        $in = implode(',', array_fill(0, count($from), '?'));
        $sets = []; $p = [];
        // Строк замовлення (1.31.0): відлік з моменту прийому, один раз; між етапами не скидається.
        if (in_array($data['status'] ?? '', ['received', 'unfit', 'in_work'], true)) { $sets[] = '`stage_at` = COALESCE(stage_at, ?)'; $p[] = self::utc(); }
        foreach ($data + ['updated_at' => self::utc()] as $k => $v) { $sets[] = "`$k` = ?"; $p[] = $v; }
        $n = DB::query('UPDATE orders SET ' . implode(', ', $sets) . " WHERE id = ? AND status IN ($in)" . $extra, array_merge($p, [$id], $from))->rowCount();
        if ($n !== 1 && $extra !== '' && DB::val('SELECT scientist_id FROM orders WHERE id = ?', [$id])) throw new InvalidArgumentException('Це замовлення щойно взяв інший виконавець. Оновіть сторінку.');
        if ($n !== 1) {
            $now = (string)DB::val('SELECT status FROM orders WHERE id = ?', [$id]);
            throw new InvalidArgumentException('Зараз цього зробити не можна: замовлення в стані «' . (self::STATUS[$now] ?? $now) . '». Якщо сторінка була відкрита давно, оновіть її.');
        }
    }

    private static function load(int $id): array
    {
        $o = DB::row('SELECT * FROM orders WHERE id = ?', [$id]) ?? api_error('Замовлення не знайдено.', 404);
        // Тестові замовлення існують лише в тестовому режимі, справжні - лише поза ним (для кожної дії).
        if (!self::sameWorld($o)) api_error('Замовлення не знайдено.', 404);
        return $o;
    }

    /** Тестове замовлення живе лише в тестовому режимі (позначка в самому замовленні: у замовлення лабораторії немає клієнта-користувача). */
    private static function sameWorld(array $o): bool { return (int)($o['is_test'] ?? 0) === (Auth::testMode() ? 1 : 0); }
    private static function worldSql(string $a = 'o'): string { return "$a.is_test = " . (Auth::testMode() ? 1 : 0); }
    /** Хто працює із замовленнями лабораторії: приймає замовлення, бачить їх (підтверджують і видають лише Керівник і адмін). */
    public static function isLabStaff(): bool { return Auth::is('scientist', 'expert', 'admin'); }
    private static function isLab(array $o): bool { return ($o['source'] ?? 'cabinet') === 'lab';
    }

    /** Хто що бачить: клієнт своє, Науковець призначене йому, Керівник і адмін усе. */
    private static function visible(array $o, array $u): bool
    {
        if (!self::sameWorld($o)) return false;
        return ($o['client_id'] !== null && (int)$o['client_id'] === (int)$u['id']) || (int)$o['scientist_id'] === (int)$u['id'] || Perm::can('orders_view')
            || (self::isLab($o) && self::isLabStaff());
    }

    /** Чи може людина бачити пробу через замовлення (для Науковця, якому її призначено). */
    public static function grantsSample(int $sampleId, array $u): bool
    {
        $j = "orders o JOIN order_families f ON f.order_id = o.id WHERE f.sample_id = ? AND o.status <> 'cancelled'";
        if (Perm::can('orders_view')) return (bool)DB::val("SELECT 1 FROM $j AND " . self::worldSql() . " LIMIT 1", [$sampleId]);
        if (self::isLabStaff() && DB::val("SELECT 1 FROM $j AND o.source = 'lab' AND " . self::worldSql() . " LIMIT 1", [$sampleId])) return true;
        return (bool)DB::val("SELECT 1 FROM $j AND o.scientist_id = ? LIMIT 1", [$sampleId, $u['id']]);
    }

    public static function list(): void
    {
        $u = Auth::require();
        $sql = "SELECT o.id, o.code, o.source, o.kind, o.status, o.ver, o.created_at, o.updated_at, o.stage_at, o.sla_hours, o.plan_from, o.client_id, o.scientist_id, s.code AS sample_code,
                       COALESCE(c.name, o.client_name) AS client_name, sc.name AS scientist_name, (SELECT COUNT(*) FROM order_families f WHERE f.order_id = o.id) AS n_fam,
                       (SELECT COUNT(*) FROM order_families f WHERE f.order_id = o.id AND (SELECT COUNT(*) FROM wings w WHERE w.sample_id = f.sample_id AND w.landmarks IS NOT NULL AND w.excluded = 0) >= " . self::MIN_BEES . ") AS n_ready,
                       (SELECT lu.name FROM order_log l LEFT JOIN users lu ON lu.id = l.user_id WHERE l.order_id = o.id ORDER BY l.id DESC LIMIT 1) AS last_by
                FROM orders o LEFT JOIN samples s ON s.id = o.sample_id LEFT JOIN users c ON c.id = o.client_id
                LEFT JOIN users sc ON sc.id = o.scientist_id";
        $ord = "ORDER BY FIELD(o.status,'ordered','received','review','returned','in_work','approved','issued','cancelled'), o.id DESC LIMIT 500";
        if (Perm::can('orders_view')) $items = DB::all("$sql WHERE " . self::worldSql() . " $ord");
        elseif (self::isLabStaff()) $items = DB::all("$sql WHERE " . self::worldSql() . " AND (o.source = 'lab' OR o.scientist_id = ?) $ord", [$u['id']]);
        else $items = DB::all("$sql WHERE " . self::worldSql() . " AND (o.client_id = ? OR o.scientist_id = ?) ORDER BY o.id DESC LIMIT 500", [$u['id'], $u['id']]);
        foreach ($items as &$i) {
            $i['role'] = $i['client_id'] !== null && (int)$i['client_id'] === (int)$u['id'] ? 'client' : ((int)$i['scientist_id'] === (int)$u['id'] ? 'scientist' : 'staff');
            if ($i['role'] === 'client') unset($i['client_name']);
        }
        unset($i);
        // Для працівників: строк етапу й виконавці окремих зразків (ініціали на дошці), чиє підтвердження потрібне.
        if (self::isLabStaff() && $items) {
            $ids = array_map(fn($x) => (int)$x['id'], $items);
            $fx = [];
            foreach (DB::all('SELECT f.order_id, f.sample_id, f.scientist_id, f.approved_by, u.name FROM order_families f LEFT JOIN users u ON u.id = f.scientist_id
                              WHERE f.order_id IN (' . implode(',', $ids) . ')') as $r) $fx[(int)$r['order_id']][] = $r;
            foreach ($items as &$it) {
                $it['sla'] = Sla::left($it);
                $names = [];
                foreach ($fx[(int)$it['id']] ?? [] as $r) if ($r['scientist_id'] && (int)$r['scientist_id'] !== (int)$it['scientist_id']) $names[(int)$r['scientist_id']] = (string)$r['name'];
                $it['helpers'] = array_values($names);
                if ($it['status'] === 'review') {
                    $o = self::load((int)$it['id']);
                    $it['can_ok'] = self::canApproveSome($o, $u, $fx[(int)$it['id']] ?? []);
                }
            }
            unset($it);
        }
        json_response(['ok' => true, 'items' => $items, 'statuses' => self::STATUS, 'enabled' => self::enabled(), 'can_order' => self::canOrder(), 'can_lab' => self::isLabStaff(),
                       'me' => (int)$u['id'], 'perms' => Perm::mine($u)]);
    }

    public static function get(int $id): void
    {
        $u = Auth::require();
        $o = self::load($id);
        if (!self::visible($o, $u)) api_error('Замовлення не знайдено.', 404);
        $me = (int)$u['id'];
        $isClient = $o['client_id'] !== null && (int)$o['client_id'] === $me;
        $isSci = (int)$o['scientist_id'] === $me;
        $staff = Perm::can('orders_view') || (self::isLab($o) && self::isLabStaff());
        $lab = self::isLab($o);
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
        $rcv = ($o['source'] ?? '') === 'lab' ? (json_decode((string)($o['received'] ?? ''), true) ?: []) : [];
        $kn = ($o['source'] ?? '') === 'lab' ? (self::LAB_HOW[$rcv['how'] ?? ''] ?? 'Зразки в лабораторії') : (self::KINDS[$o['kind']] ?? $o['kind']);
        $out = ['id' => (int)$o['id'], 'code' => $o['code'], 'kind' => $o['kind'], 'kind_name' => $kn,
                'request' => json_decode((string)$o['request'], true), 'visit' => json_decode((string)$o['visit'], true),
                'received' => json_decode((string)$o['received'], true), 'status' => $o['status'], 'ver' => (int)$o['ver'], 'note' => $o['note'],
                'created_at' => $o['created_at'], 'updated_at' => $o['updated_at'], 'sample' => $s, 'source' => $o['source'] ?? 'cabinet',
                'ready' => !empty($o['ready']) ? array_map('intval', (array)json_decode((string)$o['ready'], true)) : null];
        if ($staff || $isSci) {   // строк і план бачать лише працівники
            $lb = DB::row('SELECT l.created_at, u.name FROM order_log l LEFT JOIN users u ON u.id = l.user_id WHERE l.order_id = ? ORDER BY l.id DESC LIMIT 1', [$id]);
            $out += ['sla' => Sla::left($o), 'accepted_at' => $o['stage_at'], 'plan_from' => $o['plan_from'], 'sla_hours' => $o['sla_hours'] !== null ? (int)$o['sla_hours'] : null,
                     'sla_default' => (int)Sla::conf()['total'], 'last_by' => $lb['name'] ?? null, 'text_ok_by' => $o['text_ok_by'] ? (int)$o['text_ok_by'] : null];
        }
        if (!$isClient || $staff || $isSci) {
            $out += ['photo_folder' => $o['photo_folder'] ?? null, 'text' => $o['text'], 'return_note' => $o['return_note'], 'scientist_id' => $o['scientist_id'] ? (int)$o['scientist_id'] : null,
                     'scientist_name' => $o['scientist_id'] ? DB::val('SELECT name FROM users WHERE id = ?', [$o['scientist_id']]) : null,
                     'client_name' => $lab ? $o['client_name'] : DB::val('SELECT name FROM users WHERE id = ?', [$o['client_id']]),
                     'client_contact' => $lab ? $o['client_contact'] : null, 'client_origin' => $lab ? $o['client_origin'] : null];
        }
        $can = [
            'delete'  => Auth::isAdmin() && $o['status'] === 'cancelled',
            'cancel'  => ($isClient && in_array($o['status'], self::CLIENT_CANCEL, true)) || (Perm::can('orders_cancel') && in_array($o['status'], self::ADMIN_CANCEL, true)),
            'assign'  => Perm::can('orders_assign') && in_array($o['status'], self::assignFrom($o), true),
            'take'    => !$o['scientist_id'] && !$isClient && Perm::can('orders_take') && self::canExecute((string)$u['role']) && in_array($o['status'], self::assignFrom($o), true),
            'plan'    => Perm::can('orders_receive') && $o['kind'] === 'visit' && in_array($o['status'], ['ordered', 'visit_planned'], true),
            'receive' => Perm::can('orders_receive') && !$lab && in_array($o['status'], self::receiveFrom($o), true),
            'write'   => $isSci && in_array($o['status'], ['in_work', 'returned'], true),
            'review'  => $o['status'] === 'review' && self::canApproveSome($o, $u, self::families($o)),
            'sample_assign' => Perm::can('orders_assign') && in_array($o['status'], ['received', 'in_work', 'returned'], true),
            'sample_take' => !$isClient && $o['scientist_id'] && Perm::can('orders_take') && self::canExecute((string)$u['role']) && in_array($o['status'], ['in_work', 'returned'], true),
            'issue'   => Perm::can('orders_issue') && $o['status'] === 'approved',
            'revise'  => (Perm::can('orders_review') || $isSci) && in_array($o['status'], ['approved', 'issued'], true),
        ];
        $resp = ['ok' => true, 'order' => $out, 'versions' => $vers, 'log' => $log, 'can' => $can,
                 'statuses' => self::STATUS, 'disclaimer' => self::DISCLAIMER,
                 'own_work' => $staff && $isSci && $o['status'] === 'review' && !$can['review']];
        if (Perm::can('orders_assign') && !in_array($o['status'], ['issued', 'cancelled'], true)) {
            $can['schedule'] = true; $resp['can']['schedule'] = true;
            $resp['planned'] = DB::all("SELECT o.id, o.plan_from, COALESCE(sc.name, '') AS who FROM orders o LEFT JOIN users sc ON sc.id = o.scientist_id
                                        WHERE o.plan_from IS NOT NULL AND o.plan_from >= CURDATE() - INTERVAL 7 DAY AND o.status NOT IN ('issued','cancelled') AND o.id <> ? AND " . self::worldSql() . ' LIMIT 300', [$id]);
        }
        if ($can['assign']) {
            $resp['scientists'] = array_values(array_filter(DB::all("SELECT id, name, role FROM users WHERE role IN ('scientist','expert','admin') AND blocked = 0 AND id <> ? AND is_test = " . (Auth::testMode() ? 1 : 0) . " ORDER BY name", [(int)$o['client_id']]),
                fn($x) => self::canExecute((string)$x['role'])));
            foreach ($resp['scientists'] as &$x) { $x['role_name'] = Auth::roleName($x['role']); $x['me'] = (int)$x['id'] === $me; unset($x['role']); }
            unset($x);
        }
        if ($o['status'] === 'review' || $can['write']) $resp['summary'] = self::snapshot((int)$o['sample_id']);
        $fams = self::families($o);
        $work = in_array($o['status'], ['in_work', 'returned', 'review'], true);
        foreach ($fams as &$f) {
            if ($isSci || $staff) {
                if ($work) $f['table'] = self::table($o, $f);
                if ($isSci || $work) $f['measure'] = self::measureData($o, $f) + ['can' => $can['write']];
            }
            if ($isClient && !$staff && !$isSci && $f['received']) $f['received'] = array_intersect_key($f['received'], array_flip(['hive', 'n_bees']));
            // Та сама матка вже траплялась в інших замовленнях: показуємо лабораторії (не забороняємо, не обʼєднуємо).
            if (($staff || $isSci) && !empty($f['queen_norm']))
                $f['queen_seen'] = array_column(DB::all('SELECT DISTINCT o.id, o.code FROM samples s JOIN orders o ON o.id = s.order_id
                    WHERE s.queen_norm = ? AND s.order_id <> ? AND o.is_test = ? AND o.status <> \'cancelled\' ORDER BY o.id DESC LIMIT 5', [$f['queen_norm'], $o['id'], (int)$o['is_test']]), 'code', 'id');
        }
        unset($f);
        foreach ($fams as &$f) {
            $f['passport'] = self::docPassport($f['sample_id']);
            // Для таблиці зразків (1.32.0): скільки крил з точками й бджіл з виміряним хоботком.
            $f['n_wings'] = (int)DB::val('SELECT COUNT(DISTINCT bee_no) FROM wings WHERE sample_id = ? AND landmarks IS NOT NULL AND excluded = 0', [$f['sample_id']]);
            $f['n_prob'] = (int)DB::val("SELECT COUNT(*) FROM bee_traits WHERE sample_id = ? AND JSON_EXTRACT(data, '$.proboscis') IS NOT NULL", [$f['sample_id']]);
            if ($isSci || $staff) $f['journal'] = self::journal($f['sample_id']);
        }
        unset($f);
        $resp['families'] = $fams;
        $resp['lab_name'] = (string)Settings::get('lab_name');
        $resp['can']['families'] = (Perm::can('orders_receive') || $isSci) && in_array($o['status'], ['ordered', 'visit_planned', 'received', 'unfit', 'in_work', 'returned'], true);
        $resp['can']['repeat'] = ($isClient || Perm::can('orders_receive')) && self::enabled() && (bool)array_filter($vers, fn($v) => $v['issued_at'] !== null);
        if ($lab) {
            $resp['can']['families'] = false;
            $resp['can']['repeat'] = false;
            $resp['can']['links'] = Perm::can('orders_issue') && $o['status'] === 'issued';
            if ($staff || self::isLabStaff()) $resp['links'] = ResultLinks::list($id);
        }
        if ($resp['can']['families'] && !$lab) $resp['colonies'] = DB::all('SELECT c.id, c.code, a.name AS apiary FROM colonies c JOIN apiaries a ON a.id = c.apiary_id WHERE c.user_id = ? ORDER BY a.name, c.code', [$o['client_id']]);
        if ($o['prev_id']) $resp['prev'] = self::prevInfo($o);
        $resp['next'] = array_values(array_filter(DB::all('SELECT * FROM orders WHERE prev_id = ? ORDER BY id', [$id]), fn($n) => self::visible($n, $u)));
        $resp['next'] = array_map(fn($n) => ['id' => (int)$n['id'], 'code' => $n['code'], 'status' => $n['status']], $resp['next']);
        json_response($resp);
    }

    public static function formsVersion(): string
    {
        $j = json_decode((string)@file_get_contents(dirname(__DIR__, 2) . '/assets/data/doc_forms.json'), true);
        return (string)($j['version'] ?? '');
    }

    /** Паспорт проби для документів (09, додаток А): ті самі поля, що в шаблоні даних. */
    private static function docPassport(int $sid): array
    {
        $p = Forms::sampleSheets($sid)['passport'][0] ?? [];
        return array_filter($p, fn($v) => $v !== null && $v !== '');
    }

    /** Робочий журнал вимірювань (09, додаток В): одна бджола - один рядок. */
    private static function journal(int $sid): array
    {
        $rows = []; $who = []; $last = null;
        foreach (DB::all('SELECT bee_no, data, updated_at FROM bee_traits WHERE sample_id = ? ORDER BY bee_no', [$sid]) as $t) {
            $d = json_decode($t['data'], true) ?: [];
            foreach (($d['_src'] ?? []) as $x) if (!empty($x['by'])) $who[(int)$x['by']] = 1;
            unset($d['_src']);
            $rows[(int)$t['bee_no']] = $d;
            if ($t['updated_at'] > $last) $last = $t['updated_at'];
        }
        $scale = null;
        foreach (DB::all('SELECT bee_no, side, ci_alpatov, ds_sign, px_per_mm, user_id FROM wings WHERE sample_id = ? AND landmarks IS NOT NULL AND excluded = 0 ORDER BY bee_no, side DESC', [$sid]) as $w) {
            $b = (int)$w['bee_no'];
            $who[(int)$w['user_id']] = 1;
            if ($w['px_per_mm']) $scale = (float)$w['px_per_mm'];
            if (isset($rows[$b]['_wing'])) continue;
            $rows[$b] = ($rows[$b] ?? []) + ['_wing' => ['side' => $w['side'], 'ci' => $w['ci_alpatov'] !== null ? (float)$w['ci_alpatov'] : null, 'ds' => $w['ds_sign'] !== null ? (int)$w['ds_sign'] : null]];
        }
        ksort($rows);
        $names = $who ? array_column(DB::all('SELECT name FROM users WHERE id IN (' . implode(',', array_map('intval', array_keys($who))) . ')'), 'name') : [];
        return ['bees' => array_map(fn($b, $d) => ['bee' => $b] + $d, array_keys($rows), $rows), 'operators' => array_values(array_filter($names)), 'measured' => $last, 'px_per_mm' => $scale];
    }

    /** Попереднє дослідження для порівняння: таблиці останньої виданої версії по сімʼях (за сімʼєю, colony_id). */
    private static function prevInfo(array $o): ?array
    {
        $p = DB::row('SELECT id, code FROM orders WHERE id = ?', [$o['prev_id']]);
        if (!$p) return null;
        $v = DB::row('SELECT ver, snapshot, issued_at FROM order_versions WHERE order_id = ? AND issued_at IS NOT NULL ORDER BY ver DESC LIMIT 1', [$p['id']]);
        $sn = $v ? (json_decode((string)$v['snapshot'], true) ?: []) : [];
        $by = [];
        foreach (($sn['families'] ?? []) as $f) $by[(string)($f['colony_id'] ?? '')] = array_column($f['table']['rows'] ?? [], 'value', 'label');
        if (!$by && !empty($sn['table'])) {
            $cid = (int)DB::val('SELECT s.colony_id FROM orders o JOIN samples s ON s.id = o.sample_id WHERE o.id = ?', [$p['id']]);
            $by[(string)$cid] = array_column($sn['table']['rows'] ?? [], 'value', 'label');
        }
        return ['id' => (int)$p['id'], 'code' => $p['code'], 'ver' => $v ? (int)$v['ver'] : null, 'issued_at' => $v['issued_at'] ?? null, 'by_colony' => (object)$by];
    }

    /** Знімок показників проби в мить подання на підтвердження: щоб висновок не «поплив», якщо проба зміниться. */
    private static function snapshot(int $sampleId, ?array $o = null): array
    {
        $r = Forms::sampleSheets($sampleId)['conclusion'][0] ?? [];
        $keep = ['sample', 'purpose', 'n_bees', 'n_wings', 'ci_alpatov_mean', 'ci_goetze_mean', 'ds_pos_share', 'ds_neg_share',
                 'proboscis_mean', 't3_transverse_mean', 'sampled_on', 'analyzed_at', 'algo_ver'];
        $out = array_intersect_key($r, array_flip($keep));
        if ($o) {
            // Разом з таблицею заморожуємо дані документів (паспорт, журнал вимірів) і версію їхніх шаблонів.
            $fams = self::families($o);
            // Видача частинами (1.28.0): у версію йдуть лише позначені готовими зразки, решта - у наступну версію.
            $ready = !empty($o['ready']) ? array_map('intval', (array)json_decode((string)$o['ready'], true)) : [];
            if ($ready) { $all = count($fams); $fams = array_values(array_filter($fams, fn($f) => in_array((int)$f['sample_id'], $ready, true))); $out['part'] = ['n' => count($fams), 'total' => $all]; }
            $out['families'] = array_map(fn($f) => ['sample_id' => $f['sample_id'], 'code' => $f['code'], 'colony' => $f['colony'], 'colony_id' => $f['colony_id'],
                                                    'apiary' => $f['apiary'], 'site_address' => $f['site_address'] ?? null, 'queen_ref' => $f['queen_ref'] ?? null,
                                                    'received' => $f['received'], 'table' => self::table($o, $f),
                                                    'purpose' => $f['purpose'] ?? null, 'sampled_on' => DB::val('SELECT date FROM samples WHERE id = ?', [$f['sample_id']]),
                                                    'mean_wing' => self::meanWing((int)$f['sample_id']),
                                                    'passport' => self::docPassport($f['sample_id']), 'journal' => self::journal($f['sample_id'])], $fams);
            $out['forms_ver'] = self::formsVersion();
            $out['lab_name'] = (string)Settings::get('lab_name');
            $out['table'] = $out['families'][0]['table'] ?? null;
            if ($o['prev_id']) $out['prev'] = self::prevInfo($o);
            $out['norms_ver'] = Settings::normsVersion();
            $me = Auth::user();
            $out['approver'] = ['name' => $me['name'], 'position' => $me['position'] ?? null];
            $ex = $o['scientist_id'] ? DB::row('SELECT name, position FROM users WHERE id = ?', [$o['scientist_id']]) : null;
            $out['executor'] = $ex ? ['name' => $ex['name'], 'position' => $ex['position'] ?? null] : null;
        }
        return $out;
    }

    public static function create(): void
    {
        $u = Auth::require();
        if (!self::enabled()) api_error('Замовлення висновку поки вимкнено.', 403);
        if (!self::canOrder()) api_error('Замовити висновок може Користувач або Селекціонер.', 403);
        $in = input();
        // Кілька сімей: кожна сімʼя - своя проба. Перша - основна (orders.sample_id, як було до 1.21).
        $sids = array_values(array_unique(array_filter(array_map('intval', array_merge([(int)($in['sample_id'] ?? 0)], (array)($in['sample_ids'] ?? []))))));
        if (!$sids) throw new InvalidArgumentException('Оберіть пробу.');
        if (count($sids) > 50) throw new InvalidArgumentException('В одному замовленні до 50 сімей.');
        $kind = in_array($in['kind'] ?? 'photo', ['photo', 'visit', 'post'], true) ? ($in['kind'] ?? 'photo') : 'photo';
        foreach ($sids as $sid) {
            $s = DB::row('SELECT id, code FROM samples WHERE id = ? AND user_id = ?', [$sid, $u['id']]) ?? api_error('Пробу не знайдено.', 404);
            if ($kind === 'photo' && !(int)DB::val('SELECT COUNT(*) FROM wings WHERE sample_id = ? AND landmarks IS NOT NULL AND excluded = 0', [$sid]))
                throw new InvalidArgumentException('У пробі ' . $s['code'] . ' ще немає розпізнаних крил. Додайте фото або оберіть «Приїдьте на пасіку» чи «Надішлю поштою».');
            if (DB::val("SELECT 1 FROM orders o JOIN order_families f ON f.order_id = o.id WHERE f.sample_id = ? AND o.status NOT IN ('issued','cancelled') LIMIT 1", [$sid]))
                throw new InvalidArgumentException('На пробу ' . $s['code'] . ' вже є замовлення в роботі.');
        }
        $prev = null;
        if (trim((string)($in['prev_code'] ?? '')) !== '') {
            $prev = DB::row('SELECT id, client_id FROM orders WHERE code = ?', [strtoupper(trim((string)$in['prev_code']))]);
            if (!$prev || (int)$prev['client_id'] !== (int)$u['id']) throw new InvalidArgumentException('Попереднє дослідження з таким номером у вас не знайдено.');
        }
        // Інші сімʼї для виїзду чи зразків поштою: кафедра відбере бджіл і з них, для кожної - нова проба.
        $cols = [];
        if ($kind !== 'photo') {
            $have = array_map('intval', array_column(DB::all('SELECT colony_id FROM samples WHERE id IN (' . implode(',', array_map('intval', $sids)) . ')'), 'colony_id'));
            foreach (array_unique(array_map('intval', (array)($in['colony_ids'] ?? []))) as $cid) {
                if (in_array($cid, $have, true)) continue;
                if (!DB::val('SELECT 1 FROM colonies WHERE id = ? AND user_id = ?', [$cid, $u['id']])) throw new InvalidArgumentException('Сімʼю не знайдено.');
                $cols[] = $cid;
            }
            if (count($sids) + count($cols) > 50) throw new InvalidArgumentException('В одному замовленні до 50 сімей.');
        }
        $id = self::make((int)$u['id'], $sids, $kind, self::request($kind, $in, count($sids) + count($cols)), trim(mb_substr((string)($in['note'] ?? ''), 0, 1000)) ?: null, $prev ? (int)$prev['id'] : null, null, $cols);
        json_response(['ok' => true, 'id' => $id]);
    }

    /**
     * Замовлення лабораторії (1.27.0): зразки від клієнта без облікового запису. Клієнт лише текстом, зразки без пасіки й сімʼї:
     * напис з пакета, бджіл, придатний чи ні, за бажанням матка. Одне натискання - одне замовлення з усіма зразками.
     * Повтор після обриву звʼязку відсікає ключ зміни (SyncOps), як і для черги з пристрою.
     */
    public static function labCreate(): void
    {
        $u = Auth::require();
        if (!self::isLabStaff() || !Perm::can('orders_receive')) api_error('Замовлення лабораторії приймають працівники з правом «Приймати замовлення й зразки».', 403);
        $in = input();
        $t = fn($v, int $n) => trim(mb_substr((string)$v, 0, $n));
        $name = $t($in['client_name'] ?? '', 190);
        if (mb_strlen($name) < 2) throw new InvalidArgumentException('Вкажіть клієнта: імʼя або організацію.');
        $contact = $t($in['client_contact'] ?? '', 190);
        $rows = array_values((array)($in['samples'] ?? []));
        if (!$rows) throw new InvalidArgumentException('Додайте хоча б один зразок.');
        if (count($rows) > 1000) throw new InvalidArgumentException('Забагато зразків в одному замовленні: розділіть його на кілька.');
        $purpose = ($in['purpose'] ?? 'O') === 'P' ? 'P' : 'O';
        $date = self::dateIn(($in['date'] ?? '') ?: date('Y-m-d'), false);
        $by = $t($in['by'] ?? '', 200) ?: (string)($u['name'] ?? '');
        // Дата відбору (методика 09, 9.8: обовʼязкова у висновку ознайомчого дослідження); не вказано - лишаємо порожньою, не вигадуємо.
        $sampled = ($in['sampled'] ?? '') !== '' ? self::dateIn($in['sampled'], false) : null;
        $S = [];
        foreach ($rows as $i => $r) {
            $fit = ($r['fit'] ?? 'yes') === 'no' ? 'no' : 'yes';
            // Бджіл і вагу при прийомі не вносять (Євген, 25.12.2026). Кількість у результаті - скільки виміряно.
            $x = ['mark' => $t($r['mark'] ?? '', 120) ?: null, 'n_bees' => max(0, min(5000, (int)($r['n_bees'] ?? 0))), 'fit' => $fit,
                  'reason' => $t($r['reason'] ?? '', 300) ?: null, 'queen_ref' => $t($r['queen_ref'] ?? '', 60) ?: null,
                  'queen_year' => ($qy = (int)($r['queen_year'] ?? 0)) >= 1990 && $qy <= 2100 ? $qy : null,
                  'site' => $t($r['site'] ?? '', 120) ?: null, 'site_address' => $t($r['site_address'] ?? '', 255) ?: null];
            if ($fit === 'no' && !$x['reason']) throw new InvalidArgumentException('Зразок ' . ($i + 1) . ': напишіть, чому непридатний.');
            $S[] = $x;
        }
        $test = Auth::testMode() ? 1 : 0;
        $id = DB::tx(function () use ($u, $name, $contact, $in, $t, $S, $purpose, $date, $by, $test, $sampled) {
            $allBad = !array_filter($S, fn($x) => $x['fit'] === 'yes');
            $n = array_sum(array_column($S, 'n_bees'));
            $rec = ['date' => $date, 'by' => $by, 'by_id' => (int)(Auth::real()['id'] ?? $u['id']), 'n_bees' => $n ?: null, 'fit' => $allBad ? 'no' : 'yes',
                    'note' => $allBad ? 'Усі зразки непридатні.' : null, 'parcel' => $t($in['parcel'] ?? '', 60) ?: null,
                    // Як потрапили зразки (відібрали самі, надіслали, принесли) і хто відібрав (методика 09, 6.5.1, паспорт проби). Необовʼязкові.
                    'how' => in_array($in['how'] ?? '', ['self', 'post', 'brought'], true) ? $in['how'] : null, 'sampled_by' => $t($in['sampled_by'] ?? '', 120) ?: null];
            $id = DB::insert('orders', ['client_id' => null, 'stage_at' => self::utc(), 'client_name' => $name, 'client_contact' => $contact ?: null, 'client_origin' => $t($in['client_origin'] ?? '', 190) ?: null,
                                        'source' => 'lab', 'is_test' => $test, 'sample_id' => 0, 'kind' => 'post', 'status' => $allBad ? 'unfit' : 'received',
                                        'note' => $t($in['note'] ?? '', 1000) ?: null, 'received' => json_encode($rec, JSON_UNESCAPED_UNICODE),
                                        'ver' => 1, 'created_at' => self::utc(), 'updated_at' => self::utc()]);
            $own = strtoupper($t($in['code'] ?? '', 40));
            if ($own !== '') self::checkCode($own, 0);
            $code = $own !== '' ? $own : self::nextCode();
            $first = 0;
            foreach ($S as $i => $x) {
                $sc = $code . '-' . str_pad((string)($i + 1), count($S) > 99 ? 3 : 2, '0', STR_PAD_LEFT);
                $sid = DB::insert('samples', ['user_id' => null, 'colony_id' => null, 'order_id' => $id, 'code' => $sc, 'client_mark' => $x['mark'],
                                              'queen_ref' => $x['queen_ref'], 'queen_norm' => self::queenNorm($x['queen_ref']), 'queen_year' => $x['queen_year'], 'site' => $x['site'], 'site_address' => $x['site_address'], 'purpose' => $purpose, 'date' => $sampled,
                                              'caste' => 'worker', 'n_bees' => $x['n_bees'] ?: null, 'status' => 'draft', 'created_at' => now()]);
                $first = $first ?: $sid;
                DB::insert('order_families', ['order_id' => $id, 'sample_id' => $sid, 'sort' => $i + 1, 'created_at' => self::utc(),
                    'received' => json_encode(['date' => $date, 'n_bees' => $x['n_bees'] ?: null, 'hive' => $x['mark'], 'fit' => $x['fit'], 'reason' => $x['reason']], JSON_UNESCAPED_UNICODE)]);
            }
            DB::update('orders', ['code' => $code, 'sample_id' => $first], 'id = ?', [$id]);
            self::log($id, (int)$u['id'], $allBad ? 'unfit' : 'received', 'Замовлення прийнято в лабораторії: зразків ' . count($S) . ($n ? ', бджіл ' . $n : '')
                . (($bad = count(array_filter($S, fn($x) => $x['fit'] === 'no'))) ? ', непридатних ' . $bad : ''));
            return $id;
        });
        json_response(['ok' => true, 'id' => $id, 'code' => DB::val('SELECT code FROM orders WHERE id = ?', [$id])]);
    }

    /**
     * Наступний номер замовлення: ПРЕФІКС-РІК-0001, щороку спочатку. Лічильник лежить у meta й береться під блокуванням рядка,
     * тож двоє одночасно не отримають однаковий, а звільнений (скасований чи перейменований) номер повторно не видається.
     * Перший раз за рік лічильник стає за найбільшим наявним номером цього року.
     */
    public static function nextCode(): string
    {
        $pre = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', (string)Settings::get('order_prefix')) ?: 'BM');
        $dig = max(3, min(6, (int)(Settings::get('order_digits') ?: 4)));
        $y = gmdate('Y');
        $k = 'order_seq_' . $pre . '_' . $y;
        $max = 0;
        foreach (DB::all('SELECT code FROM orders WHERE code LIKE ?', ["$pre-$y-%"]) as $r)
            if (preg_match('/^' . $pre . '-' . $y . '-(\d+)$/', (string)$r['code'], $m)) $max = max($max, (int)$m[1]);
        DB::query('INSERT IGNORE INTO meta (k, v) VALUES (?, ?)', [$k, (string)$max]);
        $n = (int)DB::val('SELECT v FROM meta WHERE k = ? FOR UPDATE', [$k]);
        do { $n++; $code = sprintf('%s-%s-%0' . $dig . 'd', $pre, $y, $n); } while (DB::val('SELECT 1 FROM orders WHERE code = ?', [$code]));
        DB::query('UPDATE meta SET v = ? WHERE k = ?', [(string)$n, $k]);
        return $code;
    }

    /** Свій номер (наприклад, з журналу кафедри): латиниця, цифри й дефіс, не зайнятий іншим замовленням. */
    private static function checkCode(string $code, int $selfId): void
    {
        if (!preg_match('/^[A-Z0-9][A-Z0-9-]{2,38}[A-Z0-9]$/', $code)) throw new InvalidArgumentException('Номер: латинські літери, цифри й дефіс, від 4 до 40 знаків.');
        $o = DB::row('SELECT id, code, client_name, client_id FROM orders WHERE code = ? AND id <> ?', [$code, $selfId]);
        if ($o) throw new InvalidArgumentException('Номер ' . $code . ' уже має інше замовлення'
            . (($who = $o['client_name'] ?: DB::val('SELECT name FROM users WHERE id = ?', [(int)$o['client_id']])) ? ' (' . $who . ')' : '') . '.');
    }

    /** Змінити номер замовлення до видачі результату. Коди зразків ідуть за ним; етикетки тоді треба надрукувати знову. */
    public static function recode(int $id): void
    {
        $u = Auth::require();
        if (!self::isLabStaff()) api_error('Номер змінює команда кафедри.', 403);
        $o = self::load($id);
        if (!self::visible($o, $u)) api_error('Замовлення не знайдено.', 404);
        if ($o['status'] === 'issued' || DB::val('SELECT 1 FROM order_versions WHERE order_id = ? AND issued_at IS NOT NULL', [$id])) throw new InvalidArgumentException('Після видачі результату номер не змінюється.');
        $code = strtoupper(trim(mb_substr((string)(input()['code'] ?? ''), 0, 40)));
        if ($code === $o['code']) json_response(['ok' => true, 'code' => $code]);
        self::checkCode($code, $id);
        DB::tx(function () use ($id, $o, $code, $u) {
            DB::update('orders', ['code' => $code, 'updated_at' => self::utc()], 'id = ?', [$id]);
            if (self::isLab($o)) foreach (DB::all('SELECT id, code FROM samples WHERE order_id = ?', [$id]) as $s)
                if (str_starts_with((string)$s['code'], $o['code'] . '-')) DB::update('samples', ['code' => $code . substr($s['code'], strlen($o['code']))], 'id = ?', [$s['id']]);
            self::log($id, (int)$u['id'], 'recode', $o['code'] . ' → ' . $code);
        });
        json_response(['ok' => true, 'code' => $code, 'reprint' => self::isLab($o)]);
    }

    /** Номер матки для порівняння (майбутня синхронізація з BeeU): лише літери й цифри, великими. Нічого не вгадуємо. */
    public static function queenNorm(?string $q): ?string
    {
        $n = $q === null ? '' : mb_strtoupper(preg_replace('/[^\p{L}\p{N}]+/u', '', $q));
        return $n !== '' ? mb_substr($n, 0, 60) : null;
    }

    /** Архів виданих результатів: пошук за номером, клієнтом, телефоном і датою видачі. Для команди кафедри. */
    /**
     * Клієнти лабораторії, які вже звертались (1.28.0): з попередніх замовлень, без окремої таблиці й без облікових записів.
     * Пошук за імʼям або телефоном (цифри). Видно лише працівникам лабораторії, лише свого «світу» (тест / справжні).
     * Вибраний клієнт лише підставляє текст у нове замовлення: видані документи не змінюються.
     */
    public static function labClients(): void
    {
        Auth::require();
        if (!self::isLabStaff()) api_error('Лише для працівників лабораторії.', 403);
        $q = trim(mb_substr((string)($_GET['q'] ?? ''), 0, 60));
        $digits = preg_replace('/\D+/', '', $q);
        $where = "source = 'lab' AND is_test = ? AND client_name IS NOT NULL"; $p = [Auth::testMode() ? 1 : 0];
        if ($q !== '') {
            $where .= ' AND (client_name LIKE ?' . (strlen($digits) >= 4 ? " OR REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(client_contact, ' ', ''), '-', ''), '(', ''), ')', ''), '+', '') LIKE ?" : '') . ')';
            $p[] = '%' . addcslashes($q, '%_\\') . '%';
            if (strlen($digits) >= 4) $p[] = '%' . $digits . '%';
        }
        $out = []; $key = fn($n, $c) => mb_strtolower(trim((string)$n)) . '|' . preg_replace('/\D+/', '', (string)$c);
        foreach (DB::all("SELECT id, client_name, client_contact, client_origin, created_at FROM orders WHERE $where ORDER BY id DESC LIMIT 300", $p) as $o) {
            $k = $key($o['client_name'], $o['client_contact']);
            if (!isset($out[$k])) {
                if (count($out) >= 15) continue;
                $out[$k] = ['name' => $o['client_name'], 'contact' => $o['client_contact'], 'origin' => $o['client_origin'], 'last' => substr((string)$o['created_at'], 0, 10), 'orders' => 0, 'ids' => [], 'sites' => []];
            }
            $out[$k]['orders']++; if (count($out[$k]['ids']) < 20) $out[$k]['ids'][] = (int)$o['id'];
        }
        foreach ($out as &$c) {
            $seen = [];
            foreach (DB::all('SELECT site, site_address FROM samples WHERE order_id IN (' . implode(',', $c['ids']) . ') AND (site IS NOT NULL OR site_address IS NOT NULL) ORDER BY id DESC', []) as $s) {
                $sk = mb_strtolower(($s['site'] ?? '') . '|' . ($s['site_address'] ?? ''));
                if (isset($seen[$sk]) || count($c['sites']) >= 10) continue;
                $seen[$sk] = 1; $c['sites'][] = ['name' => $s['site'], 'address' => $s['site_address']];
            }
            if (!$c['sites'] && $c['origin']) $c['sites'][] = ['name' => null, 'address' => $c['origin']];
            unset($c['ids']);
        }
        unset($c);
        json_response(['ok' => true, 'items' => array_values($out)]);
    }

    /**
     * Пошук по всіх замовленнях, поточних і архівних (1.31.0): номер, код зразка, напис з пакета, клієнт, телефон, пасіка, номер матки.
     * Фільтр: рік створення й стан (closed = видані й скасовані). Видані й скасовані з дошки зникають, але тут лишаються назавжди.
     */
    public static function archive(): void
    {
        $u = Auth::require();
        if (!self::isLabStaff()) api_error('Архів бачить команда кафедри.', 403);
        $q = trim(mb_substr((string)($_GET['q'] ?? ''), 0, 100));
        $st = (string)($_GET['status'] ?? 'closed');
        $w = [self::worldSql()]; $p = [];
        if (!Perm::can('orders_view')) $w[] = "(o.source = 'lab' OR o.scientist_id = " . (int)$u['id'] . ")";
        if ($st === 'closed') $w[] = "o.status IN ('issued','cancelled')";
        elseif ($st === 'open') $w[] = "o.status NOT IN ('issued','cancelled')";
        elseif (isset(self::STATUS[$st])) { $w[] = 'o.status = ?'; $p[] = $st; }
        $y = (int)($_GET['year'] ?? 0);
        if ($y >= 2020 && $y <= 2100) { $w[] = 'YEAR(o.created_at) = ?'; $p[] = $y; }
        foreach (['from' => '>=', 'to' => '<='] as $k => $op) {
            $d = (string)($_GET[$k] ?? '');
            if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $d)) { $w[] = "DATE(o.created_at) $op ?"; $p[] = $d; }
        }
        if ($q !== '') {
            $l = '%' . addcslashes($q, '%_\\') . '%';
            $w[] = "(o.code LIKE ? OR COALESCE(c.name, o.client_name) LIKE ? OR o.client_contact LIKE ? OR EXISTS (
                      SELECT 1 FROM order_families f JOIN samples s2 ON s2.id = f.sample_id LEFT JOIN colonies c2 ON c2.id = s2.colony_id LEFT JOIN apiaries a2 ON a2.id = c2.apiary_id
                      WHERE f.order_id = o.id AND (s2.code LIKE ? OR s2.client_mark LIKE ? OR s2.site LIKE ? OR a2.name LIKE ? OR s2.queen_ref LIKE ? OR CONCAT(o.id, '-', f.sort) = ?)))";
            array_push($p, $l, $l, $l, $l, $l, $l, $l, $l, $q);
        }
        $items = DB::all("SELECT o.id, o.code, o.source, o.status, o.created_at, o.updated_at, COALESCE(c.name, o.client_name) AS client_name, sc.name AS scientist_name,
                                 (SELECT MAX(v.issued_at) FROM order_versions v WHERE v.order_id = o.id) AS issued_at,
                                 (SELECT COUNT(*) FROM order_families f WHERE f.order_id = o.id) AS n_fam
                          FROM orders o LEFT JOIN users c ON c.id = o.client_id LEFT JOIN users sc ON sc.id = o.scientist_id
                          WHERE " . implode(' AND ', $w) . " ORDER BY o.updated_at DESC LIMIT 300", $p);
        $years = array_map('intval', array_column(DB::all('SELECT DISTINCT YEAR(created_at) AS y FROM orders o WHERE ' . self::worldSql() . ' ORDER BY y DESC'), 'y'));
        json_response(['ok' => true, 'items' => $items, 'statuses' => self::STATUS, 'years' => $years]);
    }

    /** Що клієнт пише про виїзд чи зразки поштою. */
    private static function request(string $kind, array $in, int $families): ?array
    {
        $t = fn(string $k, int $n) => trim(mb_substr((string)($in[$k] ?? ''), 0, $n));
        if ($kind === 'visit') {
            $req = ['address' => $t('address', 300), 'contact' => $t('contact', 200), 'dates' => $t('dates', 200),
                    'families' => max($families, min(500, (int)($in['families'] ?? 1)))];
            if (mb_strlen($req['address']) < 5) throw new InvalidArgumentException('Вкажіть адресу пасіки.');
            if (mb_strlen($req['contact']) < 5) throw new InvalidArgumentException('Вкажіть, як з вами звʼязатися (телефон).');
            return $req;
        }
        if ($kind === 'post') return ['parcel' => $t('parcel', 60), 'carrier' => $t('carrier', 60)];
        return null;
    }

    private static function make(int $clientId, array $sids, string $kind, ?array $req, ?string $note, ?int $prevId, ?string $logNote = null, array $cols = []): int
    {
        return DB::tx(function () use ($clientId, $sids, $kind, $req, $note, $prevId, $logNote, $cols) {
            $id = DB::insert('orders', ['client_id' => $clientId, 'is_test' => (int)DB::val('SELECT is_test FROM users WHERE id = ?', [$clientId]), 'sample_id' => $sids[0], 'note' => $note, 'status' => 'ordered', 'prev_id' => $prevId,
                                        'kind' => $kind, 'request' => $req ? json_encode($req, JSON_UNESCAPED_UNICODE) : null,
                                        'ver' => 1, 'created_at' => self::utc(), 'updated_at' => self::utc()]);
            $code = self::nextCode();
            DB::update('orders', ['code' => $code], 'id = ?', [$id]);
            $purpose = DB::val('SELECT purpose FROM samples WHERE id = ?', [$sids[0]]);
            foreach ($cols as $cid) $sids[] = self::newSample(['code' => $code, 'client_id' => $clientId], $cid, count($sids) + 1, $purpose);
            foreach ($sids as $i => $sid) DB::insert('order_families', ['order_id' => $id, 'sample_id' => $sid, 'sort' => $i + 1, 'created_at' => self::utc()]);
            $prevCode = $prevId ? DB::val('SELECT code FROM orders WHERE id = ?', [$prevId]) : null;
            self::log($id, (int)(Auth::real()['id'] ?? $clientId), 'ordered', $logNote ?? trim(self::KINDS[$kind] . (count($sids) > 1 ? ', сімей: ' . count($sids) : '')
                . ($prevCode ? ', повторне до ' . $prevCode : '') . ($note ? '. ' . $note : '')));
            return $id;
        });
    }

    /** Нова проба в сімʼї клієнта для цього дослідження (код = номер дослідження + порядковий номер). */
    private static function newSample(array $o, int $colonyId, int $n, ?string $purpose): int
    {
        $code = $o['code'] . '-' . $n;
        while (DB::val('SELECT 1 FROM samples WHERE user_id = ? AND code = ?', [$o['client_id'], $code])) $code .= 'a';
        return DB::insert('samples', ['user_id' => $o['client_id'], 'colony_id' => $colonyId, 'code' => $code, 'purpose' => $purpose ?: 'O',
                                      'date' => date('Y-m-d'), 'caste' => 'worker', 'status' => 'draft', 'created_at' => now(),
                                      'notes' => 'Створено для дослідження ' . $o['code'] . '.']);
    }

    /** Сімʼї замовлення з пробами. Для старих записів без order_families - основна проба. */
    private static function families(array $o): array
    {
        $rows = DB::all('SELECT f.sample_id, f.sort, f.received, f.compare, f.scientist_id AS sci_id, su.name AS sci_name, f.approved_by AS ok_by, ou.name AS ok_name, s.code, s.purpose, s.colony_id, COALESCE(c.code, s.client_mark) AS colony, s.client_mark AS mark,
                                s.queen_ref, s.queen_year, COALESCE(a.name, s.site) AS apiary, s.site_address, s.date AS sampled_on, s.queen_norm
                         FROM order_families f JOIN samples s ON s.id = f.sample_id LEFT JOIN colonies c ON c.id = s.colony_id LEFT JOIN apiaries a ON a.id = c.apiary_id
                              LEFT JOIN users su ON su.id = f.scientist_id LEFT JOIN users ou ON ou.id = f.approved_by
                         WHERE f.order_id = ? ORDER BY f.sort, f.id', [$o['id']]);
        if (!$rows) $rows = DB::all('SELECT s.id AS sample_id, 1 AS sort, NULL AS received, NULL AS compare, s.code, s.purpose, s.colony_id, c.code AS colony, a.name AS apiary
                                     FROM samples s LEFT JOIN colonies c ON c.id = s.colony_id LEFT JOIN apiaries a ON a.id = c.apiary_id WHERE s.id = ?', [$o['sample_id']]);
        foreach ($rows as &$r) {
            $r['sci_id'] = isset($r['sci_id']) ? (int)$r['sci_id'] ?: null : null; $r['ok_by'] = isset($r['ok_by']) ? (int)$r['ok_by'] ?: null : null;
            $r['sample_id'] = (int)$r['sample_id']; $r['colony_id'] = $r['colony_id'] !== null ? (int)$r['colony_id'] : null;
            $r['received'] = json_decode((string)$r['received'], true);
            if (!$r['received'] && $r['sample_id'] === (int)$o['sample_id']) $r['received'] = json_decode((string)$o['received'], true);
            if (!$r['compare'] && $r['sample_id'] === (int)$o['sample_id']) $r['compare'] = $o['compare'];
        }
        unset($r);
        return $rows;
    }

    private static function family(array $o, $sid): array
    {
        $sid = (int)($sid ?: $o['sample_id']);
        foreach (self::families($o) as $f) if ($f['sample_id'] === $sid) return $f;
        throw new InvalidArgumentException('Ця проба не належить до замовлення.');
    }

    /** Додати сімʼю на пасіці (виїзд чи зразки поштою з кількох сімʼями): нова проба в сімʼї клієнта. */
    public static function familyAdd(int $id): void
    {
        $u = Auth::require();
        $o = self::load($id);
        if (!Perm::can('orders_receive') && (int)$o['scientist_id'] !== (int)$u['id']) api_error('Сімʼї додає команда дослідження.', 403);
        if (!in_array($o['status'], ['ordered', 'visit_planned', 'received', 'unfit', 'in_work', 'returned'], true)) throw new InvalidArgumentException('Після подання на підтвердження сімʼї не змінюють.');
        $cid = (int)(input()['colony_id'] ?? 0);
        $c = DB::row('SELECT id, code FROM colonies WHERE id = ? AND user_id = ?', [$cid, $o['client_id']]) ?? throw new InvalidArgumentException('Оберіть сімʼю клієнта.');
        $fams = self::families($o);
        foreach ($fams as $f) if ($f['colony_id'] === (int)$c['id']) throw new InvalidArgumentException('Ця сімʼя вже є в замовленні.');
        $sid = DB::tx(function () use ($o, $c, $fams, $u, $id) {
            $sid = self::newSample($o, (int)$c['id'], count($fams) + 1, $fams[0]['purpose'] ?? null);
            DB::insert('order_families', ['order_id' => $id, 'sample_id' => $sid, 'sort' => count($fams) + 1, 'created_at' => self::utc()]);
            self::log($id, (int)$u['id'], 'family', 'додано сімʼю ' . $c['code']);
            return $sid;
        });
        json_response(['ok' => true, 'sample_id' => $sid]);
    }

    /** Прибрати сімʼю з замовлення, поки в її пробі нічого не виміряно. Основну пробу не прибирають. */
    public static function familyRemove(int $id, int $sid): void
    {
        $u = Auth::require();
        $o = self::load($id);
        if (!Perm::can('orders_receive') && (int)$o['scientist_id'] !== (int)$u['id']) api_error('Сімʼї змінює команда дослідження.', 403);
        if (!in_array($o['status'], ['ordered', 'visit_planned', 'received', 'unfit', 'in_work', 'returned'], true)) throw new InvalidArgumentException('Після подання на підтвердження сімʼї не змінюють.');
        $f = self::family($o, $sid);
        if ($sid === (int)$o['sample_id']) throw new InvalidArgumentException('Основну пробу замовлення прибрати не можна.');
        if (DB::val('SELECT 1 FROM wings WHERE sample_id = ? LIMIT 1', [$sid]) || DB::val('SELECT 1 FROM bee_traits WHERE sample_id = ? LIMIT 1', [$sid]))
            throw new InvalidArgumentException('У пробі вже є фото чи виміри: прибрати не можна.');
        DB::tx(function () use ($id, $sid, $f, $o, $u) {
            DB::query('DELETE FROM order_families WHERE order_id = ? AND sample_id = ?', [$id, $sid]);
            // Порожню пробу, створену саме для цього дослідження, прибираємо теж; пробу клієнта лишаємо.
            if (str_starts_with($f['code'], $o['code'] . '-')) DB::query('DELETE FROM samples WHERE id = ? AND user_id = ?', [$sid, $o['client_id']]);
            self::log($id, (int)$u['id'], 'family', 'прибрано сімʼю ' . $f['colony']);
        });
        json_response(['ok' => true]);
    }

    /** Повторне дослідження тих самих сімей: нові проби (попередні виміри й видані висновки не змінюються). */
    public static function repeat(int $id): void
    {
        $u = Auth::require();
        $o = self::load($id);
        $isClient = (int)$o['client_id'] === (int)$u['id'];
        if (!$isClient && !Perm::can('orders_receive')) api_error('Повторне дослідження замовляє власник або команда.', 403);
        if (!self::enabled()) api_error('Замовлення висновку поки вимкнено.', 403);
        if (!DB::val('SELECT 1 FROM order_versions WHERE order_id = ? AND issued_at IS NOT NULL', [$id])) throw new InvalidArgumentException('Повторне дослідження - після видачі висновку.');
        $in = input();
        $kind = in_array($in['kind'] ?? '', ['visit', 'post'], true) ? $in['kind'] : throw new InvalidArgumentException('Для повторного дослідження оберіть виїзд на пасіку або пошту. Для фото: створіть нову пробу в сімʼї, додайте фото й у замовленні вкажіть номер ' . $o['code'] . '.');
        $fams = self::families($o);
        $req = self::request($kind, $in, count($fams));
        $note = trim(mb_substr((string)($in['note'] ?? ''), 0, 1000)) ?: null;
        $nid = DB::tx(function () use ($o, $fams, $kind, $req, $note, $id) {
            // Номер нового дослідження ще невідомий: спершу замовлення з тимчасовою пробою не створюємо, а беремо проби після вставки.
            $nid = DB::insert('orders', ['client_id' => $o['client_id'], 'sample_id' => 0, 'note' => $note, 'status' => 'ordered', 'prev_id' => $id,
                                         'kind' => $kind, 'request' => $req ? json_encode($req, JSON_UNESCAPED_UNICODE) : null,
                                         'ver' => 1, 'created_at' => self::utc(), 'updated_at' => self::utc()]);
            $n = ['id' => $nid, 'code' => sprintf('BM-%s-%04d', gmdate('Y'), $nid), 'client_id' => $o['client_id']];
            $first = 0;
            foreach ($fams as $i => $f) {
                $sid = self::newSample($n, $f['colony_id'], $i + 1, $f['purpose']);
                if (!$first) $first = $sid;
                DB::insert('order_families', ['order_id' => $nid, 'sample_id' => $sid, 'sort' => $i + 1, 'created_at' => self::utc()]);
            }
            DB::update('orders', ['code' => $n['code'], 'sample_id' => $first], 'id = ?', [$nid]);
            self::log($nid, (int)(Auth::real()['id'] ?? $o['client_id']), 'ordered', self::KINDS[$kind] . ', повторне до ' . $o['code'] . ($note ? '. ' . $note : ''));
            self::log($id, (int)(Auth::real()['id'] ?? $o['client_id']), 'repeat', 'замовлено повторне: ' . $n['code']);
            return $nid;
        });
        json_response(['ok' => true, 'id' => $nid]);
    }

    /** Знайти дослідження за номером. Номер сам доступу не дає: лише якщо людина й так бачить це замовлення. */
    public static function byCode(string $code): void
    {
        $u = Auth::require();
        // Короткий код для маркера «12-7»: замовлення № 12 (внутрішній, не змінюється при зміні номера), зразок 7 у ньому.
        if (preg_match('/^\s*(\d{1,9})\s*[-–\/.]\s*(\d{1,4})\s*$/u', $code, $m)) {
            $o = DB::row('SELECT * FROM orders WHERE id = ?', [(int)$m[1]]);
            $sid = $o ? DB::val('SELECT sample_id FROM order_families WHERE order_id = ? AND sort = ?', [$o['id'], (int)$m[2]]) : null;
            if (!$o || !$sid || !self::visible($o, $u)) api_error('Зразка з кодом ' . $m[1] . '-' . $m[2] . ' не знайдено.', 404);
            json_response(['ok' => true, 'id' => (int)$o['id'], 'sample_id' => (int)$sid]);
        }
        $o = DB::row('SELECT * FROM orders WHERE code = ?', [strtoupper(trim($code))]);
        if (!$o || !self::visible($o, $u)) api_error('Дослідження з таким номером у вас не знайдено.', 404);
        json_response(['ok' => true, 'id' => (int)$o['id']]);
    }

    /*
     * Дослідження кожної бджоли (1.20.0). Ознаки й одиниці беруться з forms.json (аркуш «body»), значення лягають у bee_traits
     * тієї самої проби (друга копія не створюється), біля кожного - хто й як виміряв (_src, Forms::provenance).
     * Обовʼязкові за методикою 09 (табл. «Морфологічні ознаки», п. 3, 4, 7, 8, 10): кубітальний індекс і дискоїдальне
     * зміщення (з фото крил), довжина хоботка, ширина й довжина 3-го тергіта, форма краю воскового дзеркальця S5.
     * Бджіл із сімʼї не менше 30 (09, табл. «Вимоги до племінного й ознайомчого дослідження», 6.2.1).
     */
    public const MIN_BEES = 30;
    private static function minBees(): int { return self::MIN_BEES; }
    public const REQUIRED = ['proboscis', 't3_transverse', 't3_longitudinal', 'wm5_shape'];
    public const GROUPS = [
        ['key' => 'proboscis', 'title' => 'Хоботок', 'fields' => ['proboscis', 'proboscis_part']],
        ['key' => 'terg', 'title' => 'Тергіти', 'fields' => ['t3_transverse', 't3_longitudinal', 't4_longitudinal']],
        ['key' => 'wax', 'title' => 'Воскові дзеркальця', 'fields' => ['wm5_shape', 's3_length', 's3_width', 'wm_length', 'wm_width', 'wm_distance']],
        ['key' => 'hair', 'title' => 'Томентум, волоски, пігментація', 'fields' => ['tomentum_a', 'tomentum_b', 'hair_t5', 'pigment_class']],
        ['key' => 'wsize', 'title' => 'Розміри крила', 'fields' => ['wing_length', 'wing_width']],
        ['key' => 'leg', 'title' => 'Задня нога', 'fields' => ['femur', 'tibia', 'metatarsus_l', 'metatarsus_w']],
        ['key' => 'mass', 'title' => 'Маса', 'fields' => ['body_mass_mg']],
    ];

    /** Чи може людина зараз вимірювати бджіл цієї проби: вона виконавець замовлення, яке в роботі. */
    public static function canMeasure(int $sampleId, array $u): bool
    {
        if (!Schema::ready()) return false;
        return (bool)DB::val("SELECT 1 FROM orders o JOIN order_families f ON f.order_id = o.id WHERE f.sample_id = ? AND o.scientist_id = ? AND o.status IN ('in_work','returned') LIMIT 1", [$sampleId, $u['id']]);
    }

    private static function fieldKeys(): array
    {
        return array_merge(...array_map(fn($g) => $g['fields'], self::GROUPS));
    }

    /** Зберегти виміри однієї бджоли (кілька ознак або одну). Порожнє значення стирає вимір. */
    public static function measure(int $id): void
    {
        $u = Auth::require();
        $o = self::mine($id, $u);
        if (!in_array($o['status'], ['in_work', 'returned'], true)) throw new InvalidArgumentException('Виміри вносять, поки дослідження в роботі.');
        $in = input();
        $bee = (int)($in['bee'] ?? 0);
        if ($bee < 1 || $bee > 500) throw new InvalidArgumentException('Номер бджоли від 1 до 500.');
        $vals = is_array($in['values'] ?? null) ? array_intersect_key($in['values'], array_flip(self::fieldKeys())) : [];
        if (!$vals) throw new InvalidArgumentException('Немає значень.');
        $clean = Forms::clean('body', 'data', $vals);
        $sid = self::family($o, $in['sample_id'] ?? 0)['sample_id'];
        $row = DB::row('SELECT data FROM bee_traits WHERE sample_id = ? AND bee_no = ?', [$sid, $bee]);
        $old = $row ? (json_decode($row['data'], true) ?: []) : [];
        $new = $old; unset($new['_src']);
        foreach ($clean as $k => $v) { if ($v === null) unset($new[$k]); else $new[$k] = $v; }
        Forms::checkPlaus($new, "Бджола $bee");
        // Вимір з фото (objects.js): опис джерела приходить лише для щойно надісланих ознак.
        $inSrc = is_array($in['src'] ?? null) ? array_intersect_key($in['src'], $clean) : [];
        $src = Forms::provenance($old, $new, $inSrc, (int)$u['id']);
        if ($src) $new['_src'] = $src;
        if (!array_diff(array_keys($new), ['_src'])) DB::query('DELETE FROM bee_traits WHERE sample_id = ? AND bee_no = ?', [$sid, $bee]);
        else DB::query('INSERT INTO bee_traits (sample_id, bee_no, data, updated_at) VALUES (?, ?, ?, ?)
                        ON DUPLICATE KEY UPDATE data = VALUES(data), updated_at = VALUES(updated_at)', [$sid, $bee, json_encode($new, JSON_UNESCAPED_UNICODE), now()]);
        Morph::invalidate($sid);
        json_response(['ok' => true, 'data' => $new]);
    }

    /** Посилання на папку з фото дослідження в хмарі (https). Фото на сервері не зберігаємо; клієнт посилання не бачить. */
    public static function folder(int $id): void
    {
        $u = Auth::require();
        $o = self::load($id);
        if (!Perm::can('orders_receive') && (int)$o['scientist_id'] !== (int)$u['id']) api_error('Посилання змінює команда дослідження.', 403);
        $url = trim(mb_substr((string)(input()['url'] ?? ''), 0, 500));
        if ($url !== '' && (!preg_match('~^https://[^\s<>"]+$~i', $url) || !filter_var($url, FILTER_VALIDATE_URL))) throw new InvalidArgumentException('Потрібна адреса, що починається з https://');
        DB::update('orders', ['photo_folder' => $url ?: null], 'id = ?', [$id]);
        self::log($id, (int)$u['id'], 'folder', $url ? 'вказано папку з фото' : 'посилання прибрано');
        json_response(['ok' => true]);
    }

    /** З якою расою порівнювати у висновку (Науковець обирає; за замовчуванням - заявлена в паспорті або найближча). */
    public static function compare(int $id): void
    {
        $u = Auth::require();
        $o = self::load($id);
        if ((int)$o['scientist_id'] !== (int)$u['id'] || !in_array($o['status'], ['in_work', 'returned'], true)) api_error('Змінює виконавець, поки дослідження в роботі.', 403);
        $in = input();
        $race = (string)($in['race'] ?? '');
        $ids = array_column(Settings::uaNorms()['races'], 'id');
        if (!in_array($race, $ids, true)) throw new InvalidArgumentException('Невідома раса.');
        $f = self::family($o, $in['sample_id'] ?? 0);
        $was = $f['compare'] ?: null;
        DB::query('UPDATE order_families SET compare = ? WHERE order_id = ? AND sample_id = ?', [$race, $id, $f['sample_id']]);
        if ($f['sample_id'] === (int)$o['sample_id']) DB::update('orders', ['compare' => $race], 'id = ?', [$id]);
        if ($was !== $race) self::log($id, (int)$u['id'], 'compare', 'зразок ' . $f['code'] . ': раса порівняння ' . ($was ?: 'не задана') . ' → ' . $race);
        json_response(['ok' => true]);
    }

    /** Дані вимірювань для команди: бджоли, крила по бджолах, хто міряв. */
    private static function measureData(array $o, array $f): array
    {
        $sid = $f['sample_id'];
        $bees = []; $who = [];
        foreach (DB::all('SELECT bee_no, data FROM bee_traits WHERE sample_id = ? ORDER BY bee_no', [$sid]) as $t) {
            $d = json_decode($t['data'], true) ?: [];
            foreach (($d['_src'] ?? []) as $x) if (!empty($x['by'])) $who[(int)$x['by']] = 1;
            $bees[] = ['bee' => (int)$t['bee_no'], 'data' => $d];
        }
        $wings = DB::all('SELECT id, bee_no, side, ci_goetze, ci_alpatov, ds_sign, excluded, lm_source, status FROM wings WHERE sample_id = ? AND landmarks IS NOT NULL ORDER BY bee_no, side', [$sid]);
        $names = [];
        if ($who) foreach (DB::all('SELECT id, name FROM users WHERE id IN (' . implode(',', array_map('intval', array_keys($who))) . ')') as $r) $names[$r['id']] = $r['name'];
        $rec = $f['received'] ?: [];
        return ['groups' => self::GROUPS, 'required' => self::REQUIRED, 'min_bees' => self::minBees(), 'bees' => $bees, 'wings' => $wings,
                'names' => (object)$names, 'n_received' => (int)($rec['n_bees'] ?? 0)];
    }

    /** Таблиця висновку: ознака, значення, n, норма, відповідає чи ні, «не виміряно». Норми лише з таблиці норм сайту. */
    /** Середнє крило зразка (методика 09, 9.2): 19 точок після прокрустового суміщення (зсув, поворот, розмір) за всіма повними
        невиключеними крилами; середнє, розкид кожної точки (корінь із середнього квадрата відстані до середньої) і n. Менше 3 крил - null. */
    public static function meanWing(int $sid): ?array
    {
        $W = [];
        $seen = [];
        foreach (DB::all('SELECT landmarks FROM wings WHERE sample_id = ? AND landmarks IS NOT NULL AND excluded = 0', [$sid]) as $r) {
            $L = json_decode((string)$r['landmarks'], true);
            if (!is_array($L) || count($L) !== 19) continue;
            $ok = true; $P = [];
            foreach ($L as $p) { if (!is_array($p) || !isset($p[0], $p[1]) || !is_numeric($p[0]) || !is_numeric($p[1])) { $ok = false; break; } $P[] = [(float)$p[0], -(float)$p[1]]; }
            if (!$ok) continue;
            $key = implode(';', array_map(fn($p) => round($p[0], 1) . ',' . round($p[1], 1), $P));
            if (isset($seen[$key])) continue;            // однакові копії крила не рахуємо двічі
            $seen[$key] = 1;
            $cx = array_sum(array_column($P, 0)) / 19; $cy = array_sum(array_column($P, 1)) / 19;
            $P = array_map(fn($p) => [$p[0] - $cx, $p[1] - $cy], $P);
            $cs = sqrt(array_sum(array_map(fn($p) => $p[0] ** 2 + $p[1] ** 2, $P)));
            if ($cs <= 0) continue;
            $W[] = array_map(fn($p) => [$p[0] / $cs, $p[1] / $cs], $P);
        }
        $n = count($W);
        if ($n < 3) return null;
        $rot = function (array $S, array $R): array {   // оптимальний поворот S до R (обидва центровані, одиничного розміру)
            $a = 0; $b = 0;
            foreach ($S as $i => $p) { $a += $p[0] * $R[$i][0] + $p[1] * $R[$i][1]; $b += $p[0] * $R[$i][1] - $p[1] * $R[$i][0]; }
            $t = atan2($b, $a); $c = cos($t); $s = sin($t);
            return array_map(fn($p) => [$p[0] * $c - $p[1] * $s, $p[0] * $s + $p[1] * $c], $S);
        };
        $mean = $W[0];
        for ($it = 0; $it < 20; $it++) {
            $A = array_map(fn($S) => $rot($S, $mean), $W);
            $m = [];
            for ($i = 0; $i < 19; $i++) $m[] = [array_sum(array_map(fn($S) => $S[$i][0], $A)) / $n, array_sum(array_map(fn($S) => $S[$i][1], $A)) / $n];
            $cs = sqrt(array_sum(array_map(fn($p) => $p[0] ** 2 + $p[1] ** 2, $m)));
            $m = $rot(array_map(fn($p) => [$p[0] / $cs, $p[1] / $cs], $m), $W[0]);
            $d = 0; foreach ($m as $i => $p) $d += ($p[0] - $mean[$i][0]) ** 2 + ($p[1] - $mean[$i][1]) ** 2;
            $mean = $m;
            if ($d < 1e-14) break;
        }
        $A = array_map(fn($S) => $rot($S, $mean), $W);
        $sd = [];
        for ($i = 0; $i < 19; $i++) $sd[] = round(sqrt(array_sum(array_map(fn($S) => ($S[$i][0] - $mean[$i][0]) ** 2 + ($S[$i][1] - $mean[$i][1]) ** 2, $A)) / $n), 4);
        return ['n' => $n, 'pts' => array_map(fn($p) => [round($p[0], 4), round($p[1], 4)], $mean), 'sd' => $sd,
                'units' => 'розмір центроїда = 1, Y догори'];
    }

    private static function table(array $o, array $f): array
    {
        $sid = $f['sample_id'];
        $s = DB::row('SELECT morph_manual, colony_id FROM samples WHERE id = ?', [$sid]);
        $m = Morph::forSample(Forms::sampleSheets($sid), json_decode((string)($s['morph_manual'] ?? ''), true) ?: []);
        $st = $m['stats'];
        $src = $m['verdict'][0] ?? null;           // перше ввімкнене джерело (зазвичай наказ № 234/2015)
        $races = $src ? $src['races'] : [];
        $pick = null;
        if ($f['compare']) foreach ($races as $r) if ($r['id'] === $f['compare']) $pick = $r;
        if (!$pick) {
            $decl = mb_strtolower((string)DB::val('SELECT breed_declared FROM colonies WHERE id = ?', [$s['colony_id']]));
            foreach ($races as $r) if ($decl !== '' && str_contains($decl, mb_substr(mb_strtolower($r['name']), 0, 6))) { $pick = $r; break; }
        }
        if (!$pick && $races) { $pick = $races[0]; foreach ($races as $r) if ($r['n'] && $r['k'] / $r['n'] > ($pick['n'] ? $pick['k'] / $pick['n'] : -1)) $pick = $r; }
        // Конфлікт не ховаємо: якщо виміри краще відповідають іншій расі, ніж обрана для порівняння, показуємо її (перед підтвердженням треба обґрунтувати).
        $ratio = fn($r) => $r && $r['n'] ? $r['k'] / $r['n'] : -1;
        $best = null;
        foreach ($races as $r) if ($ratio($r) > $ratio($best ?? $pick)) $best = $r;
        $nOf = fn(string $tk) => match ($tk) { 'ci' => $st['ci_alpatov']['n'] ?? null, 'ds' => $st['ds_pos']['n'] ?? null, default => $st[$tk]['n'] ?? null };
        // Методика 09, 9.1: по кожній ознаці середнє, стандартне відхилення й коефіцієнт варіації.
        $sdOf = fn(string $tk) => match ($tk) { 'ci' => $st['ci_alpatov']['sd'] ?? null, 'ds' => null, default => $st[$tk]['sd'] ?? null };
        $cvOf = fn(string $tk) => match ($tk) { 'ci' => $st['ci_alpatov']['cv'] ?? null, 'ds' => null, default => $st[$tk]['cv'] ?? null };
        $rows = [];
        foreach (($pick['checks'] ?? []) as $c) $rows[] = ['label' => $c['label'], 'value' => $c['ok'] === null && str_starts_with($c['value'], '…') ? null : $c['value'],
            'n' => $nOf($c['trait']), 'sd' => $sdOf($c['trait']), 'cv' => $cvOf($c['trait']), 'norm' => $c['norm'], 'ok' => $c['ok'], 'must' => $c['must']];
        // Обовʼязкові за 09 ознаки, для яких у цьому джерелі норми немає, теж у таблиці: значення або «не виміряно».
        $have = array_column($rows, 'label');
        $req = ['wm5_curved' => ['Вигнутий край воскового дзеркальця S5', '%', 0, true], 't3_longitudinal' => ['Довжина 3-го тергіта уздовж тіла', 'мм', 3, false]];
        foreach ($req as $k => [$lab, $unit, $d, $share]) {
            if (in_array($lab, $have, true) || in_array(Morph::TRAITS[$k]['label'] ?? '-', $have, true)) continue;
            $v = $share ? ($st[$k]['share'] ?? null) : ($st[$k]['mean'] ?? null);
            $rows[] = ['label' => $lab, 'value' => $v === null ? null : str_replace('.', ',', (string)round($v, $d)) . ' ' . $unit, 'n' => $st[$k]['n'] ?? 0,
                       'norm' => '', 'ok' => null, 'must' => true];
        }
        $extra = [];
        foreach (Morph::EXTRA as $k => $e) {
            if (in_array($k, ['ci_a', 'ci_b', 't3_longitudinal'], true) || empty($st[$k]['n'])) continue;
            $extra[] = ['label' => $e['label'], 'value' => str_replace('.', ',', (string)round($st[$k]['mean'], $e['d'])) . ($e['unit'] ? ' ' . $e['unit'] : ''),
                        'sd' => $st[$k]['sd'] ?? null, 'n' => $st[$k]['n']];
        }
        $nBees = (int)DB::val('SELECT COUNT(DISTINCT bee_no) FROM (SELECT bee_no FROM wings WHERE sample_id = ? AND landmarks IS NOT NULL AND excluded = 0 UNION SELECT bee_no FROM bee_traits WHERE sample_id = ?) t', [$sid, $sid]);
        return ['source' => $src['name'] ?? null, 'race' => $pick['id'] ?? null, 'race_name' => $pick['name'] ?? null,
                'race_fit' => $pick ? ['k' => $pick['k'], 'n' => $pick['n']] : null,
                'best' => $best ? ['id' => $best['id'], 'name' => $best['name'], 'k' => $best['k'], 'n' => $best['n']] : null,
                'races' => array_map(fn($r) => ['id' => $r['id'], 'name' => $r['name']], $races),
                'rows' => $rows, 'extra' => $extra, 'n_bees' => $nBees, 'min_bees' => self::minBees(), 'must_missing' => $m['must_missing']];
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
        if (!Perm::can('orders_receive')) api_error('Немає права приймати замовлення.', 403);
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

    /** Зразок відібрано на пасіці чи зразки отримано: дата, хто, вулик/сімʼя, кількість, придатність. */
    public static function receive(int $id): void
    {
        $u = Auth::require();
        if (!Perm::can('orders_receive')) api_error('Немає права приймати замовлення.', 403);
        $o = self::load($id);
        $from = self::receiveFrom($o);
        if (!$from) throw new InvalidArgumentException('У цьому замовленні бджіл не надсилають: лише фото.');
        $in = input();
        $fit = ($in['fit'] ?? '') === 'no' ? 'no' : 'yes';
        $r = ['date' => self::dateIn($in['date'] ?? '', false), 'by' => trim(mb_substr((string)($in['by'] ?? ''), 0, 200)),
              'hive' => trim(mb_substr((string)($in['hive'] ?? ''), 0, 200)) ?: null, 'n_bees' => max(0, min(5000, (int)($in['n_bees'] ?? 0))),
              'fit' => $fit, 'note' => trim(mb_substr((string)($in['note'] ?? ''), 0, 1000)) ?: null, 'by_id' => (int)(Auth::real()['id'] ?? $u['id'])];
        // По кожній сімʼї окремо: вулик і кількість бджіл. Без списку - як раніше, усе до основної проби.
        $fams = self::families($o);
        $per = [];
        foreach ((array)($in['families'] ?? []) as $x) {
            $f = self::family($o, $x['sample_id'] ?? -1);
            $per[$f['sample_id']] = ['hive' => trim(mb_substr((string)($x['hive'] ?? ''), 0, 200)) ?: null, 'n_bees' => max(0, min(5000, (int)($x['n_bees'] ?? 0)))];
        }
        if (!$per) $per[$fams[0]['sample_id']] = ['hive' => $r['hive'], 'n_bees' => $r['n_bees']];
        if (count($per) > 1 || isset($in['families'])) {
            $r['n_bees'] = array_sum(array_column($per, 'n_bees'));
            $r['hive'] = implode('; ', array_filter(array_column($per, 'hive'))) ?: null;
        }
        if (mb_strlen($r['by']) < 2) throw new InvalidArgumentException($o['kind'] === 'visit' ? 'Вкажіть, хто відібрав бджіл.' : 'Вкажіть, хто прийняв зразки.');
        if ($fit === 'no' && mb_strlen((string)$r['note']) < 5) throw new InvalidArgumentException('Напишіть, чому зразок непридатний: клієнт побачить це пояснення.');
        if ($fit === 'yes' && $r['n_bees'] < 1) throw new InvalidArgumentException('Вкажіть кількість бджіл.');
        DB::tx(function () use ($id, $r, $u, $from, $fit, $per) {
            self::move($id, $from, ['status' => $fit === 'yes' ? 'received' : 'unfit', 'received' => json_encode($r, JSON_UNESCAPED_UNICODE)]);
            foreach ($per as $sid => $p) DB::query('UPDATE order_families SET received = ? WHERE order_id = ? AND sample_id = ?',
                [json_encode($p + ['date' => $r['date']], JSON_UNESCAPED_UNICODE), $id, $sid]);
            self::log($id, (int)$u['id'], $fit === 'yes' ? 'received' : 'unfit',
                $r['date'] . ', бджіл ' . $r['n_bees'] . ($r['hive'] ? ', ' . $r['hive'] : '') . ($r['note'] ? '. ' . $r['note'] : ''));
        });
        json_response(['ok' => true]);
    }

    public static function assign(int $id): void
    {
        $u = Auth::require();
        $o = self::load($id);
        $sid = (int)(input()['scientist_id'] ?? 0);
        // Призначити іншого - право orders_assign; взяти собі вільне замовлення - право orders_take.
        $self = $sid === (int)$u['id'] && !$o['scientist_id'] && Perm::can('orders_take');
        if (!Perm::can('orders_assign') && !$self) api_error('Немає права призначати виконавця.', 403);
        $sc = DB::row('SELECT id, name, role FROM users WHERE id = ? AND blocked = 0 AND is_test = ?', [$sid, Auth::testMode() ? 1 : 0]);
        if (!$sc || !self::canExecute($sc['role'])) throw new InvalidArgumentException('Оберіть працівника лабораторії: Науковця, Керівника або адміністратора.');
        if ((int)$sc['id'] === (int)$o['client_id']) throw new InvalidArgumentException('Клієнт не може виконувати власне замовлення.');
        DB::tx(function () use ($id, $o, $sc, $u, $self) {
            // Узяти собі можна лише вільне: умова scientist_id IS NULL у самому UPDATE, тож двоє одночасно не візьмуть.
            self::move($id, self::assignFrom($o), ['scientist_id' => $sc['id'],
                        'status' => in_array($o['status'], ['ordered', 'received'], true) ? 'in_work' : $o['status']], $self ? ' AND scientist_id IS NULL' : '');
            $prev = $o['scientist_id'] && (int)$o['scientist_id'] !== (int)$sc['id'] ? (string)DB::val('SELECT name FROM users WHERE id = ?', [$o['scientist_id']]) : '';
            self::log($id, (int)$u['id'], 'assigned', $sc['name'] . ((int)$sc['id'] === (int)$u['id'] ? ' (взяв собі)' : '') . ($prev ? ' (було: ' . $prev . ')' : ''));
        });
        json_response(['ok' => true]);
    }

    private static function mine(int $id, array $u): array
    {
        $o = self::load($id);
        if ((int)$o['scientist_id'] !== (int)$u['id']) api_error('Це замовлення призначено іншій людині.', 403);
        return $o;
    }

    /* ── Виконавці й підтвердження окремих зразків (1.31.0) ──
       Головний виконавець замовлення (orders.scientist_id) пише висновок і надсилає на підтвердження. Окремі зразки можна віддати іншим:
       order_families.scientist_id; порожньо - зразок у головного. Підтверджують за зразками: кожен зразок - той, хто має право й сам його не міряв;
       висновок - той, хто його не писав. Замовлення готове до видачі, коли підтверджено всі зразки (частини, яку видають) і висновок. */
    private static function measurer(array $o, array $f): int { return (int)(($f['sci_id'] ?? $f['scientist_id'] ?? null) ?: $o['scientist_id']); }
    private static function scope(array $o): ?array { $r = json_decode((string)($o['ready'] ?? ''), true); return is_array($r) && $r ? array_map('intval', $r) : null; }

    /** Що ця людина може підтвердити в замовленні на підтвердженні: [зразки], чи висновок. $fams - рядки з sample_id, scientist_id|sci_id, approved_by|ok_by. */
    private static function approvable(array $o, array $u, array $fams): array
    {
        if (!Perm::can('orders_review', $u) || (int)$o['client_id'] === (int)$u['id'] || $o['status'] !== 'review') return [[], false];
        $sc = self::scope($o); $me = (int)$u['id']; $out = [];
        foreach ($fams as $f) {
            if ($sc && !in_array((int)$f['sample_id'], $sc, true)) continue;
            if (($f['ok_by'] ?? $f['approved_by'] ?? null) || self::measurer($o, $f) === $me) continue;
            $out[] = (int)$f['sample_id'];
        }
        return [$out, !$o['text_ok_by'] && (int)$o['scientist_id'] !== $me];
    }
    private static function canApproveSome(array $o, array $u, array $fams): bool { [$s, $t] = self::approvable($o, $u, $fams); return $s || $t; }
    private static function clearApprovals(int $id): void
    {
        DB::query('UPDATE order_families SET approved_by = NULL, approved_at = NULL WHERE order_id = ?', [$id]);
        DB::query('UPDATE orders SET text_ok_by = NULL WHERE id = ?', [$id]);
    }

    /** Призначити зразок (право orders_assign) або взяти вільний зразок собі (orders_take); 0 - повернути головному / відмовитися від свого. */
    public static function sampleAssign(int $id, int $sid): void
    {
        $u = Auth::require();
        $o = self::load($id); $me = (int)$u['id'];
        if (!in_array($o['status'], ['received', 'in_work', 'returned'], true)) throw new InvalidArgumentException('Зразки розподіляють, поки дослідження в роботі.');
        $f = DB::row('SELECT f.*, s.code FROM order_families f JOIN samples s ON s.id = f.sample_id WHERE f.order_id = ? AND f.sample_id = ?', [$id, $sid]) ?? api_error('Зразок не знайдено.', 404);
        $to = (int)(input()['scientist_id'] ?? 0);
        $assign = Perm::can('orders_assign');
        if ($to === 0) {
            if (!$assign && (int)$f['scientist_id'] !== $me) api_error('Повернути зразок може його виконавець, Керівник або адміністратор.', 403);
            $cond = $assign ? '' : ' AND scientist_id = ' . $me;
        } else {
            $sc = DB::row("SELECT id, name, role FROM users WHERE id = ? AND blocked = 0", [$to]);
            if (!$sc || !self::canExecute((string)$sc['role'])) throw new InvalidArgumentException('Оберіть працівника лабораторії.');
            if ((int)$o['client_id'] === $to) throw new InvalidArgumentException('Клієнт не може досліджувати власне замовлення.');
            if (!$assign) {
                if ($to !== $me || !Perm::can('orders_take') || !self::canExecute((string)$u['role'])) api_error('Немає права призначати виконавця.', 403);
                if (!$o['scientist_id']) throw new InvalidArgumentException('Спершу візьміть замовлення: зразки ділить головний виконавець.');
            }
            $cond = $assign ? '' : ' AND scientist_id IS NULL';   // узяти собі - лише вільний; двоє одночасно не візьмуть
        }
        DB::tx(function () use ($id, $sid, $to, $cond, $u, $f, $o) {
            $n = DB::query('UPDATE order_families SET scientist_id = ?, approved_by = NULL, approved_at = NULL WHERE order_id = ? AND sample_id = ?' . $cond,
                           [$to ?: null, $id, $sid])->rowCount();
            if ($n !== 1 && $cond !== '') throw new InvalidArgumentException('Цей зразок щойно взяв інший виконавець. Оновіть сторінку.');
            $nm = $to ? (string)DB::val('SELECT name FROM users WHERE id = ?', [$to]) : '';
            self::log($id, (int)$u['id'], 'sample_assigned', 'зразок ' . $f['code'] . ': ' . ($to ? $nm . ($to === (int)$u['id'] ? ' (взяв собі)' : '') : 'повернуто головному виконавцю'));
            DB::query('UPDATE orders SET updated_at = ? WHERE id = ?', [self::utc(), $id]);
        });
        json_response(['ok' => true]);
    }

    private const ACT_NAMES = ['compare' => 'Раса порівняння', 'part_approved' => 'Підтверджено частину', 'sample_assigned' => 'Виконавець зразка', 'scheduled' => 'Строк або план', 'released' => 'Виконавець відмовився', 'recode' => 'Номер змінено', 'link' => 'Посилання на результат', 'unlink' => 'Посилання відкликано', 'ordered' => 'Замовлено', 'visit_planned' => 'Заплановано виїзд', 'visit_moved' => 'Виїзд перенесено', 'folder' => 'Папка з фото', 'received' => 'Зразок отримано', 'unfit' => 'Зразок непридатний', 'assigned' => 'Призначено виконавця', 'submitted' => 'Надіслано на підтвердження', 'returned' => 'Повернуто на виправлення', 'approved' => 'Підтверджено', 'issued' => 'Видано клієнту', 'revised' => 'Розпочато нову версію', 'cancelled' => 'Скасовано'];

    /** Рядки «Звіту для перевірки». Лише працівникам лабораторії; телефону й адреси клієнта немає. Час - UTC сервера і за Києвом. */
    public static function auditRows(int $id): array
    {
        $u = Auth::require();
        $o = self::load($id);
        if (!self::isLabStaff() || !self::visible($o, $u)) api_error('Замовлення не знайдено.', 404);
        $kv = function (?string $t) { if (!$t) return ['', '']; $d = new DateTimeImmutable($t, new DateTimeZone('UTC')); return [$d->format('Y-m-d H:i:s'), $d->setTimezone(new DateTimeZone('Europe/Kyiv'))->format('Y-m-d H:i:s')]; };
        // audit_log пише час за Києвом (now()), order_log - UTC: показуємо обидва однаково.
        $kvK = function (?string $t) { if (!$t) return ['', '']; $d = new DateTimeImmutable($t, new DateTimeZone('Europe/Kyiv')); return [$d->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s'), $d->format('Y-m-d H:i:s')]; };
        $name = fn($uid) => $uid ? (string)DB::val('SELECT name FROM users WHERE id = ?', [$uid]) : '';
        $client = $o['client_id'] ? $name($o['client_id']) : (string)$o['client_name'];
        $r = [['Звіт для перевірки', 'BeeMorf', 'сформовано (UTC)', gmdate('Y-m-d H:i:s'), 'ким', (string)$u['name']],
              ['Замовлення', $o['code'], 'стан', self::STATUS[$o['status']] ?? $o['status'], 'клієнт', $client],
              array_merge(['Створено (UTC / Київ)'], $kv($o['created_at'])), array_merge(['Прийнято (UTC / Київ)'], $kv($o['stage_at'])),
              array_merge(['Остання зміна (UTC / Київ)'], $kv($o['updated_at'])),
              ['Головний виконавець', $name($o['scientist_id']), 'строк, роб. год', $o['sla_hours'] ?? Sla::conf()['total'], 'почати роботу', $o['plan_from'] ?? ''], [],
              ['ІСТОРІЯ'], ['Час (UTC)', 'Час (Київ)', 'Хто', 'Роль', 'Дія', 'Подробиці']];
        foreach (DB::all('SELECT l.created_at, l.action, l.note, u.name, u.role FROM order_log l LEFT JOIN users u ON u.id = l.user_id WHERE l.order_id = ? ORDER BY l.id', [$id]) as $l)
            $r[] = array_merge($kv($l['created_at']), [(string)$l['name'], $l['role'] ? Auth::roleName($l['role']) : '', self::ACT_NAMES[$l['action']] ?? (string)$l['action'], (string)$l['note']]);
        $r[] = []; $r[] = ['ВЕРСІЇ ВИСНОВКУ']; $r[] = ['Версія', 'Автор', 'Підтвердив', 'Підтверджено (UTC)', 'Видано (UTC)', 'Частина'];
        foreach (DB::all('SELECT v.ver, v.snapshot, v.approved_at, v.issued_at, a.name AS author, p.name AS approver FROM order_versions v LEFT JOIN users a ON a.id = v.author_id LEFT JOIN users p ON p.id = v.approved_by WHERE v.order_id = ? ORDER BY v.ver', [$id]) as $v) {
            $sn = json_decode((string)$v['snapshot'], true); $pt = $sn['part'] ?? null;
            $r[] = [$v['ver'], (string)$v['author'], (string)$v['approver'], (string)$v['approved_at'], (string)$v['issued_at'], $pt ? $pt['n'] . ' з ' . $pt['total'] : 'усе'];
        }
        // Зміни даних проб «було / стало» (Trail): виміри, точки крил, виключення, паспорт, висновок проби.
        $sids = array_map('intval', array_column(DB::all('SELECT sample_id FROM order_families WHERE order_id = ?', [$id]), 'sample_id'));
        $r[] = []; $r[] = ['ЗМІНИ ДАНИХ (було / стало)']; $r[] = ['Час (UTC)', 'Час (Київ)', 'Хто', 'Дія', 'Обʼєкт', 'Було', 'Стало', 'Версія програми'];
        if ($sids) foreach (DB::all('SELECT a.created_at, a.action, a.target, a.old_val, a.new_val, a.app_ver, a.details, u.name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
                                     WHERE a.sample_id IN (' . implode(',', $sids) . ') OR a.target = ? ORDER BY a.id', ['order:' . $id]) as $a)
            $r[] = array_merge($kvK($a['created_at']), [(string)$a['name'] . ($a['details'] ? ' ' . $a['details'] : ''), (string)$a['action'], (string)$a['target'], (string)$a['old_val'], (string)$a['new_val'], (string)$a['app_ver']]);
        $r[] = []; $r[] = ['ЗРАЗКИ']; $r[] = ['Код', 'Міряв', 'Підтвердив зразок', 'Коли (UTC)', 'Крил з точками', 'Версії розпізнавання'];
        foreach (DB::all('SELECT f.sample_id, f.scientist_id, f.approved_by, f.approved_at, s.code FROM order_families f JOIN samples s ON s.id = f.sample_id WHERE f.order_id = ? ORDER BY f.sort', [$id]) as $f) {
            $n = (int)DB::val('SELECT COUNT(*) FROM wings WHERE sample_id = ? AND landmarks IS NOT NULL AND excluded = 0', [$f['sample_id']]);
            $alg = implode(', ', array_column(DB::all('SELECT DISTINCT algo_ver FROM lm_log WHERE sample_id = ? AND algo_ver IS NOT NULL ORDER BY algo_ver', [$f['sample_id']]), 'algo_ver'));
            $r[] = [$f['code'], $name($f['scientist_id'] ?: $o['scientist_id']), $name($f['approved_by']), (string)$f['approved_at'], $n, $alg];
        }
        return $r;
    }

    /** Строк і план окремого замовлення (право orders_assign): «Почати роботу» (дата або порожньо) і свій строк у робочих годинах з причиною. */
    public static function schedule(int $id): void
    {
        $u = Auth::require();
        if (!Perm::can('orders_assign')) api_error('Строк і план змінює той, хто призначає виконавців.', 403);
        $o = self::load($id);
        if (in_array($o['status'], ['issued', 'cancelled'], true)) throw new InvalidArgumentException('Замовлення вже закрито.');
        $in = input(); $set = []; $note = [];
        if (array_key_exists('plan_from', $in)) {
            $d = trim((string)$in['plan_from']);
            if ($d !== '' && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $d)) throw new InvalidArgumentException('Дата має бути РРРР-ММ-ДД.');
            if (($d ?: null) !== $o['plan_from']) { $set['plan_from'] = $d ?: null; $note[] = $d ? 'почати роботу з ' . $d : 'план знято'; }
        }
        if (array_key_exists('sla_hours', $in)) {
            $h = trim((string)$in['sla_hours']); $h = $h === '' ? null : max(1, min(2000, (int)$h));
            if ($h !== ($o['sla_hours'] === null ? null : (int)$o['sla_hours'])) {
                $why = trim(mb_substr((string)($in['reason'] ?? ''), 0, 300));
                if ($h !== null && mb_strlen($why) < 3) throw new InvalidArgumentException('Напишіть причину іншого строку.');
                $set['sla_hours'] = $h; $note[] = $h ? 'строк ' . $h . ' роб. год: ' . $why : 'строк як для всіх';
            }
        }
        if (!$set) json_response(['ok' => true]);
        DB::tx(function () use ($id, $set, $u, $note) {
            $set['updated_at'] = self::utc();
            DB::query('UPDATE orders SET ' . implode(', ', array_map(fn($k) => "`$k` = ?", array_keys($set))) . ' WHERE id = ?', array_merge(array_values($set), [$id]));
            self::log($id, (int)$u['id'], 'scheduled', implode('; ', $note));
        });
        json_response(['ok' => true]);
    }

    /** Виконавець відмовляється від дослідження, поки не надіслав його на підтвердження: замовлення знову вільне. */
    public static function release(int $id): void
    {
        $u = Auth::require();
        $o = self::mine($id, $u);
        if ($o['status'] !== 'in_work') throw new InvalidArgumentException('Відмовитися можна, поки дослідження в роботі. Далі передає Керівник або адміністратор.');
        $back = DB::val("SELECT 1 FROM order_log WHERE order_id = ? AND action IN ('received','sampled') LIMIT 1", [$id]) || self::isLab($o) ? 'received' : 'ordered';
        DB::tx(function () use ($id, $u, $back) {
            self::move($id, ['in_work'], ['scientist_id' => null, 'status' => $back], ' AND scientist_id = ' . (int)$u['id']);
            self::log($id, (int)$u['id'], 'released', 'виконавець відмовився');
        });
        json_response(['ok' => true]);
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
        $in = input();
        $text = trim(mb_substr((string)($in['text'] ?? $o['text'] ?? ''), 0, 20000));
        if (mb_strlen($text) < 20) throw new InvalidArgumentException('Напишіть висновок (хоча б одне речення).');
        // Видача частинами: перелік готових зразків; усі або нічого не позначено - видаємо все.
        $all = array_map(fn($f) => (int)$f['sample_id'], self::families($o));
        $ready = array_values(array_intersect($all, array_map('intval', (array)($in['ready'] ?? []))));
        if (isset($in['ready']) && !$ready) throw new InvalidArgumentException('Позначте хоча б один готовий зразок.');
        $part = $ready && count($ready) < count($all) ? json_encode($ready) : null;
        DB::tx(function () use ($id, $text, $u, $part, $ready, $all) {
            self::move($id, ['in_work', 'returned'], ['text' => $text, 'status' => 'review', 'return_note' => null, 'ready' => $part]);
            self::log($id, (int)$u['id'], 'submitted', $part ? 'частина: зразків ' . count($ready) . ' з ' . count($all) : null);
        });
        json_response(['ok' => true]);
    }

    public static function review(int $id): void
    {
        $u = Auth::require();
        if (!Perm::can('orders_review')) api_error('Немає права підтверджувати результат.', 403);
        $o = self::load($id);
        if ((int)$o['client_id'] === (int)$u['id']) api_error('Власне замовлення підтверджує інша людина.', 403);
        $in = input();
        $fams = self::families($o);
        [$mineOk, $textOk] = self::approvable($o, $u, $fams);
        if (!$mineOk && !$textOk) api_error('Тут для вас нічого підтверджувати: свою роботу підтверджує інша людина.', 403);
        if (($in['decision'] ?? '') === 'approve') {
            // Спершу позначаємо чужі зразки й висновок; замовлення стає підтвердженим, лише коли не лишилось нічого.
            $sc = self::scope($o); $left = [];
            foreach ($fams as $f) {
                if ($sc && !in_array($f['sample_id'], $sc, true)) continue;
                if (!$f['ok_by'] && !in_array($f['sample_id'], $mineOk, true)) $left[] = $f['code'] . ' (міряв ' . ($f['sci_name'] ?: 'головний виконавець') . ')';
            }
            if (!$textOk && !$o['text_ok_by']) $left[] = 'висновок';
            if ($left) {
                DB::tx(function () use ($id, $o, $u, $mineOk, $textOk, $left) {
                    if ($mineOk) DB::query('UPDATE order_families SET approved_by = ?, approved_at = ? WHERE order_id = ? AND sample_id IN (' . implode(',', $mineOk) . ') AND approved_by IS NULL',
                                           [(int)$u['id'], self::utc(), $id]);
                    if ($textOk) DB::query('UPDATE orders SET text_ok_by = ? WHERE id = ?', [(int)$u['id'], $id]);
                    self::log($id, (int)$u['id'], 'part_approved', ($mineOk ? 'зразків: ' . count($mineOk) : '') . ($textOk ? ($mineOk ? ', ' : '') . 'висновок' : '') .
                              '. Ще чекає іншого: ' . implode('; ', array_slice($left, 0, 10)));
                    DB::query('UPDATE orders SET updated_at = ? WHERE id = ?', [self::utc(), $id]);
                });
                json_response(['ok' => true, 'waiting' => $left]);
            }
            $snap = self::snapshot((int)$o['sample_id'], $o);
            $conf = array_values(array_filter(array_map(fn($f) => !empty($f['table']['best']) ? $f['code'] . ' (ближче до: ' . $f['table']['best']['name'] . ')' : null, $snap['families'] ?? [])));
            $why = trim(mb_substr((string)($in['race_note'] ?? ''), 0, 1000));
            if ($conf && mb_strlen($why) < 5)
                throw new InvalidArgumentException('Виміри краще відповідають іншій расі, ніж обрана для порівняння: ' . implode(', ', array_slice($conf, 0, 5)) . (count($conf) > 5 ? ' та ще ' . (count($conf) - 5) : '') .
                    '. Змініть расу порівняння або напишіть обґрунтування.');
            if ($conf) $snap['race_note'] = $why;
            DB::tx(function () use ($id, $o, $u, $snap, $conf, $why, $mineOk) {
                self::move($id, ['review'], ['status' => 'approved']);
                if ($mineOk) DB::query('UPDATE order_families SET approved_by = ?, approved_at = ? WHERE order_id = ? AND approved_by IS NULL AND sample_id IN (' . implode(',', $mineOk) . ')', [(int)$u['id'], self::utc(), $id]);
                DB::insert('order_versions', ['order_id' => $id, 'ver' => (int)$o['ver'], 'text' => (string)$o['text'],
                    'snapshot' => json_encode($snap, JSON_UNESCAPED_UNICODE),
                    'author_id' => $o['scientist_id'], 'approved_by' => $u['id'], 'approved_at' => self::utc()]);
                self::log($id, (int)$u['id'], 'approved', 'версія ' . $o['ver'] . ($conf ? '. Обґрунтування раси: ' . $why : ''));
            });
        } else {
            $note = trim(mb_substr((string)($in['note'] ?? ''), 0, 1000));
            if (mb_strlen($note) < 5) throw new InvalidArgumentException('Напишіть, що треба виправити.');
            DB::tx(function () use ($id, $note, $u) {
                self::move($id, ['review'], ['status' => 'returned', 'return_note' => $note]);
                self::clearApprovals($id);
                self::log($id, (int)$u['id'], 'returned', $note);
            });
        }
        json_response(['ok' => true]);
    }

    public static function issue(int $id): void
    {
        $u = Auth::require();
        if (!Perm::can('orders_issue')) api_error('Немає права видавати результат.', 403);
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
        if (!Perm::can('orders_review') && (int)$o['scientist_id'] !== (int)$u['id']) api_error('Немає прав на це замовлення.', 403);
        $note = trim(mb_substr((string)(input()['note'] ?? ''), 0, 1000));
        if (mb_strlen($note) < 5) throw new InvalidArgumentException('Напишіть, чому потрібна нова версія.');
        DB::tx(function () use ($id, $o, $u, $note) {
            self::move($id, ['approved', 'issued'], ['status' => 'in_work', 'ver' => (int)$o['ver'] + 1, 'return_note' => $note, 'ready' => null]);
            self::clearApprovals($id);
            self::log($id, (int)$u['id'], 'revised', 'версія ' . ((int)$o['ver'] + 1) . ': ' . $note);
        });
        json_response(['ok' => true]);
    }

    public static function cancel(int $id): void
    {
        $u = Auth::require();
        $o = self::load($id);
        $isClient = (int)$o['client_id'] === (int)$u['id'];
        if ($isClient && !Perm::can('orders_cancel')) $from = self::CLIENT_CANCEL;
        elseif (Perm::can('orders_cancel')) $from = self::ADMIN_CANCEL;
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
        return (bool)DB::val("SELECT 1 FROM orders o JOIN order_families f ON f.order_id = o.id JOIN samples s ON s.id = f.sample_id WHERE o.status <> 'cancelled' AND ($where) LIMIT 1", $params);
    }

    /** Видалити скасоване замовлення (наприклад, тестове): лише адміністратор, з записом у журнал. */
    public static function delete(int $id): void
    {
        $u = Auth::require();
        if (!Auth::isAdmin()) api_error('Видаляти замовлення може лише адміністратор.', 403);
        $o = self::load($id);
        if ($o['status'] !== 'cancelled') throw new InvalidArgumentException('Видалити можна лише скасоване замовлення. Спершу натисніть «Скасувати замовлення».');
        if (!$o['is_test'] && DB::val('SELECT 1 FROM order_versions WHERE order_id = ? AND issued_at IS NOT NULL', [$id])) throw new InvalidArgumentException('За цим замовленням уже видавали результат: його не видаляють.');
        // Журнал лише доповнюється (1.32.0): перед видаленням увесь ланцюжок замовлення лишається в журналі перевірки.
        $chain = ['order' => array_intersect_key($o, array_flip(['id', 'code', 'source', 'kind', 'status', 'client_name', 'scientist_id', 'created_at', 'updated_at', 'stage_at'])),
                  'log' => DB::all('SELECT created_at, user_id, action, note FROM order_log WHERE order_id = ? ORDER BY id', [$id]),
                  'versions' => DB::all('SELECT ver, author_id, approved_by, approved_at, issued_at FROM order_versions WHERE order_id = ?', [$id]),
                  'samples' => DB::all('SELECT sample_id, scientist_id, approved_by FROM order_families WHERE order_id = ?', [$id])];
        DB::insert('audit_log', ['user_id' => (int)$u['id'], 'action' => 'order.delete', 'target' => 'order:' . $id, 'details' => (string)$o['code'],
                                 'old_val' => json_encode($chain, JSON_UNESCAPED_UNICODE), 'app_ver' => Trail::ver(), 'created_at' => now()]);
        DB::tx(function () use ($id) {
            DB::query('DELETE FROM order_log WHERE order_id = ?', [$id]);
            DB::query('DELETE FROM order_versions WHERE order_id = ?', [$id]);
            DB::query('DELETE FROM order_families WHERE order_id = ?', [$id]);
            DB::query('DELETE FROM orders WHERE id = ?', [$id]);
        });
        Api::audit('order.delete', 'order:' . $id, 'проба ' . $o['sample_id']);
        json_response(['ok' => true]);
    }
}
