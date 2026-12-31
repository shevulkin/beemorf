#!/bin/sh
# Перевірка слів перед випуском (1.50.11, Євген): «степова» на сайті немає ніде - раса зветься «українська».
cd "$(dirname "$0")/.." || exit 1
hits=$(grep -rniE "степов" app assets sw.js index.php --include=*.php --include=*.js --include=*.json --include=*.html --include=*.css 2>/dev/null)
if [ -n "$hits" ]; then echo "$hits" | cut -c1-160; echo "WORDS FAIL"; exit 1; fi
echo "WORDS OK"
