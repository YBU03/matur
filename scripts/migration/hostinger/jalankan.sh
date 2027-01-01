#!/bin/sh
# Jalankan salinan M7 di server. Pemakaian: sh ~/migrasi/jalankan.sh data|rahasia|berkas|semua
# Kredensial dibaca dari ~/env-m7.txt (MYSQL_URL, MATOER_KUNCI_RAHASIA) dan ~/migrasi-supabase.txt; tidak dicetak.
set -e
cd "$HOME/migrasi"
umask 077
P=$(sed -n 's|^MYSQL_URL=mysql://u382922861_matoer:\([^@]*\)@.*|\1|p' "$HOME/env-m7.txt")
printf '[client]\nuser=u382922861_matoer\npassword=%s\nhost=127.0.0.1\ndefault-character-set=utf8mb4\n' "$P" > my.cnf
trap 'rm -f "$HOME/migrasi/my.cnf"' EXIT
export PG_CMD="node $HOME/migrasi/scripts/migration/psql-baca.mjs"
export MY_CMD="mariadb --defaults-file=$HOME/migrasi/my.cnf --default-character-set=utf8mb4 u382922861_matoer"
mode=${1:-semua}
if [ "$mode" = data ] || [ "$mode" = semua ]; then
  echo "== data $(date -u)"; node scripts/migration/salin-data.mjs > salin.log 2>&1 || true; tail -1 salin.log; grep '✗' salin.log || true
fi
if [ "$mode" = rahasia ] || [ "$mode" = semua ]; then
  echo "== rahasia"; MATOER_KUNCI_RAHASIA=$(sed -n 's/^MATOER_KUNCI_RAHASIA=//p' "$HOME/env-m7.txt") node scripts/migration/salin-rahasia.mjs
fi
if [ "$mode" = berkas ] || [ "$mode" = semua ]; then
  if [ -f "$HOME/migrasi-kunci-storage.txt" ]; then
    echo "== berkas"; SUPABASE_URL=https://qocejvxjfrmlpnejtcwh.supabase.co KUNCI_FILE="$HOME/migrasi-kunci-storage.txt" MATOER_BERKAS_DIR="$HOME/berkas" node scripts/migration/salin-berkas.mjs > berkas.log 2>&1 || true; head -c 1500 berkas.log
  else echo "== berkas dilewati: ~/migrasi-kunci-storage.txt belum ada"; fi
fi
echo "== selesai $(date -u)"
