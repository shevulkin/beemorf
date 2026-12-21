<?php
declare(strict_types=1);

spl_autoload_register(function (string $class): void {
    foreach (['Core', 'Api'] as $dir) {
        $file = BEEMORF_ROOT . "/app/$dir/" . $class . '.php';
        if (is_file($file)) { require $file; return; }
    }
});

// Розширення, без яких сайт не працює: перевіряємо до першого рядка коду,
// щоб на новому хостингу була зрозуміла підказка, а не білий екран.
$missing = array_values(array_filter(['mbstring', 'pdo_mysql', 'json'], fn($e) => !extension_loaded($e)));
if ($missing) {
    http_response_code(500);
    header('Content-Type: text/html; charset=utf-8');
    echo '<!doctype html><meta charset="utf-8"><title>Бракує розширень PHP</title>'
       . '<p style="font:16px system-ui;margin:3rem">Не завантажено розширення PHP: <b>'
       . implode(', ', $missing) . '</b>. Увімкніть їх у php.ini або в cPanel → Select PHP Version.</p>';
    exit;
}

require BEEMORF_ROOT . '/app/Core/helpers.php';
$GLOBALS['beemorf_config'] = require BEEMORF_ROOT . '/config.php';

if (!is_dir(BEEMORF_ROOT . '/storage/logs')) @mkdir(BEEMORF_ROOT . '/storage/logs', 0775, true);
ini_set('log_errors', '1');
ini_set('error_log', BEEMORF_ROOT . '/storage/logs/php-error.log');
ini_set('display_errors', cfg('debug') ? '1' : '0');
if (cfg('debug')) error_reporting(E_ALL);
date_default_timezone_set('Europe/Kyiv');
