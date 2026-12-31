<?php
declare(strict_types=1);

/**
 * Службові листи адміністраторові (поки лише про запити на доступ у закритому тесті).
 * Відправка - стандартна mail() хостингу. Лист може не дійти чи потрапити в спам, тож усе, про що він,
 * спершу записано в базу й видно в адмінці; невдала відправка нічого не ламає, лише пишеться в журнал.
 */
class Mailer
{
    /** Кому: налаштування notify_email, інакше перша пошта з config.local.php → admin_emails. */
    public static function adminAddress(): ?string
    {
        $to = trim((string)Settings::get('notify_email'));
        if ($to === '') { $list = (array)cfg('admin_emails', []); $to = (string)($list[0] ?? ''); }
        return filter_var($to, FILTER_VALIDATE_EMAIL) ? $to : null;
    }

    public static function accessRequest(array $u, bool $followUp = false): void
    {
        $to = self::adminAddress();
        if (!$to) return;
        $name = trim((string)($u['name'] ?? '')) ?: (string)$u['email'];
        $subj = ($followUp ? 'BeeMorf: доповнення до запиту на доступ - ' : 'BeeMorf: запит на доступ - ') . $name;
        $note = trim((string)($u['access_note'] ?? ''));
        $body = ($followUp ? "Людина доповнила запит на доступ до BeeMorf.\n\n" : "Новий запит на доступ до BeeMorf (закритий тест).\n\n")
              . "Хто: $name\nПошта: {$u['email']}\n"
              . ($note !== '' ? "Про себе: $note\n" : "Про себе: (не написала)\n")
              . (!empty($u['access_rejected_at']) ? "Увага: раніше запит цієї людини відхилено ({$u['access_rejected_at']}). Це повторний запит.\n" : '')
              . "\nСхвалити чи відхилити (після входу на сайт): " . self::absUrl('#/admin/users') . "\n"
              . "\nЦей лист надіслано автоматично. Відповідати на нього не треба.\n";
        self::send($to, $subj, $body, 'user:' . ($u['id'] ?? ''));
    }

    /** Лист людині: доступ відкрито, можна входити (вхід лише через Google, без паролів). */
    public static function accessGranted(array $u): bool
    {
        $to = (string)($u['email'] ?? '');
        if (!filter_var($to, FILTER_VALIDATE_EMAIL)) return false;
        $name = trim((string)($u['name'] ?? ''));
        $site = self::absUrl('');
        $body = ($name !== '' ? "Вітаємо, $name!\n\n" : "Вітаємо!\n\n")
              . "Ваш доступ до BeeMorf відкрито. Тепер можна входити на сайт і завантажувати фото крил.\n\n"
              . "Сайт: $site\n"
              . "Вхід - кнопкою «Увійти через Google» тим самим обліковим записом Google ($to). Паролів немає.\n\n"
              . "Цей лист надіслано автоматично. Відповідати на нього не треба.\n";
        return self::send($to, 'BeeMorf: доступ відкрито, можна входити', $body, 'user:' . ($u['id'] ?? ''));
    }

    private static function absUrl(string $path): string
    {
        // 1.50.0 (перевірка безпеки): у листах адреса сайту з налаштувань (public_url), а не із заголовка Host, який підставляє клієнт.
        $pub = (string)cfg('public_url');
        if ($pub !== '' && cfg('env') !== 'dev') return rtrim($pub, '/') . '/' . ltrim(preg_replace('#^' . preg_quote(rtrim(base_url(''), '/'), '#') . '#', '', base_url($path)), '/');
        $host = $_SERVER['HTTP_HOST'] ?? '';
        $https = ($_SERVER['HTTPS'] ?? '') === 'on' || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
        $b = base_url($path);
        return preg_match('#^https?://#', $b) || $host === '' ? $b : ($https ? 'https://' : 'http://') . $host . $b;
    }

    private static function send(string $to, string $subj, string $body, string $target): bool
    {
        if (Auth::testMode()) return false;   // тестовий режим листів не надсилає
        $host = preg_replace('/[^a-z0-9.\-]/i', '', (string)($_SERVER['HTTP_HOST'] ?? 'localhost')) ?: 'localhost';
        $host = preg_replace('/:\d+$/', '', $host);
        if (($ph = parse_url((string)cfg('public_url'), PHP_URL_HOST)) && cfg('env') !== 'dev') $host = $ph;   // 1.50.0: не з заголовка Host
        $from = (string)cfg('mail_from', 'noreply@' . $host);
        $headers = "From: BeeMorf <$from>\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n";
        $ok = false;
        try {
            $ok = @mail($to, '=?UTF-8?B?' . base64_encode($subj) . '?=', chunk_split(base64_encode($body)), $headers, '-f' . $from);
        } catch (Throwable $e) { $ok = false; }
        try {
            DB::insert('audit_log', ['user_id' => null, 'action' => $ok ? 'mail.sent' : 'mail.fail', 'target' => $target,
                                     'details' => mb_substr($subj, 0, 250), 'created_at' => now()]);
        } catch (Throwable $e) { error_log('BeeMorf mail log: ' . $e->getMessage()); }
        if (!$ok) error_log('BeeMorf: лист не надіслано: ' . $subj);
        return $ok;
    }
}
