<?php
declare(strict_types=1);

/**
 * Приватні посилання на виданий результат замовлення лабораторії (1.27.0).
 * Клієнтові не треба реєструватися: він відкриває посилання з довгим випадковим кодом (256 біт).
 * У базі лише sha256 коду, тож навіть з копії бази посилання не відновити. Код показується один раз, коли його створюють.
 * Посилання можна відкликати. Сторінка за посиланням показує лише результат: без імені, телефону, внутрішніх приміток і журналу.
 */
class ResultLinks
{
    public static function list(int $orderId): array
    {
        return array_map(fn($r) => ['id' => (int)$r['id'], 'created_at' => $r['created_at'], 'revoked_at' => $r['revoked_at'], 'views' => (int)$r['views'],
                                    'last_view_at' => $r['last_view_at'], 'by' => $r['by_name']],
            DB::all('SELECT l.*, u.name AS by_name FROM result_links l LEFT JOIN users u ON u.id = l.created_by WHERE l.order_id = ? ORDER BY l.id DESC', [$orderId]));
    }

    private static function order(int $id): array
    {
        Auth::require();
        if (!Perm::can('orders_issue')) api_error('Посилання на результат створює й відкликає той, хто має право видавати результат.', 403);
        $o = DB::row('SELECT * FROM orders WHERE id = ?', [$id]) ?? api_error('Замовлення не знайдено.', 404);
        if ((int)$o['is_test'] !== (Auth::testMode() ? 1 : 0)) api_error('Замовлення не знайдено.', 404);
        return $o;
    }

    public static function create(int $id): void
    {
        $o = self::order($id);
        if ($o['status'] !== 'issued') throw new InvalidArgumentException('Посилання можна дати лише на виданий результат.');
        $token = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
        $uid = (int)(Auth::real()['id'] ?? Auth::user()['id']);
        DB::tx(function () use ($id, $token, $uid) {
            DB::insert('result_links', ['order_id' => $id, 'token_hash' => hash('sha256', $token), 'created_by' => $uid, 'created_at' => now()]);
            DB::insert('order_log', ['order_id' => $id, 'user_id' => $uid, 'action' => 'link', 'note' => 'Створено посилання на результат', 'created_at' => gmdate('Y-m-d H:i:s')]);
        });
        json_response(['ok' => true, 'token' => $token, 'links' => self::list($id)]);
    }

    public static function revoke(int $id, int $linkId): void
    {
        self::order($id);
        $uid = (int)(Auth::real()['id'] ?? Auth::user()['id']);
        DB::tx(function () use ($id, $linkId, $uid) {
            DB::query('UPDATE result_links SET revoked_at = ?, revoked_by = ? WHERE id = ? AND order_id = ? AND revoked_at IS NULL', [now(), $uid, $linkId, $id]);
            DB::insert('order_log', ['order_id' => $id, 'user_id' => $uid, 'action' => 'unlink', 'note' => 'Посилання на результат відкликано', 'created_at' => gmdate('Y-m-d H:i:s')]);
        });
        json_response(['ok' => true, 'links' => self::list($id)]);
    }

    /** Відкрити результат за кодом. Без входу. Неправильний, відкликаний чи чужий код - однакова відповідь «не знайдено». */
    public static function open(string $token): void
    {
        header('Cache-Control: no-store');
        header('X-Robots-Tag: noindex, nofollow');
        $none = fn() => api_error('Посилання недійсне або відкликане. Зверніться до лабораторії.', 404);
        if (!preg_match('/^[A-Za-z0-9_-]{43}$/', $token)) $none();
        $l = DB::row('SELECT * FROM result_links WHERE token_hash = ?', [hash('sha256', $token)]);
        if (!$l || $l['revoked_at'] !== null) $none();
        $o = DB::row("SELECT * FROM orders WHERE id = ? AND status = 'issued'", [$l['order_id']]);
        if (!$o) $none();
        $v = DB::row('SELECT ver, text, snapshot, approved_at, issued_at FROM order_versions WHERE order_id = ? AND issued_at IS NOT NULL ORDER BY ver DESC LIMIT 1', [$o['id']]);
        if (!$v) $none();
        DB::query('UPDATE result_links SET views = views + 1, last_view_at = ? WHERE id = ?', [now(), $l['id']]);
        json_response(['ok' => true, 'result' => self::build($o, $v, false)]);
    }

