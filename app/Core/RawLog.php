<?php
declare(strict_types=1);

/**
 * Сирі дані кожного обробленого крила (методика 09: п. 1.4.4, 12.1.3, аркуш «4_крила_координати», 12.5):
 * 19 точок у пікселях, розміри фото, масштаб, SHA-256 і назва файлу, відносний шлях у доданій папці,
 * версія розпізнавання й походження точок. Журнал лише доповнюється: автоматичні й виправлені точки
 * зберігаються окремими записами, видалення крила точок не стирає. З цього журналу можна будь-коли
 * перерахувати індекси новими формулами чи нормами. Оригінали фото не зберігаються: вони лишаються в людини.
 *
 * Чиї це дані: журнал веде лише для зареєстрованих (кабінет і сторінка «Крило» після входу). У гостя сирі дані
 * лишаються в його браузері й у файлі вивантаження. Назва файлу й шлях можуть містити імʼя чи місце пасіки,
 * тому в загальному CSV адміністратора шляху немає.
 *
 * Видалення (тимчасове правило до рішення Євгена, міняється тут): людина видалила крило, пробу, сімʼю чи пасіку -
 * у неї воно зникає одразу, координати в журналі позначаються і через RETENTION_DAYS днів стираються назавжди.
 * Видалення акаунта стирає все (purgeUser).
 */
class RawLog
{
    /** Скільки днів журнал тримає координати видаленого (поки можна відновити), потім стирає. */
    public const RETENTION_DAYS = 30;

