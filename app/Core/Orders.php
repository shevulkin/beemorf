<?php
declare(strict_types=1);

/**
 * Замовлення висновку (сайт 1.16.0, схема 13).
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
        'in_work'   => 'У роботі',
        'review'    => 'На підтвердженні',
        'returned'  => 'Повернуто на виправлення',
        'approved'  => 'Підтверджено',
        'issued'    => 'Видано',
        'cancelled' => 'Скасовано',
    ];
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
        $sql = "SELECT o.id, o.status, o.ver, o.created_at, o.updated_at, o.client_id, o.scientist_id, s.code AS sample_code,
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
                                        'note' => $l['action'] === 'ordered' || $l['action'] === 'cancelled' ? $l['note'] : null], $log);
        } else {
            foreach ($log as &$l) { $l['role_name'] = $l['role'] ? Auth::roleName($l['role']) : null; unset($l['role']); }
            unset($l);
        }
        $out = ['id' => (int)$o['id'], 'status' => $o['status'], 'ver' => (int)$o['ver'], 'note' => $o['note'],
                'created_at' => $o['created_at'], 'updated_at' => $o['updated_at'], 'sample' => $s];
        if (!$isClient || $staff || $isSci) {
            $out += ['text' => $o['text'], 'return_note' => $o['return_note'], 'scientist_id' => $o['scientist_id'] ? (int)$o['scientist_id'] : null,
                     'scientist_name' => $o['scientist_id'] ? DB::val('SELECT name FROM users WHERE id = ?', [$o['scientist_id']]) : null,
                     'client_name' => DB::val('SELECT name FROM users WHERE id = ?', [$o['client_id']])];
        }
        $can = [
            'delete'  => Auth::isAdmin() && $o['status'] === 'cancelled',
            'cancel'  => ($isClient && $o['status'] === 'ordered') || (Auth::isAdmin() && in_array($o['status'], ['ordered', 'in_work', 'returned', 'review'], true)),
            'assign'  => $staff && in_array($o['status'], ['ordered', 'in_work', 'returned'], true),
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
        if (!(int)DB::val('SELECT COUNT(*) FROM wings WHERE sample_id = ? AND landmarks IS NOT NULL AND excluded = 0', [$sid]))
            throw new InvalidArgumentException('У пробі ще немає розпізнаних крил.');
        if (DB::val("SELECT 1 FROM orders WHERE sample_id = ? AND status NOT IN ('issued','cancelled') LIMIT 1", [$sid]))
            throw new InvalidArgumentException('На цю пробу вже є замовлення в роботі.');
        $note = trim(mb_substr((string)($in['note'] ?? ''), 0, 1000)) ?: null;
        $id = DB::tx(function () use ($u, $sid, $note) {
            $id = DB::insert('orders', ['client_id' => $u['id'], 'sample_id' => $sid, 'note' => $note, 'status' => 'ordered',
                                        'ver' => 1, 'created_at' => self::utc(), 'updated_at' => self::utc()]);
            self::log($id, (int)$u['id'], 'ordered', $note);
            return $id;
        });
        json_response(['ok' => true, 'id' => $id]);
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
            self::move($id, ['ordered', 'in_work', 'returned'], ['scientist_id' => $sc['id'],
                        'status' => $o['status'] === 'ordered' ? 'in_work' : $o['status']]);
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
        if ($isClient && !Auth::isAdmin()) $from = ['ordered'];
        elseif (Auth::isAdmin()) $from = ['ordered', 'in_work', 'returned', 'review'];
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
