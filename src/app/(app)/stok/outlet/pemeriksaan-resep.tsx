"use client";

// Panel pemeriksaan kelengkapan resep: menu yang terjual tetapi tidak mengurangi bahan apa pun,
// menu titipan yang belum terhubung ke barang titipan, bahan yang tidak dipakai resep, takaran janggal,
// dan resep yang masih memakai bahan yang sudah dihapus. Hanya baca — perbaikan lewat editor menu/resep.
import Link from "next/link";
import { useEffect, useState } from "react";
import { cekResepMenu, type CekResep } from "@/lib/stok-outlet-actions";

const ang = (n: number) => (Number(n) || 0).toLocaleString("id-ID", { maximumFractionDigits: 3 });

export function PemeriksaanResep({ outlet }: { outlet: string | null }) {
  const [hari, setHari] = useState(30);
  const [data, setData] = useState<CekResep | null>(null);
  const [galat, setGalat] = useState("");
  const [buka, setBuka] = useState(false);

  useEffect(() => {
    let batal = false;
    setGalat("");
    cekResepMenu(outlet, hari)
      .then((r) => !batal && (r.error ? setGalat(r.error) : setData(r.data ?? null)))
      .catch(() => !batal && setGalat("Pemeriksaan resep gagal dimuat."));
    return () => {
      batal = true;
    };
  }, [outlet, hari]);

  if (galat) return <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{galat}</p>;
  if (!data) return null;
  const jumlah = data.tanpa_resep.length + data.titipan_tanpa_barang.length + data.takaran_janggal.length + data.bahan_terhapus.length;
  const porsi = data.tanpa_resep.reduce((n, m) => n + Number(m.terjual), 0) + data.titipan_tanpa_barang.reduce((n, m) => n + Number(m.terjual), 0);
  return (
    <section className={`rounded-xl border p-3 text-sm ${jumlah ? "border-amber-300 bg-amber-50" : "border-emerald-200 bg-emerald-50"}`}>
      <button type="button" onClick={() => setBuka(!buka)} className="flex w-full items-center justify-between gap-2 text-left" aria-expanded={buka}>
        <span>
          <b>{jumlah ? "⚠️ Pemeriksaan resep" : "✅ Resep lengkap"}</b>{" "}
          {jumlah
            ? `${data.tanpa_resep.length + data.titipan_tanpa_barang.length} menu terjual (${ang(porsi)} porsi, ${data.hari} hari) tidak mengurangi bahan · ${data.bahan_terhapus.length} resep memakai bahan terhapus · ${data.takaran_janggal.length} takaran janggal · ${data.bahan_tak_terpakai.length} bahan belum dipakai resep`
            : `semua menu terjual ${data.hari} hari terakhir sudah mengurangi bahan.`}
        </span>
        <span className="shrink-0 text-xs underline">{buka ? "Tutup" : "Lihat rincian"}</span>
      </button>
      {buka && (
        <div className="mt-3 space-y-3">
          <label className="flex items-center gap-2 text-xs">
            Penjualan
            <select value={hari} onChange={(e) => setHari(Number(e.target.value))} className="rounded border bg-white px-2 py-1">
              {[7, 30, 90].map((h) => <option key={h} value={h}>{h} hari terakhir</option>)}
            </select>
          </label>
          <Daftar judul="Menu terjual tanpa resep (stok bahan tidak berkurang)" kosong="Tidak ada.">
            {data.tanpa_resep.map((m) => (
              <li key={m.menu_id} className="flex justify-between gap-2">
                <Link href={`/menu-varian/${m.menu_id}`} className="underline">{m.nama}{m.induk ? ` (${m.induk})` : ""}</Link>
                <span className="tabular-nums">{ang(m.terjual)} terjual</span>
              </li>
            ))}
          </Daftar>
          {data.titipan_tanpa_barang.length > 0 && (
            <Daftar judul="Menu titipan belum terhubung ke barang titipan" kosong="">
              {data.titipan_tanpa_barang.map((m) => (
                <li key={m.menu_id} className="flex justify-between gap-2">
                  <Link href="/titipan" className="underline">{m.nama}</Link>
                  <span className="tabular-nums">{ang(m.terjual)} terjual</span>
                </li>
              ))}
            </Daftar>
          )}
          <Daftar judul="Resep memakai bahan yang sudah dihapus (pengurangan stok tidak masuk ke bahan aktif)" kosong="Tidak ada.">
            {data.bahan_terhapus.map((r, i) => (
              <li key={i} className="flex justify-between gap-2">
                <Link href={`/menu-varian/${r.menu_id}`} className="underline">{r.menu}</Link>
                <span>{r.bahan} {ang(r.takaran)} {r.satuan}{r.pengganti ? ` → ganti ke bahan aktif "${r.pengganti}"` : ""}</span>
              </li>
            ))}
          </Daftar>
          <Daftar judul="Takaran janggal (< 0,5 g/ml — periksa dengan SOP)" kosong="Tidak ada.">
            {data.takaran_janggal.map((r, i) => (
              <li key={i} className="flex justify-between gap-2">
                <Link href={`/menu-varian/${r.menu_id}`} className="underline">{r.menu}</Link>
                <span className="tabular-nums">{r.bahan} {ang(r.takaran)} {r.satuan}</span>
              </li>
            ))}
          </Daftar>
          <Daftar judul="Bahan belum dipakai di resep mana pun" kosong="Tidak ada.">
            {data.bahan_tak_terpakai.map((b) => (
              <li key={b.bahan_id}>{b.nama} <span className="text-stone-500">({b.satuan}{b.kategori ? ` · ${b.kategori}` : ""})</span></li>
            ))}
          </Daftar>
          <p className="text-xs text-stone-600">Perbaikan resep berlaku untuk transaksi berikutnya; transaksi lama tidak dihitung ulang. Isi takaran sesuai SOP lewat editor menu.</p>
        </div>
      )}
    </section>
  );
}

function Daftar({ judul, kosong, children }: { judul: string; kosong: string; children: React.ReactNode[] }) {
  return (
    <div>
      <p className="font-semibold">{judul}</p>
      {children.length ? <ul className="mt-1 space-y-0.5 rounded-lg bg-white p-2">{children}</ul> : <p className="text-xs text-stone-500">{kosong}</p>}
    </div>
  );
}
