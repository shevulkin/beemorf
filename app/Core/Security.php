<?php
declare(strict_types=1);

class Security
{
    public static function session(): void
    {
        if (session_status() === PHP_SESSION_ACTIVE) return;
        $dir = BEEMORF_ROOT . '/storage/sessions';
        if (!is_dir($dir)) @mkdir($dir, 0775, true);
        session_save_path($dir);
        session_name((string)cfg('session_name', 'beemorf_sid'));
        @ini_set('session.use_strict_mode', '1');
        @ini_set('session.use_only_cookies', '1');
        // Довга сесія: застосунок, встановлений на телефон, не має щодня просити пароль.
        @ini_set('session.gc_maxlifetime', (string)(60 * 60 * 24 * 30));
        session_set_cookie_params([
            'lifetime' => 60 * 60 * 24 * 30,
            'path'     => rtrim(base_url(''), '/') . '/',
            'httponly' => true,
            'samesite' => 'Lax',
            'secure'   => !empty($_SERVER['HTTPS']),
        ]);
        @session_start();
    }

    public static function token(): string
    {
        self::session();
        if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(16));
        return (string)$_SESSION['csrf'];
    }

    /** CSRF для API: токен у заголовку X-CSRF (його ставить assets/js/api.js). */
    public static function checkToken(): bool
    {
        self::session();
        $given = (string)($_SERVER['HTTP_X_CSRF'] ?? ($_POST['_t'] ?? ''));
        $have  = (string)($_SESSION['csrf'] ?? '');
        return $have !== '' && $given !== '' && hash_equals($have, $given);
    }

    public static function headers(): void
    {
        header('X-Content-Type-Options: nosniff');
        header('Referrer-Policy: strict-origin-when-cross-origin');
        header('X-Frame-Options: SAMEORIGIN');
        // Камера потрібна: фото крила можна зняти телефоном просто з застосунку.
        header('Permissions-Policy: camera=(self), microphone=(), geolocation=(self), payment=()');
        header("Content-Security-Policy: default-src 'self'; img-src 'self' data: blob: https://lh3.googleusercontent.com; "
             . "style-src 'self' 'unsafe-inline'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; "
             . "frame-ancestors 'self'; base-uri 'self'; form-action 'self'");
        if (cfg('hsts') && !empty($_SERVER['HTTPS'])) {
            header('Strict-Transport-Security: max-age=31536000');
        }
    }
}