    public static function createTable(): void
    {
        DB::query("CREATE TABLE IF NOT EXISTS lm_log (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            at DATETIME NOT NULL,
            src ENUM('quick','cabinet') NOT NULL,
            action ENUM('auto','edit','clear','delete') NOT NULL,
            wing_id INT UNSIGNED NULL,
            sample_id INT UNSIGNED NULL,
            user_id INT UNSIGNED NULL,
            run_key CHAR(32) NULL,
            sha256 CHAR(64) NOT NULL,
            file_name VARCHAR(255) NULL,
            rel_path VARCHAR(500) NULL,
            width INT NULL,
            height INT NULL,
            px_per_mm DOUBLE NULL,
            landmarks JSON NULL,
            aspect_fix VARCHAR(16) NULL,
            lm_source VARCHAR(8) NULL,
            algo_ver VARCHAR(40) NULL,
            rejected VARCHAR(16) NULL,
            deleted_at DATETIME NULL,
            KEY ix_lm_sha (sha256),
            KEY ix_lm_wing (wing_id),
            KEY ix_lm_run (run_key),
            KEY ix_lm_at (at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    }

    /** Після будь-якого видалення в кабінеті: позначити записи крил, яких більше немає, і стерти прострочені. */
    public static function markDeleted(int $userId): void
    {
        try {
            DB::query("UPDATE lm_log l LEFT JOIN wings w ON w.id = l.wing_id SET l.deleted_at = UTC_TIMESTAMP()
                       WHERE l.user_id = ? AND l.src = 'cabinet' AND l.wing_id IS NOT NULL AND l.deleted_at IS NULL AND w.id IS NULL", [$userId]);
            self::purge();
        } catch (Throwable $e) { error_log('lm_log: ' . $e->getMessage()); }
    }

    /** Стерти назавжди координати, видалені понад RETENTION_DAYS днів тому. */
    public static function purge(): int
    {
        // Координати зразків, за якими вже видано результат замовлення, не стираються ніколи: з них перевіряють виданий висновок (1.31.0).
        return DB::query('DELETE FROM lm_log WHERE deleted_at IS NOT NULL AND deleted_at < UTC_TIMESTAMP() - INTERVAL ' . self::RETENTION_DAYS . ' DAY
                          AND NOT EXISTS (SELECT 1 FROM order_families f JOIN order_versions v ON v.order_id = f.order_id AND v.issued_at IS NOT NULL WHERE f.sample_id = lm_log.sample_id)')->rowCount();
    }

    /** Видалення акаунта: усе, що людина зберегла, стирається одразу. */
    public static function purgeUser(int $userId): void
    {
        DB::query('DELETE FROM lm_log WHERE user_id = ?', [$userId]);
    }

    /** Запис із кабінету: знімок крила після зміни (або перед видаленням). */
    public static function wing(array $w, string $action): void
    {
        if (Auth::testMode()) return;   // тестові дані в сирий журнал не пишемо
        try {
            DB::insert('lm_log', ['at' => gmdate('Y-m-d H:i:s'), 'src' => 'cabinet', 'action' => $action,
                'wing_id' => $w['id'] ?? null, 'sample_id' => $w['sample_id'] ?? null, 'user_id' => $w['user_id'] ?? null,
                'sha256' => $w['sha256'], 'file_name' => $w['orig_name'] ?? $w['file_name'] ?? null, 'rel_path' => $w['rel_path'] ?? null,
                'width' => $w['width'] ?? null, 'height' => $w['height'] ?? null, 'px_per_mm' => $w['px_per_mm'] ?? null,
                'landmarks' => is_array($w['landmarks'] ?? null) ? json_encode($w['landmarks']) : ($w['landmarks'] ?? null),
                'aspect_fix' => $w['aspect_fix'] ?? null,
                'lm_source' => $w['lm_source'] ?? null, 'algo_ver' => $w['algo_ver'] ?? null,
                'rejected' => !empty($w['excluded']) ? 'excluded' : null]);
        } catch (Throwable $e) {
            error_log('lm_log: ' . $e->getMessage()); // журнал не має ламати збереження крила
        }
    }

    /** Записи зі сторінки «Крило» (гості й зареєстровані, без привʼязки до людини). */
    public static function quick(array $in, int $userId): int
    {
        if (Auth::testMode()) return 0;
        $run = preg_match('/^[0-9a-f]{32}$/', (string)($in['run'] ?? '')) ? $in['run'] : null;
        $items = is_array($in['items'] ?? null) ? array_slice($in['items'], 0, 200) : [];
        $n = 0;
        foreach ($items as $it) {
            if (!is_array($it)) continue;
            $sha = strtolower((string)($it['sha256'] ?? ''));
            if (!preg_match('/^[0-9a-f]{64}$/', $sha)) continue;
            $w = (int)($it['width'] ?? 0); $h = (int)($it['height'] ?? 0);
            if ($w < 50 || $h < 50 || $w > 30000 || $h > 30000) continue;
            $lm = $it['landmarks'] ?? null;
            if (!Wing::valid($lm)) continue;
            if (!Wing::inside($lm, $w, $h)) continue;
            $lm = Wing::clean($lm);
            $ppm = is_numeric($it['px_per_mm'] ?? null) && $it['px_per_mm'] > 0 && $it['px_per_mm'] < 100000 ? (float)$it['px_per_mm'] : null;
            $src = in_array($it['lm_source'] ?? null, ['auto', 'check'], true) ? $it['lm_source'] : null;
            $action = $src ? 'auto' : 'edit';
            $lmJson = json_encode($lm);
            // Той самий набір точок того самого фото в цьому вимірі вдруге не пишемо.
            if ($run && DB::val('SELECT 1 FROM lm_log WHERE run_key = ? AND user_id = ? AND sha256 = ? AND landmarks = ? LIMIT 1', [$run, $userId, $sha, $lmJson])) continue;
            $clean = fn($s, $len) => ($s = trim(str_replace(["\0", "\r", "\n"], '', (string)$s))) === '' ? null : mb_substr($s, 0, $len);
            DB::insert('lm_log', ['at' => gmdate('Y-m-d H:i:s'), 'src' => 'quick', 'action' => $action, 'run_key' => $run, 'user_id' => $userId,
                'sha256' => $sha, 'file_name' => $clean(basename(str_replace('\\', '/', (string)($it['file'] ?? ''))), 255),
                'rel_path' => $clean(ltrim(str_replace('\\', '/', (string)($it['rel'] ?? '')), '/'), 500),
                'width' => $w, 'height' => $h, 'px_per_mm' => $ppm, 'landmarks' => $lmJson, 'aspect_fix' => Wing::aspect($it['aspect_fix'] ?? null), 'lm_source' => $src,
                'algo_ver' => $src ? Wing::algoVersion() : null,
                'rejected' => preg_match('/^[a-z]{1,16}$/', (string)($it['rejected'] ?? '')) ? $it['rejected'] : null]);
            $n++;
        }
        return $n;
    }

    /** Вивантаження для адміністратора: CSV з усіма записами (y від верху фото, як у базі сайту), без шляхів до файлів. */
    public static function csv(?string $from, ?string $to): string
    {
        $w = ['deleted_at IS NULL']; $p = [];
        if ($from && preg_match('/^\d{4}-\d{2}-\d{2}$/', $from)) { $w[] = 'at >= ?'; $p[] = $from . ' 00:00:00'; }
        if ($to && preg_match('/^\d{4}-\d{2}-\d{2}$/', $to)) { $w[] = 'at <= ?'; $p[] = $to . ' 23:59:59'; }
        $fh = fopen('php://temp', 'w+');
        $h = ['id', 'at_utc', 'src', 'action', 'wing_id', 'sample_id', 'run_key', 'sha256', 'file_name', 'width', 'height', 'px_per_mm', 'aspect_fix', 'lm_source', 'algo_ver', 'rejected'];
        for ($i = 1; $i <= 19; $i++) { $h[] = "x$i"; $h[] = "y$i"; }
        fputcsv($fh, $h);
        $st = DB::query('SELECT id, at, src, action, wing_id, sample_id, run_key, sha256, file_name, width, height, px_per_mm, aspect_fix, lm_source, algo_ver, rejected, landmarks
                         FROM lm_log WHERE ' . implode(' AND ', $w) . ' ORDER BY id', $p);
        while ($r = $st->fetch()) {
            $lm = json_decode((string)$r['landmarks'], true) ?: [];
            unset($r['landmarks']);
            $row = array_values($r);
            for ($i = 0; $i < 19; $i++) { $row[] = $lm[$i][0] ?? ''; $row[] = $lm[$i][1] ?? ''; }
            fputcsv($fh, $row);
        }
        rewind($fh);
        return "\xEF\xBB\xBF" . (string)stream_get_contents($fh); // BOM: щоб Excel показав кирилицю
    }
}
