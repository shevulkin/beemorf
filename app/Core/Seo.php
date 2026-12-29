<?php
declare(strict_types=1);

/**
 * SEO публічних сторінок. Застосунок малює сторінки в браузері, тому сервер віддає для кожної
 * публічної адреси власні title, description, canonical, Open Graph, JSON-LD і короткий текст сторінки
 * в <main>: його бачать пошуковики й соцмережі без JavaScript, а застосунок потім замінює своїм.
 * Особисті розділи (кабінет, проби, адмінка) живуть за # і в індекс не потрапляють.
 *
 * Мова поки одна (uk). Ключ мови вже закладено: англійська версія піде окремими адресами /en/...
 * з hreflang, коли її ввімкнуть.
 */
class Seo
{
    public const LANG = 'uk';
    public const LOCALE = 'uk_UA';

    /** Публічні сторінки: шлях => опис. Порядок = порядок у sitemap. */
    public static function pages(): array
    {
        return [
            '/' => [
                'title' => 'BeeMorf: морфологія медоносної бджоли і визначення раси онлайн',
                'description' => 'Морфологія медоносної бджоли за методикою BeeMorf: крило за фото (19 точок автоматично, кубітальний індекс, дискоїдальне зміщення, лінія й підвид), хоботок, тергіти, воскове дзеркальце, опушення, маса і висновок про расу за нормами наказу № 234/2015.',
                'h1' => 'Морфологія медоносної бджоли',
                'type' => 'app', 'priority' => '1.0', 'changefreq' => 'weekly',
                'body' => '<p>BeeMorf досліджує морфологію бджоли за сукупністю ознак: форму крила, довжину хоботка, ширину тергітів, форму воскового дзеркальця, опушення, пігментацію, масу. Висновок про расову належність робиться за нормами наказу № 234/2015 і порівнюється з формою крила.</p><p>Крило: завантажте фото правого переднього крила, BeeMorf сам ставить 19 точок і рахує кубітальний індекс, дискоїдальне зміщення та розмір крила за методикою, сумісною з IdentiFly і відкритою базою крил Європи (Oleksa et al. 2023).</p>'
                    . '<p>Лінія й підвид визначаються за формою крила (геометрична морфометрія, еталон Nawrocka et al. 2018). Для українських рас (карпатська, українська, поліська) BeeMorf порівнює ознаки проби з нормами наказу Мінагрополітики № 234/2015, монографії «Бджільництво України» 2021 і чинної методики: кубітальний індекс, дискоїдальне зміщення, довжину хоботка, ширину 3-го тергіта, форму воскового дзеркальця.</p>'
                    . '<ul><li><a href="{base}quick">Розрахунок крила за фото</a></li><li><a href="{base}criteria">Параметри визначення раси і джерела норм</a></li><li><a href="{base}help">Довідка: як фотографувати крило і ставити точки</a></li></ul>',
            ],
            '/quick' => [
                'title' => 'Морфометрія крила бджоли за фото: кубітальний індекс онлайн | BeeMorf',
                'description' => 'Завантажте фото крил бджіл: BeeMorf автоматично ставить 19 точок, рахує кубітальний індекс за Гетце й Алпатовим, дискоїдальне зміщення, визначає лінію й підвид. Фото не надсилаються на сервер.',
                'h1' => 'Морфометрія крила за фото',
                'type' => 'app', 'priority' => '0.9', 'changefreq' => 'monthly',
                'body' => '<p>Оберіть одне або кілька фото правих передніх крил робочих бджіл однієї сімʼї. Точки ставляться автоматично на вашому пристрої, результат зʼявляється одразу: кубітальний індекс, дискоїдальне зміщення, розмір центроїда, еволюційна лінія і підвид за середньою формою крил. Вивантаження в CSV, TPS і Excel.</p>',
            ],
            '/criteria' => [
                'title' => 'Норми рас бджіл: кубітальний індекс, хоботок, тергіт, дискоїдальне зміщення | BeeMorf',
                'description' => 'За чим BeeMorf визначає лінію, підвид і расу бджоли: форма крила за 19 точками, кубітальний індекс, дискоїдальне зміщення, норми карпатської, української степової й поліської рас за наказом № 234/2015 і міжнародні стандарти карніки.',
                'h1' => 'Параметри і джерела',
                'type' => 'article', 'priority' => '0.8', 'changefreq' => 'monthly',
                'body' => '<p>Головне визначення - форма крила за 19 точками (Nawrocka et al. 2018). Класичні ознаки - кубітальний індекс, дискоїдальне зміщення, довжина хоботка, ширина 3-го тергіта, форма заднього краю воскового дзеркальця 5-го стерніта, довжина волосків, маса бджоли - порівнюються з нормами наказу Мінагрополітики № 234/2015, монографії «Бджільництво України» (2021), чинної методики, а також з довідковими значеннями Ruttner (1988) і племінними стандартами карніки.</p>',
            ],
            '/help' => [
                'title' => 'Як сфотографувати крило бджоли і поставити 19 точок | Довідка BeeMorf',
                'description' => 'Як підготувати й сфотографувати праве переднє крило бджоли, масштаб сканера (пікс/мм), порядок 19 точок IdentiFly, як рахуються кубітальний індекс і дискоїдальне зміщення, вивантаження TPS і CSV.',
                'h1' => 'Довідка',
                'type' => 'article', 'priority' => '0.7', 'changefreq' => 'monthly',
                'body' => '<p>Праве переднє крило робочої бджоли розправляють між предметними стеклами без складок і бульбашок і сканують з роздільністю 1200 або 2400 dpi чи фотографують під мікроскопом разом з лінійкою. Орієнтація як в IdentiFly: основа крила праворуч, передній край угору.</p>'
                    . '<p>Кубітальний індекс за Гетце - відношення довгої жилки a (точки 2–4) до короткої b (точки 1–2), за Алпатовим - b/a·100 %. Дискоїдальне зміщення визначається за положенням точки 5 відносно перпендикуляра до лінії через точки 19 і 7.</p>',
            ],
            '/terms' => [
                'title' => 'Умови користування | BeeMorf',
                'description' => 'Умови користування сайтом BeeMorf: права власника, ваші дані, заборона копіювання й автоматичного збирання даних без письмової згоди.',
                'h1' => 'Умови користування',
                'type' => 'article', 'priority' => '0.3', 'changefreq' => 'yearly',
                'body' => '{terms}',
            ],
        ];
    }

