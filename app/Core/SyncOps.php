<?php
declare(strict_types=1);

/**
 * Зміни з пристрою без інтернету (1.26.0). Кожна зміна з черги має ключ X-Op-Key.
 * Запис ключа й сама зміна йдуть в одній транзакції: або є обидва, або жодного. Тому повтор після обриву
 * звʼязку (відповідь не дійшла) повертає збережену відповідь і не створює дубль, а збій посередині нічого не лишає.
 * Права перевіряє той самий обробник, що й без ключа: ключ нічого не дозволяє, лише не повторює.
 */
final class SyncOps
{
    /** Адреси, які черга пристрою може надсилати (створення й виміри). */
    private const PATHS = '#^/(apiaries|colonies|samples)(/\d+)?$|^/samples/\d+/(wings|traits|morph|passport)$|^/wings/\d+(/check)?$|^/orders/\d+/measure$|^/orders/lab$#';

    public static function key(): ?string
    {
        $k = (string)($_SERVER['HTTP_X_OP_KEY'] ?? '');
        return preg_match('/^[A-Za-z0-9_-]{16,64}$/', $k) ? $k : null;
    }

    public static function begin(string $path): void
    {
        $k = self::key();
        if ($k === null) return;
        $u = Auth::user();
        if (!$u) return;   // обробник сам відповість 401, черга збереже зміну
        if (!preg_match(self::PATHS, $path)) api_error('Цю зміну не можна надіслати з черги пристрою.', 400, ['code' => 'op_path']);
        $uid = (int)$u['id'];
        $pdo = DB::pdo();
        $pdo->beginTransaction();
        try {
            DB::query('INSERT INTO sync_ops (user_id, op_key, path, status, created_at) VALUES (?, ?, ?, ?, ?)', [$uid, $k, $path, 'pending', now()]);
        } catch (PDOException $e) {
            $pdo->rollBack();
            if ($e->getCode() !== '23000') throw $e;
            $r = DB::row('SELECT path, status, result FROM sync_ops WHERE user_id = ? AND op_key = ?', [$uid, $k]);
            if (!$r || $r['path'] !== $path) api_error('Ключ зміни вже використано для іншої зміни.', 409, ['code' => 'op_reuse']);
            header('X-Op-Replay: 1');
            $res = json_decode((string)$r['result'], true) ?: ['ok' => true];
            json_response($res + ['replay' => true]);
        }
        $GLOBALS['BM_OP_DONE'] = function ($data, int $code) use ($pdo, $uid, $k): void {
            if (!$pdo->inTransaction()) return;
            if ($code >= 400) { $pdo->rollBack(); return; }
            DB::query('UPDATE sync_ops SET status = ?, result = ? WHERE user_id = ? AND op_key = ?',
                ['done', json_encode($data, JSON_UNESCAPED_UNICODE), $uid, $k]);
            $pdo->commit();
        };
    }

    /** Зміна прийшла з черги пристрою (для перевірки конфліктів, яких звичайна форма не має). */
    public static function active(): bool { return isset($GLOBALS['BM_OP_DONE']); }

    /** Старі ключі (понад 90 днів) більше не потрібні: пристрій так довго зміну не тримає. */
    public static function prune(): int
    {
        return DB::query('DELETE FROM sync_ops WHERE created_at < ?', [date('Y-m-d H:i:s', time() - 90 * 86400)])->rowCount();
    }
}
