// Port pg_cron Supabase `pengingat-shift` (public.kirim_pengingat_shift, tiap 10 menit) dan
// `notif-stok` (public.kirim_notif_stok, menit 7 tiap jam). Logika sama; push dikirim langsung (bukan lewat pg_net).
// Waktu DB = UTC; tanggal/jam jadwal = WIB (UTC+7, tanpa DST).
import type { RowDataPacket } from "mysql2";
import { denganPengguna } from "./db";
import { sebagaiLayanan } from "./tugas";
import { kirimPesanPush, type PesanPush } from "../push-kirim";

type Baris = RowDataPacket & Record<string, unknown>;

async function kirimDanBersihkan(pesan: PesanPush[]) {
  if (!pesan.length) return 0;
  const { mati } = await kirimPesanPush(pesan);
  if (mati.length) await denganPengguna(null, (c) => c.query("DELETE FROM push_langganan WHERE endpoint IN (?)", [mati]));
  return pesan.length; // setara v_n PG: jumlah pesan yang dikirim
}

const angka = (x: unknown) => Number(x ?? 0);
const jamMenit = (t: unknown) => String(t ?? "").slice(0, 5);

/** public.kirim_pengingat_shift(): shift terbit yang mulai dalam 60 menit, sekali per jadwal. */
export async function kirimPengingatShift() {
  const pesan = await sebagaiLayanan(async (k) => {
    const [siap] = await k.c.query<Baris[]>(
      `SELECT * FROM (
         SELECT j.id jadwal_id, j.pengguna_id, s.nama shift, s.jam_mulai, o.nama outlet,
                TIMESTAMP(j.tanggal, s.jam_mulai) - INTERVAL 7 HOUR mulai
           FROM jadwal_shift j JOIN shift_outlet s ON s.id = j.shift_id JOIN outlet o ON o.id = j.outlet_id
          WHERE j.status = 'terbit' AND j.tanggal BETWEEN UTC_DATE() - INTERVAL 1 DAY AND UTC_DATE() + INTERVAL 1 DAY
            AND NOT EXISTS (SELECT 1 FROM pengingat_terkirim t WHERE t.jadwal_id = j.id)
       ) x WHERE x.mulai > UTC_TIMESTAMP(6) AND x.mulai <= UTC_TIMESTAMP(6) + INTERVAL 60 MINUTE`,
    );
    const hasil: PesanPush[] = [];
    for (const x of siap) {
      // ON CONFLICT DO NOTHING RETURNING: hanya jadwal yang benar-benar baru dicatat yang dikirimi
      const [r] = await k.c.query<import("mysql2").ResultSetHeader>("INSERT IGNORE INTO pengingat_terkirim (jadwal_id) VALUES (?)", [x.jadwal_id]);
      if (!r.affectedRows) continue;
      const [[sisa]] = await k.c.query<Baris[]>("SELECT GREATEST(ROUND(TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(6), ?) / 60), 1) m", [x.mulai]);
      const [langganan] = await k.c.query<Baris[]>("SELECT endpoint, p256dh, auth FROM push_langganan WHERE pengguna_id = ?", [x.pengguna_id]);
      for (const l of langganan)
        hasil.push({
          endpoint: String(l.endpoint), p256dh: String(l.p256dh), auth: String(l.auth),
          judul: `Shift ${x.shift} sebentar lagi`,
          isi: `${x.outlet} · mulai pukul ${jamMenit(x.jam_mulai)} (${angka(sisa.m)} menit lagi). Jangan lupa absen ya!`,
          url: "/kasir/absen",
        });
    }
    return hasil;
  });
  return kirimDanBersihkan(pesan);
}

const fmt1 = (x: number) => x.toFixed(1);
const fmt2 = (x: number) => String(Math.round(x * 100) / 100);

