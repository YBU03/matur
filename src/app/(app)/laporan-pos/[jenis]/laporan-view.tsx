"use client";

import Link, { Spinner } from "@/components/memuat";
import { useRouter } from "next/navigation";
import { PenandaMemuat, usePindah } from "@/components/memuat";
import { useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { minta, tanya } from "@/components/dialog-tanya";
import {
  hapusTransaksi,
  koreksiTransaksi,
  pulihkanTransaksi,
} from "@/lib/transaksi-admin-actions";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatRupiah } from "@/lib/format";
import {
  LABEL,
  LAPORAN,
  PRESET,
  rentangPreset,
  type Kolom,
} from "@/lib/laporan-pos";

import {
  barisPenjualanPdf,
  KOLOM_PENJUALAN,
  totalPenjualan,
} from "@/lib/laporan-penjualan-pdf";
import { Modal } from "@/components/confirm-edit";
import { gambar, unduh as unduhPdf } from "@/lib/pdf-kop";
import type { jsPDF } from "jspdf";

type Row = Record<string, unknown>;
const angka = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
const WARNA = [
  "#7c3aed",
  "#0ea5e9",
  "#f59e0b",
  "#10b981",
  "#ef4444",
  "#ec4899",
  "#14b8a6",
  "#8b5cf6",
];

function tampil(v: unknown, k: Kolom): string {
  if (v === null || v === undefined || v === "") return "-";
  switch (k.tipe) {
    case "rp":
      return formatRupiah(Number(v));
    case "angka":
      return angka.format(Number(v));
    case "persen":
      return `${angka.format(Number(v))}%`;
    case "tgl":
      return new Date(String(v) + "T00:00:00").toLocaleDateString("id-ID", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
    case "waktu":
      return new Date(String(v)).toLocaleString("id-ID", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Jakarta",
      });
    case "label":
      return String(v)
        .split(" + ")
        .map((x) => LABEL[x] ?? x)
        .join(" + ");
    default:
      return k.k === "jam" ? `${String(v).padStart(2, "0")}:00` : String(v);
  }
}
const nilaiUrut = (v: unknown) =>
  typeof v === "number"
    ? v
    : v !== null && v !== "" && !isNaN(Number(v))
      ? Number(v)
      : String(v ?? "");

