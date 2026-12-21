<?php /** Оболонка застосунку. Без персональних даних: її можна кешувати для роботи без мережі. */ ?>
<!doctype html>
<html lang="uk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>BeeMorf: морфометрія крила бджоли</title>
<meta name="description" content="Розмітка 19 точок крила медоносної бджоли, кубітальний індекс, дискоїдальне зміщення, експорт TPS і CSV.">
<meta name="theme-color" content="#f5f5f7" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)">
<meta name="color-scheme" content="light dark">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="BeeMorf">
<link rel="manifest" href="<?= e(base_url('manifest.webmanifest')) ?>">
<link rel="icon" href="<?= e(base_url('assets/icons/icon-192.png')) ?>" type="image/png">
<link rel="apple-touch-icon" href="<?= e(base_url('assets/icons/apple-touch-icon.png')) ?>">
<link rel="stylesheet" href="<?= e(asset_v('css/app.css')) ?>">
</head>
<body data-base="<?= e(rtrim(base_url(''), '/') . '/') ?>" data-model="<?= e(asset_v('data/wing_model.json')) ?>" data-worker="<?= e(asset_v('js/auto-worker.js')) ?>">
<header class="top">
  <a class="brand" href="#/"><img src="<?= e(base_url('assets/icons/icon-192.png')) ?>" alt="" width="28" height="28">BeeMorf</a>
  <nav id="nav"></nav>
</header>
<main id="view" tabindex="-1"><p class="muted pad">Завантаження…</p></main>
<div id="toast" role="status" aria-live="polite"></div>
<noscript><p class="pad">Для роботи BeeMorf потрібен увімкнений JavaScript.</p></noscript>
<script src="<?= e(asset_v('js/wing.js')) ?>"></script>
<script src="<?= e(asset_v('js/api.js')) ?>"></script>
<script src="<?= e(asset_v('js/editor.js')) ?>"></script>
<script src="<?= e(asset_v('js/xlsx.js')) ?>"></script>
<?php if (is_file(BEEMORF_ROOT . '/assets/js/auto.js')): /* автоточки: модуль BMAuto, див. app.js «автоточки» */ ?>
<script src="<?= e(asset_v('js/auto.js')) ?>"></script>
<?php endif; ?>
<script src="<?= e(asset_v('js/app.js')) ?>"></script>
</body>
</html>
