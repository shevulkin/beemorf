<?php
declare(strict_types=1);

/**
 * 1.48.0 (Євген, 30.12): «На чому навчений BeeMorf» на головній.
 * Числа еталона рас рахуються з самого файлу assets/data/wing_ref.json (той, що стоїть на сайті),
 * тож з новою версією еталона оновлюються самі. Повний перелік джерел (DOI, посилання, ліцензія, скільки взято)
 * лише тут, у коді сервера: у сторінку йде тільки для адміністратора (і вивантаження CSV на офіційний запит).
 * Набори, взяті тільки для перевірки або відкинуті, сюди не входять.
 */
final class Training
{
    /** Навчання розстановки точок: навчальні сімʼї Oleksa et al. 2023 (поділ за сімʼями, тестові й налаштувальні не входили). */
    private const POINTS = ['wings' => 21207, 'countries' => 13, 'src' => 'oleksa'];

    /** Повний перелік: лише для адміністратора. public - що бачать усі (автори, рік; для CC BY ще ліцензія й посилання, бо цього вимагає ліцензія). */
    private const SOURCES = [
        'oleksa' => ['short' => 'Oleksa et al. 2023', 'title' => 'Collection of wing images for conservation of honey bees (Apis mellifera) biodiversity in Europe',
            'doi' => '10.5281/zenodo.7244070', 'url' => 'https://doi.org/10.5281/zenodo.7244070', 'license' => 'Public Domain', 'attr' => false,
            'use' => 'Розстановка 19 точок (навчальні сімʼї, 21 207 крил, 13 країн); еталон форми: 40 сімей Іспанії й Португалії (iberiensis), 31 сімʼя Словенії й Австрії (carnica)'],
        'nawrocka' => ['short' => 'Nawrocka et al. 2018', 'title' => 'Computer software for identification of honey bee subspecies and evolutionary lineages (Apidologie 49:172-184); дані: Zenodo',
            'doi' => '10.5281/zenodo.7567336', 'url' => 'https://doi.org/10.5281/zenodo.7567336', 'license' => 'CC BY 4.0', 'attr' => true,
            'use' => 'Еталон форми крила 25 підвидів: 1 832 крила, 187 сімей (координати вирівняно до розмітки Oleksa - змінено)'],
        'henriques' => ['short' => 'Henriques et al. 2018', 'title' => 'High sample throughput genotyping for estimating C-lineage introgression in the dark honeybee (Sci Rep 8:11145)',
            'doi' => '10.1038/s41598-018-29469-5', 'url' => 'https://doi.org/10.1038/s41598-018-29469-5', 'license' => 'стаття (джерело віднесення сімей до iberiensis)', 'attr' => false,
            'use' => 'Віднесення сімей Іспанії й Португалії до A. m. iberiensis'],
        'ruttner' => ['short' => 'Ruttner 1988', 'title' => 'Biogeography and Taxonomy of Honeybees (Springer)', 'doi' => '', 'url' => '', 'license' => 'книга, норми', 'attr' => false,
            'use' => 'Норми кубітального індексу підвидів (середнє ± SD, таблиці В. Андріюка)'],
        'polishchuk' => ['short' => 'Поліщук та ін. 2009', 'title' => 'Методичні рекомендації (Київ)', 'doi' => '', 'url' => '', 'license' => 'методичні рекомендації, норми', 'attr' => false,
            'use' => 'Норми кубітального індексу українських рас'],
    ];

    private const UA = ['steppe' => 'Українська', 'carp' => 'Карпатська', 'polis' => 'Поліська'];

    public static function info(bool $full): array
    {
        $dir = dirname(__DIR__, 2) . '/assets/data/';
        $ref = json_decode((string)@file_get_contents($dir . 'wing_ref.json'), true) ?: [];
        $ver = json_decode((string)@file_get_contents($dir . 'versions.json'), true) ?: [];
        $sub = []; $lin = []; $sl = [];
        foreach (($ref['sub'] ?? []) as $j => $i) { $k = $ref['subspecies'][$i] ?? '?'; $sub[$k] = ($sub[$k] ?? 0) + 1;
            if (!isset($sl[$k])) $sl[$k] = $ref['lineage'][$ref['lin'][$j] ?? -1] ?? ''; }
        foreach (($ref['lin'] ?? []) as $i) { $k = $ref['lineage'][$i] ?? '?'; $lin[$k] = ($lin[$k] ?? 0) + 1; }
        arsort($sub);
        $races = [];
        foreach ($sub as $k => $n) $races[] = ['id' => $k, 'lin' => $sl[$k] ?? '', 'wings' => $n];
        $pub = [];
        foreach (self::SOURCES as $id => $s) {
            $p = ['id' => $id, 'short' => $s['short']];
            if ($s['attr']) { $p['license'] = $s['license']; $p['url'] = $s['url']; $p['changed'] = true; }   // CC BY: автор, ліцензія, посилання, позначка змін - видно всім
            if ($full) $p += ['title' => $s['title'], 'doi' => $s['doi'], 'url' => $s['url'], 'license' => $s['license'], 'use' => $s['use']];
            $pub[] = $p;
        }
        $mt = @filemtime($dir . 'wing_ref.json');
        return [
            'points' => self::POINTS,
            'ref' => ['wings' => (int)($ref['n'] ?? array_sum($sub)), 'races' => $races, 'lineages' => $lin, 'version' => (string)($ref['version'] ?? ''), 'semver' => (string)($ref['semver'] ?? '')],
            'ua' => array_map(fn($k, $v) => ['id' => $k, 'name' => $v, 'wings' => 0], array_keys(self::UA), self::UA),
            'recognition' => (string)($ver['recognition'] ?? ''), 'norms' => (string)($ver['norms'] ?? ''),
            'date' => preg_match('/^\d{4}-\d{2}-\d{2}/', (string)($ref['version'] ?? ''), $dm) ? $dm[0] : ($mt ? date('Y-m-d', $mt) : ''),
            'sources' => $pub, 'full' => $full,
        ];
    }

    /** CSV повного переліку для офіційного запиту. */
    public static function csvRows(): array
    {
        $i = self::info(true);
        $rows = [['BeeMorf: на чому навчено', 'розпізнавання ' . $i['recognition'], 'еталон ' . $i['ref']['version'], date('Y-m-d')],
            ['Джерело', 'Назва', 'DOI', 'Посилання', 'Ліцензія', 'Що взято']];
        foreach (self::SOURCES as $s) $rows[] = [$s['short'], $s['title'], $s['doi'], $s['url'], $s['license'], $s['use']];
        $rows[] = []; $rows[] = ['Еталон форми крила: підвид', 'крил'];
        foreach ($i['ref']['races'] as $r) $rows[] = [$r['id'], $r['wings']];
        $rows[] = ['Разом', $i['ref']['wings']];
        return $rows;
    }
}
