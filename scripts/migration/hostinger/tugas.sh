#!/bin/sh
# Cron Matoer (pengganti pg_cron Supabase sesudah cutover M7). Pemakaian: sh ~/tugas.sh <nama-tugas>
# Kunci dibaca dari ~/.matoer-tugas-kunci (chmod 600), sama dengan env MATOER_TUGAS_KUNCI. Sebelum cutover endpoint belum ada (404): aman.
K=$(cat "$HOME/.matoer-tugas-kunci" 2>/dev/null) || exit 0
[ -n "$K" ] || exit 0
curl -sS -m 120 -X POST -H "x-tugas-kunci: $K" -o /dev/null -w "$1 %{http_code}\n" "https://www.matoer.id/api/tugas/$1"
