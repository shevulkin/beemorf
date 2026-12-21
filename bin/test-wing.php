<?php
declare(strict_types=1);
/**
 * Перевірка розрахунків на еталонному крилі AT-0001-031-003678-R (Oleksa et al. 2023).
 * Очікувані значення з методичних рекомендацій (8.2.2, рис. 02): a = 51,9 пікс., b = 21,0 пікс.,
 * КІ(Г) = 2,47, КІ(А) = 40,5 %; ДЗ позитивне (рис. 03).
 * Те саме перевіряється для браузерної версії: node bin/test-wing.js
 */
define('BEEMORF_ROOT', dirname(__DIR__));
require BEEMORF_ROOT . '/app/Core/helpers.php';
require BEEMORF_ROOT . '/app/Core/Wing.php';

$lm = [[213,137],[234,138],[289,59],[281,116],[289,198],[359,53],[408,23],[388,46],[434,78],[404,101],
       [447,133],[452,176],[467,208],[482,30],[521,68],[601,104],[640,105],[648,134],[89,68]];
$r = Wing::compute($lm, 94.488);
$fail = 0;
$check = function (string $name, bool $ok, $got) use (&$fail) { echo ($ok ? 'OK   ' : 'FAIL ') . "$name = " . json_encode($got) . "\n"; if (!$ok) $fail++; };
$check('a (2-4)', abs($r['ci_a'] - 51.9) < 0.05, $r['ci_a']);
$check('b (1-2)', abs($r['ci_b'] - 21.0) < 0.05, $r['ci_b']);
$check('КІ Гетце', abs($r['ci_goetze'] - 2.47) < 0.005, $r['ci_goetze']);
$check('КІ Алпатов', abs($r['ci_alpatov'] - 40.5) < 0.05, $r['ci_alpatov']);
$check('ДЗ знак', $r['ds_sign'] === 1, $r['ds_sign']);
$m = array_map(fn($p) => [953 - $p[0], $p[1]], $lm);   // дзеркальне фото (ліве крило)
$rm = Wing::compute($m, 94.488);
$check('ДЗ не залежить від дзеркала', $rm['ds_sign'] === 1 && abs($rm['ds_angle'] - $r['ds_angle']) < 1e-6, $rm['ds_angle']);
echo "ДЗ кут = {$r['ds_angle']}°, розмір центроїда = {$r['centroid_mm']} мм\n";
exit($fail ? 1 : 0);
