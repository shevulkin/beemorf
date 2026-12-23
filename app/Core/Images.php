<?php
declare(strict_types=1);

/**
 * Зображення сайту (GD), за зразком medoizhka: усе, що показується на сторінках, віддається у WebP
 * зменшеного розміру. Оригінали фото крил на сервері не зберігаються (лише мініатюра).
 */
class Images
{
    public const THUMB_SIDE = 480;     // мініатюра крила: як превʼю в Медоїжці
    public const THUMB_QUALITY = 82;
    public const SITE_QUALITY = 86;    // ілюстрації сайту
    public const MAX_THUMB_BYTES = 400 * 1024;

    public static function webpOk(): bool
    {
        return function_exists('imagewebp') && function_exists('imagecreatefromstring');
    }

    /**
     * Мініатюра з завантаженого файлу: декодує (відкидає все, крім пікселів, зокрема EXIF з GPS),
     * зменшує до THUMB_SIDE і пише WebP. Повертає [ширина, висота] або кидає виняток.
     */
    public static function thumbFromUpload(string $tmp, string $to): array
    {
        if (!self::webpOk()) throw new RuntimeException('На сервері немає підтримки WebP (GD).');
        if (filesize($tmp) > self::MAX_THUMB_BYTES) throw new InvalidArgumentException('Мініатюра завелика.');
        $info = @getimagesize($tmp);
        if (!$info || !in_array($info[2], [IMAGETYPE_WEBP, IMAGETYPE_JPEG, IMAGETYPE_PNG], true)) throw new InvalidArgumentException('Мініатюра має бути WebP, JPG або PNG.');
        if ($info[0] > 4 * self::THUMB_SIDE || $info[1] > 4 * self::THUMB_SIDE) throw new InvalidArgumentException('Мініатюра завелика.');
        $src = @imagecreatefromstring((string)file_get_contents($tmp));
        if (!$src) throw new InvalidArgumentException('Не вдалося прочитати мініатюру.');
        [$w, $h] = [imagesx($src), imagesy($src)];
        $k = min(1, self::THUMB_SIDE / max($w, $h));
        $nw = max(1, (int)round($w * $k)); $nh = max(1, (int)round($h * $k));
        $dst = imagecreatetruecolor($nw, $nh);
        imagecopyresampled($dst, $src, 0, 0, 0, 0, $nw, $nh, $w, $h);
        imagedestroy($src);
        $dir = dirname($to);
        if (!is_dir($dir) && !@mkdir($dir, 0775, true)) throw new RuntimeException('Не вдалося створити теку для мініатюр.');
        if (!imagewebp($dst, $to, self::THUMB_QUALITY)) throw new RuntimeException('Не вдалося зберегти мініатюру.');
        imagedestroy($dst);
        return [$nw, $nh];
    }

    /**
     * Ілюстрації сайту: для кожного PNG/JPG в assets (крім іконок PWA і даних для розпізнавання)
     * створює поруч WebP, якщо його ще немає або оригінал новіший. Повертає список [файл, було, стало].
     */
    public static function optimizeSite(string $root, int $maxSide = 1600): array
    {
        if (!self::webpOk()) throw new RuntimeException('На сервері немає підтримки WebP (GD).');
        $out = [];
        $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root . '/assets', FilesystemIterator::SKIP_DOTS));
        foreach ($it as $f) {
            $p = str_replace('\\', '/', $f->getPathname());
            if (!preg_match('/\.(png|jpe?g)$/i', $p)) continue;
            // Іконки PWA мають бути PNG (вимога маніфесту); демо-крило - дані для розпізнавання, без втрат.
            if (str_contains($p, '/assets/icons/') || str_contains($p, '/assets/demo/AT-') || preg_match('~/assets/og(-en)?(-\d+)?\.jpg$~', $p)) continue;  // og.jpg: соцмережі чекають JPG
            $webp = preg_replace('/\.(png|jpe?g)$/i', '.webp', $p);
            if (is_file($webp) && filemtime($webp) >= filemtime($p)) continue;
            $im = @imagecreatefromstring((string)file_get_contents($p));
            if (!$im) continue;
            [$w, $h] = [imagesx($im), imagesy($im)];
            $k = min(1, $maxSide / max($w, $h));
            if ($k < 1) {
                $nw = (int)round($w * $k); $nh = (int)round($h * $k);
                $d = imagecreatetruecolor($nw, $nh);
                imagealphablending($d, false); imagesavealpha($d, true);
                imagecopyresampled($d, $im, 0, 0, 0, 0, $nw, $nh, $w, $h);
                imagedestroy($im); $im = $d;
            } else { imagepalettetotruecolor($im); imagealphablending($im, false); imagesavealpha($im, true); }
            imagewebp($im, $webp, self::SITE_QUALITY);
            imagedestroy($im);
            $out[] = [substr($p, strlen(str_replace('\\', '/', $root)) + 1), filesize($p), filesize($webp)];
        }
        return $out;
    }
}
