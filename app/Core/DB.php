<?php
declare(strict_types=1);

class DB
{
    private static ?PDO $pdo = null;

    public static function pdo(): PDO
    {
        if (self::$pdo === null) {
            $c = cfg('db');
            $dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=%s',
                $c['host'], (int)$c['port'], $c['database'], $c['charset'] ?? 'utf8mb4');
            self::$pdo = new PDO($dsn, $c['username'], $c['password'], [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                // Справжні підготовлені запити: дані ніколи не стають частиною SQL.
                PDO::ATTR_EMULATE_PREPARES => false,
                PDO::MYSQL_ATTR_INIT_COMMAND => "SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci",
            ]);
        }
        return self::$pdo;
    }

    /**
     * Створити базу, якщо її ще немає. Лише свідомо, з `cli.php migrate`:
     * на сервері «бази немає» частіше означає помилку в назві, ніж перший запуск.
     */
    public static function ensureDatabase(): bool
    {
        $c = cfg('db');
        $name = (string)$c['database'];
        if (!preg_match('/^[A-Za-z0-9_]+$/', $name)) return false;
        try {
            $pdo = new PDO(sprintf('mysql:host=%s;port=%d;charset=utf8mb4', $c['host'], (int)$c['port']),
                $c['username'], $c['password'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
            $pdo->exec("CREATE DATABASE IF NOT EXISTS `$name` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
            return true;
        } catch (Throwable $e) {
            fwrite(STDERR, $e->getMessage() . "\n");
            return false;
        }
    }

    public static function query(string $sql, array $params = []): PDOStatement
    {
        $st = self::pdo()->prepare($sql);
        $st->execute($params);
        return $st;
    }

    public static function all(string $sql, array $p = []): array { return self::query($sql, $p)->fetchAll(); }
    public static function row(string $sql, array $p = []): ?array { $r = self::query($sql, $p)->fetch(); return $r === false ? null : $r; }
    public static function val(string $sql, array $p = []) { $r = self::query($sql, $p)->fetchColumn(); return $r === false ? null : $r; }

    public static function insert(string $table, array $data): int
    {
        $cols = array_keys($data);
        self::query("INSERT INTO `$table` (`" . implode('`,`', $cols) . "`) VALUES ("
            . implode(',', array_fill(0, count($cols), '?')) . ')', array_values($data));
        return (int)self::pdo()->lastInsertId();
    }

    public static function update(string $table, array $data, string $where, array $wp = []): int
    {
        if (!$data) return 0;
        $sets = implode(',', array_map(fn($c) => "`$c` = ?", array_keys($data)));
        return self::query("UPDATE `$table` SET $sets WHERE $where", array_merge(array_values($data), $wp))->rowCount();
    }

    public static function tx(callable $fn)
    {
        $pdo = self::pdo();
        if ($pdo->inTransaction()) return $fn();   // уже в транзакції (зміна з ключем пристрою): одна спільна
        $pdo->beginTransaction();
        try { $r = $fn(); $pdo->commit(); return $r; }
        catch (Throwable $e) { $pdo->rollBack(); throw $e; }
    }
}