export function LaporanView(p: {
  belumLengkap?: boolean;
  sertakanTersembunyi?: boolean;
  imporTanpaRincian?: number;
  jenis: string;
  outlets: { id: string; nama: string }[];
  bisaGudang: boolean;
  pilihan: string;
  namaTempat: string;
  dari: string;
  sampai: string;
  hariIni: string;
  bahan: { id: string; nama: string; satuan_pakai: string }[];
  bahanId: string | null;
  rows: Row[];
  err: string | null;
  sim: boolean;
  bolehSim: boolean;
  /** Owner/Admin Pusat/Finance: tong sampah & koreksi transaksi */
  bisaKoreksi?: boolean;
}) {
  const lap = LAPORAN[p.jenis];
  const router = useRouter();
  const { pindah: keHalaman, memuat: pindahMemuat } = usePindah();
  const [dari, setDari] = useState(p.dari);
  const [sampai, setSampai] = useState(p.sampai);
  const [cari, setCari] = useState("");
  const [halaman, setHalaman] = useState(0);
  const [cetak, setCetak] = useState(false);
  useEffect(() => {
    const sebelum = () => flushSync(() => setCetak(true));
    const sesudah = () => setCetak(false);
    window.addEventListener("beforeprint", sebelum);
    window.addEventListener("afterprint", sesudah);
    return () => {
      window.removeEventListener("beforeprint", sebelum);
      window.removeEventListener("afterprint", sesudah);
    };
  }, []);
  const isTrx = p.jenis === "transaksi";
  const [fMetode, setFMetode] = useState("");
  const [fKategori, setFKategori] = useState("");
  const [sampah, setSampah] = useState(false);
  const [koreksi, setKoreksi] = useState<Row | null>(null);
  const [pesanAksi, setPesanAksi] = useState<{
    error?: string;
    ok?: string;
  } | null>(null);
  const [aksiBusy, setAksiBusy] = useState(false);
  const pilihanMetode = useMemo(
    () =>
      [
        ...new Set(
          p.rows.flatMap((r) =>
            String(r.metode ?? "")
              .split(" + ")
              .filter(Boolean),
          ),
        ),
      ].sort(),
    [p.rows],
  );
  const pilihanKategori = useMemo(
    () =>
      [
        ...new Set(
          p.rows.flatMap((r) =>
            String(r.kategori ?? "")
              .split(", ")
              .filter(Boolean),
          ),
        ),
      ].sort(),
    [p.rows],
  );
  const jumlahSampah = useMemo(
    () => p.rows.filter((r) => r.status === "dihapus").length,
    [p.rows],
  );
  const jalankanAksi = async (
    f: () => Promise<{ error?: string; ok?: string }>,
  ) => {
    setAksiBusy(true);
    setPesanAksi(null);
    try {
      const r = await f();
      setPesanAksi(r);
      if (!r.error) {
        setKoreksi(null);
        router.refresh();
      }
    } catch {
      setPesanAksi({
        error: "Belum berhasil. Periksa koneksi lalu coba lagi.",
      });
    } finally {
      setAksiBusy(false);
    }
  };
  const [urut, setUrut] = useState<{ k: string; naik: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState("");
  const [preview, setPreview] = useState<{ doc: jsPDF; url: string } | null>(
    null,
  );
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview.url);
    },
    [preview],
  );

  const buka = (q: Record<string, string | null>) => {
    const u = new URLSearchParams({
      outlet: p.pilihan,
      ...(p.sertakanTersembunyi ? { sertakan: "1" } : {}),
      dari: p.dari,
      sampai: p.sampai,
      ...(p.bahanId ? { bahan: p.bahanId } : {}),
      ...(p.sim ? { sim: "1" } : {}),
    });
    for (const [k, v] of Object.entries(q)) {
      if (v) u.set(k, v);
      else u.delete(k);
    }
    keHalaman(`/laporan-pos/${p.jenis}?${u}`);
  };
  const preset = (k: string) => {
    const [a, b] = rentangPreset(k, p.hariIni);
    buka({ dari: a, sampai: b });
  };
  const presetAktif = PRESET.find(([k]) => {
    const [a, b] = rentangPreset(k, p.hariIni);
    return lap.tanggal === "per"
      ? b === p.sampai
      : a === p.dari && b === p.sampai;
  })?.[0];

  const baris = useMemo(() => {
    const q = cari.trim().toLowerCase();
    let sumber = p.rows;
    if (isTrx) {
      sumber = sumber.filter((x) =>
        sampah ? x.status === "dihapus" : x.status !== "dihapus",
      );
      if (fMetode)
        sumber = sumber.filter((x) =>
          String(x.metode ?? "")
            .split(" + ")
            .includes(fMetode),
        );
      if (fKategori)
        sumber = sumber.filter((x) =>
          String(x.kategori ?? "")
            .split(", ")
            .includes(fKategori),
        );
    }
    let r = q
      ? sumber.filter((x) =>
          lap.kolom.some((k) => tampil(x[k.k], k).toLowerCase().includes(q)),
        )
      : sumber;
    if (urut)
      r = [...r].sort((a, b) => {
        const x = nilaiUrut(a[urut.k]),
          y = nilaiUrut(b[urut.k]);
        return (x < y ? -1 : x > y ? 1 : 0) * (urut.naik ? 1 : -1);
      });
    return r;
  }, [p.rows, cari, urut, lap.kolom, isTrx, sampah, fMetode, fKategori]);
  const halamanAman = Math.min(
    halaman,
    Math.max(0, Math.ceil(baris.length / 100) - 1),
  );
  const tampilan = cetak
    ? baris
    : baris.slice(halamanAman * 100, halamanAman * 100 + 100);
  // total transaksi hanya menghitung yang lunas (void & tempat sampah tidak dijumlah)
  const total = (k: Kolom) =>
    baris.reduce(
      (s, x) =>
        s +
        (isTrx && x.status !== "lunas" && x.status !== undefined
          ? 0
          : Number(x[k.k]) || 0),
      0,
    );
  const adaTotal =
    !lap.kartu &&
    lap.kolom.some((k) => k.total && (k.tipe === "rp" || k.tipe === "angka"));
  const periode =
    lap.tanggal === "per"
      ? `per ${tampil(p.sampai, { k: "", label: "", tipe: "tgl" })}`
      : lap.tanggal === "rentang"
        ? `${tampil(p.dari, { k: "", label: "", tipe: "tgl" })} – ${tampil(p.sampai, { k: "", label: "", tipe: "tgl" })}`
        : "";

  const unduh = async () => {
    setBusy(true);
    try {
      const { Workbook } = (await import("exceljs")).default;
      const wb = new Workbook();
      const ws = wb.addWorksheet(lap.judul.slice(0, 31));
      ws.addRow([lap.judul]).font = { bold: true, size: 14 };
      ws.addRow([
        `${p.namaTempat}${periode ? " · " + periode : ""}${p.sim ? " · SIMULASI" : ""}`,
      ]);
      ws.addRow([]);
      const kol = lap.kartu
        ? [
            { k: "metrik", label: "Metrik" } as Kolom,
            { k: "nilai", label: "Nilai" } as Kolom,
          ]
        : lap.kolom;
      const h = ws.addRow(kol.map((k) => k.label));
      h.font = { bold: true };
      h.eachCell(
        (c) =>
          (c.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFC5E0B3" },
          }),
      );
      const isi = (v: unknown, k: Kolom) =>
        v === null || v === undefined
          ? null
          : k.tipe === "rp" || k.tipe === "angka" || k.tipe === "persen"
            ? Number(v)
            : k.tipe === "tgl"
              ? new Date(String(v) + "T00:00:00Z")
              : k.tipe === "waktu"
                ? tampil(v, k)
                : tampil(v, k);
      if (lap.kartu)
        for (const k of lap.kolom)
          ws.addRow([k.label, Number(baris[0]?.[k.k] ?? 0)]);
      else for (const r of baris) ws.addRow(kol.map((k) => isi(r[k.k], k)));
      if (adaTotal) {
        const t = ws.addRow(
          kol.map((k, i) =>
            i === 0
              ? "Total"
              : k.total && (k.tipe === "rp" || k.tipe === "angka")
                ? total(k)
                : null,
          ),
        );
        t.font = { bold: true };
      }
      kol.forEach((k, i) => {
        const c = ws.getColumn(i + 1);
        c.width =
          k.tipe === "rp"
            ? 16
            : k.k === "item" || k.k === "keterangan"
              ? 40
              : 14;
        if (k.tipe === "rp" || lap.kartu)
          c.numFmt = '"Rp" #,##0;("Rp" #,##0);"Rp -"';
        if (k.tipe === "tgl") c.numFmt = "dd mmm yyyy";
      });
      const blob = new Blob([await wb.xlsx.writeBuffer()], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${lap.judul} ${p.namaTempat} ${p.dari}_${p.sampai}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } finally {
      setBusy(false);
    }
  };

  const pratinjauPdf = async () => {
    if (pdfBusy) return;
    setPdfBusy(true);
    setPdfError("");
    try {
      const { buatLaporanPenjualanPdf } = await import(
        "@/lib/laporan-penjualan-pdf"
      );
      let logo: string | undefined;
      try {
        logo = (await gambar("/brand/logo-192.png")).url;
      } catch {
        /* laporan tetap dapat dibuat tanpa logo */
      }
      const doc = await buatLaporanPenjualanPdf({
        rows: baris,
        outlet: p.namaTempat,
        dari: p.dari,
        sampai: p.sampai,
        simulasi: p.sim,
        logo,
      });
      setPreview({ doc, url: URL.createObjectURL(doc.output("blob")) });
    } catch (e) {
      setPdfError(e instanceof Error ? e.message : "Gagal menyiapkan PDF.");
    } finally {
      setPdfBusy(false);
    }
  };
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <PenandaMemuat aktif={pindahMemuat} />
      <div className="flex flex-wrap items-start gap-2">
        <div className="mr-auto">
          <Link
            href={`/laporan-pos?tab=${lap.tab}`}
            className="text-sm text-matur-700"
          >
            ← Laporan
          </Link>
          <h1 className="text-2xl font-bold">{lap.judul}</h1>
          <p className="text-sm text-stone-500">
            {p.namaTempat} {periode && `· ${periode}`}{" "}
            {p.sim && <b className="text-violet-700">· SIMULASI</b>}
          </p>
        </div>
        {p.jenis === "transaksi" && (
          <button
            disabled={p.belumLengkap || pdfBusy || !baris.length || !!p.err}
            onClick={pratinjauPdf}
            className="rounded-xl bg-kopi-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
          >
            {pdfBusy ? <><Spinner /> Menyiapkan PDF…</> : "Preview / Unduh PDF"}
          </button>
        )}
        <button
          disabled={p.belumLengkap || busy || !p.rows.length}
          onClick={unduh}
          className="rounded-xl border border-green-600 bg-white px-3 py-2 text-sm font-semibold text-green-700 disabled:opacity-40"
        >
          {busy ? <><Spinner /> Menyiapkan…</> : "⬇ Excel"}
        </button>
        <button
          disabled={p.belumLengkap}
          onClick={() => window.print()}
          className="rounded-xl border px-3 py-2 text-sm font-semibold print:hidden"
        >
          🖨 Cetak
        </button>
      </div>

      {pdfError && (
        <p
          role="alert"
          className="rounded-xl bg-red-50 p-3 text-sm text-red-700"
        >
          {pdfError}
        </p>
      )}
      {!!p.imporTanpaRincian && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {p.imporTanpaRincian} transaksi berasal dari dokumen historis. Omzet
          dan pembayaran sudah masuk; rincian jumlah/harga per produk, HPP,
          laba, titipan, dan pemakaian stok belum dapat dihitung lengkap dari
          dokumen tersebut.
        </p>
      )}
      {preview && (
        <Modal
          title="Preview PDF Penjualan"
          scrollable
          mobileSheet
          wide
          onClose={() => setPreview(null)}
        >
          <p className="mb-3 text-sm text-stone-500">
            {p.namaTempat} · {periode} · {baris.length} transaksi dalam PDF.
            Pratinjau tabel menampilkan maksimal 100 baris; PDF memuat semuanya.
            PDF mengikuti pencarian dan urutan tabel saat ini. Kertas A3
            landscape agar seluruh kolom terbaca.
          </p>
          <div className="mb-3 flex flex-wrap gap-3 rounded-xl bg-matur-50 p-3 text-sm font-semibold">
            <span>MATOER · {p.namaTempat}</span>
            <span>{totalPenjualan(baris).qty} item lunas</span>
            <span>Total lunas {formatRupiah(totalPenjualan(baris).total)}</span>
          </div>
          <p className="mb-2 text-xs text-stone-500">
            Geser tabel ke kanan untuk melihat seluruh kolom. Buka / Cetak
            menampilkan berkas PDF.
          </p>
          <div
            className="max-h-[50vh] overflow-auto rounded-xl border border-matur-200"
            tabIndex={0}
            role="region"
            aria-label="Pratinjau isi PDF penjualan"
          >
            <table className="min-w-[2200px] text-left text-xs">
              <thead className="sticky top-0 bg-kopi-900 text-white">
                <tr>
                  {KOLOM_PENJUALAN.map((k) => (
                    <th key={k} className="p-2">
                      {k}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {baris.slice(0, 100).map((r, i) => (
                  <tr
                    key={i}
                    className="border-t border-matur-100 odd:bg-matur-50/40"
                  >
                    {barisPenjualanPdf(r).map((v, j) => (
                      <td
                        key={j}
                        className={`p-2 align-top ${j === 5 ? "min-w-64" : ""}`}
                      >
                        {v}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <button
              onClick={() => setPreview(null)}
              className="rounded-xl border px-4 py-2"
            >
              Tutup
            </button>
            <a
              href={preview.url}
              target="_blank"
              rel="noreferrer"
              className="rounded-xl border px-4 py-2"
            >
              Buka / Cetak
            </a>
            <button
              onClick={() =>
                unduhPdf(
                  preview.doc,
                  `Penjualan ${p.namaTempat} ${p.dari}_${p.sampai}`,
                )
              }
              className="rounded-xl bg-kopi-900 px-4 py-2 text-white"
            >
              Unduh PDF
            </button>
          </div>
        </Modal>
      )}
      <section className="space-y-3 rounded-2xl border border-matur-200 bg-white p-3 print:hidden">
        <div className="flex flex-wrap items-end gap-2">
          {lap.lingkup !== "gudang" && (
            <label className="flex min-h-10 items-center gap-2 text-xs text-stone-600">
              <input
                type="checkbox"
                checked={!!p.sertakanTersembunyi}
                onChange={(e) =>
                  buka({ sertakan: e.target.checked ? "1" : null })
                }
                className="size-4 accent-orange-600"
              />
              Sertakan outlet yang disembunyikan
            </label>
          )}
          {(p.outlets.length > 0 || p.bisaGudang) && (
            <label className="text-xs font-semibold text-stone-600">
              {lap.lingkup === "outlet" ? "Outlet" : "Lokasi"}
              <select
                value={p.pilihan}
                onChange={(e) => buka({ outlet: e.target.value })}
                className="mt-1 block rounded-lg border px-3 py-2 text-sm font-normal"
              >
                {p.bisaGudang && (
                  <option value="gudang">🏭 Gudang Pusat</option>
                )}
                {p.outlets.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.nama}
                  </option>
                ))}
              </select>
            </label>
          )}
          {lap.bahan && (
            <label className="text-xs font-semibold text-stone-600">
              Bahan {lap.bahan === "wajib" && "*"}
              <select
                value={p.bahanId ?? ""}
                onChange={(e) => buka({ bahan: e.target.value || null })}
                className="mt-1 block max-w-64 rounded-lg border px-3 py-2 text-sm font-normal"
              >
                <option value="">
                  {lap.bahan === "wajib" ? "— pilih bahan —" : "Semua bahan"}
                </option>
                {p.bahan.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.nama} ({b.satuan_pakai})
                  </option>
                ))}
              </select>
            </label>
          )}
          {lap.tanggal !== "tidak" && (
            <>
              {lap.tanggal === "rentang" && (
                <label className="text-xs font-semibold text-stone-600">
                  Dari
                  <input
                    type="date"
                    value={dari}
                    max={sampai}
                    onChange={(e) => setDari(e.target.value)}
                    className="mt-1 block rounded-lg border px-3 py-2 text-sm font-normal"
                  />
                </label>
              )}
              <label className="text-xs font-semibold text-stone-600">
                {lap.tanggal === "per" ? "Per tanggal" : "Sampai"}
                <input
                  type="date"
                  value={sampai}
                  min={lap.tanggal === "rentang" ? dari : undefined}
                  onChange={(e) => setSampai(e.target.value)}
                  className="mt-1 block rounded-lg border px-3 py-2 text-sm font-normal"
                />
              </label>
              <button
                onClick={() =>
                  buka({ dari: lap.tanggal === "per" ? sampai : dari, sampai })
                }
                className="rounded-lg bg-kopi-900 px-4 py-2 text-sm font-semibold text-white"
              >
                Terapkan
              </button>
            </>
          )}
          {p.bolehSim && (
            <label className="ml-auto flex items-center gap-1.5 text-sm">
              <input
                type="checkbox"
                checked={p.sim}
                onChange={(e) => buka({ sim: e.target.checked ? "1" : null })}
                className="accent-violet-600"
              />
              Simulasi
            </label>
          )}
        </div>
        {lap.tanggal !== "tidak" && (
          <div className="flex flex-wrap gap-1.5">
            {PRESET.filter(
              ([k]) =>
                lap.tanggal === "rentang" ||
                ["hari_ini", "kemarin"].includes(k),
            ).map(([k, l]) => (
              <button
                key={k}
                onClick={() => preset(k)}
                className={`rounded-full px-3 py-1 text-xs font-semibold ${presetAktif === k ? "bg-violet-600 text-white" : "bg-violet-50 text-violet-700 hover:bg-violet-100"}`}
              >
                {l}
              </button>
            ))}
            {lap.tanggal === "per" &&
              [["akhir_bulan_lalu", "Akhir bulan lalu"]].map(([k, l]) => (
                <button
                  key={k}
                  onClick={() =>
                    buka({
                      sampai: rentangPreset("bulan_lalu", p.hariIni)[1],
                      dari: rentangPreset("bulan_lalu", p.hariIni)[1],
                    })
                  }
                  className="rounded-full bg-violet-50 px-3 py-1 text-xs font-semibold text-violet-700 hover:bg-violet-100"
                >
                  {l}
                </button>
              ))}
          </div>
        )}
      </section>

      {p.err && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {p.err}
        </p>
      )}
      {lap.bahan === "wajib" && !p.bahanId && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Pilih bahan untuk melihat kartu stoknya.
        </p>
      )}

      {lap.kartu && baris[0] && (
        <section className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {lap.kolom.map((k, i) => (
            <div
              key={k.k}
              className="rounded-2xl border border-matur-200 bg-white p-3"
            >
              <p className="text-xs text-stone-500">{k.label}</p>
              <p
                className="text-lg font-bold tabular-nums"
                style={{ color: i < 8 ? WARNA[i % WARNA.length] : undefined }}
              >
                {tampil(baris[0][k.k], k)}
              </p>
            </div>
          ))}
        </section>
      )}

      {lap.grafik && baris.length > 0 && (
        <section className="h-64 rounded-2xl border border-matur-200 bg-white p-3 print:hidden">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={baris.map((r) => ({
                x: tampil(
                  r[lap.grafik!.x],
                  lap.kolom.find((k) => k.k === lap.grafik!.x)!,
                ),
                y: Number(r[lap.grafik!.y]) || 0,
              }))}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="x"
                tick={{ fontSize: 11 }}
                interval="preserveStartEnd"
              />
              <YAxis
                tick={{ fontSize: 11 }}
                tickFormatter={(v) =>
                  v >= 1e6
                    ? `${(v / 1e6).toFixed(1)}jt`
                    : v >= 1e3
                      ? `${Math.round(v / 1e3)}rb`
                      : String(v)
                }
                width={48}
              />
              <Tooltip formatter={(v) => formatRupiah(Number(v))} />
              <Bar dataKey="y" fill="#7c3aed" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </section>
      )}

      {p.belumLengkap && (
        <p className="hidden print:block">
          Rincian belum dimuat lengkap. Muat seluruh data sebelum mencetak
          laporan.
        </p>
      )}
      {!lap.kartu && (
        <section
          className={`rounded-2xl border border-matur-200 bg-white p-3 ${p.belumLengkap ? "print:hidden" : ""}`}
        >
          <div className="mb-2 flex flex-wrap items-center gap-2 print:hidden">
            <input
              disabled={p.belumLengkap}
              value={cari}
              onChange={(e) => (setHalaman(0), setCari(e.target.value))}
              placeholder="🔍 Cari di laporan…"
              className="min-w-48 flex-1 rounded-lg border px-3 py-2 text-sm"
            />
            {isTrx && (
              <>
                <select
                  disabled={p.belumLengkap}
                  value={fMetode}
                  onChange={(e) => (setHalaman(0), setFMetode(e.target.value))}
                  aria-label="Filter metode bayar"
                  className="rounded-lg border px-2 py-2 text-sm"
                >
                  <option value="">Semua metode bayar</option>
                  {pilihanMetode.map((m) => (
                    <option key={m} value={m}>
                      {LABEL[m] ?? m}
                    </option>
                  ))}
                </select>
                <select
                  disabled={p.belumLengkap}
                  value={fKategori}
                  onChange={(e) => (
                    setHalaman(0),
                    setFKategori(e.target.value)
                  )}
                  aria-label="Filter kategori menu"
                  className="rounded-lg border px-2 py-2 text-sm"
                >
                  <option value="">Semua kategori menu</option>
                  {pilihanKategori.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
                {p.bisaKoreksi && (
                  <button
                    type="button"
                    onClick={() => setSampah(!sampah)}
                    disabled={p.belumLengkap}
                    aria-pressed={sampah}
                    className={`rounded-lg border px-3 py-2 text-sm font-semibold ${sampah ? "border-red-300 bg-red-50 text-red-700" : "text-stone-600 hover:bg-stone-50"}`}
                  >
                    🗑 Tempat sampah{jumlahSampah ? ` (${jumlahSampah})` : ""}
                  </button>
                )}
              </>
            )}
            <span className="text-xs text-stone-500">{baris.length} baris</span>
          </div>
          {pesanAksi && (
            <p
              role="status"
              className={`mb-2 rounded-lg px-3 py-2 text-sm ${pesanAksi.error ? "bg-red-50 text-red-700" : "bg-green-50 text-green-800"}`}
            >
              {pesanAksi.error ?? pesanAksi.ok}
            </p>
          )}
          {isTrx && sampah && (
            <p className="mb-2 rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-600">
              Transaksi di tempat sampah tidak dihitung di omzet, kas, dan
              laporan. Tekan ♻️ Pulihkan untuk mengembalikan.
            </p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#C5E0B3]/40 text-left text-xs text-stone-600">
                <tr>
                  {lap.kolom.map((k) => (
                    <th
                      key={k.k}
                      onClick={() =>
                        !p.belumLengkap &&
                        setUrut(
                          urut?.k === k.k
                            ? { k: k.k, naik: !urut.naik }
                            : {
                                k: k.k,
                                naik: !(k.tipe === "rp" || k.tipe === "angka"),
                              },
                        )
                      }
                      className={`cursor-pointer whitespace-nowrap px-2 py-2 font-semibold ${k.tipe === "rp" || k.tipe === "angka" || k.tipe === "persen" ? "text-right" : ""}`}
                    >
                      {k.label}
                      {urut?.k === k.k ? (urut.naik ? " ▲" : " ▼") : ""}
                    </th>
                  ))}
                  {isTrx && p.bisaKoreksi && (
                    <th className="px-2 py-2 text-right font-semibold print:hidden">
                      Aksi
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {tampilan.map((r, i) => (
                  <tr
                    key={i}
                    className="border-t border-stone-100 hover:bg-matur-50/50"
                  >
                    {lap.kolom.map((k) => (
                      <td
                        key={k.k}
                        className={`px-2 py-1.5 ${k.tipe === "rp" || k.tipe === "angka" || k.tipe === "persen" ? "text-right tabular-nums" : ""} ${k.k === "item" || k.k === "keterangan" ? "min-w-48" : "whitespace-nowrap"} ${k.k === "status" && (r[k.k] === "habis" || r[k.k] === "void") ? "font-semibold text-red-600" : k.k === "status" && r[k.k] === "menipis" ? "font-semibold text-amber-600" : ""}`}
                      >
                        {tampil(r[k.k], k)}
                      </td>
                    ))}
                    {isTrx && p.bisaKoreksi && (
                      <td className="whitespace-nowrap px-2 py-1 text-right print:hidden">
                        {r.status === "dihapus" ? (
                          <button
                            type="button"
                            disabled={aksiBusy || !r.id}
                            onClick={async () =>
                              (await tanya(
                                `Pulihkan transaksi #${r.nomor}? Transaksi kembali dihitung di omzet, kas, dan stok.`,
                                { ya: "Ya, pulihkan", bahaya: false },
                              )) &&
                              jalankanAksi(() =>
                                pulihkanTransaksi(String(r.id)),
                              )
                            }
                            className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40"
                          >
                            ♻️ Pulihkan
                          </button>
                        ) : r.status === "lunas" && !r.nomor_sumber ? (
                          <span className="inline-flex gap-1">
                            <button
                              type="button"
                              disabled={aksiBusy || !r.id}
                              onClick={() => (
                                setPesanAksi(null),
                                setKoreksi(r)
                              )}
                              title="Koreksi kanal / metode bayar"
                              aria-label={`Koreksi transaksi ${r.nomor}`}
                              className="grid size-8 place-items-center rounded-lg text-stone-500 hover:bg-matur-50 hover:text-kopi-900 disabled:opacity-40"
                            >
                              ✏️
                            </button>
                            <button
                              type="button"
                              disabled={aksiBusy || !r.id}
                              title="Hapus (pindah ke tempat sampah)"
                              aria-label={`Hapus transaksi ${r.nomor}`}
                              onClick={async () => {
                                const alasan = await minta(
                                  `Hapus transaksi #${r.nomor} (${formatRupiah(Number(r.total))})? Transaksi pindah ke tempat sampah dan bisa dipulihkan. Tulis alasannya:`,
                                  {
                                    judul: "Hapus transaksi",
                                    ya: "Ya, hapus",
                                    bahaya: true,
                                    placeholder: "mis. tes print / input dobel",
                                  },
                                );
                                if (alasan)
                                  jalankanAksi(() =>
                                    hapusTransaksi(String(r.id), alasan),
                                  );
                              }}
                              className="grid size-8 place-items-center rounded-lg text-stone-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                            >
                              🗑
                            </button>
                          </span>
                        ) : null}
                      </td>
                    )}
                  </tr>
                ))}
                {baris.length === 0 && (
                  <tr>
                    <td
                      colSpan={
                        lap.kolom.length + (isTrx && p.bisaKoreksi ? 1 : 0)
                      }
                      className="py-8 text-center text-stone-500"
                    >
                      Tidak ada data pada periode ini.
                    </td>
                  </tr>
                )}
              </tbody>
              {!p.belumLengkap && adaTotal && baris.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-stone-300 bg-stone-50 font-bold">
                    {lap.kolom.map((k, i) => (
                      <td
                        key={k.k}
                        className={`px-2 py-2 ${k.tipe === "rp" || k.tipe === "angka" ? "text-right tabular-nums" : ""}`}
                      >
                        {i === 0
                          ? "Total"
                          : k.total && (k.tipe === "rp" || k.tipe === "angka")
                            ? tampil(total(k), k)
                            : ""}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          {baris.length > 100 && (
            <nav
              aria-label="Halaman rincian laporan"
              className="mt-3 flex items-center justify-between gap-3 text-sm print:hidden"
            >
              <button
                disabled={halamanAman === 0}
                onClick={() => setHalaman(halamanAman - 1)}
                className="rounded-lg border px-3 py-2 disabled:opacity-40"
              >
                ← Sebelumnya
              </button>
              <span>
                {halamanAman * 100 + 1}–
                {Math.min((halamanAman + 1) * 100, baris.length)} dari{" "}
                {baris.length} baris{p.belumLengkap ? " dimuat" : ""}
              </span>
              <button
                disabled={(halamanAman + 1) * 100 >= baris.length}
                onClick={() => setHalaman(halamanAman + 1)}
                className="rounded-lg border px-3 py-2 disabled:opacity-40"
              >
                Berikutnya →
              </button>
            </nav>
          )}
        </section>
      )}
      {koreksi && (
        <KoreksiTrx
          r={koreksi}
          busy={aksiBusy}
          pesan={pesanAksi}
          onBatal={() => setKoreksi(null)}
          onSimpan={(d) =>
            jalankanAksi(() => koreksiTransaksi(String(koreksi.id), d))
          }
        />
      )}
    </div>
  );
}

const KANAL_KOREKSI = [
  "langsung",
  "gofood",
  "grabfood",
  "shopeefood",
  "tiktok",
  "ruma_app",
  "tumbler",
];
const METODE_KOREKSI = [
  "tunai",
  "qris",
  "debit",
  "transfer",
  "gofood",
  "grabfood",
  "shopeefood",
  "shopeepay",
  "tiktok",
];

function KoreksiTrx({
  r,
  busy,
  pesan,
  onBatal,
  onSimpan,
}: {
  r: Row;
  busy: boolean;
  pesan: { error?: string } | null;
  onBatal: () => void;
  onSimpan: (d: {
    kanal: string | null;
    metode: string | null;
    alasan: string;
  }) => void;
}) {
  const kanalAwal = String(r.kanal ?? "");
  const metodeAwal = String(r.metode ?? "");
  const satuBayar = !!metodeAwal && !metodeAwal.includes(" + ");
  const [kanal, setKanal] = useState(kanalAwal);
  const [metode, setMetode] = useState(metodeAwal);
  const [alasan, setAlasan] = useState("");
  const berubah = kanal !== kanalAwal || (satuBayar && metode !== metodeAwal);
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
      onClick={(e) => e.target === e.currentTarget && onBatal()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Koreksi transaksi"
        className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl"
      >
        <p className="text-lg font-bold text-kopi-900">
          ✏️ Koreksi transaksi #{String(r.nomor)}
        </p>
        <p className="mb-4 text-sm text-stone-500">
          {formatRupiah(Number(r.total))} · {String(r.item ?? "")}
        </p>
        <label className="mb-3 block text-xs font-semibold text-stone-500">
          Kanal penjualan
          <select
            value={kanal}
            onChange={(e) => setKanal(e.target.value)}
            className="mt-1 block w-full rounded-xl border px-3 py-2.5 text-sm text-kopi-900"
          >
            {KANAL_KOREKSI.map((k) => (
              <option key={k} value={k}>
                {LABEL[k] ?? k}
              </option>
            ))}
          </select>
        </label>
        <label className="mb-3 block text-xs font-semibold text-stone-500">
          Metode bayar
          <select
            value={metode}
            disabled={!satuBayar}
            onChange={(e) => setMetode(e.target.value)}
            className="mt-1 block w-full rounded-xl border px-3 py-2.5 text-sm text-kopi-900 disabled:bg-stone-50"
          >
            {!satuBayar && (
              <option value={metodeAwal}>
                {metodeAwal || "-"} (split, tidak bisa diubah)
              </option>
            )}
            {satuBayar &&
              METODE_KOREKSI.map((k) => (
                <option key={k} value={k}>
                  {LABEL[k] ?? k}
                </option>
              ))}
          </select>
        </label>
        <label className="mb-3 block text-xs font-semibold text-stone-500">
          Alasan koreksi (wajib)
          <input
            value={alasan}
            onChange={(e) => setAlasan(e.target.value)}
            maxLength={300}
            placeholder="mis. salah pilih kanal Ruma App"
            className="mt-1 block w-full rounded-xl border px-3 py-2.5 text-sm text-kopi-900"
          />
        </label>
        <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Kas shift (tunai seharusnya) ikut menyesuaikan bila metode tunai
          diubah. Riwayat koreksi tercatat di log.
        </p>
        {pesan?.error && (
          <p
            role="alert"
            className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700"
          >
            {pesan.error}
          </p>
        )}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onBatal}
            className="flex-1 rounded-xl border py-3 text-sm font-semibold text-stone-600"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={busy || !berubah || alasan.trim().length < 3}
            onClick={() =>
              onSimpan({
                kanal: kanal !== kanalAwal ? kanal : null,
                metode: satuBayar && metode !== metodeAwal ? metode : null,
                alasan: alasan.trim(),
              })
            }
            className="flex-1 rounded-xl bg-matur-500 py-3 text-sm font-bold text-white disabled:opacity-40"
          >
            {busy ? <><Spinner /> Menyimpan…</> : "💾 Simpan koreksi"}
          </button>
        </div>
      </div>
    </div>
  );
}
