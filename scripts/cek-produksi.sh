#!/usr/bin/env bash
# Uji asap produksi matoer.id — jalankan setelah SETIAP deploy (Hostinger), bukan hanya fitur yang diubah.
# Tanpa login/rahasia; hanya memeriksa jalur penting tetap hidup.
set -u
B="${1:-https://www.matoer.id}"
gagal=0
cek() { # nama, hasil, harapan
  if [[ "$2" == $3 ]]; then echo "OK    $1 ($2)"; else echo "GAGAL $1: dapat '$2', harap '$3'"; gagal=1; fi
}
kode() { curl -s -o /dev/null -w "%{http_code}" "$@"; }
cek "login"            "$(kode "$B/login")" "200"
cek "pos"              "$(kode "$B/pos")" "200"
cek "kasir/pos"        "$(kode "$B/kasir/pos")" "200"
cek "masuk relatif"    "$(curl -s -D - -o /dev/null "$B/masuk" | tr -d '\r' | awk -F': ' 'tolower($1)=="location"{print $2}')" "/*"
cek "kasir/masuk"      "$(curl -s -D - -o /dev/null "$B/kasir/masuk" | tr -d '\r' | awk -F': ' 'tolower($1)=="location"{print $2}')" "/*"
cek "transaksi POS asal sama" "$(curl -s -X POST -H "Origin: $B" -H 'content-type: application/json' -d '{}' "$B/api/pos/transaksi")" "*Keranjang tidak valid*"
cek "transaksi POS lintas situs" "$(kode -X POST -H 'Origin: https://contoh.invalid' -H 'Sec-Fetch-Site: cross-site' -H 'content-type: application/json' -d '{}' "$B/api/pos/transaksi")" "403"
cek "push tanpa rahasia" "$(kode -X POST "$B/api/push/kirim")" "401"
cek "BNI public-key"   "$(kode "$B/api/integrasi/bni/public-key")" "200"
cek "tidak ada 0.0.0.0" "$(curl -s -D - -o /dev/null "$B/masuk" "$B/karyawan/masuk" "$B/kasir/masuk" | grep -ci '0\.0\.0\.0')" "0"
exit $gagal
