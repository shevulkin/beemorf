<?php /** Оболонка застосунку. Без персональних даних: її можна кешувати для роботи без мережі.
           $path, $page - публічна сторінка (Seo::pages) або null для 404. */ ?>
<!doctype html>
<html lang="<?= Seo::LANG ?>">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<?= Seo::head($path, $page) ?>

<meta name="theme-color" content="#f4f2ee" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#121110" media="(prefers-color-scheme: dark)">
<meta name="color-scheme" content="light dark">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="BeeMorf">
<link rel="manifest" href="<?= e(base_url('manifest.webmanifest?v=4')) ?>">
<link rel="icon" href="<?= e(asset_v('brand/icon-32.svg')) ?>" type="image/svg+xml">
<link rel="icon" href="<?= e(base_url('assets/icons/favicon-32-4.png')) ?>" sizes="32x32" type="image/png">
<link rel="icon" href="<?= e(base_url('assets/icons/favicon-16-4.png')) ?>" sizes="16x16" type="image/png">
<link rel="icon" href="<?= e(base_url('favicon.ico?v=4')) ?>" sizes="16x16 32x32 48x48"><?php /* браузери самі беруть /favicon.ico за сталою адресою; ?v= змушує взяти новий */ ?>
<link rel="apple-touch-icon" href="<?= e(base_url('assets/icons/apple-touch-icon-4.png')) ?>">
<link rel="stylesheet" href="<?= e(asset_v('css/app.css')) ?>">
</head>
<body data-base="<?= e(rtrim(base_url(''), '/') . '/') ?>" data-model="<?= e(asset_v('data/wing_model.json')) ?>" data-worker="<?= e(asset_v('js/auto-worker.js')) ?>" data-objworker="<?= e(asset_v('js/objects-worker.js')) ?>" data-objects="<?= e(asset_v('js/objects.js')) ?>" data-number="<?= e(asset_v('js/number.js')) ?>" data-numworker="<?= e(asset_v('js/number-worker.js')) ?>">
<header class="top">
  <a class="brand" href="<?= e(base_url('')) ?>" aria-label="BeeMorf"><img class="lg-l" src="<?= e(asset_v('brand/logo-inline.svg')) ?>" alt="BeeMorf" height="34"><img class="lg-d" src="<?= e(asset_v('brand/logo-inline-dark.svg')) ?>" alt="BeeMorf" height="34"></a>
  <nav id="nav"></nav>
</header>
<main id="view" tabindex="-1"><?= Seo::body($page) ?></main>
<footer class="foot">© 2026 BeeMorf. Усі права захищено. · <a href="<?= e(base_url('terms')) ?>">Умови користування</a></footer>
<?php $bmV = json_decode((string)@file_get_contents(dirname(__DIR__, 2) . '/assets/data/versions.json'), true); if (!empty($bmV['site'])): ?><div class="ver-fix" id="ver-fix" aria-hidden="true">website v<?= e((string)$bmV['site']) ?><?= !empty($bmV['recognition']) ? ' · scan v' . e((string)$bmV['recognition']) : '' ?></div><?php endif; ?>
<div id="toast" role="status" aria-live="polite"></div>
<noscript><p class="pad">Для розрахунку BeeMorf потрібен увімкнений JavaScript.</p></noscript>
<script src="<?= e(asset_v('js/wing.js')) ?>"></script>
<script src="<?= e(asset_v('js/api.js')) ?>"></script>
<script src="<?= e(asset_v('js/qr.js')) ?>"></script>
<script src="<?= e(asset_v('js/editor.js')) ?>"></script>
<script src="<?= e(asset_v('js/xlsx.js')) ?>"></script>
<?php if (is_file(BEEMORF_ROOT . '/assets/js/auto.js')): /* автоточки: модуль BMAuto, див. app.js «автоточки» */ ?>
<script src="<?= e(asset_v('js/auto.js')) ?>"></script>
<?php endif; ?>
<script src="<?= e(asset_v('js/hdrule.js')) ?>"></script>
<script src="<?= e(asset_v('js/points.js')) ?>"></script>
<script src="<?= e(asset_v('js/app.js')) ?>"></script>
</body>
</html>
