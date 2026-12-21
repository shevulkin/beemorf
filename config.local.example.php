<?php
/**
 * Зразок налаштувань машини. Скопіюйте як config.local.php (у git він не потрапляє).
 * На хостингу впишіть доступ до бази, створеної в cPanel → MySQL Databases.
 */
return [
    'env'   => 'production',
    'debug' => false,
    'db' => [
        'host'     => 'localhost',
        'port'     => 3306,
        'database' => 'cpaneluser_beemorf',
        'username' => 'cpaneluser_beemorf',
        'password' => 'ВАШ_ПАРОЛЬ_БАЗИ',
    ],
    // Хто стає адміністратором при першому вході через Google
    'admin_emails' => ['ваша.пошта@gmail.com'],
    // Google OAuth (або в меню «Адміністрування» після першого входу через cli login-link)
    // 'google' => ['client_id' => '', 'client_secret' => ''],
    // Увімкнути лише коли HTTPS уже працює на всьому домені
    // 'hsts' => true,
];
