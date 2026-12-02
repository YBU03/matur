"use client";
import { useState } from "react";
import { ambilAnalisis } from "./actions";
import { akhirBulan, hariJakarta } from "@/lib/komparasi-periode";
import {
  hariPenjualan,
  metrikPenjualan,
  selisihPenjualan,
  type AnalisisPenjualan,
  type FilterPenjualan,
} from "@/lib/analisis-penjualan";
import { formatRupiah } from "@/lib/format";
import {
  uraianFilter,
  type PaketAnalisis,
} from "@/lib/analisis-penjualan-export";
const cls = "rounded-xl border border-amber-200 bg-white px-3 py-2";
export function AnalisisView({
  awal,
  awalData,
  awalError,
  terkunci,
}: {
  awal: FilterPenjualan;
  awalData?: AnalisisPenjualan;
  awalError?: string;
  terkunci: boolean;
}) {
  const [filter, setFilter] = useState(awal),
    [b, setB] = useState({ dari: awal.dari, sampai: awal.sampai });
  const [tab, setTab] = useState<"data" | "banding">("data");
  const [paket, setPaket] = useState<PaketAnalisis[]>(
    awalData ? [{ filter: awal, data: awalData, label: "Periode A" }] : [],
  );
  const [error, setError] = useState(awalError ?? ""),
    [busy, setBusy] = useState(false),
    [halaman, setHalaman] = useState(0);
  const outlets = paket[0]?.data.outlet ?? awalData?.outlet ?? [];
  const ubah = <K extends keyof FilterPenjualan>(k: K, v: FilterPenjualan[K]) =>
    setFilter((p) => ({ ...p, [k]: v }));
  const tampilkan = async () => {
    setBusy(true);
    setError("");
    try {
      const filters =
        tab === "banding" ? [filter, { ...filter, ...b }] : [filter];
      const hasil = await Promise.all(filters.map((p) => ambilAnalisis(p)));
      const gagal = hasil.find((r) => r.error || !r.data);
      if (gagal) throw new Error(gagal.error ?? "Data belum tersedia");
      setPaket(
        hasil.map((r, i) => ({
          filter: filters[i],
          data: r.data!,
          label: i ? "Periode B" : "Periode A",
        })),
      );
      setHalaman(0);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat data");
    } finally {
      setBusy(false);
    }
  };
  const ekspor = async (jenis: "excel" | "pdf") => {
    setBusy(true);
    setError("");
    try {
      const lengkap: PaketAnalisis[] = [];
      for (const p of paket) {
        const pertama = await ambilAnalisis(p.filter, 0, p.data.sidik);
        if (pertama.error || !pertama.data)
          throw new Error(pertama.error ?? "Data gagal dimuat");
        const baris = [...pertama.data.baris];
        for (let n = 1; baris.length < p.data.jumlah; n++) {
          const r = await ambilAnalisis(p.filter, n, p.data.sidik);
          if (r.error || !r.data || !r.data.baris.length)
            throw new Error(
              r.error ?? "Rincian belum lengkap. Tampilkan ulang data.",
            );
          baris.push(...r.data.baris);
        }
        const cek = await ambilAnalisis(p.filter, 0, p.data.sidik);
        if (cek.error) throw new Error(cek.error);
        if (
          baris.length !== p.data.jumlah ||
          new Set(baris.map((t) => t.id)).size !== baris.length
        )
          throw new Error(
            "Rincian berubah atau tidak lengkap. Tampilkan ulang data.",
          );
        lengkap.push({ ...p, data: { ...p.data, baris } });
      }
      const { eksporAnalisis } = await import(
        "@/lib/analisis-penjualan-export"
      );
      await eksporAnalisis(jenis, lengkap);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unduhan gagal");
    } finally {
      setBusy(false);
    }
  };
  const pindah = async (n: number) => {
    if (n < 0) return;
    setBusy(true);
    setError("");
    try {
      const p = paket[0];
      const r = await ambilAnalisis(p.filter, n, p.data.sidik);
      if (r.error || !r.data)
        throw new Error(r.error ?? "Halaman gagal dimuat");
      setPaket((prev) => [
        { ...prev[0], data: { ...prev[0].data, baris: r.data!.baris } },
        ...prev.slice(1),
      ]);
      setHalaman(n);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat halaman");
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="mx-auto max-w-7xl space-y-5 p-4 md:p-6">
      <div>
        <h1 className="text-2xl font-bold">Analisis & Unduhan Penjualan</h1>
        <p className="mt-1 text-sm text-stone-500">
          Telusuri transaksi lunas dan bandingkan periode sebelum–sesudah promo
          dengan hari serta jam yang sama.
        </p>
      </div>
      <div className="flex gap-2" role="tablist" aria-label="Tampilan analisis">
        {(
          [
            ["data", "Data penjualan"],
            ["banding", "Perbandingan promo"],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            role="tab"
            aria-selected={tab === v}
            disabled={busy}
            onClick={() => setTab(v)}
            className={`${cls} ${tab === v ? "bg-amber-100 font-bold" : ""}`}
          >
            {label}
          </button>
        ))}
      </div>
      <fieldset
        disabled={busy}
        className="space-y-4 rounded-2xl border border-amber-200 bg-white p-4"
      >
        <div className="grid gap-3 md:grid-cols-3">
          <label>
            Outlet
            <select
              className={`${cls} mt-1 w-full`}
              value={filter.outlet}
              disabled={terkunci}
              onChange={(e) => ubah("outlet", e.target.value)}
            >
              {!terkunci && <option value="">Semua outlet sesuai akses</option>}
              {outlets.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.nama}
                </option>
              ))}
            </select>
          </label>
          <label>
            Kanal penjualan
            <select
              className={`${cls} mt-1 w-full`}
              value={filter.kanal}
              onChange={(e) => ubah("kanal", e.target.value)}
            >
              {[
                ["", "Semua kanal"],
                ["langsung", "Kasir langsung"],
                ["ruma_app", "Ruma App"],
                ["gofood", "GoFood"],
                ["grabfood", "GrabFood"],
                ["shopeefood", "ShopeeFood"],
                ["tiktok", "TikTok"],
                ["tumbler", "Tumbler"],
              ].map(([v, n]) => (
                <option key={v} value={v}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label>
            Promo / voucher (opsional)
            <select
              className={`${cls} mt-1 w-full`}
              value={filter.promo}
              onChange={(e) => ubah("promo", e.target.value)}
            >
              <option value="">Semua transaksi</option>
              {[
                ...new Map(
                  paket
                    .flatMap((p) => p.data.promo_pilihan ?? [])
                    .map((p) => [p.id, p]),
                ).values(),
              ].map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nama}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {[
            {
              label: "Periode A",
              value: filter,
              set: (v: { dari: string; sampai: string }) =>
                setFilter((p) => ({ ...p, ...v })),
            },
            ...(tab === "banding"
              ? [{ label: "Periode B", value: b, set: setB }]
              : []),
          ].map((p) => (
            <div key={p.label} className="space-y-2 rounded-xl bg-amber-50 p-3">
              <b>{p.label}</b>
              <label className="block text-xs">
                Pilih bulan
                <input
                  aria-label={`Bulan ${p.label}`}
                  type="month"
                  className={`${cls} ml-2`}
                  value={p.value.dari.slice(0, 7)}
                  onChange={(e) => {
                    if (e.target.value)
                      p.set({
                        dari: e.target.value + "-01",
                        sampai:
                          akhirBulan(e.target.value) > hariJakarta()
                            ? hariJakarta()
                            : akhirBulan(e.target.value),
                      });
                  }}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <label>
                  Mulai
                  <input
                    aria-label={`Mulai ${p.label}`}
                    className={`${cls} block`}
                    type="date"
                    value={p.value.dari}
                    onChange={(e) =>
                      p.set({ ...p.value, dari: e.target.value })
                    }
                  />
                </label>
                <label>
                  Sampai
                  <input
                    aria-label={`Akhir ${p.label}`}
                    className={`${cls} block`}
                    type="date"
                    value={p.value.sampai}
                    onChange={(e) =>
                      p.set({ ...p.value, sampai: e.target.value })
                    }
                  />
                </label>
              </div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-3">
          {hariPenjualan.map((h, i) => (
            <label key={h} className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={filter.hari.includes(i + 1)}
                onChange={(e) =>
                  ubah(
                    "hari",
                    e.target.checked
                      ? [...filter.hari, i + 1].sort()
                      : filter.hari.filter((n) => n !== i + 1),
                  )
                }
              />
              {h}
            </label>
          ))}
          <button
            className="text-amber-700 underline"
            onClick={() => ubah("hari", [1, 2, 3, 4, 5])}
          >
            Senin–Jumat
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label>
            <input
              type="checkbox"
              checked={filter.semua_jam}
              onChange={(e) => ubah("semua_jam", e.target.checked)}
            />{" "}
            Semua jam
          </label>
          {!filter.semua_jam && (
            <>
              <label>
                Mulai WIB{" "}
                <input
                  aria-label="Jam mulai"
                  type="time"
                  className={cls}
                  value={filter.jam_mulai}
                  onChange={(e) => ubah("jam_mulai", e.target.value)}
                />
              </label>
              <label>
                Sebelum WIB{" "}
                <input
                  aria-label="Jam selesai"
                  type="time"
                  className={cls}
                  value={filter.jam_selesai}
                  onChange={(e) => ubah("jam_selesai", e.target.value)}
                />
              </label>
            </>
          )}
          <button
            onClick={() => void tampilkan()}
            className="rounded-xl bg-amber-600 px-5 py-2 font-bold text-white"
          >
            {busy ? "Memuat…" : "Tampilkan data"}
          </button>
        </div>
        <p className="text-xs text-stone-500">
          Tanggal mengikuti hari operasional mulai 03.00 WIB. Akhir jam tidak
          termasuk, misalnya 07.00–10.00 berarti sebelum pukul 10.00. Data impor
          tanpa jam dikecualikan saat memakai filter jam. Kosongkan filter promo
          untuk membandingkan seluruh penjualan sebelum dan sesudah campaign.
        </p>
      </fieldset>
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">
          {error}
        </p>
      )}
      {paket.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-stone-500">
              Hasil di bawah mengikuti filter terakhir yang ditampilkan. Ubah
              filter lalu tekan Tampilkan data.
            </p>
            <div className="flex gap-2">
              <button
                disabled={busy}
                className={cls}
                onClick={() => void ekspor("excel")}
              >
                Unduh Excel
              </button>
              <button
                disabled={busy}
                className={cls}
                onClick={() => void ekspor("pdf")}
              >
                Unduh PDF
              </button>
            </div>
          </div>
          {paket.map((p) => (
            <section
              key={p.label}
              className="rounded-2xl border border-amber-200 bg-white p-4"
            >
              <h2 className="font-bold">
                {p.label} ·{" "}
                {p.filter.outlet
                  ? p.data.outlet.find((o) => o.id === p.filter.outlet)?.nama
                  : "Semua outlet sesuai akses"}
              </h2>
              <p className="my-2 text-xs text-stone-500">
                {uraianFilter(p.filter)}
              </p>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {[
                  ["Transaksi lunas", p.data.jumlah],
                  ["Item / cup", p.data.ringkasan.qty],
                  ["Total diskon", formatRupiah(p.data.ringkasan.diskon)],
                  ["Penjualan bersih", formatRupiah(p.data.ringkasan.bersih)],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-xl bg-amber-50 p-3">
                    <p className="text-xs text-stone-500">{k}</p>
                    <b className="text-lg">{v}</b>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-xs">
                {p.data.hari} hari terpilih (termasuk hari tanpa transaksi) ·{" "}
                {p.data.tanpa_jam} transaksi impor tanpa jam dikecualikan ·{" "}
                {p.data.ringkasan.tanpa_qty} transaksi tanpa rincian jumlah
                item.
              </p>
              <details className="mt-3">
                <summary className="cursor-pointer font-semibold">
                  Tren penjualan harian
                </summary>
                <div className="mt-2 max-h-72 space-y-2 overflow-auto">
                  {p.data.harian.length === 0 ? (
                    <p>Belum ada transaksi sesuai filter.</p>
                  ) : (
                    p.data.harian.map((d) => (
                      <div
                        key={d.tanggal}
                        className="flex items-center gap-2 text-xs"
                      >
                        <span className="w-24 shrink-0">{d.tanggal}</span>
                        <div className="flex-1 rounded bg-amber-50">
                          <div
                            className="h-3 rounded bg-amber-500"
                            style={{
                              width: `${Math.max(1, (d.bersih / Math.max(1, ...p.data.harian.map((x) => x.bersih))) * 100)}%`,
                            }}
                          />
                        </div>
                        <span className="w-32 text-right">
                          {formatRupiah(d.bersih)} · {d.trx} struk
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </details>
            </section>
          ))}
          {paket.length === 2 && (
            <section className="overflow-auto rounded-2xl border bg-white p-4">
              <h2 className="mb-3 font-bold">Perbandingan A → B</h2>
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    {[
                      "Metrik",
                      "Periode A",
                      "Periode B",
                      "Selisih",
                      "Perubahan",
                    ].map((x) => (
                      <th className="p-2 text-left" key={x}>
                        {x}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(metrikPenjualan(paket[0].data)).map(
                    ([k, a]) => {
                      const bv = metrikPenjualan(paket[1].data)[
                        k as keyof ReturnType<typeof metrikPenjualan>
                      ];
                      const d = selisihPenjualan(a, bv);
                      const fmt = (v: number) =>
                        v.toLocaleString("id-ID", { maximumFractionDigits: 2 });
                      return (
                        <tr key={k} className="border-t">
                          <th className="p-2 text-left font-normal">{k}</th>
                          <td>{fmt(a)}</td>
                          <td>{fmt(bv)}</td>
                          <td>{fmt(d.nominal)}</td>
                          <td>
                            {d.persen === null
                              ? "Basis A nol"
                              : fmt(d.persen) + "%"}
                          </td>
                        </tr>
                      );
                    },
                  )}
                </tbody>
              </table>
              <p className="mt-3 text-xs text-stone-500">
                Periode dengan jumlah hari berbeda dibandingkan juga melalui
                rata-rata per hari. Perubahan penjualan tidak membuktikan bahwa
                promo menjadi satu-satunya penyebab.
              </p>
            </section>
          )}
          <section className="overflow-auto rounded-2xl border bg-white p-4">
            <h2 className="font-bold">Rincian transaksi · Periode A</h2>
            <table className="my-3 w-full text-sm">
              <thead>
                <tr>
                  {[
                    "Waktu / struk",
                    "Outlet / kanal",
                    "Menu / jumlah",
                    "Kotor",
                    "Diskon",
                    "Total bayar",
                    "Promo / voucher",
                  ].map((x) => (
                    <th key={x} className="p-2 text-left">
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {paket[0].data.baris.map((t) => (
                  <tr key={t.id} className="border-t">
                    <td className="p-2">
                      {t.tanpa_jam
                        ? t.tanggal + " · tanpa jam"
                        : new Date(t.waktu).toLocaleString("id-ID", {
                            timeZone: "Asia/Jakarta",
                          })}
                      <br />#{t.nomor}
                    </td>
                    <td>
                      {t.outlet}
                      <br />
                      {t.kanal}
                    </td>
                    <td className="max-w-xs p-2">
                      {t.item ?? "Rincian tidak tersedia"}
                      <br />
                      {t.qty ?? "Jumlah tidak tersedia"}
                    </td>
                    <td>{formatRupiah(t.kotor)}</td>
                    <td>{formatRupiah(t.diskon)}</td>
                    <td className="font-bold">{formatRupiah(t.bersih)}</td>
                    <td>
                      {t.promo ?? "Tanpa promo"}
                      <br />
                      {formatRupiah(t.diskon_promo)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {paket[0].data.jumlah === 0 && (
              <p>Tidak ada transaksi sesuai filter.</p>
            )}
            <div className="flex items-center gap-3">
              <button
                className={cls}
                disabled={busy || halaman === 0}
                onClick={() => void pindah(halaman - 1)}
              >
                Sebelumnya
              </button>
              <span>
                Halaman {halaman + 1} · {paket[0].data.jumlah} transaksi
              </span>
              <button
                className={cls}
                disabled={busy || (halaman + 1) * 500 >= paket[0].data.jumlah}
                onClick={() => void pindah(halaman + 1)}
              >
                Berikutnya
              </button>
            </div>
            <p className="mt-2 text-xs text-stone-500">
              Unduhan selalu mencakup semua halaman sesuai filter, termasuk
              periode B saat perbandingan telah ditampilkan.
            </p>
          </section>
        </>
      )}
    </main>
  );
}
