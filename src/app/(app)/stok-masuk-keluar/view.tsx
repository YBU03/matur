"use client";
import { useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/memuat";
import { Spinner } from "@/components/memuat";
import { Kartu, KartuAngka, Kosong, isian, tabKelas, tombolAksi } from "@/components/ui-halaman";
import { formatRupiah } from "@/lib/format";
import { pesanGalat } from "@/lib/pesan-galat";
import { perintahStokOutlet } from "@/lib/stok-outlet-actions";
import { harianBahan, type BarisStok, type KartuOutlet } from "@/lib/stok-masuk-keluar";

const nf = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 3 });
const angka = (v: number) => (Math.abs(v) < 0.0005 ? "–" : nf.format(v));
const tglPendek = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("id-ID", { day: "2-digit", month: "short" });

type Props = {
  lokasiList: { id: string; nama: string }[];
  lokasi: { id: string; nama: string };
  dari: string;
  sampai: string;
  hariIni: string;
  tab: "ringkas" | "so" | "daftar";
  baris: BarisStok[] | null;
  kartu: KartuOutlet | null;
  stokKini: Record<string, number>;
  galat: string;
  bolehSoGudang: boolean;
  /** koreksi/waste langsung: Owner/Admin Pusat/Admin Gudang (Akunting & HRD lewat Stock Opname) */
  bolehKoreksi: boolean;
  children?: ReactNode;
};

