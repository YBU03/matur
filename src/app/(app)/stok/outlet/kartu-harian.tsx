"use client";

// Kartu stok bahan baku per tanggal (seperti tabel titipan): stok awal, masuk, keluar penjualan, waste/marketing,
// SO/koreksi, dan sisa per hari. Hanya baca — koreksi tetap melalui Koreksi stok / SO yang sudah ada.
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { kartuStokHarian } from "@/lib/stok-outlet-actions";
import { rekapPeriode, susunKartu, type DataKartuStok, type SelKartu, type BahanKartu } from "@/lib/kartu-stok-harian";
import { daftarTanggal } from "@/lib/titipan-harian";
import { QTY_STOK } from "@/lib/stok-outlet";

type Tampil = "sisa" | "masuk" | "terjual" | "buang" | "sesuai" | "rekap";
const TAMPIL: { v: Tampil; label: string }[] = [
  { v: "rekap", label: "📋 Rekap stok awal → akhir (untuk SO)" },
  { v: "sisa", label: "Sisa akhir hari" },
  { v: "masuk", label: "Barang masuk" },
  { v: "terjual", label: "Keluar penjualan (resep)" },
  { v: "buang", label: "Waste + marketing + keluar lain" },
  { v: "sesuai", label: "Penyesuaian SO / koreksi" },
];
const nilai = (s: SelKartu, t: Tampil) =>
  t === "sisa" || t === "rekap" ? s.sisa : t === "masuk" ? s.masuk : t === "terjual" ? s.terjual : t === "buang" ? s.waste + s.marketing + s.keluar_lain : s.so + s.koreksi;
const q = (n: number) => QTY_STOK.format(Number(n) || 0);
const tglPendek = (t: string) => new Date(t + "T00:00:00").toLocaleDateString("id-ID", { weekday: "short", day: "2-digit", month: "short" });

