<?php
/**
 * Базова конфігурація BeeMorf.
 * НЕ редагуйте цей файл: створіть config.local.php (за зразком config.local.example.php)
 * і перевизначте там потрібні ключі. config.local.php у git не потрапляє, тож пароль
 * бази з хостингу не поїде на ПК розробника, і навпаки.
 */
return (function () {
    $config = [
        'app_name' => 'BeeMorf',
        'env'      => 'production',   // production | dev
        'debug'    => false,
        'base_url' => null,           // null = автовизначення: працює і на /beemorf/, і в корені домену
        // Бойова адреса. З неї будується адреса повернення Google OAuth на сервері.
        'public_url' => 'https://beemorf.medoizhka.com',

        // Пошти, які при вході через Google одразу стають адміністраторами.
        // Вписуйте в config.local.php (і на сервері), а не тут: цей файл іде в git.
        'admin_emails' => [],

        // Google OAuth можна задати тут (у config.local.php) або в меню «Адміністрування».
        'google' => ['client_id' => '', 'client_secret' => ''],

        'db' => [
            'driver'   => 'mysql',
            'host'     => '127.0.0.1',
            'port'     => 3306,        // XAMPP за замовчуванням
            'database' => 'beemorf',
            'username' => 'root',
            'password' => '',
            'charset'  => 'utf8mb4',
        ],

        // Фото крил. Поза assets/: їх віддає лише API і лише власнику,
        // бо на фото й у метаданих пасіки є координати господарства.
        'wings_dir'       => __DIR__ . '/storage/wings',

        'hsts'         => false,
        'session_name' => 'beemorf_sid',
    ];

    if (is_file(__DIR__ . '/config.local.php')) {
        $local = require __DIR__ . '/config.local.php';
        $config = array_replace_recursive($config, $local);
    }
    return $config;
})();