    /** Документ результату для працівника лабораторії: та сама форма, плюс замовник і місце розташування пасіки (для PDF). */
    public static function staffDoc(int $id): void
    {
        Auth::require();
        $o = DB::row("SELECT * FROM orders WHERE id = ? AND source = 'lab'", [$id]) ?? api_error('Замовлення не знайдено.', 404);
        if (!in_array(Auth::user()['role'] ?? '', ['scientist', 'expert', 'admin'], true)) api_error('Лише для лабораторії.', 403);
        if ((int)$o['is_test'] !== (Auth::testMode() ? 1 : 0)) api_error('Замовлення не знайдено.', 404);
        $v = DB::row('SELECT ver, text, snapshot, approved_at, issued_at FROM order_versions WHERE order_id = ? AND issued_at IS NOT NULL ORDER BY ver DESC LIMIT 1', [$id])
            ?? api_error('Результат ще не видано.', 409);
        json_response(['ok' => true, 'result' => self::build($o, $v, true)]);
    }

    /** Форма результату за методикою 09 (розділ 9, додаток Д.1): лише узагальнені дані по зразку (середнє, розкид, n, норма),
        без вимірів окремих бджіл, координат, паспорта й журналу. $full - для PDF працівника: замовник і адреса пасіки. */
    private static function build(array $o, array $v, bool $full): array
    {
        $snap = json_decode((string)$v['snapshot'], true) ?: [];
        $rec = json_decode((string)($o['received'] ?? ''), true) ?: [];
        $fams = array_map(function ($f) use ($full) {
            $t = $f['table'] ?? null;
            $x = ['code' => $f['code'] ?? null, 'mark' => $f['colony'] ?? null, 'queen' => $f['queen_ref'] ?? null, 'site' => $f['apiary'] ?? null,
                  'purpose' => $f['purpose'] ?? null, 'sampled_on' => $f['sampled_on'] ?? null, 'n_bees_in' => $f['received']['n_bees'] ?? null,
                  'fit' => $f['received']['fit'] ?? null, 'reason' => ($f['received']['fit'] ?? '') === 'no' ? ($f['received']['reason'] ?? null) : null,
                  'table' => $t ? ['source' => $t['source'] ?? null, 'race_name' => $t['race_name'] ?? null, 'n_bees' => $t['n_bees'] ?? null,
                                   'race_fit' => $t['race_fit'] ?? null, 'best' => $t['best'] ?? null,
                                   'rows' => array_map(fn($r) => array_intersect_key($r, array_flip(['label', 'value', 'n', 'sd', 'cv', 'norm', 'ok', 'must'])), (array)($t['rows'] ?? [])),
                                   'extra' => array_map(fn($r) => array_intersect_key($r, array_flip(['label', 'value', 'sd', 'n'])), (array)($t['extra'] ?? []))] : null,
                  'mean_wing' => $f['mean_wing'] ?? null];
            if ($full) $x['site_address'] = $f['site_address'] ?? null;
            return $x;
        }, (array)($snap['families'] ?? []));
        $who = fn($p) => isset($p['name']) ? ['name' => $p['name'], 'position' => $p['position'] ?? null] : null;
        $r = ['code' => $o['code'], 'ver' => (int)$v['ver'], 'text' => $v['text'], 'approved_at' => $v['approved_at'], 'issued_at' => $v['issued_at'],
              'received_on' => $rec['date'] ?? null,
              // Хто відбирав зразки (09, 6.5.1): лабораторія, якщо відібрали самі; замовник, якщо надіслали чи принесли.
              'sampled_by_lab' => isset($rec['how']) ? $rec['how'] === 'self' : null, 'sampled_by' => $rec['sampled_by'] ?? null, 'lab_name' => $snap['lab_name'] ?? (string)Settings::get('lab_name'), 'norms_ver' => $snap['norms_ver'] ?? null,
              'approver' => $who($snap['approver'] ?? null), 'executor' => $who($snap['executor'] ?? null),
              'families' => $fams, 'part' => $snap['part'] ?? null, 'race_note' => $snap['race_note'] ?? null, 'disclaimer' => Orders::DISCLAIMER];
        if ($full) $r += ['client_name' => $o['client_name'], 'client_origin' => $o['client_origin']];
        return $r;
    }
}