    public static function site(): string
    {
        return rtrim((string)(cfg('public_url') ?: base_url('')), '/');
    }

    public static function page(string $path): ?array
    {
        return self::pages()[$path] ?? null;
    }

    private static function attr(string $s): string { return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); }

    /** Теги <head> для сторінки ($p = null: 404 або службова сторінка, у індекс не йде). */
    public static function head(string $path, ?array $p): string
    {
        $site = self::site();
        $url = $site . ($path === '/' ? '/' : $path);
        $title = $p['title'] ?? 'Сторінку не знайдено | BeeMorf';
        $desc = $p['description'] ?? '';
        $img = $site . '/assets/og-4.jpg';
        $h = [];
        $h[] = '<title>' . self::attr($title) . '</title>';
        if ($desc) $h[] = '<meta name="description" content="' . self::attr($desc) . '">';
        if (!$p) { $h[] = '<meta name="robots" content="noindex, nofollow">'; return implode("\n", $h); }
        if (self::noindex()) $h[] = '<meta name="robots" content="noindex, nofollow">';
        else $h[] = '<meta name="robots" content="index, follow, max-image-preview:large">';
        $h[] = '<link rel="canonical" href="' . self::attr($url) . '">';
        // Двомовність: зараз лише українська. Коли додасться /en/, тут з'являться пари hreflang.
        $h[] = '<link rel="alternate" hreflang="uk" href="' . self::attr($url) . '">';
        $h[] = '<link rel="alternate" hreflang="x-default" href="' . self::attr($url) . '">';
        foreach ([['og:type', $p['type'] === 'article' ? 'article' : 'website'], ['og:site_name', 'BeeMorf'], ['og:locale', self::LOCALE],
                  ['og:title', $title], ['og:description', $desc], ['og:url', $url], ['og:image', $img],
                  ['og:image:width', '1200'], ['og:image:height', '630'], ['og:image:alt', 'BeeMorf: логотип із крилом медоносної бджоли']] as [$k, $v])
            $h[] = '<meta property="' . $k . '" content="' . self::attr($v) . '">';
        $h[] = '<meta name="twitter:card" content="summary_large_image">';
        $h[] = '<script type="application/ld+json">' . json_encode(self::jsonLd($path, $p, $url), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG) . '</script>';
        return implode("\n", $h);
    }

    private static function jsonLd(string $path, array $p, string $url): array
    {
        $site = self::site();
        $org = ['@type' => 'Organization', '@id' => $site . '/#org', 'name' => 'BeeMorf', 'url' => $site . '/', 'logo' => $site . '/assets/icons/icon-512-4.png'];
        $graph = [$org, ['@type' => 'WebSite', '@id' => $site . '/#site', 'url' => $site . '/', 'name' => 'BeeMorf', 'inLanguage' => self::LANG, 'publisher' => ['@id' => $site . '/#org']]];
        if ($p['type'] === 'app') {
            $graph[] = ['@type' => 'WebApplication', 'name' => 'BeeMorf', 'url' => $url, 'applicationCategory' => 'ScienceApplication',
                        'operatingSystem' => 'Any (браузер)', 'inLanguage' => self::LANG, 'description' => $p['description'],
                        'offers' => ['@type' => 'Offer', 'price' => '0', 'priceCurrency' => 'UAH'], 'publisher' => ['@id' => $site . '/#org']];
        } else {
            $graph[] = ['@type' => 'TechArticle', 'headline' => $p['h1'], 'description' => $p['description'], 'url' => $url,
                        'inLanguage' => self::LANG, 'isPartOf' => ['@id' => $site . '/#site'], 'publisher' => ['@id' => $site . '/#org'],
                        'dateModified' => date('c', self::modified())];
        }
        if ($path !== '/') {
            $graph[] = ['@type' => 'BreadcrumbList', 'itemListElement' => [
                ['@type' => 'ListItem', 'position' => 1, 'name' => 'BeeMorf', 'item' => $site . '/'],
                ['@type' => 'ListItem', 'position' => 2, 'name' => $p['h1'], 'item' => $url]]];
        }
        return ['@context' => 'https://schema.org', '@graph' => $graph];
    }

    /** Текст сторінки для пошуковиків і для тих, хто без JavaScript. */
    public static function body(?array $p): string
    {
        if (!$p) return '<h1>Сторінку не знайдено</h1><p><a href="' . self::attr(base_url('')) . '">На головну BeeMorf</a></p>';
        $b = $p['body'] === '{terms}' ? (string)@file_get_contents(BEEMORF_ROOT . '/assets/data/terms.html') : $p['body'];
        return '<h1>' . self::attr($p['h1']) . '</h1>' . str_replace('{base}', self::attr(base_url('')), $b);
    }

    /** Поки сайт тестується, він закритий від пошуковиків: окреме налаштування або закритий тест. */
    public static function noindex(): bool
    {
        return Settings::get('seo_noindex') === '1' || Settings::get('closed_test') === '1';
    }

    private static function modified(): int
    {
        return max(filemtime(BEEMORF_ROOT . '/assets/js/app.js'), filemtime(__FILE__));
    }

    /** Боти штучного інтелекту (навчання, пошук ШІ, запити від імені користувача ШІ). Звірено з документацією
     *  OpenAI, Anthropic, Google, Apple, Perplexity, Common Crawl, Meta, Amazon станом на 12.2026.
     *  Google-Extended не впливає на звичайний пошук Google. */
    /** Редакція умов користування (assets/data/terms.html); при вході пишеться в журнал. */
    public const TERMS_V = '2026-12-29';

    private const AI_BOTS = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-User', 'Claude-SearchBot', 'anthropic-ai',
        'Google-Extended', 'Applebot-Extended', 'PerplexityBot', 'Perplexity-User', 'CCBot', 'Bytespider', 'Meta-ExternalAgent',
        'Meta-ExternalFetcher', 'FacebookBot', 'Amazonbot', 'cohere-ai', 'cohere-training-data-crawler', 'Diffbot', 'DuckAssistBot',
        'MistralAI-User', 'YouBot', 'AI2Bot'];

    public static function robots(): void
    {
        header('Content-Type: text/plain; charset=utf-8');
        header('Cache-Control: public, max-age=3600');
        // При noindex сторінки в robots.txt не забороняємо: інакше пошуковик їх не відкриє й не побачить noindex.
        // 1.45.0 (Євген, 29.12): автоматичне тестування й збирання даних, зокрема штучним інтелектом, лише за письмової згоди власника.
        // Ботам ШІ закрито весь сайт (без винятків за назвою); звичайним пошуковикам - публічні сторінки. robots.txt - лише прохання:
        // справжній захист - вхід через Google, схвалення доступу й ліміт запитів до API.
        $txt = "# BeeMorf. Автоматичне тестування та збирання даних, зокрема штучним інтелектом,\n"
             . "# дозволено лише за письмової згоди власника сайту. Умови: " . self::site() . "/terms\n"
             . "# Automated testing and data collection, including by artificial intelligence,\n"
             . "# are allowed only with the written consent of the site owner. Terms: " . self::site() . "/terms\n\n";
        foreach (self::AI_BOTS as $b) $txt .= "User-agent: $b\n";
        $txt .= "Disallow: /\n\nUser-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /auth/\nDisallow: /assets/data/\n";
        // При noindex сторінки не забороняємо: інакше пошуковик їх не відкриє й не побачить noindex.
        if (!self::noindex()) $txt .= "\nSitemap: " . self::site() . "/sitemap.xml\n";
        echo $txt;
        exit;
    }

    public static function sitemap(): void
    {
        header('Content-Type: application/xml; charset=utf-8');
        header('Cache-Control: public, max-age=3600');
        $site = self::site(); $mod = date('Y-m-d', self::modified());
        echo '<?xml version="1.0" encoding="UTF-8"?>' . "\n" . '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">' . "\n";
        foreach (self::pages() as $path => $p) {
            $u = self::attr($site . ($path === '/' ? '/' : $path));
            echo "  <url><loc>$u</loc><xhtml:link rel=\"alternate\" hreflang=\"uk\" href=\"$u\"/><lastmod>$mod</lastmod><changefreq>{$p['changefreq']}</changefreq><priority>{$p['priority']}</priority></url>\n";
        }
        echo "</urlset>\n";
        exit;
    }
}