/** public.kirim_notif_stok(): bahan di bawah stok minimum per outlet/gudang, jeda 12 jam per lokasi+bahan, jam 07–21 WIB. */
export async function kirimNotifStok() {
  const jamWib = (new Date().getUTCHours() + 7) % 24;
  if (jamWib < 7 || jamWib > 21) return 0;
  const pesan = await sebagaiLayanan(async (k) => {
    const [lok] = await k.c.query<Baris[]>(
      `SELECT o.id outlet_id, o.nama FROM outlet o WHERE o.mode = 'asli' AND o.deleted_at IS NULL
          AND EXISTS (SELECT 1 FROM stok s WHERE s.outlet_id = o.id AND s.mode = 'asli')`,
    );
    const lokasi = [...lok.map((o) => ({ kunci: String(o.outlet_id), outletId: String(o.outlet_id) as string | null, nama: String(o.nama) })), { kunci: "gudang", outletId: null, nama: "Gudang Pusat" }];
    const [baris] = await k.c.query<Baris[]>(
      `SELECT s.outlet_id, b.id bahan_id, b.nama, s.jumlah, b.stok_min, COALESCE(NULLIF(b.konversi, 0), 1) k, b.satuan_beli, b.satuan_pakai,
              EXISTS (SELECT 1 FROM resep r WHERE r.bahan_id = b.id AND r.deleted_at IS NULL) ada_resep
         FROM stok s JOIN bahan b ON b.id = s.bahan_id AND b.deleted_at IS NULL AND COALESCE(b.stok_min, 0) > 0
        WHERE s.mode = 'asli' AND s.jumlah < b.stok_min`,
    );
    const [baru] = await k.c.query<Baris[]>("SELECT lokasi, bahan_id FROM notif_stok WHERE dikirim_at > UTC_TIMESTAMP(6) - INTERVAL 12 HOUR");
    const sudah = new Set(baru.map((n) => `${n.lokasi}|${n.bahan_id}`));
    type Rendah = { kunci: string; outletId: string | null; lokasi: string; bahanId: string; nama: string; jumlah: number; min: number; k: number; beli: string; pakai: string };
    const rendah: Rendah[] = [];
    for (const l of lokasi)
      for (const b of baris) {
        if ((b.outlet_id == null ? null : String(b.outlet_id)) !== l.outletId) continue;
        if (l.outletId != null && !angka(b.ada_resep)) continue;
        if (sudah.has(`${l.kunci}|${b.bahan_id}`)) continue;
        rendah.push({ kunci: l.kunci, outletId: l.outletId, lokasi: l.nama, bahanId: String(b.bahan_id), nama: String(b.nama), jumlah: angka(b.jumlah), min: angka(b.stok_min), k: angka(b.k), beli: String(b.satuan_beli ?? ""), pakai: String(b.satuan_pakai ?? "") });
      }
    if (!rendah.length) return [];
    for (const r of rendah)
      await k.c.query("INSERT INTO notif_stok (lokasi, bahan_id) VALUES (?, ?) ON DUPLICATE KEY UPDATE dikirim_at = UTC_TIMESTAMP(6)", [r.kunci, r.bahanId]);
    const perLok = new Map<string, Rendah[]>();
    for (const r of rendah) perLok.set(r.kunci, [...(perLok.get(r.kunci) ?? []), r]);
    const hasil: PesanPush[] = [];
    for (const [kunci, daftar] of perLok) {
      const { outletId, lokasi } = daftar[0];
      const teks = [...daftar].sort((a, b) => a.jumlah / a.min - b.jumlah / b.min)
        .map((r) => `${r.nama} sisa ${r.k > 1 ? `${fmt1(Math.max(r.jumlah, 0) / r.k)} ${r.beli}` : `${fmt2(Math.max(r.jumlah, 0))} ${r.pakai}`}`).join(", ");
      const [penerima] = await k.c.query<Baris[]>(
        `SELECT DISTINCT l.endpoint, l.p256dh, l.auth FROM penugasan t JOIN push_langganan l ON l.pengguna_id = t.pengguna_id
          WHERE (t.peran IN ('owner','admin_pusat','admin_gudang') AND t.outlet_id IS NULL) OR (? IS NOT NULL AND t.outlet_id = ? AND t.peran = 'spv')`,
        [outletId, outletId],
      );
      for (const l of penerima)
        hasil.push({
          endpoint: String(l.endpoint), p256dh: String(l.p256dh), auth: String(l.auth),
          judul: `⚠ Stok menipis · ${lokasi}`,
          isi: [...teks].slice(0, 220).join("") + (daftar.length > 3 ? ` (${daftar.length} bahan)` : "") + ". Segera restock.",
          url: `/stok-realtime?lokasi=${kunci}`,
        });
    }
    return hasil;
  });
  return kirimDanBersihkan(pesan);
}
