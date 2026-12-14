#!/usr/bin/env python3
"""Smoke-test the copy-only POS schema on an isolated, socket-only MySQL 8.4."""

import argparse
import subprocess


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--mysql", required=True, help="Path to the sandbox mysql client")
    parser.add_argument("--socket", required=True, help="Path to the sandbox Unix socket")
    args = parser.parse_args()
    base = [args.mysql, "--no-defaults", "--protocol=SOCKET", f"--socket={args.socket}", "-uroot", "--batch", "--skip-column-names"]

    def query(sql, expected_failure=False):
        result = subprocess.run(base + ["-e", sql], capture_output=True, text=True)
        if expected_failure:
            assert result.returncode != 0, f"Expected rejection: {sql}"
        else:
            assert result.returncode == 0, result.stderr
        return result.stdout.strip()

    if not args.socket.startswith("/tmp/matoer-mysql-stage3/"):
        parser.error("This smoke test only accepts the local /tmp/matoer-mysql-stage3/ socket")
    settings = query("SELECT @@port, @@time_zone, @@collation_server").split("\t")
    assert settings == ["0", "+00:00", "utf8mb4_0900_ai_ci"], settings
    version = query("SELECT VERSION()")
    assert version.startswith("8.4."), version
    assert query("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='matoer_mysql_sandbox' AND table_name IN ('outlet','sesi_kas','transaksi','item_transaksi')") == "4"
    assert query("SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics WHERE table_schema='matoer_mysql_sandbox' AND index_name IN ('ix_sesi_outlet_dibuka','ix_transaksi_outlet_created','ix_transaksi_sesi','ix_item_transaksi','uq_transaksi_client_id')") == "5"
    ids = [f"00000000-0000-4000-8000-{n:012d}" for n in range(1, 8)]
    outlet, cashier, session, transaction, item, menu, client = ids
    db = "matoer_mysql_sandbox"
    stamp = "2026-12-14 00:00:00.123456"
    try:
        query(f"INSERT INTO {db}.outlet (id,mode,nama,status,created_at,qris_dinamis,qris_mode,pos_awal_menit,pos_offline_menit,absen_radius_meter,profil_versi,void_wajib_pin,tampil_dashboard_pos,katalog_bersama) VALUES ('{outlet}','simulasi','Outlet Uji','operasional','{stamp}',0,'statis',180,60,100,1,0,1,0)")
        query(f"INSERT INTO {db}.sesi_kas (id,mode,outlet_id,kasir_id,dibuka_at,modal_laci,pos_tim,rekap_status,pending_offline,kas_harian,tutup_otomatis) VALUES ('{session}','simulasi','{outlet}','{cashier}','{stamp}',0,0,'sementara',0,1,0)")
        query(f"INSERT INTO {db}.transaksi (id,mode,client_id,outlet_id,sesi_kas_id,nomor,kanal,tipe,subtotal,diskon,total,hpp_teoritis,status,status_pesanan,created_at,sinkron_offline,promo_snapshot) VALUES ('{transaction}','simulasi','{client}','{outlet}','{session}',1,'langsung','take_away',9007199254745993,5000,9007199254740993,10000,'lunas','baru','{stamp}',0,'{{\"voucher\":\"uji\"}}')")
        query(f"INSERT INTO {db}.item_transaksi (id,transaksi_id,menu_id,varian_ids,nama,qty,harga,hpp_teoritis) VALUES ('{item}','{transaction}','{menu}','[]','Menu Uji',1,9007199254745993,10000)")
        assert query(f"SELECT t.total, t.subtotal-t.diskon, i.qty, JSON_TYPE(i.varian_ids), t.created_at FROM {db}.transaksi t JOIN {db}.item_transaksi i ON i.transaksi_id=t.id WHERE t.id='{transaction}'") == f"9007199254740993\t9007199254740993\t1\tARRAY\t{stamp}"
        bad = f"00000000-0000-4000-8000-000000000008"
        query(f"INSERT INTO {db}.transaksi (id,mode,client_id,outlet_id,sesi_kas_id,nomor,kanal,tipe,subtotal,diskon,total,hpp_teoritis,status,status_pesanan,created_at,sinkron_offline) VALUES ('{bad}','simulasi','{client}','{outlet}','{session}',2,'langsung','take_away',1,0,1,0,'lunas','baru','{stamp}',0)", True)
        query(f"INSERT INTO {db}.item_transaksi (id,transaksi_id,menu_id,varian_ids,nama,qty,harga,hpp_teoritis) VALUES ('{bad}','{bad}','{menu}','[]','Salah',1,1,0)", True)
        query(f"INSERT INTO {db}.item_transaksi (id,transaksi_id,menu_id,varian_ids,nama,qty,harga,hpp_teoritis) VALUES ('{bad}','{transaction}','{menu}','{{}}','Salah',1,1,0)", True)
        query(f"UPDATE {db}.transaksi SET status='tidak_sah' WHERE id='{transaction}'", True)
        query(f"UPDATE {db}.item_transaksi SET qty=0 WHERE id='{item}'", True)
        assert query(f"SELECT COUNT(*) FROM {db}.item_transaksi WHERE transaksi_id='{transaction}'") == "1"
        print("PASS MySQL 8.4: socket only; UTC/utf8mb4; 4 tables; indexes; timestamp precision; exact BIGINT; JSON array; FKs; unique client ID; status and qty checks")
    finally:
        query(f"DELETE FROM {db}.item_transaksi WHERE id='{item}'")
        query(f"DELETE FROM {db}.transaksi WHERE id='{transaction}'")
        query(f"DELETE FROM {db}.sesi_kas WHERE id='{session}'")
        query(f"DELETE FROM {db}.outlet WHERE id='{outlet}'")


if __name__ == "__main__":
    main()
