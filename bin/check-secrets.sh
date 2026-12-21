#!/bin/sh
# Перевірка перед пушем: у git не має потрапити жодного секрету.
# Запуск вручну: sh bin/check-secrets.sh   (перевіряє всі файли, які відстежує git)
# Автоматично: git config core.hooksPath .githooks  (хук pre-push викликає цей скрипт)
cd "$(git rev-parse --show-toplevel)" || exit 1
fail=0
say() { echo "СЕКРЕТИ: $*" >&2; fail=1; }

# 1. Файли, яких у git бути не може
for f in $(git ls-files); do
  case "$f" in
    config.local.php|*.env|.env*|*.pem|*.key|*.p12|*.pfx|id_rsa*|*credentials*.json|client_secret*.json|storage/sessions/sess_*|storage/wings/*.*)
      case "$f" in */.gitkeep|storage/wings/.gitkeep) ;; *) say "файл $f не має бути в git" ;; esac ;;
  esac
done

# 2. Вміст, схожий на ключі й паролі (зразки з порожніми значеннями дозволені)
pat='(GOCSPX-[A-Za-z0-9_-]{10,}|AIza[0-9A-Za-z_-]{30,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|sk-[A-Za-z0-9]{20,}|xox[bap]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|AKIA[0-9A-Z]{16})'
hits=$(git grep -I -n -E "$pat" -- . ':!bin/check-secrets.sh' 2>/dev/null)
[ -n "$hits" ] && say "схоже на ключ:
$hits"
hits=$(git grep -I -n -E "['\"](password|pass|secret|client_secret|token)['\"][[:space:]]*=>[[:space:]]*['\"][^'\"]{4,}['\"]" -- '*.php' ':!*.example.php' 2>/dev/null)
[ -n "$hits" ] && say "пароль чи секрет у коді (має бути в config.local.php або в налаштуваннях у базі):
$hits"

# 3. config.local.php обовʼязково в .gitignore
git check-ignore -q config.local.php || say "config.local.php не в .gitignore"

# 4. .cpanel.yml: команда з «: » без лапок навколо всього рядка YAML читає як словник, і cPanel не розгортає сайт.
if [ -f .cpanel.yml ]; then
  bad=$(grep -n -E '^[[:space:]]*-[[:space:]]+[^"'"'"'#].*:[[:space:]]' .cpanel.yml)
  [ -n "$bad" ] && say ".cpanel.yml: двокрапка з пробілом у команді (YAML зламається, деплой не піде):
$bad"
fi

[ $fail -eq 0 ] && echo "Секретів у git не знайдено." 
exit $fail
