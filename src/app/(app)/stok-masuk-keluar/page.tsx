import { notFound } from "next/navigation";
import { getSession } from "@/lib/session";
import { supabaseServer } from "@/lib/supabase/server";
import { HeaderHalaman } from "@/components/ui-halaman";
import { OpnameOutlet } from "@/components/opname-outlet";
import { hariJakarta } from "@/lib/komparasi-periode";
import { ringkasGudang, ringkasOutlet, type GerakGudang, type KartuOutlet } from "@/lib/stok-masuk-keluar";
import { StokMasukKeluarView } from "./view";
import { DaftarBarang, type BarangDaftar, type TitipanDaftar } from "./daftar-barang";

const PERAN_STOK_MK = ["owner", "admin_pusat", "admin_gudang", "finance", "hrd"];
const PERAN_GUDANG = ["owner", "admin_pusat", "admin_gudang", "finance"];
const PERAN_SO_GUDANG = ["owner", "admin_pusat", "admin_gudang"];
const tglValid = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined);

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ lokasi?: string; dari?: string; sampai?: string; tab?: string }>;
}) {
  const s = await getSession();
  if (!s?.active || !PERAN_STOK_MK.includes(s.active.role)) notFound();
  const sp = await searchParams;
  const db = await supabaseServer();
  const hariIni = hariJakarta();
  let sampai = tglValid(sp.sampai) ?? hariIni;
  if (sampai > hariIni) sampai = hariIni;
  let dari = tglValid(sp.dari) ?? hariIni.slice(0, 8) + "01";
  if (dari > sampai) dari = sampai;
  // kartu harian outlet dibatasi 93 hari
  const batas = new Date(Date.parse(sampai + "T00:00:00Z") - 92 * 86400_000).toISOString().slice(0, 10);
  if (dari < batas) dari = batas;

  const { data: outlets, error: eo } = await db.from("outlet").select("id, nama, tampil_dashboard_pos").eq("mode", "asli").is("deleted_at", null).order("nama");
  if (eo) throw new Error(eo.message);
  const bolehGudang = PERAN_GUDANG.includes(s.active.role);
  const lokasiList = [...(bolehGudang ? [{ id: "gudang", nama: "🏭 Gudang Pusat" }] : []), ...(outlets ?? []).map((o) => ({ id: o.id, nama: o.nama }))];
  const lokasi = lokasiList.find((l) => l.id === sp.lokasi) ?? lokasiList.find((l) => l.id !== "gudang") ?? lokasiList[0];
  if (!lokasi) notFound();
  const gudang = lokasi.id === "gudang";
  const tab = sp.tab === "so" ? "so" : sp.tab === "daftar" ? "daftar" : "ringkas";

  const { data: bahan, error: eb } = await db
    .from("bahan")
    .select("id, nama, kategori, satuan_pakai, konversi, harga_jual_gudang, harga_beli, urutan, kelompok, stok_min, deleted_at")
    .eq("mode", "asli")
    .order("urutan")
    .order("nama");
  if (eb) throw new Error(eb.message);
  const aktif = (bahan ?? []).filter((b) => !b.deleted_at);
  const urut = new Map(aktif.map((b) => [b.id as string, Number(b.urutan) || 999]));
  const info = aktif.map((b) => ({
    id: b.id as string,
    nama: b.nama as string,
    kategori: (b.kategori as string | null) ?? null,
    satuan_pakai: b.satuan_pakai as string,
    hargaPakai: Number(b.harga_jual_gudang || b.harga_beli || 0) / (Number(b.konversi) || 1),
  }));
  const harga = new Map(info.map((b) => [b.id, b.hargaPakai]));

  let baris = null;
  let kartu: KartuOutlet | null = null;
  let stokKini: Record<string, number> = {};
  let galat = "";
  if (tab === "ringkas") {
    if (gudang) {
      const { data, error } = await db.rpc("pergerakan_stok_gudang", { p_awal: dari, p_akhir: sampai, p_grain: "hari" });
      if (error) galat = error.message;
      else baris = ringkasGudang(data as GerakGudang, info);
    } else {
      const [k, st] = await Promise.all([
        db.rpc("kartu_stok_harian", { p_outlet: lokasi.id, p_awal: dari, p_akhir: sampai }),
        db.from("stok").select("bahan_id, jumlah").eq("mode", "asli").eq("outlet_id", lokasi.id),
      ]);
      if (k.error) galat = k.error.message;
      else {
        kartu = k.data as KartuOutlet;
        baris = ringkasOutlet(kartu, harga);
      }
      stokKini = Object.fromEntries((st.data ?? []).map((r) => [r.bahan_id as string, Number(r.jumlah)]));
    }
  }

  if (baris) baris = baris.map((r) => ({ ...r, no: urut.get(r.bahan_id) })).sort((a, b) => (a.no ?? 999) - (b.no ?? 999) || a.nama.localeCompare(b.nama));

  let daftar: { barang: BarangDaftar[]; titipan: TitipanDaftar[]; stok: Record<string, Record<string, number>> } | null = null;
  if (tab === "daftar") {
    const [st, tp] = await Promise.all([
      db.from("stok").select("bahan_id, outlet_id, jumlah").eq("mode", "asli").not("outlet_id", "is", null),
      db.from("barang_titipan").select("id, nama, satuan, kelompok, harga, urutan, aktif"),
    ]);
    if (st.error) throw new Error(st.error.message);
    const stok: Record<string, Record<string, number>> = {};
    for (const r of st.data ?? []) (stok[r.bahan_id as string] ??= {})[r.outlet_id as string] = Number(r.jumlah);
    const ids = new Set((outlets ?? []).map((o) => o.id as string));
    daftar = {
      stok,
      barang: (bahan ?? []).map((b) => ({
        id: b.id as string,
        nama: b.nama as string,
        satuan: b.satuan_pakai as string,
        kategori: (b.kategori as string) ?? "Lainnya",
        kelompok: ((b.kelompok as string) ?? "bahan_baku") as BarangDaftar["kelompok"],
        urutan: Number(b.urutan) || 0,
        stok_min: Number(b.stok_min) || 0,
        arsip: !!b.deleted_at,
        outlet_ids: Object.keys(stok[b.id as string] ?? {}).filter((o) => ids.has(o)),
      })),
      titipan: (tp.data ?? []).map((t) => ({
        id: t.id as string,
        nama: t.nama as string,
        satuan: t.satuan as string,
        kelompok: t.kelompok as TitipanDaftar["kelompok"],
        harga: Number(t.harga) || 0,
        urutan: Number(t.urutan) || 0,
        aktif: !!t.aktif,
      })),
    };
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <HeaderHalaman
        ikon="📦"
        judul="Stok Masuk–Keluar"
        keterangan="Stok awal, masuk, keluar penjualan, waste, SO, dan stok akhir per bahan. Dari sini juga bisa Stock Opname, koreksi, dan catat waste."
      />
      <StokMasukKeluarView
        lokasiList={lokasiList}
        lokasi={lokasi}
        dari={dari}
        sampai={sampai}
        hariIni={hariIni}
        tab={tab}
        baris={baris}
        kartu={kartu}
        stokKini={stokKini}
        galat={galat}
        bolehSoGudang={PERAN_SO_GUDANG.includes(s.active.role)}
        bolehKoreksi={PERAN_SO_GUDANG.includes(s.active.role)}
      >
        {tab === "so" && !gudang ? (
          <OpnameOutlet searchParams={Promise.resolve({ outlet: lokasi.id })} sisip />
        ) : daftar ? (
          <DaftarBarang
            barang={daftar.barang}
            titipan={daftar.titipan}
            stokKini={daftar.stok}
            outlets={(outlets ?? []).filter((o) => o.tampil_dashboard_pos).map((o) => ({ id: o.id as string, nama: o.nama as string }))}
          />
        ) : null}
      </StokMasukKeluarView>
    </div>
  );
}
