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
        $j = "orders o JOIN order_families f ON f.order_id = o.id WHERE f.sample_id = ? AND o.status <> 'cancelled'";
        if (Auth::isExpert()) return (bool)DB::val("SELECT 1 FROM $j AND " . Auth::worldSql('o.client_id') . " LIMIT 1", [$sampleId]);
        return (bool)DB::val("SELECT 1 FROM $j AND o.scientist_id = ? LIMIT 1", [$sampleId, $u['id']]);
    }

    public static function list(): void
    {
        $u = Auth::require();
        $sql = "SELECT o.id, o.code, o.kind, o.status, o.ver, o.created_at, o.updated_at, o.client_id, o.scientist_id, s.code AS sample_code,
                       c.name AS client_name, sc.name AS scientist_name, (SELECT COUNT(*) FROM order_families f WHERE f.order_id = o.id) AS n_fam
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
            $out += ['photo_folder' => $o['photo_folder'] ?? null, 'text' => $o['text'], 'return_note' => $o['return_note'], 'scientist_id' => $o['scientist_id'] ? (int)$o['scientist_id'] : null,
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
        $fams = self::families($o);
        $work = in_array($o['status'], ['in_work', 'returned', 'review'], true);
        foreach ($fams as &$f) {
            if ($isSci || $staff) {
                if ($work) $f['table'] = self::table($o, $f);
                if ($isSci || $work) $f['measure'] = self::measureData($o, $f) + ['can' => $can['write']];
            }
            if ($isClient && !$staff && !$isSci && $f['received']) $f['received'] = array_intersect_key($f['received'], array_flip(['hive', 'n_bees']));
        }
        unset($f);
        foreach ($fams as &$f) {
            $f['passport'] = self::docPassport($f['sample_id']);
            if ($isSci || $staff) $f['journal'] = self::journal($f['sample_id']);
        }
        unset($f);
        $resp['families'] = $fams;
        $resp['lab_name'] = (string)Settings::get('lab_name');
        $resp['can']['families'] = ($staff || $isSci) && in_array($o['status'], ['ordered', 'visit_planned', 'received', 'unfit', 'in_work', 'returned'], true);
        $resp['can']['repeat'] = ($isClient || $staff) && self::enabled() && (bool)array_filter($vers, fn($v) => $v['issued_at'] !== null);
        if ($resp['can']['families']) $resp['colonies'] = DB::all('SELECT c.id, c.code, a.name AS apiary FROM colonies c JOIN apiaries a ON a.id = c.apiary_id WHERE c.user_id = ? ORDER BY a.name, c.code', [$o['client_id']]);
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
            $out['families'] = array_map(fn($f) => ['sample_id' => $f['sample_id'], 'code' => $f['code'], 'colony' => $f['colony'], 'colony_id' => $f['colony_id'],
                                                    'apiary' => $f['apiary'], 'received' => $f['received'], 'table' => self::table($o, $f),
                                                    'passport' => self::docPassport($f['sample_id']), 'journal' => self::journal($f['sample_id'])], self::families($o));
            $out['forms_ver'] = self::formsVersion();
            $out['lab_name'] = (string)Settings::get('lab_name');
            $out['table'] = $out['families'][0]['table'] ?? null;
            if ($o['prev_id']) $out['prev'] = self::prevInfo($o);
            $out['norms_ver'] = Settings::normsVersion();
            $me = Auth::user();
            $out['approver'] = ['name' => $me['name'], 'position' => $me['position'] ?? null];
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
        // Інші сімʼї для виїзду чи посилки: кафедра відбере бджіл і з них, для кожної - нова проба.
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

    /** Що клієнт пише про виїзд чи посилку. */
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
            $id = DB::insert('orders', ['client_id' => $clientId, 'sample_id' => $sids[0], 'note' => $note, 'status' => 'ordered', 'prev_id' => $prevId,
                                        'kind' => $kind, 'request' => $req ? json_encode($req, JSON_UNESCAPED_UNICODE) : null,
                                        'ver' => 1, 'created_at' => self::utc(), 'updated_at' => self::utc()]);
            $code = sprintf('BM-%s-%04d', gmdate('Y'), $id);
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
        $rows = DB::all('SELECT f.sample_id, f.sort, f.received, f.compare, s.code, s.purpose, s.colony_id, c.code AS colony, a.name AS apiary
                         FROM order_families f JOIN samples s ON s.id = f.sample_id LEFT JOIN colonies c ON c.id = s.colony_id LEFT JOIN apiaries a ON a.id = c.apiary_id
                         WHERE f.order_id = ? ORDER BY f.sort, f.id', [$o['id']]);
        if (!$rows) $rows = DB::all('SELECT s.id AS sample_id, 1 AS sort, NULL AS received, NULL AS compare, s.code, s.purpose, s.colony_id, c.code AS colony, a.name AS apiary
                                     FROM samples s LEFT JOIN colonies c ON c.id = s.colony_id LEFT JOIN apiaries a ON a.id = c.apiary_id WHERE s.id = ?', [$o['sample_id']]);
        foreach ($rows as &$r) {
            $r['sample_id'] = (int)$r['sample_id']; $r['colony_id'] = (int)$r['colony_id'];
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

    /** Додати сімʼю на пасіці (виїзд чи посилка з кількома сімʼями): нова проба в сімʼї клієнта. */
    public static function familyAdd(int $id): void
    {
        $u = Auth::require();
        $o = self::load($id);
        if (!Auth::isExpert() && (int)$o['scientist_id'] !== (int)$u['id']) api_error('Сімʼї додає команда дослідження.', 403);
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
        if (!Auth::isExpert() && (int)$o['scientist_id'] !== (int)$u['id']) api_error('Сімʼї змінює команда дослідження.', 403);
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
        if (!$isClient && !Auth::isExpert()) api_error('Повторне дослідження замовляє власник або команда.', 403);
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
        $o = DB::row('SELECT * FROM orders WHERE code = ?', [strtoupper(trim($code))]);
        if (!$o || !Auth::sameWorld((int)$o['client_id']) || !self::visible($o, $u)) api_error('Дослідження з таким номером у вас не знайдено.', 404);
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
        if (!Auth::isExpert() && (int)$o['scientist_id'] !== (int)$u['id']) api_error('Посилання змінює команда дослідження.', 403);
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
        DB::query('UPDATE order_families SET compare = ? WHERE order_id = ? AND sample_id = ?', [$race, $id, $f['sample_id']]);
        if ($f['sample_id'] === (int)$o['sample_id']) DB::update('orders', ['compare' => $race], 'id = ?', [$id]);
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
        $wings = DB::all('SELECT id, bee_no, side, ci_goetze, ci_alpatov, ds_sign, excluded FROM wings WHERE sample_id = ? AND landmarks IS NOT NULL ORDER BY bee_no, side', [$sid]);
        $names = [];
        if ($who) foreach (DB::all('SELECT id, name FROM users WHERE id IN (' . implode(',', array_map('intval', array_keys($who))) . ')') as $r) $names[$r['id']] = $r['name'];
        $rec = $f['received'] ?: [];
        return ['groups' => self::GROUPS, 'required' => self::REQUIRED, 'min_bees' => self::minBees(), 'bees' => $bees, 'wings' => $wings,
                'names' => (object)$names, 'n_received' => (int)($rec['n_bees'] ?? 0)];
    }

    /** Таблиця висновку: ознака, значення, n, норма, відповідає чи ні, «не виміряно». Норми лише з таблиці норм сайту. */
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
        $nOf = fn(string $tk) => match ($tk) { 'ci' => $st['ci_alpatov']['n'] ?? null, 'ds' => $st['ds_pos']['n'] ?? null, default => $st[$tk]['n'] ?? null };
        $rows = [];
        foreach (($pick['checks'] ?? []) as $c) $rows[] = ['label' => $c['label'], 'value' => $c['ok'] === null && str_starts_with($c['value'], '…') ? null : $c['value'],
            'n' => $nOf($c['trait']), 'norm' => $c['norm'], 'ok' => $c['ok'], 'must' => $c['must']];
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
        if (mb_strlen($r['by']) < 2) throw new InvalidArgumentException($o['kind'] === 'visit' ? 'Вкажіть, хто відібрав бджіл.' : 'Вкажіть, хто прийняв посилку.');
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
                    'snapshot' => json_encode(self::snapshot((int)$o['sample_id'], $o), JSON_UNESCAPED_UNICODE),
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
        return (bool)DB::val("SELECT 1 FROM orders o JOIN order_families f ON f.order_id = o.id JOIN samples s ON s.id = f.sample_id WHERE o.status <> 'cancelled' AND ($where) LIMIT 1", $params);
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
            DB::query('DELETE FROM order_families WHERE order_id = ?', [$id]);
            DB::query('DELETE FROM orders WHERE id = ?', [$id]);
        });
        Api::audit('order.delete', 'order:' . $id, 'проба ' . $o['sample_id']);
        json_response(['ok' => true]);
    }
}
