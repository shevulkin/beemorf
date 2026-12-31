<?php
declare(strict_types=1);

/**
 * Вхідна точка. Дві частини:
 *   /api/...  - JSON API, єдині «двері» до бази (концепція, розд. 6). Сайт сам
 *               ходить у базу лише через нього, тож відкрити API іншим програмам
 *               згодом можна без переробок;
 *   решта     - оболонка застосунку (одна HTML-сторінка), далі все малює
 *               assets/js/app.js, звертаючись до API.
 */
class App
{
    public static function run(): void
    {
        Security::headers();
        $path = rtrim(request_path(), '/') ?: '/';

        if (str_starts_with($path, '/api/') || $path === '/api') {
            self::api($path);
            return;
        }
        if (str_starts_with($path, '/auth/')) {
            header('X-Robots-Tag: noindex, nofollow');
            self::auth($path);
            return;
        }
        // Моделі розпізнавання: у закритому тесті лише для схвалених (.htaccess пересилає сюди assets/data/wing_*.json).
        if (preg_match('#^/assets/data/(wing_(?:model|nn|ref)\.json)$#', $path, $m)) { self::model($m[1]); return; }
        if ($path === '/robots.txt') Seo::robots();
        if ($path === '/sitemap.xml') Seo::sitemap();
        self::shell($path);
    }

    private static function model(string $file): void
    {
        if (Schema::ready() && !Auth::hasAccess() && !Auth::guestSingle()) {
            http_response_code(403); header('Content-Type: text/plain; charset=utf-8'); header('Cache-Control: no-store');
            exit('Потрібен вхід.');
        }
        $p = BEEMORF_ROOT . '/assets/data/' . $file;
        if (!is_file($p)) { http_response_code(404); exit; }
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: private, no-cache'); // не в спільний кеш: доступ залежить від входу
        header('Content-Length: ' . filesize($p));
        readfile($p);
    }

    /** Вхід через Google і одноразові посилання з консолі. Після входу - назад у застосунок. */
    private static function auth(string $path): void
    {
        if (!Schema::ready()) { http_response_code(503); exit('База не готова: php bin/cli.php migrate'); }
        $back = fn(string $hash) => header('Location: ' . base_url('') . $hash) ?: exit;

        if ($path === '/auth/google') {
            if (!GoogleAuth::configured()) $back('#/login?e=' . rawurlencode('Вхід через Google ще не налаштовано.'));
            // 1.50.10: вхід із вкладки, де лишилась незбережена робота: після входу показуємо «Вхід виконано, поверніться».
            if (($_GET['back'] ?? '') === 'tab') setcookie('bm_back', 'tab', ['expires' => time() + 900, 'path' => base_url(''), 'httponly' => true, 'samesite' => 'Lax', 'secure' => !empty($_SERVER['HTTPS'])]);
            header('Location: ' . GoogleAuth::authUrl());
            exit;
        }
        if ($path === '/auth/google/callback') {
            if (isset($_GET['error'])) $back('#/login?e=' . rawurlencode('Вхід скасовано.'));
            $p = GoogleAuth::handleCallback();
            if (!$p) $back('#/login?e=' . rawurlencode('Google не підтвердив вхід. Спробуйте ще раз.'));
            $r = Auth::fromGoogle($p);
            if (is_string($r)) $back('#/login?e=' . rawurlencode($r));
            Auth::startSession($r);
            if (($_COOKIE['bm_back'] ?? '') === 'tab') { setcookie('bm_back', '', ['expires' => 1, 'path' => base_url('')]); $back('#/signed-in'); }
            $back('#/cabinet');
        }
        if (preg_match('#^/auth/token/([a-f0-9]{48})$#', $path, $m)) {
            $uid = Auth::useLoginToken($m[1]);
            if (!$uid) $back('#/login?e=' . rawurlencode('Посилання недійсне або застаріло.'));
            Auth::startSession($uid);
            $back('#/cabinet');
        }
        if ($path === '/auth/logout' ) { Auth::logout(); $back('#/'); }
        http_response_code(404);
        exit('Не знайдено.');
    }

    private static function api(string $path): void
    {
        $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
        if (!in_array($method, ['GET', 'POST', 'HEAD'], true)) api_error('Метод не підтримується.', 405);
        header('X-Robots-Tag: noindex, nofollow');

        if (!Schema::ready()) {
            api_error('База не готова. Запустіть: php bin/cli.php migrate', 503);
        }
        // CSRF перевіряється тут для ВСІХ POST, тож забути його в новому обробнику неможливо.
        // Токен видає GET /api/me, який застосунок викликає першим.
        if ($method === 'POST' && !Security::checkToken()) {
            api_error('Сторінка застаріла. Оновіть її й повторіть.', 403, ['code' => 'csrf']);
        }

        if ($method === 'POST') SyncOps::begin(substr($path, 4));
        try {
            Api::dispatch($method, substr($path, 4));
        } catch (InvalidArgumentException $e) {
            api_error($e->getMessage(), 422);
        } catch (Throwable $e) {
            error_log('[api] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
            api_error(cfg('debug') ? $e->getMessage() : 'Внутрішня помилка сервера.', 500);
        }
    }

    private static function shell(string $path): void
    {
        // Публічні сторінки мають власні адреси й метадані; будь-яка інша адреса - справжній 404, а не «мʼякий».
        $page = Seo::page($path);
        if (!$page) http_response_code(404);
        header('Content-Type: text/html; charset=utf-8');
        header('Cache-Control: no-cache');
        if (Seo::noindex()) header('X-Robots-Tag: noindex, nofollow');
        require BEEMORF_ROOT . '/app/Views/shell.php';
    }
}
