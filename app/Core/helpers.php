<?php
declare(strict_types=1);

/** Значення з конфігурації за шляхом через крапку: cfg('db.host'). */
function cfg(string $key, $default = null)
{
    $v = $GLOBALS['beemorf_config'] ?? [];
    foreach (explode('.', $key) as $part) {
        if (!is_array($v) || !array_key_exists($part, $v)) return $default;
        $v = $v[$part];
    }
    return $v ?? $default;
}

function e($value): string
{
    return htmlspecialchars((string)$value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

/** Корінь сайту: однаково працює на http://localhost/beemorf/ і в корені домену. */
function base_url(string $path = ''): string
{
    static $base = null;
    if ($base === null) {
        $base = cfg('base_url');
        if ($base === null) {
            $base = str_replace('\\', '/', dirname((string)($_SERVER['SCRIPT_NAME'] ?? '/index.php')));
        }
        $base = rtrim((string)$base, '/');
    }
    return $base . '/' . ltrim($path, '/');
}

function asset_v(string $path): string
{
    $file = BEEMORF_ROOT . '/assets/' . ltrim($path, '/');
    return base_url('assets/' . ltrim($path, '/')) . '?v=' . (is_file($file) ? filemtime($file) : '1');
}

function request_path(): string
{
    $uri = explode('?', (string)($_SERVER['REQUEST_URI'] ?? '/'), 2)[0];
    $base = rtrim(base_url(''), '/');
    if ($base !== '' && str_starts_with($uri, $base)) $uri = substr($uri, strlen($base));
    return '/' . ltrim(rawurldecode($uri), '/');
}

function now(): string { return date('Y-m-d H:i:s'); }

function json_response($data, int $code = 200): never
{
    if (isset($GLOBALS['BM_OP_DONE'])) { $f = $GLOBALS['BM_OP_DONE']; unset($GLOBALS['BM_OP_DONE']); $f($data, $code); }
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

/** Помилка API з людським текстом українською. */
function api_error(string $message, int $code = 400, array $extra = []): never
{
    json_response(['ok' => false, 'error' => $message] + $extra, $code);
}

/** Тіло запиту JSON (або звичайна форма). */
function input(): array
{
    static $data = null;
    if ($data !== null) return $data;
    $ct = (string)($_SERVER['CONTENT_TYPE'] ?? '');
    if (str_contains($ct, 'application/json')) {
        $raw = (string)file_get_contents('php://input');
        $data = $raw === '' ? [] : (json_decode($raw, true) ?: []);
    } else {
        $data = $_POST;
    }
    return $data;
}

function str_in(array $in, string $key, int $max = 255): ?string
{
    if (!isset($in[$key])) return null;
    $v = trim((string)$in[$key]);
    if ($v === '') return null;
    return mb_substr($v, 0, $max);
}

function num_in(array $in, string $key): ?float
{
    if (!isset($in[$key]) || $in[$key] === '' || $in[$key] === null) return null;
    $v = str_replace(',', '.', (string)$in[$key]);
    return is_numeric($v) ? (float)$v : null;
}