export function StokMasukKeluarView(p: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const gudang = p.lokasi.id === "gudang";
  const [cari, setCari] = useState("");
  const [hanyaGerak, setHanyaGerak] = useState(false);
  // Filter draf: baru dimuat setelah klik Terapkan
  const [draf, setDraf] = useState({ lokasi: p.lokasi.id, dari: p.dari, sampai: p.sampai });
  const berubah = draf.lokasi !== p.lokasi.id || draf.dari !== p.dari || draf.sampai !== p.sampai;
  const [buka, setBuka] = useState<string | null>(null);
  const [aksi, setAksi] = useState<{ jenis: "koreksi" | "waste"; b: BarisStok; jumlah: string; alasan: string } | null>(null);
  const [pesan, setPesan] = useState<{ ok?: string; error?: string }>({});
  const req = useRef<{ payload: string; id: string } | null>(null);

  const url = (ubah: Record<string, string>) => {
    const q = new URLSearchParams({ lokasi: p.lokasi.id, dari: p.dari, sampai: p.sampai, tab: p.tab, ...ubah });
    return `/stok-masuk-keluar?${q}`;
  };
  const rows = useMemo(() => {
    const q = cari.trim().toLowerCase();
    return (p.baris ?? []).filter(
      (r) =>
        (!q || `${r.nama} ${r.kategori}`.toLowerCase().includes(q)) &&
        (!hanyaGerak || r.awal || r.masuk || r.terjual || r.waste || r.lain || r.so || r.akhir),
    );
  }, [p.baris, cari, hanyaGerak]);
  const total = rows.reduce((t, r) => t + r.nilai, 0);
  const negatif = rows.filter((r) => r.akhir < 0).length;
  const adaSo = rows.filter((r) => r.so).length;

  const kirim = () => {
    if (!aksi) return;
    const jumlah = Number(aksi.jumlah.replace(",", "."));
    if (!Number.isFinite(jumlah) || jumlah < 0 || (aksi.jenis === "waste" && jumlah <= 0)) return setPesan({ error: "Isi jumlah yang benar." });
    if (aksi.alasan.trim().length < 3) return setPesan({ error: "Alasan wajib diisi (minimal 3 huruf)." });
    const payload = {
      aksi: aksi.jenis,
      outlet_id: p.lokasi.id,
      bahan_id: aksi.b.bahan_id,
      jumlah,
      alasan: aksi.alasan.trim(),
      stok_sebelum: p.stokKini[aksi.b.bahan_id] ?? 0,
    };
    const raw = JSON.stringify(payload);
    if (req.current?.payload !== raw) req.current = { payload: raw, id: crypto.randomUUID() };
    start(async () => {
      setPesan({});
      try {
        const r = await perintahStokOutlet({ ...payload, request_id: req.current!.id });
        if (r.error) return setPesan({ error: r.error });
        setPesan({ ok: r.ok ?? "Tersimpan." });
        setAksi(null);
        req.current = null;
        router.refresh();
      } catch (e) {
        setPesan({ error: pesanGalat(e, "Belum tersimpan. Coba lagi.") });
      }
    });
  };

  const ekspor = async (jenis: "xlsx" | "pdf") => {
    const judul = `Stok Masuk-Keluar ${p.lokasi.nama.replace(/[^\w\s-]/g, "").trim()} ${p.dari} sd ${p.sampai}`;
    const head = ["No", "Bahan", "Satuan", "Stok awal", "Masuk", "Keluar penjualan", "Waste", "Keluar lain", "SO/Koreksi", "Stok akhir", "Nilai akhir (Rp)"];
    const body = rows.map((r) => [r.no ?? "", r.nama, r.satuan, r.awal, r.masuk, r.terjual, r.waste, r.lain, r.so, r.akhir, r.nilai]);
    try {
      if (jenis === "xlsx") {
        const { Workbook } = (await import("exceljs")).default;
        const wb = new Workbook();
        const ws = wb.addWorksheet("Stok");
        ws.addRow([judul]).font = { bold: true, size: 13 };
        ws.addRow(["Satuan = satuan pakai (gram/ml/pcs). Nilai memakai harga gudang per satuan pakai."]);
        const h = ws.addRow(head);
        h.font = { bold: true };
        body.forEach((b) => ws.addRow(b));
        ws.addRow(["", "TOTAL", "", "", "", "", "", "", "", "", total]).font = { bold: true };
        [14, 30, 8, 12, 12, 14, 10, 12, 12, 12, 16].forEach((w, i) => (ws.getColumn(i + 1).width = w));
        ws.views = [{ state: "frozen", ySplit: 3 }];
        const blob = new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
        unduh(blob, judul + ".xlsx");
      } else {
        const { jsPDF } = await import("jspdf");
        const autoTable = (await import("jspdf-autotable")).default;
        const doc = new jsPDF({ orientation: "landscape" });
        doc.setFontSize(13);
        doc.text(judul, 14, 14);
        autoTable(doc, {
          startY: 20,
          head: [head],
          body: [...body.map((b) => b.map((v, i) => (i >= 3 ? (i === 10 ? formatRupiah(Number(v)) : angka(Number(v))) : String(v)))), ["", "TOTAL", "", "", "", "", "", "", "", "", formatRupiah(total)]],
          styles: { fontSize: 7 },
          headStyles: { fillColor: [92, 60, 40] },
        });
        unduh(doc.output("blob"), judul + ".pdf");
      }
    } catch (e) {
      setPesan({ error: pesanGalat(e, "Unduhan gagal") });
    }
  };

  return (
    <div className="space-y-4">
      <section className="grid gap-2 rounded-2xl border border-matur-100 bg-white p-3 shadow-sm sm:grid-cols-[auto_auto_1fr_auto]">
        <label className="text-xs text-stone-500">
          1. Dari
          <input type="date" value={draf.dari} max={draf.sampai} onChange={(e) => e.target.value && setDraf({ ...draf, dari: e.target.value })} className={`${isian} mt-1 w-full`} />
        </label>
        <label className="text-xs text-stone-500">
          Sampai
          <input type="date" value={draf.sampai} max={p.hariIni} onChange={(e) => e.target.value && setDraf({ ...draf, sampai: e.target.value })} className={`${isian} mt-1 w-full`} />
        </label>
        <label className="text-xs text-stone-500">
          2. Lokasi / outlet
          <select value={draf.lokasi} onChange={(e) => setDraf({ ...draf, lokasi: e.target.value })} className={`${isian} mt-1 w-full`}>
            {p.lokasiList.map((l) => (
              <option key={l.id} value={l.id}>{l.nama}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={!berubah}
          onClick={() => router.push(url({ lokasi: draf.lokasi, dari: draf.dari, sampai: draf.sampai }))}
          className={`${tombolAksi.utama} self-end disabled:opacity-40`}
        >
          3. Terapkan
        </button>
        <p className="text-[11px] text-stone-500 sm:col-span-4">
          {berubah ? "⚠️ Filter berubah — klik Terapkan untuk memuat data." : "Maks. 93 hari · hari operasional (tutup buku 03.00 WIB)"}
        </p>
      </section>

      <div className={tabKelas.wadah} role="tablist">
        <Link href={url({ tab: "ringkas" })} className={p.tab === "ringkas" ? tabKelas.aktif : tabKelas.pasif}>📊 Masuk–Keluar</Link>
        <Link href={url({ tab: "so" })} className={p.tab === "so" ? tabKelas.aktif : tabKelas.pasif}>📝 Stock Opname</Link>
        <Link href={url({ tab: "daftar" })} className={p.tab === "daftar" ? tabKelas.aktif : tabKelas.pasif}>📋 Daftar Barang</Link>
      </div>

      {pesan.error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{pesan.error}</p>}
      {pesan.ok && <p role="status" className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">✓ {pesan.ok}</p>}

      {p.tab === "daftar" ? (
        p.children
      ) : p.tab === "so" ? (
        gudang ? (
          <Kartu judul="Stock Opname Gudang">
            <p className="text-sm text-stone-600">SO gudang memakai alur draft → hitung → finalisasi di menu Opname Gudang (snapshot stok diperiksa saat finalisasi).</p>
            {p.bolehSoGudang ? (
              <Link href="/gudang/opname" className={`${tombolAksi.utama} mt-3`}>Buka Opname Gudang →</Link>
            ) : (
              <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">SO gudang hanya dilakukan Owner/Admin Pusat/Admin Gudang. Akunting dapat memeriksa hasilnya di tab Masuk–Keluar.</p>
            )}
          </Kartu>
        ) : (
          p.children
        )
      ) : p.galat ? (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">Data stok belum dapat dimuat: {p.galat}</p>
      ) : !p.baris?.length ? (
        <Kosong judul="Belum ada stok di lokasi ini" ikon="📦">Lakukan stok awal lewat tab Stock Opname.</Kosong>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <KartuAngka ikon="💰" label="Nilai stok akhir" nilai={formatRupiah(total)} sub={`${rows.length} bahan`} />
            <KartuAngka ikon="⚖️" label="Bahan dengan koreksi SO" nilai={adaSo} sub="pada periode ini" nada={adaSo ? "kuning" : "netral"} />
            <KartuAngka ikon="⚠️" label="Stok minus" nilai={negatif} sub={negatif ? "perlu SO / cek resep" : "aman"} nada={negatif ? "merah" : "hijau"} />
          </div>
          <Kartu
            judul={`Masuk–Keluar · ${p.lokasi.nama}`}
            keterangan={`${tglPendek(p.dari)} – ${tglPendek(p.sampai)}. Satuan = satuan pakai. Klik baris untuk rincian harian${gudang ? "" : ", koreksi, atau waste"}.`}
            aksi={
              <div className="flex flex-wrap gap-2">
                <button onClick={() => ekspor("xlsx")} className={tombolAksi.netral}>⬇ Excel</button>
                <button onClick={() => ekspor("pdf")} className={tombolAksi.netral}>⬇ PDF</button>
                <Link href={url({ tab: "so" })} className={tombolAksi.utama}>📝 Mulai Stock Opname</Link>
              </div>
            }
          >
            <div className="mb-2 flex flex-wrap items-center gap-3">
              <input value={cari} onChange={(e) => setCari(e.target.value)} placeholder="🔎 Cari bahan…" className={`${isian} min-w-0 flex-1`} />
              <label className="flex items-center gap-2 text-xs text-stone-600">
                <input type="checkbox" checked={hanyaGerak} onChange={(e) => setHanyaGerak(e.target.checked)} /> Sembunyikan bahan tanpa stok & gerak
              </label>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-sm">
                <thead className="bg-matur-50 text-xs text-stone-600">
                  <tr>
                    <th className="px-2 py-2 text-left">Bahan</th>
                    <th className="px-2 text-right">Awal</th>
                    <th className="px-2 text-right text-emerald-700">Masuk</th>
                    <th className="px-2 text-right text-sky-700">{gudang ? "Kirim outlet" : "Terjual"}</th>
                    <th className="px-2 text-right text-red-700">Waste</th>
                    <th className="px-2 text-right">Keluar lain</th>
                    <th className="px-2 text-right text-amber-700">SO/Koreksi</th>
                    <th className="px-2 text-right">Akhir</th>
                    <th className="px-2 text-right">Nilai</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <BarisBahan
                      key={r.bahan_id}
                      r={r}
                      gudang={gudang}
                      terbuka={buka === r.bahan_id}
                      toggle={() => setBuka(buka === r.bahan_id ? null : r.bahan_id)}
                      kartu={p.kartu}
                      stokKini={p.stokKini[r.bahan_id]}
                      bolehKoreksi={p.bolehKoreksi}
                      aksi={(jenis) => (setPesan({}), setAksi({ jenis, b: r, jumlah: "", alasan: "" }))}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </Kartu>
        </>
      )}

      {aksi && (
        <div role="dialog" aria-modal className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={(e) => e.target === e.currentTarget && !pending && setAksi(null)}>
          <div className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-xl">
            <h3 className="text-lg font-bold text-kopi-900">{aksi.jenis === "koreksi" ? "✏️ Koreksi stok" : "🗑 Catat waste"} · {aksi.b.nama}</h3>
            <p className="text-sm text-stone-600">Stok saat ini: <b>{nf.format(p.stokKini[aksi.b.bahan_id] ?? 0)} {aksi.b.satuan}</b></p>
            <label className="block text-sm font-semibold">
              {aksi.jenis === "koreksi" ? `Jumlah stok yang benar (${aksi.b.satuan})` : `Jumlah terbuang (${aksi.b.satuan})`}
              <input autoFocus inputMode="decimal" value={aksi.jumlah} onChange={(e) => setAksi({ ...aksi, jumlah: e.target.value.replace(/[^\d.,]/g, "") })} className={`${isian} mt-1 w-full text-right`} />
            </label>
            {aksi.jenis === "koreksi" && aksi.jumlah && (
              <p className="text-xs text-stone-600">Selisih: <b>{nf.format(Number(aksi.jumlah.replace(",", ".")) - (p.stokKini[aksi.b.bahan_id] ?? 0))} {aksi.b.satuan}</b> · nilai {formatRupiah(Math.round((Number(aksi.jumlah.replace(",", ".")) - (p.stokKini[aksi.b.bahan_id] ?? 0)) * aksi.b.harga))}</p>
            )}
            <label className="block text-sm font-semibold">
              Alasan (wajib)
              <input value={aksi.alasan} onChange={(e) => setAksi({ ...aksi, alasan: e.target.value })} placeholder={aksi.jenis === "koreksi" ? "mis. hitung ulang fisik" : "mis. tumpah / kedaluwarsa"} className={`${isian} mt-1 w-full`} />
            </label>
            <div className="flex gap-2">
              <button disabled={pending} onClick={() => setAksi(null)} className="flex-1 rounded-xl border border-stone-200 py-2.5 text-sm font-semibold">Batal</button>
              <button disabled={pending} onClick={kirim} className="flex-1 rounded-xl bg-matur-500 py-2.5 text-sm font-bold text-white disabled:opacity-50">
                {pending ? <><Spinner /> Menyimpan…</> : "Simpan"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function BarisBahan({
  r, gudang, terbuka, toggle, kartu, stokKini, aksi, bolehKoreksi,
}: {
  r: BarisStok; gudang: boolean; terbuka: boolean; toggle: () => void; kartu: KartuOutlet | null; stokKini?: number; bolehKoreksi: boolean;
  aksi: (j: "koreksi" | "waste") => void;
}) {
  const harian = terbuka && kartu ? harianBahan(kartu, r.bahan_id, r.awal) : [];
  return (
    <>
      <tr onClick={toggle} className={`cursor-pointer border-t border-stone-100 hover:bg-matur-50/50 ${r.akhir < 0 ? "bg-red-50/60" : ""}`}>
        <td className="px-2 py-2">
          {r.no && r.no < 900 ? <span className="mr-1 tabular-nums text-stone-400">{r.no}.</span> : null}<span className="font-medium text-kopi-900">{r.nama}</span> <span className="text-xs text-stone-400">{r.satuan} · {r.kategori}</span>
        </td>
        <td className="px-2 text-right tabular-nums">{angka(r.awal)}</td>
        <td className="px-2 text-right tabular-nums text-emerald-700">{r.masuk ? "+" + angka(r.masuk) : "–"}</td>
        <td className="px-2 text-right tabular-nums text-sky-700">{r.terjual ? "−" + angka(r.terjual) : "–"}</td>
        <td className="px-2 text-right tabular-nums text-red-700">{r.waste ? "−" + angka(r.waste) : "–"}</td>
        <td className="px-2 text-right tabular-nums">{r.lain ? (r.lain > 0 ? "−" : "+") + angka(Math.abs(r.lain)) : "–"}</td>
        <td className="px-2 text-right tabular-nums text-amber-700">{r.so ? (r.so > 0 ? "+" : "") + angka(r.so) : "–"}</td>
        <td className={`px-2 text-right font-semibold tabular-nums ${r.akhir < 0 ? "text-red-700" : "text-kopi-900"}`}>{angka(r.akhir)}</td>
        <td className="px-2 text-right tabular-nums text-stone-600">{r.nilai ? formatRupiah(r.nilai) : "–"}</td>
      </tr>
      {terbuka && (
        <tr className="bg-stone-50">
          <td colSpan={9} className="px-3 py-3">
            {!gudang && (
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="text-xs text-stone-500">Stok sekarang: <b>{nf.format(stokKini ?? 0)} {r.satuan}</b></span>
                {bolehKoreksi ? (
                  <>
                    <button onClick={() => aksi("koreksi")} className={tombolAksi.edit}>✏️ Koreksi stok</button>
                    <button onClick={() => aksi("waste")} className={tombolAksi.hapus}>🗑 Catat waste</button>
                  </>
                ) : (
                  <span className="text-xs text-stone-500">Untuk membetulkan stok, gunakan tab Stock Opname (boleh hanya bahan ini).</span>
                )}
              </div>
            )}
            {gudang ? (
              <p className="text-xs text-stone-500">Rincian per tanggal gudang ada di <Link href="/gudang/pergerakan" className="underline">Pergerakan & Forecast</Link>.</p>
            ) : harian.length ? (
              <table className="w-full text-xs">
                <thead className="text-stone-500">
                  <tr><th className="text-left">Tanggal</th><th className="text-right">Masuk</th><th className="text-right">Terjual</th><th className="text-right">Waste</th><th className="text-right">Lain</th><th className="text-right">SO/Koreksi</th><th className="text-right">Sisa</th></tr>
                </thead>
                <tbody>
                  {harian.map((h) => (
                    <tr key={h.tanggal} className="border-t border-stone-200">
                      <td className="py-1">{tglPendek(h.tanggal)}</td>
                      <td className="text-right tabular-nums text-emerald-700">{h.masuk ? "+" + angka(h.masuk) : "–"}</td>
                      <td className="text-right tabular-nums text-sky-700">{h.terjual ? "−" + angka(h.terjual) : "–"}</td>
                      <td className="text-right tabular-nums text-red-700">{h.waste ? "−" + angka(h.waste) : "–"}</td>
                      <td className="text-right tabular-nums">{h.lain ? "−" + angka(h.lain) : "–"}</td>
                      <td className="text-right tabular-nums text-amber-700">{h.so ? (h.so > 0 ? "+" : "") + angka(h.so) : "–"}</td>
                      <td className={`text-right font-semibold tabular-nums ${h.sisa < 0 ? "text-red-700" : ""}`}>{angka(h.sisa)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-xs text-stone-500">Tidak ada pergerakan pada periode ini.</p>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

function unduh(blob: Blob, nama: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = nama;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
