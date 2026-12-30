// Total sebulan Catatan Harian untuk laporan (sumber angka pendapatan yang sama dengan halaman Catatan Harian).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Manual, PosHari } from "./harian";
import { ringkasCatatanHarian, type CatatanBulan } from "./laporan-periksa";

export async function catatanHarianBulan(db: SupabaseClient, outlet: string, periode: string, mode: "asli" | "simulasi" = "asli") {
  const akhir = new Date(Date.UTC(Number(periode.slice(0, 4)), Number(periode.slice(5, 7)), 1)).toISOString().slice(0, 10);
  const [{ data: harian, error: e1 }, { data: manual, error: e2 }] = await Promise.all([
    db.rpc("rekap_harian", { p_outlet: outlet, p_periode: periode, p_mode: mode }),
    db
      .from("penjualan_manual")
      .select("id, tanggal, kanal, jenis, jumlah, keterangan, nama_pembuat, created_at")
      .eq("mode", mode)
      .eq("outlet_id", outlet)
      .gte("tanggal", periode)
      .lt("tanggal", akhir)
      .is("deleted_at", null),
  ]);
  if (e1 || e2) return { error: "Catatan Harian belum dapat dimuat." as const };
  const pos = (harian ?? []) as PosHari[];
  const man = (manual ?? []) as Manual[];
  return { pos, manual: man, catatan: ringkasCatatanHarian(pos, man) as CatatanBulan };
}
