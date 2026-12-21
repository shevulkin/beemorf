<?php
declare(strict_types=1);

/**
 * Вхід через Google (OAuth 2.0, перенаправленням), без бібліотек. Паролів у BeeMorf немає.
 *
 * Перенаправлення, а не кнопка Google Identity Services: кнопка потребує сторонній
 * скрипт на кожній сторінці й погано працює у встановленому PWA на iPhone,
 * а перенаправлення працює в будь-якому браузері.
 *
 * Адреси повернення, які треба вписати в Google Cloud Console
 * (Authorized redirect URIs):
 *   https://beemorf.medoizhka.com/auth/google/callback
 *   http://localhost/beemorf/auth/google/callback
 */
class GoogleAuth
{
    public static function clientId(): string { return (string)(Settings::get('google_client_id') ?: cfg('google.client_id', '')); }
    public static function clientSecret(): string { return (string)(Settings::get('google_client_secret') ?: cfg('google.client_secret', '')); }
    public static function configured(): bool { return self::clientId() !== '' && self::clientSecret() !== ''; }

    public static function redirectUri(): string
    {
        $public = cfg('public_url');
        $host = (string)($_SERVER['HTTP_HOST'] ?? '');
        // На бойовому домені адресу беремо з конфігурації, а не із заголовка Host,
        // який підставляє клієнт.
        if ($public && parse_url($public, PHP_URL_HOST) === explode(':', $host)[0]) {
            return rtrim($public, '/') . '/auth/google/callback';
        }
        $scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
        return $scheme . '://' . ($host ?: 'localhost') . base_url('auth/google/callback');
    }

    public static function authUrl(): string
    {
        Security::session();
        $state = bin2hex(random_bytes(16));
        $_SESSION['oauth_state'] = $state;
        return 'https://accounts.google.com/o/oauth2/v2/auth?' . http_build_query([
            'client_id'     => self::clientId(),
            'redirect_uri'  => self::redirectUri(),
            'response_type' => 'code',
            'scope'         => 'openid email profile',
            'state'         => $state,
            'prompt'        => 'select_account',
        ]);
    }

    /** @return array{sub:string,email:string,name:?string,picture:?string}|null */
    public static function handleCallback(): ?array
    {
        Security::session();
        $state = (string)($_GET['state'] ?? '');
        $expected = (string)($_SESSION['oauth_state'] ?? '');
        unset($_SESSION['oauth_state']);
        if ($expected === '' || !hash_equals($expected, $state)) return null;
        $code = (string)($_GET['code'] ?? '');
        if ($code === '') return null;

        $token = self::http('https://oauth2.googleapis.com/token', [
            'code' => $code, 'client_id' => self::clientId(), 'client_secret' => self::clientSecret(),
            'redirect_uri' => self::redirectUri(), 'grant_type' => 'authorization_code',
        ]);
        if (empty($token['access_token'])) {
            error_log('[google] token: ' . json_encode($token));
            return null;
        }
        $p = self::http('https://openidconnect.googleapis.com/v1/userinfo', null, $token['access_token']);
        if (empty($p['sub']) || empty($p['email'])) return null;
        // Непідтверджена пошта не дає права увійти в обліковий запис з тією ж адресою.
        if (!filter_var($p['email_verified'] ?? false, FILTER_VALIDATE_BOOLEAN)) return null;
        return ['sub' => (string)$p['sub'], 'email' => mb_strtolower((string)$p['email']),
                'name' => $p['name'] ?? null, 'picture' => $p['picture'] ?? null];
    }

    private static function http(string $url, ?array $post, ?string $bearer = null): array
    {
        $ch = curl_init($url);
        $opt = [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15];
        if ($post !== null) { $opt[CURLOPT_POST] = true; $opt[CURLOPT_POSTFIELDS] = http_build_query($post); }
        if ($bearer) $opt[CURLOPT_HTTPHEADER] = ['Authorization: Bearer ' . $bearer];
        curl_setopt_array($ch, $opt);
        $resp = curl_exec($ch);
        if ($resp === false) error_log('[google] curl: ' . curl_error($ch));
        curl_close($ch);
        $j = json_decode((string)$resp, true);
        return is_array($j) ? $j : [];
    }
}