export function KartuStokHarian({
  outlet, outletNama, awal: awalPilih, akhir, hari, hrefRiwayat, ubahPeriode,
}: {
  outlet: string | null; outletNama: string; awal: string; akhir: string; hari: string;
  hrefRiwayat: (bahan: string, tanggal: string) => string; ubahPeriode: (awal: string, akhir: string) => void;
}) {
  // batasi 93 hari terakhir dari periode yang dipilih
  const awal = useMemo(() => {
    const min = new Date(Date.parse(akhir + "T00:00:00Z") - 92 * 86400000).toISOString().slice(0, 10);
    return awalPilih < min ? min : awalPilih;
  }, [awalPilih, akhir]);
  const [data, setData] = useState<DataKartuStok | null>(null);
  const [galat, setGalat] = useState("");
  const [muat, setMuat] = useState(false);
  const [tampil, setTampil] = useState<Tampil>("sisa");
  const [cari, setCari] = useState("");
  const [kat, setKat] = useState("");
  const [nonaktif, setNonaktif] = useState(false);
  const [pilih, setPilih] = useState<{ b: BahanKartu; s: SelKartu } | null>(null);
  const [unduh, setUnduh] = useState(false);

  useEffect(() => {
    if (!outlet) return;
    let batal = false;
    setMuat(true);
    setGalat("");
    kartuStokHarian(outlet, awal, akhir)
      .then((r) => {
        if (batal) return;
        if (r.error) setGalat(r.error);
        else setData(r.data ?? null);
      })
      .catch(() => !batal && setGalat("Kartu stok gagal dimuat. Coba lagi."))
      .finally(() => !batal && setMuat(false));
    return () => {
      batal = true;
    };
  }, [outlet, awal, akhir]);

  const tanggal = useMemo(() => daftarTanggal(awal, akhir), [awal, akhir]);
  const sel = useMemo(() => (data ? susunKartu(data, tanggal) : new Map<string, SelKartu[]>()), [data, tanggal]);
  const kategori = useMemo(() => [...new Set((data?.bahan ?? []).map((b) => b.kategori ?? "Lainnya"))], [data]);
  const kata = cari.trim().toLowerCase();
  const baris = (data?.bahan ?? []).filter(
    (b) => (nonaktif || b.aktif) && (!kat || (b.kategori ?? "Lainnya") === kat) && (!kata || b.nama.toLowerCase().includes(kata)),
  );

  const ekspor = async () => {
    if (!data) return;
    setUnduh(true);
    try {
      const { Workbook } = (await import("exceljs")).default;
      const wb = new Workbook();
      const ws = wb.addWorksheet("Kartu stok harian");
      ws.addRow(["Tanggal", "Bahan", "Satuan", "Stok awal", "Masuk", "Keluar penjualan", "Kembali void", "Waste", "Marketing", "Keluar lain", "Penyesuaian SO", "Koreksi", "Sisa akhir"]).font = { bold: true };
      for (const [i, t] of tanggal.entries())
        for (const b of baris) {
          const s = sel.get(b.bahan_id)?.[i];
          if (s) ws.addRow([t, b.nama, b.satuan, s.awal, s.masuk, s.pakai, s.kembali, s.waste, s.marketing, s.keluar_lain, s.so, s.koreksi, s.sisa]);
        }
      ws.columns.forEach((c, i) => {
        c.width = [12, 28, 8][i] ?? 12;
        if (i >= 3) c.numFmt = "#,##0.###";
      });
      ws.views = [{ state: "frozen", ySplit: 1 }];
      ws.autoFilter = { from: "A1", to: "M1" };
      const wr = wb.addWorksheet("Rekap awal-akhir");
      wr.addRow([`Rekap stok ${outletNama} ${awal} s/d ${akhir}`]).font = { bold: true, size: 13 };
      wr.addRow(["Stok awal + masuk − terjual (resep) − waste/marketing/keluar lain ± SO ± koreksi = sisa akhir"]);
      wr.addRow(["Bahan", "Satuan", "Stok awal", "Masuk", "Terjual (resep)", "Waste/marketing/lain", "Penyesuaian SO", "Koreksi", "Sisa akhir", "Hitung fisik SO", "Selisih"]).font = { bold: true };
      for (const b of baris) {
        const r = rekapPeriode(sel.get(b.bahan_id) ?? [], Number(b.akhir));
        const row = wr.addRow([b.nama, b.satuan, r.awal, r.masuk, r.terjual, r.buang, r.so, r.koreksi, r.sisa, null, null]);
        row.getCell(11).value = { formula: `IF(J${row.number}="","",J${row.number}-I${row.number})` };
      }
      wr.columns.forEach((c, i) => {
        c.width = [28, 8][i] ?? 15;
        if (i >= 2) c.numFmt = "#,##0.###";
      });
      wr.views = [{ state: "frozen", ySplit: 3 }];
      wb.worksheets.reverse();
      const blob = new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `Kartu stok ${outletNama} ${awal}_${akhir}.xlsx`.replace(/[\\/:*?"<>|]/g, "-");
      a.click();
      URL.revokeObjectURL(a.href);
    } catch {
      setGalat("File Excel belum berhasil dibuat. Coba lagi.");
    } finally {
      setUnduh(false);
    }
  };

  const pdf = async () => {
    if (!data) return;
    setUnduh(true);
    try {
      const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
      const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
      doc.setFontSize(13);
      doc.text(`Rekap stok bahan ${outletNama}`, 14, 14);
      doc.setFontSize(9);
      doc.text(`${awal} s/d ${akhir} · stok awal + masuk − terjual (resep) − waste/marketing/lain ± SO ± koreksi = sisa akhir`, 14, 20);
      autoTable(doc, {
        startY: 24,
        head: [["Bahan", "Satuan", "Stok awal", "Masuk", "Terjual (resep)", "Waste/lain", "SO", "Koreksi", "Sisa akhir", "Hitung fisik", "Selisih"]],
        body: baris.map((b) => {
          const r = rekapPeriode(sel.get(b.bahan_id) ?? [], Number(b.akhir));
          return [b.nama, b.satuan, q(r.awal), q(r.masuk), q(r.terjual), q(r.buang), q(r.so), q(r.koreksi), q(r.sisa), "", ""];
        }),
        styles: { fontSize: 8, cellPadding: 1.5 },
        headStyles: { fillColor: [197, 224, 179], textColor: 20 },
        columnStyles: Object.fromEntries([2, 3, 4, 5, 6, 7, 8].map((i) => [i, { halign: "right" as const }])),
      });
      doc.save(`Rekap stok ${outletNama} ${awal}_${akhir}.pdf`.replace(/[\\/:*?"<>|]/g, "-"));
    } catch {
      setGalat("PDF belum berhasil dibuat. Coba lagi.");
    } finally {
      setUnduh(false);
    }
  };

  if (!outlet) return <p className="rounded-lg bg-amber-50 p-3 text-sm">Pilih satu outlet untuk melihat kartu stok per tanggal.</p>;
  return (
    <section className="space-y-3">
      <form
        className="flex flex-wrap items-end gap-2 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          ubahPeriode(String(f.get("awal")), String(f.get("akhir")));
        }}
      >
        <label className="grid">Dari<input type="date" name="awal" required max={hari} defaultValue={awal} className="rounded-lg border px-3 py-2" /></label>
        <label className="grid">Sampai<input type="date" name="akhir" required max={hari} defaultValue={akhir} className="rounded-lg border px-3 py-2" /></label>
        <button className="rounded-lg border bg-white px-3 py-2 font-semibold">Tampilkan</button>
      </form>
      <div className="flex flex-wrap items-center gap-2">
        <input value={cari} onChange={(e) => setCari(e.target.value)} placeholder="Cari bahan…" className="min-w-0 flex-1 basis-48 rounded-lg border px-3 py-2 text-sm" />
        <select value={kat} onChange={(e) => setKat(e.target.value)} className="rounded-lg border px-3 py-2 text-sm" aria-label="Kategori">
          <option value="">Semua kategori</option>
          {kategori.map((k) => <option key={k}>{k}</option>)}
        </select>
        <select value={tampil} onChange={(e) => setTampil(e.target.value as Tampil)} className="rounded-lg border px-3 py-2 text-sm" aria-label="Angka yang ditampilkan">
          {TAMPIL.map((t) => <option key={t.v} value={t.v}>{t.label}</option>)}
        </select>
        <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={nonaktif} onChange={(e) => setNonaktif(e.target.checked)} /> nonaktif</label>
        <button type="button" disabled={!data || unduh} onClick={ekspor} className="rounded-lg border bg-white px-3 py-2 text-sm font-semibold disabled:opacity-50">
          {unduh ? "Menyiapkan…" : "⬇ Excel"}
        </button>
        <button type="button" disabled={!data || unduh} onClick={pdf} className="rounded-lg border bg-white px-3 py-2 text-sm font-semibold disabled:opacity-50">
          ⬇ PDF rekap
        </button>
      </div>
      <p className="text-xs text-stone-500">
        {awal} s/d {akhir}{awal !== awalPilih && " (93 hari terakhir dari periode yang dipilih)"} · hari operasional 03.00 WIB. Saldo direkonstruksi dari stok sekarang dan riwayat mutasi;
        keluar penjualan = pemakaian resep POS dikurangi void. Klik angka untuk rincian dan riwayat mutasi tanggal itu.
      </p>
      {galat && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{galat}</p>}
      {muat && !data ? (
        <p className="rounded-lg bg-stone-50 p-6 text-center text-sm text-stone-500">Memuat kartu stok…</p>
      ) : data && !baris.length ? (
        <p className="rounded-lg bg-stone-50 p-6 text-center text-sm text-stone-500">Tidak ada bahan yang cocok.</p>
      ) : data && tampil === "rekap" ? (
        <div className={`max-h-[70vh] overflow-auto rounded-xl border bg-white ${muat ? "opacity-60" : ""}`}>
          <table className="min-w-full border-separate border-spacing-0 text-xs">
            <thead>
              <tr>
                {["Bahan", "Stok awal", "+ Masuk", "− Terjual (resep)", "− Waste/marketing/lain", "± SO", "± Koreksi", "= Sisa akhir"].map((h, i) => (
                  <th key={h} className={`sticky top-0 z-10 border-b bg-[#c5e0b3] px-2 py-2 ${i ? "text-right" : "sticky left-0 z-20 min-w-44 text-left"}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {baris.map((b) => {
                const r = rekapPeriode(sel.get(b.bahan_id) ?? [], Number(b.akhir));
                return (
                  <tr key={b.bahan_id} className="hover:bg-amber-50/40">
                    <td className="sticky left-0 z-10 border-b border-r bg-white px-2 py-1.5"><b>{b.nama}</b> <span className="text-stone-400">({b.satuan})</span></td>
                    {[r.awal, r.masuk, r.terjual, r.buang, r.so, r.koreksi].map((n, i) => (
                      <td key={i} className={`border-b px-2 py-1.5 text-right tabular-nums ${!n ? "text-stone-300" : i === 4 && n ? "font-semibold text-sky-700" : ""}`}>{q(n)}</td>
                    ))}
                    <td className={`border-b border-l px-2 py-1.5 text-right font-bold tabular-nums ${r.sisa < 0 ? "text-red-600" : ""}`}>{q(r.sisa)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : data ? (
        <div className={`max-h-[70vh] overflow-auto rounded-xl border bg-white ${muat ? "opacity-60" : ""}`}>
          <table className="min-w-full border-separate border-spacing-0 text-xs">
            <thead>
              <tr>
                <th className="sticky left-0 top-0 z-20 min-w-44 border-b border-r bg-stone-50 px-2 py-2 text-left">Bahan</th>
                <th className="sticky top-0 z-10 border-b bg-stone-50 px-2 py-2 text-right">Awal</th>
                {tanggal.map((t) => <th key={t} className="sticky top-0 z-10 whitespace-nowrap border-b bg-stone-50 px-2 py-2 text-right font-medium">{tglPendek(t)}</th>)}
                <th className="sticky top-0 z-10 border-b border-l bg-stone-50 px-2 py-2 text-right">{tampil === "sisa" ? "Sisa akhir" : "Total"}</th>
              </tr>
            </thead>
            <tbody>
              {baris.map((b) => {
                const xs = sel.get(b.bahan_id) ?? [];
                const total = tampil === "sisa" ? Number(b.akhir) : xs.reduce((n, s) => n + nilai(s, tampil), 0);
                return (
                  <tr key={b.bahan_id} className="hover:bg-amber-50/40">
                    <td className="sticky left-0 z-10 border-b border-r bg-white px-2 py-1.5">
                      <b>{b.nama}</b> <span className="text-stone-400">({b.satuan})</span>
                      {!b.aktif && <span className="ml-1 text-[10px] text-stone-400">nonaktif</span>}
                    </td>
                    <td className="border-b px-2 py-1.5 text-right tabular-nums text-stone-500">{q(xs[0]?.awal ?? Number(b.akhir))}</td>
                    {xs.map((s) => {
                      const v = nilai(s, tampil);
                      const rendah = tampil === "sisa" && Number(b.minimum) > 0 && s.sisa <= Number(b.minimum);
                      return (
                        <td key={s.tanggal} className="border-b p-0 text-right">
                          <button
                            type="button"
                            onClick={() => setPilih({ b, s })}
                            className={`relative w-full px-2 py-1.5 text-right tabular-nums hover:bg-amber-100 ${
                              tampil === "sisa" && s.sisa < 0 ? "font-bold text-red-600" : rendah ? "text-amber-700" : !v ? "text-stone-300" : tampil === "sisa" && !s.ada ? "text-stone-400" : "font-semibold"
                            }`}
                          >
                            {v || tampil === "sisa" ? q(v) : "·"}
                            {(s.so || s.koreksi) !== 0 && <span className="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-sky-500" aria-hidden />}
                          </button>
                        </td>
                      );
                    })}
                    <td className={`border-b border-l px-2 py-1.5 text-right font-bold tabular-nums ${tampil === "sisa" && total < 0 ? "text-red-600" : ""}`}>{q(total)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      <p className="text-[11px] text-stone-500"><span className="mr-1 inline-block size-1.5 rounded-full bg-sky-500 align-middle" /> ada penyesuaian SO/koreksi · angka oranye = di bawah minimum · merah = minus.</p>
      {pilih && (
        <div role="dialog" aria-modal className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={(e) => e.target === e.currentTarget && setPilih(null)}>
          <div className="w-full max-w-md space-y-3 rounded-t-3xl bg-white p-5 shadow-xl sm:rounded-3xl">
            <div>
              <h3 className="text-lg font-bold">{pilih.b.nama}</h3>
              <p className="text-xs text-stone-500">{tglPendek(pilih.s.tanggal)} · {pilih.s.tanggal} · satuan {pilih.b.satuan}</p>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-xl bg-stone-50 p-3 text-sm">
              {(
                [
                  ["Stok awal hari", pilih.s.awal],
                  ["+ Barang masuk", pilih.s.masuk],
                  ["− Keluar penjualan (resep)", pilih.s.pakai],
                  ["+ Kembali void", pilih.s.kembali],
                  ["− Waste", pilih.s.waste],
                  ["− Produk marketing", pilih.s.marketing],
                  ["− Keluar lain / transfer", pilih.s.keluar_lain],
                  ["± Penyesuaian SO", pilih.s.so],
                  ["± Koreksi stok", pilih.s.koreksi],
                ] as [string, number][]
              ).map(([l, n]) => (
                <div key={l} className="contents">
                  <dt className="text-stone-500">{l}</dt>
                  <dd className="text-right tabular-nums">{q(n)}</dd>
                </div>
              ))}
              <dt className="border-t pt-1 font-semibold">Sisa akhir hari</dt>
              <dd className={`border-t pt-1 text-right font-bold tabular-nums ${pilih.s.sisa < 0 ? "text-red-600" : ""}`}>{q(pilih.s.sisa)}</dd>
            </dl>
            {pilih.s.so !== 0 && (
              <p className="rounded-lg bg-sky-50 p-2 text-xs text-sky-800">
                Penyesuaian SO {q(pilih.s.so)} {pilih.b.satuan}: selisih antara hitungan fisik dan pemakaian menurut resep. Bila sering terjadi, periksa takaran resep (SOP) menu yang memakai bahan ini.
              </p>
            )}
            <div className="flex gap-2">
              <button onClick={() => setPilih(null)} className="flex-1 rounded-xl border py-2.5 text-sm font-semibold">Tutup</button>
              <Link href={hrefRiwayat(pilih.b.bahan_id, pilih.s.tanggal)} className="flex-1 rounded-xl bg-kopi-900 py-2.5 text-center text-sm font-semibold text-white">
                Riwayat & koreksi
              </Link>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
