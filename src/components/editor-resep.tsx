"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { formatRupiah } from "@/lib/format";
import { menuBelumTerpotong, simpanResep } from "@/lib/menu-varian-actions";
import { hppResep, marginPersen, nadaMargin, type BahanHpp } from "@/lib/hpp-live";
import { bacaAngka, cekTakaran, dariDasar, faktorSatuan, keDasar, opsiSatuan } from "@/lib/satuan-takaran";

const WARNA = { hijau: "bg-emerald-100 text-emerald-800", kuning: "bg-amber-100 text-amber-800", merah: "bg-red-100 text-red-700" };
const ang = (n: number) => n.toLocaleString("id-ID", { maximumFractionDigits: 3 });

type Baris = { bahan_id: string; isi: string; satuan: string; batch?: { total: string; porsi: string } };

/**
 * Modal ubah resep dasar satu menu/kemasan. Takaran boleh diketik dalam satuan apa pun yang cocok
 * (gram/kg/ml/liter/sdm/pcs/pack…); sistem mengubahnya ke satuan stok bahan sebelum disimpan.
 * HPP & margin dihitung langsung dari harga bahan saat ini.
 */
export function EditorResep({
  menu,
  awal,
  bahan,
  onTutup,
}: {
  menu: { id: string; nama: string; harga_langsung: number; harga_ojol: number };
  awal: { bahan_id: string; takaran: number; satuan_tampil?: string | null }[];
  bahan: BahanHpp[];
  onTutup: () => void;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const peta = new Map(bahan.map((b) => [b.id, b]));
  const [rows, setRows] = useState<Baris[]>(() =>
    awal.map((r) => {
      const b = peta.get(r.bahan_id);
      const satuan = r.satuan_tampil && b ? r.satuan_tampil : (b?.satuan_pakai ?? "");
      return { bahan_id: r.bahan_id, satuan, isi: dariDasar(Number(r.takaran), b ? faktorSatuan(b, satuan) : 1) };
    }),
  );
  const [cari, setCari] = useState("");
  const [err, setErr] = useState("");
  const [belum, setBelum] = useState<{ transaksi: number; qty: number } | null>(null);
  useEffect(() => {
    let batal = false;
    menuBelumTerpotong(menu.id).then((r) => !batal && setBelum(r)).catch(() => {});
    return () => {
      batal = true;
    };
  }, [menu.id]);

  const dasar = (r: Baris) => {
    const b = peta.get(r.bahan_id);
    const n = bacaAngka(r.isi);
    return Number.isFinite(n) ? keDasar(n, b ? faktorSatuan(b, r.satuan) : 1) : NaN;
  };
  const valid = rows.map((r) => {
    const b = peta.get(r.bahan_id);
    return { bahan_id: r.bahan_id, takaran: dasar(r), satuan: b && r.satuan !== b.satuan_pakai ? r.satuan : null };
  });
  const hpp = hppResep(valid.filter((r) => r.takaran > 0), peta);
  const mDine = marginPersen(menu.harga_langsung, hpp);
  const mOjol = marginPersen(menu.harga_ojol, hpp);
  const pilihan = bahan.filter((b) => !rows.some((r) => r.bahan_id === b.id) && b.nama.toLowerCase().includes(cari.toLowerCase()));
  const dirty =
    JSON.stringify(valid) !==
    JSON.stringify(awal.map((r) => ({ bahan_id: r.bahan_id, takaran: Number(r.takaran), satuan: r.satuan_tampil && r.satuan_tampil !== peta.get(r.bahan_id)?.satuan_pakai ? r.satuan_tampil : null })));
  const ubah = (i: number, p: Partial<Baris>) => setRows(rows.map((x, n) => (n === i ? { ...x, ...p } : x)));

  const gantiSatuan = (i: number, satuan: string) => {
    const r = rows[i];
    const b = peta.get(r.bahan_id);
    if (!b) return;
    const t = dasar(r);
    // angka ikut dikonversi supaya jumlahnya tetap sama, hanya cara menulisnya yang berubah
    ubah(i, { satuan, isi: Number.isFinite(t) && r.isi.trim() ? dariDasar(t, faktorSatuan(b, satuan)) : r.isi });
  };

  const simpan = () => {
    const salah = valid.findIndex((r) => !(r.takaran > 0) || r.takaran > 1_000_000);
    if (salah >= 0) {
      const b = peta.get(valid[salah].bahan_id);
      return setErr(`Takaran ${b?.nama ?? "bahan"} belum benar. Isi angka lebih dari 0 (paling kecil 0,001 ${b?.satuan_pakai ?? ""}).`);
    }
    setErr("");
    start(async () => {
      try {
        const r = await simpanResep(menu.id, valid);
        if (r.error) setErr(r.error);
        else {
          router.refresh();
          onTutup();
        }
      } catch {
        setErr("Belum tersimpan. Periksa koneksi lalu coba lagi.");
      }
    });
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-end bg-black/40 sm:place-items-center sm:p-4" role="dialog" aria-modal="true" aria-label={"Resep " + menu.nama} onClick={busy ? undefined : onTutup}>
      <div onClick={(e) => e.stopPropagation()} className="flex max-h-[92vh] w-full flex-col rounded-t-3xl bg-white shadow-xl sm:max-w-2xl sm:rounded-3xl">
        <div className="flex items-start gap-3 border-b border-stone-100 p-4 sm:p-5">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-extrabold text-kopi-900">🧾 Resep · {menu.nama}</h2>
            <p className="text-xs text-stone-500">Takaran untuk 1 porsi terjual. Pilih satuan yang paling mudah (gram, kg, ml, liter, sdm, pcs, pack…); sistem mengubahnya otomatis ke satuan stok untuk potong stok & HPP.</p>
          </div>
          <button type="button" onClick={onTutup} disabled={busy} aria-label="Tutup" className="rounded-full px-2 text-xl text-stone-400 hover:text-stone-700">
            ✕
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">
          {!!belum?.transaksi && (
            <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
              ⚠️ Menu ini sudah terjual <b>{belum.qty} porsi</b> di <b>{belum.transaksi} transaksi</b> (60 hari) yang belum memotong stok bahan. Setelah resep disimpan, buka <b>Stok Outlet → Penjualan belum memotong stok</b> lalu klik Potong susulan.
            </p>
          )}
          {!rows.length && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Belum ada bahan. Tanpa resep, penjualan menu ini tidak memotong stok dan HPP-nya Rp 0.</p>}
          <ul className="space-y-2">
            {rows.map((r, i) => {
              const b = peta.get(r.bahan_id);
              const t = dasar(r);
              const opsi = b ? opsiSatuan(b) : [];
              const beda = b && r.satuan !== b.satuan_pakai;
              const peringatan = b && t > 0 ? cekTakaran(t, b) : null;
              const biaya = t > 0 ? t * Number(b?.harga_pokok ?? 0) : 0;
              return (
                <li key={r.bahan_id} className="rounded-xl border border-matur-100 bg-matur-50/40 px-3 py-2">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-kopi-900">{b?.nama ?? "Bahan dihapus"}</p>
                      <p className="text-[11px] text-stone-500">
                        {b?.harga_pokok ? `${formatRupiah(Number(b.harga_pokok))}/${b.satuan_pakai}` : "HPP bahan belum ada"} · biaya <b className="text-kopi-800">{formatRupiah(biaya)}</b>
                      </p>
                    </div>
                    <button type="button" aria-label={"Hapus " + (b?.nama ?? "bahan")} onClick={() => setRows(rows.filter((_, n) => n !== i))} className="rounded-lg px-2 py-1 text-sm font-semibold text-red-600 hover:bg-red-50">
                      ✕
                    </button>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <label className="block w-28">
                      <span className="sr-only">Takaran {b?.nama}</span>
                      <input
                        inputMode="decimal"
                        value={r.isi}
                        placeholder="0"
                        onChange={(e) => ubah(i, { isi: e.target.value.replace(/[^0-9.,]/g, "") })}
                        className={`w-full rounded-lg border bg-white px-2 py-1.5 text-right text-sm tabular-nums outline-none focus:border-matur-500 ${t > 0 ? "border-matur-200" : "border-red-300"}`}
                      />
                    </label>
                    <select aria-label={"Satuan " + (b?.nama ?? "")} value={r.satuan} onChange={(e) => gantiSatuan(i, e.target.value)} className="rounded-lg border border-matur-200 bg-white px-2 py-1.5 text-sm">
                      {opsi.map((o) => (
                        <option key={o.satuan} value={o.satuan}>{o.label}</option>
                      ))}
                    </select>
                    <button type="button" onClick={() => ubah(i, { batch: r.batch ? undefined : { total: "", porsi: "" } })} className="rounded-lg border border-dashed border-matur-300 px-2 py-1.5 text-xs font-semibold text-matur-700 hover:bg-white">
                      🧮 Dari 1 batch
                    </button>
                  </div>
                  {r.batch && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-lg bg-white p-2 text-xs">
                      Total
                      <input inputMode="decimal" value={r.batch.total} onChange={(e) => ubah(i, { batch: { ...r.batch!, total: e.target.value.replace(/[^0-9.,]/g, "") } })} className="w-20 rounded border px-1.5 py-1 text-right tabular-nums" placeholder="300" />
                      {r.satuan} untuk
                      <input inputMode="numeric" value={r.batch.porsi} onChange={(e) => ubah(i, { batch: { ...r.batch!, porsi: e.target.value.replace(/[^0-9]/g, "") } })} className="w-16 rounded border px-1.5 py-1 text-right tabular-nums" placeholder="25" />
                      porsi
                      <button
                        type="button"
                        disabled={!(bacaAngka(r.batch.total) > 0 && Number(r.batch.porsi) > 0)}
                        onClick={() => ubah(i, { isi: dariDasar(bacaAngka(r.batch!.total) / Number(r.batch!.porsi), 1), batch: undefined })}
                        className="rounded bg-kopi-900 px-2 py-1 font-semibold text-white disabled:opacity-40"
                      >
                        Pakai = {bacaAngka(r.batch.total) > 0 && Number(r.batch.porsi) > 0 ? ang(bacaAngka(r.batch.total) / Number(r.batch.porsi)) : "…"} per porsi
                      </button>
                    </div>
                  )}
                  {b && t > 0 && (
                    <p className="mt-1 text-xs text-kopi-800">
                      = <b>{ang(t)} {b.satuan_pakai}</b> dipotong dari stok per porsi{beda ? ` (diketik ${r.isi} ${r.satuan})` : ""}.
                    </p>
                  )}
                  {peringatan && <p className="mt-1 rounded bg-amber-50 px-2 py-1 text-[11px] text-amber-900">⚠️ {peringatan}</p>}
                </li>
              );
            })}
          </ul>
          <details className="rounded-xl border border-dashed border-matur-300 p-3">
            <summary className="cursor-pointer text-sm font-semibold text-matur-700">+ Tambah bahan</summary>
            <input value={cari} onChange={(e) => setCari(e.target.value)} placeholder="🔎 Cari bahan…" className="mt-2 w-full rounded-lg border border-matur-200 px-3 py-2 text-sm outline-none focus:border-matur-500" />
            <div className="mt-2 flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">
              {pilihan.map((b) => (
                <button key={b.id} type="button" onClick={() => (setRows([...rows, { bahan_id: b.id, isi: "", satuan: b.satuan_pakai }]), setCari(""))} className="rounded-full border border-matur-200 bg-white px-3 py-1.5 text-xs font-semibold text-kopi-800 hover:bg-matur-50">
                  {b.nama} <span className="font-normal text-stone-400">/{b.satuan_pakai}</span>
                </button>
              ))}
              {!pilihan.length && <p className="text-xs text-stone-500">Tidak ada bahan yang cocok.</p>}
            </div>
          </details>
        </div>
        <div className="space-y-2 border-t border-stone-100 p-4 sm:p-5">
          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded-xl bg-stone-50 p-2">
              <p className="text-stone-500">HPP</p>
              <b className="text-base tabular-nums text-kopi-900">{formatRupiah(hpp)}</b>
            </div>
            <div className="rounded-xl bg-stone-50 p-2">
              <p className="text-stone-500">Jual {formatRupiah(menu.harga_langsung)}</p>
              <span className={`mt-0.5 inline-block rounded-full px-2 py-0.5 font-bold ${WARNA[nadaMargin(mDine)]}`}>margin {mDine}%</span>
            </div>
            <div className="rounded-xl bg-stone-50 p-2">
              <p className="text-stone-500">Ojol {formatRupiah(menu.harga_ojol)}</p>
              <span className={`mt-0.5 inline-block rounded-full px-2 py-0.5 font-bold ${WARNA[nadaMargin(mOjol)]}`}>margin {mOjol}%</span>
            </div>
          </div>
          {err && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
          <div className="flex gap-2">
            <button type="button" disabled={busy || !dirty} onClick={simpan} className="flex-1 rounded-xl bg-kopi-900 py-2.5 text-sm font-bold text-white disabled:opacity-50">
              {busy ? "Menyimpan…" : "Simpan resep"}
            </button>
            <button type="button" disabled={busy} onClick={onTutup} className="rounded-xl border border-stone-200 px-4 py-2.5 text-sm font-semibold text-stone-700">
              Batal
            </button>
          </div>
          <p className="text-center text-[11px] text-stone-400">Koma atau titik untuk desimal (mis. 18,5). Contoh: 4,48 gram bisa ditulis 0,007 pack — hasilnya sama. Berlaku untuk penjualan berikutnya.</p>
        </div>
      </div>
    </div>
  );
}
