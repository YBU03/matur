"use client";
import Link from "next/link";
import { Spinner } from "@/components/memuat";
import { useState } from "react";
import dynamic from "next/dynamic";
import {
  BarChart3,
  CalendarDays,
  FileSpreadsheet,
  FileText,
  Filter,
  Info,
  LoaderCircle,
  Percent,
  Receipt,
  ShoppingBag,
  TrendingUp,
  TrendingDown,
  Wallet,
} from "lucide-react";
import { angkaVisual, tanggalVisual } from "@/lib/analisis-penjualan-visual";
import {
  akhirEfektif,
  benturanPeriode,
  mingguPembanding,
  samakanHariLengkap,
  durasiCampaign,
} from "@/lib/analisis-periode";
import { RincianCampaign } from "./rincian-campaign";
import { KonteksAnalisis } from "./konteks";
import { outletAnalisis, kolomPeriode } from "@/lib/analisis-konteks";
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
import { pesanGalat } from "@/lib/pesan-galat";
import {
  uraianFilter,
  type PaketAnalisis,
} from "@/lib/analisis-penjualan-export";
const cls =
  "min-w-0 rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm text-stone-700 outline-none transition focus:border-amber-400 focus:ring-2 focus:ring-amber-100 disabled:opacity-50";
const GrafikPenjualan = dynamic(
  () => import("./grafik").then((m) => m.GrafikPenjualan),
  { ssr: false, loading: () => <GrafikLoading /> },
);
const GrafikPerbandingan = dynamic(
  () => import("./grafik").then((m) => m.GrafikPerbandingan),
  { ssr: false, loading: () => <GrafikLoading /> },
);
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
  const [tab, setTab] = useState<"data" | "banding">("data");
  const [draft, setDraft] = useState({ data: awal, banding: { ...awal } });
  const filter = draft[tab];
  const setFilter = (fn: (p: FilterPenjualan) => FilterPenjualan) =>
    setDraft((prev) => ({ ...prev, [tab]: fn(prev[tab]) }));
  const [b, setB] = useState({ dari: awal.dari, sampai: awal.sampai });
  const [mode, setMode] = useState<"periode" | "campaign">("periode");
  const [pilihanRincian, setPilihanRincian] = useState<{
    data: 0 | 1;
    banding: 0 | 1;
  }>({ data: 0, banding: 0 });
  const rincian = pilihanRincian[tab];
  const setRincian = (n: 0 | 1) =>
    setPilihanRincian((p) => ({ ...p, [tab]: n }));
  const [barisLokal, setBarisLokal] = useState({ data: 0, banding: 0 });
  const [pilihanCampaign, setPilihanCampaign] = useState(
    awalData?.promo_pilihan ?? [],
  );
  const ids = filter.campaign_ids ?? [];
  const terpilih = pilihanCampaign.filter((p) => ids.includes(p.id));
  const campaign =
    (terpilih.length > 2
      ? `${terpilih.length} campaign`
      : terpilih.map((p) => p.nama).join(", ")) || "Semua campaign";
  const periodeError =
    tab === "banding" && mode === "campaign" ? benturanPeriode(filter, b) : "";
  const aturRentang = (p: {
    a: { dari: string; sampai: string };
    b: { dari: string; sampai: string };
  }) => {
    setFilter((f) => ({ ...f, ...p.a }));
    setB(p.b);
    setError("");
  };
  const saranCampaign = (id?: string) => {
    const p = id
      ? pilihanCampaign.find((p) => p.id === id)
      : terpilih.length === 1
        ? terpilih[0]
        : undefined;
    if (!p?.mulai || !p.selesai) {
      setError(
        "Pilih satu campaign untuk saran durasi. Untuk gabungan, gunakan tanggal kustom atau tombol Pakai periode pada campaign acuan.",
      );
      return;
    }
    try {
      const r = durasiCampaign(p.mulai, p.selesai);
      aturRentang(r);
      setFilter((f) => ({
        ...f,
        ...r.a,
        hari: p.hari?.length ? p.hari : f.hari,
        ...(p.slot?.length === 1
          ? {
              semua_jam: false,
              jam_mulai: p.slot[0].mulai.slice(0, 5),
              jam_selesai: p.slot[0].selesai.slice(0, 5),
            }
          : {}),
        kanal: p.kanal_ids?.length === 1 ? p.kanal_ids[0] : "",
        outlet:
          !terkunci && p.outlet_ids?.length === 1 ? p.outlet_ids[0] : f.outlet,
      }));
    } catch (e) {
      setError(pesanGalat(e, "Periode tidak valid"));
    }
  };
  const [hasilTab, setHasilTab] = useState<{
    data: PaketAnalisis[];
    banding: PaketAnalisis[];
  }>({
    data: awalData
      ? [{ filter: awal, data: awalData, label: "Data penjualan" }]
      : [],
    banding: [],
  });
  const paket = hasilTab[tab];
  const setPaket = (
    v: PaketAnalisis[] | ((p: PaketAnalisis[]) => PaketAnalisis[]),
  ) =>
    setHasilTab((prev) => ({
      ...prev,
      [tab]: typeof v === "function" ? v(prev[tab]) : v,
    }));
  const [error, setError] = useState(awalError ?? ""),
    [busy, setBusy] = useState(false),
    [halamanTab, setHalamanTab] = useState({ data: 0, banding: 0 });
  const halaman = halamanTab[tab];
  const setHalaman = (n: number) =>
    setHalamanTab((prev) => ({ ...prev, [tab]: n }));
  const outlets = paket[0]?.data.outlet ?? awalData?.outlet ?? [];
  const ubah = <K extends keyof FilterPenjualan>(k: K, v: FilterPenjualan[K]) =>
    setFilter((p) => ({ ...p, [k]: v }));
  const tampilkan = async () => {
    setBusy(true);
    setError("");
    try {
      if (periodeError) throw new Error(periodeError);
      const filters =
        tab === "banding"
          ? [filter, { ...filter, ...b }].map((p) =>
              mode === "campaign"
                ? { ...p, promo: "", hanya_campaign: false }
                : p,
            )
          : [filter];
      const hasil = await Promise.all(filters.map((p) => ambilAnalisis(p)));
      const gagal = hasil.find((r) => r.error || !r.data);
      if (gagal) throw new Error(gagal.error ?? "Data belum tersedia");
      setPilihanCampaign((prev) => [
        ...new Map(
          [...prev, ...hasil.flatMap((r) => r.data?.promo_pilihan ?? [])].map(
            (p) => [p.id, p],
          ),
        ).values(),
      ]);
      setPaket(
        hasil.map((r, i) => ({
          filter: filters[i],
          data: r.data!,
          label:
            tab === "data"
              ? "Data penjualan"
              : mode === "campaign"
                ? `${i ? "Sesudah promo berjalan" : "Sebelum promo"}${campaign ? " - " + campaign : ""}`
                : i
                  ? "Periode B"
                  : "Periode A",
        })),
      );
      setHalaman(0);
      setRincian(0);
      setBarisLokal((prev) => ({ ...prev, [tab]: 0 }));
    } catch (e) {
      setError(pesanGalat(e, "Gagal memuat data"));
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
      setError(pesanGalat(e, "Unduhan gagal"));
    } finally {
      setBusy(false);
    }
  };
  const pindah = async (n: number) => {
    if (n < 0) return;
    setBusy(true);
    setError("");
    try {
      const p = paket[rincian];
      const r = await ambilAnalisis(p.filter, n, p.data.sidik);
      if (r.error || !r.data)
        throw new Error(r.error ?? "Halaman gagal dimuat");
      setPaket((prev) =>
        prev.map((p, i) =>
          i === rincian
            ? { ...p, data: { ...p.data, baris: r.data!.baris } }
            : p,
        ),
      );
      setHalaman(n);
      return true;
    } catch (e) {
      setError(pesanGalat(e, "Gagal memuat halaman"));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return (
    <main
      className="mx-auto min-w-0 max-w-7xl space-y-5 p-2 accent-amber-500 sm:p-4 md:space-y-6 md:p-6"
      aria-busy={busy}
    >
      <header className="relative overflow-hidden rounded-3xl bg-[#302016] p-5 text-white sm:p-7">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-24 size-72 rounded-full bg-amber-500/15 blur-3xl"
        />
        <div className="relative flex items-start justify-between gap-4">
          <div>
            <p className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-amber-300">
              <span className="size-1.5 rounded-full bg-amber-400" />
              Matoer · Wawasan penjualan
            </p>
            <h1 className="text-xl font-bold tracking-tight sm:text-3xl">
              Analisis & Unduhan Penjualan
            </h1>
            <Link href="/analisis-penjualan/menu-jam" className="mt-3 inline-flex items-center gap-2 rounded-full bg-amber-400 px-4 py-2 text-sm font-bold text-kopi-900 hover:bg-amber-300">
              🍽️ Menu & Jam Ramai: qty per menu, rekap menu per hari, jam ramai →
            </Link>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-300">
              Dari transaksi menjadi gambaran yang jelas. Baca tren omzet, lihat
              kontribusi promo, dan bandingkan dua periode dalam satu tempat.
            </p>
            <div className="mt-4 flex flex-wrap gap-2 text-[11px] text-stone-300">
              <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5">
                Transaksi lunas
              </span>
              <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5">
                Waktu Indonesia Barat
              </span>
              <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5">
                PDF & Excel
              </span>
            </div>
          </div>
          <div
            aria-hidden="true"
            className="hidden rounded-2xl border border-amber-300/20 bg-amber-400/10 p-4 text-amber-300 sm:block"
          >
            <BarChart3 size={36} strokeWidth={1.5} />
          </div>
        </div>
      </header>
      <div
        className="flex w-fit max-w-full gap-1 rounded-2xl border border-stone-200/70 bg-stone-100/70 p-1.5"
        role="tablist"
        aria-label="Tampilan analisis"
      >
        {(
          [
            ["data", "Data penjualan"],
            ["banding", "Perbandingan"],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            role="tab"
            aria-selected={tab === v}
            disabled={busy}
            onClick={() => setTab(v)}
            className={`flex items-center justify-center gap-2 rounded-xl px-3 py-3 text-xs font-semibold transition sm:px-5 sm:text-sm ${tab === v ? "bg-white text-amber-800 shadow-sm ring-1 ring-stone-200/50" : "text-stone-500 hover:text-stone-800"}`}
          >
            {v === "data" ? <Receipt size={16} /> : <BarChart3 size={16} />}{" "}
            {label}
          </button>
        ))}
      </div>
      <fieldset
        disabled={busy}
        className="min-w-0 space-y-5 rounded-2xl border border-stone-200/80 bg-white p-4 shadow-[0_3px_20px_-12px_#38200d30] sm:p-5"
      >
        <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-4">
          <div className="flex items-center gap-2.5">
            <span className="rounded-xl bg-amber-50 p-2 text-amber-700">
              <Filter size={17} />
            </span>
            <div>
              <h2 className="text-sm font-bold">Atur tampilan data</h2>
              <p className="mt-0.5 text-xs text-stone-400">
                Pilih cakupan, periode, dan waktu penjualan.
              </p>
            </div>
          </div>
          <span className="hidden rounded-full bg-stone-50 px-2.5 py-1 text-[10px] font-semibold text-stone-500 sm:block">
            Filter berlaku untuk semua grafik
          </span>
        </div>
        <div className="grid gap-3 text-xs font-semibold text-stone-600 md:grid-cols-3">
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
            Cakupan penjualan
            {tab === "banding" && mode === "campaign" ? (
              <p className="mt-2 rounded-xl bg-amber-50 p-3">
                Seluruh penjualan — kontribusi campaign pilihan dirinci
                terpisah.
              </p>
            ) : (
              <select
                aria-label="Cakupan penjualan"
                className={`${cls} mt-1 w-full`}
                value={filter.hanya_campaign ? "campaign" : "semua"}
                onChange={(e) =>
                  setFilter((f) => ({
                    ...f,
                    promo: "",
                    hanya_campaign: e.target.value === "campaign",
                  }))
                }
              >
                <option value="semua">Seluruh penjualan</option>
                <option value="campaign">
                  Hanya transaksi campaign pilihan
                </option>
              </select>
            )}
          </label>
        </div>
        {tab === "banding" && (
          <div className="space-y-3 rounded-xl bg-amber-50 p-4 text-sm">
            <label>
              Jenis perbandingan{" "}
              <select
                aria-label="Jenis perbandingan"
                className={cls}
                value={mode}
                onChange={(e) =>
                  setMode(e.target.value as "periode" | "campaign")
                }
              >
                <option value="periode">Antarperiode</option>
                <option value="campaign">Sebelum–sesudah campaign</option>
              </select>
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                className={cls}
                onClick={() => aturRentang(mingguPembanding())}
              >
                Minggu lalu vs minggu ini
              </button>
              {mode === "campaign" && (
                <button className={cls} onClick={() => saranCampaign()}>
                  Sesuai durasi campaign
                </button>
              )}
              <button
                className={cls}
                onClick={() => {
                  try {
                    aturRentang(
                      samakanHariLengkap(filter, b, undefined, filter.hari),
                    );
                  } catch (e) {
                    setError(
                      e instanceof Error ? e.message : "Periode tidak valid",
                    );
                  }
                }}
              >
                Samakan hari yang sudah lengkap
              </button>
            </div>
            <p>
              Periode sebelum:{" "}
              <b>
                {filter.dari} – {filter.sampai}
              </b>
              . Periode sesudah:{" "}
              <b>
                {b.dari} – {b.sampai}
              </b>
              .
            </p>
            {mode === "campaign" && (
              <p>
                Seluruh penjualan dibandingkan, bukan hanya transaksi berpromo.
                Pilih campaign di bawah untuk melihat kontribusinya. Saran
                memakai konfigurasi campaign saat ini; tinjau hari, jam, outlet,
                dan kanal sebelum menerapkan. Beberapa slot/kanal perlu dipilih
                sendiri.
              </p>
            )}
            {periodeError && (
              <p role="alert" className="font-semibold text-red-700">
                {periodeError}
              </p>
            )}
            <p className="text-xs text-stone-600">
              Filter dan hasil tab ini tersimpan terpisah dari Data Penjualan.
              Klik Tampilkan data untuk menerapkan perubahan; unduhan mengikuti
              hasil yang ditampilkan.
            </p>
          </div>
        )}
        <details
          open
          className="rounded-xl border border-stone-200 p-4 text-sm"
        >
          <summary className="cursor-pointer font-bold">
            Campaign yang dianalisis —{" "}
            {ids.length ? `${ids.length} dipilih` : "Semua campaign"}
          </summary>
          <p className="my-2 text-xs text-stone-500">
            Pilihan ini untuk rincian kontribusi. Pada mode sebelum–sesudah,
            total tetap seluruh penjualan. Kosong berarti semua campaign. Daftar
            berasal dari konfigurasi saat ini, termasuk campaign
            selesai/nonaktif.
          </p>
          <button
            className="mb-2 text-amber-800 underline"
            onClick={() => ubah("campaign_ids", [])}
          >
            Pilih semua campaign
          </button>
          <div className="grid max-h-64 gap-2 overflow-auto md:grid-cols-2">
            {pilihanCampaign
              .filter(
                (p) =>
                  !filter.outlet ||
                  !p.outlet_ids?.length ||
                  p.outlet_ids.includes(filter.outlet) ||
                  ids.includes(p.id),
              )
              .map((p) => (
                <div
                  key={p.id}
                  className="flex gap-2 rounded-lg bg-stone-50 p-3"
                >
                  <input
                    type="checkbox"
                    aria-label={`Campaign ${p.nama}`}
                    checked={ids.includes(p.id)}
                    onChange={(e) =>
                      ubah(
                        "campaign_ids",
                        e.target.checked
                          ? [...ids, p.id]
                          : ids.filter((id) => id !== p.id),
                      )
                    }
                  />
                  <span>
                    {p.nama}
                    <small className="block text-stone-500">
                      {p.mulai} – {p.selesai}
                      {p.aktif === false ? " · Nonaktif" : ""}
                    </small>
                  </span>
                  {tab === "banding" && mode === "campaign" && (
                    <button
                      type="button"
                      className="ml-auto text-xs text-amber-800 underline"
                      onClick={(e) => {
                        e.preventDefault();
                        ubah("campaign_ids", [p.id]);
                        saranCampaign(p.id);
                      }}
                    >
                      Pakai periode
                    </button>
                  )}
                </div>
              ))}
          </div>
          {!pilihanCampaign.length && (
            <p>Belum ada campaign pada outlet yang dapat diakses.</p>
          )}
        </details>
        <div
          className={`grid gap-4 ${tab === "banding" ? "md:grid-cols-2" : "md:grid-cols-1"}`}
        >
          {[
            {
              label:
                tab === "data"
                  ? "Data penjualan"
                  : mode === "campaign"
                    ? "Sebelum promo"
                    : "Periode A",
              value: filter,
              set: (v: { dari: string; sampai: string }) =>
                setFilter((p) => ({ ...p, ...v })),
            },
            ...(tab === "banding"
              ? [
                  {
                    label:
                      mode === "campaign"
                        ? "Sesudah promo berjalan"
                        : "Periode B",
                    value: b,
                    set: setB,
                  },
                ]
              : []),
          ].map((p) => (
            <div
              key={p.label}
              className={`min-w-0 rounded-2xl border border-stone-100 bg-stone-50/70 p-4 text-xs font-medium text-stone-500 ${tab === "data" ? "grid items-center gap-3 lg:grid-cols-[130px_1fr_2fr]" : "space-y-3"}`}
            >
              <b className="flex items-center gap-2 text-sm text-stone-800">
                <CalendarDays size={16} className="text-amber-600" />
                {p.label}
              </b>
              <label className="block text-xs">
                Pilih bulan
                <div className="mt-1 flex gap-2">
                  <select
                    aria-label={`Bulan ${p.label}`}
                    className={cls}
                    value={p.value.dari.slice(5, 7)}
                    onChange={(e) => {
                      const ym =
                        p.value.dari.slice(0, 4) + "-" + e.target.value;
                      p.set({ dari: ym + "-01", sampai: akhirBulan(ym) });
                    }}
                  >
                    {Array.from({ length: 12 }, (_, i) => (
                      <option key={i} value={String(i + 1).padStart(2, "0")}>
                        {new Date(2026, i, 1).toLocaleString("id-ID", {
                          month: "long",
                        })}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={`Tahun ${p.label}`}
                    className={cls}
                    value={p.value.dari.slice(0, 4)}
                    onChange={(e) => {
                      const ym = e.target.value + p.value.dari.slice(4, 7);
                      p.set({ dari: ym + "-01", sampai: akhirBulan(ym) });
                    }}
                  >
                    {Array.from(
                      new Set([
                        Number(p.value.dari.slice(0, 4)),
                        ...Array.from(
                          { length: 21 },
                          (_, i) => Number(hariJakarta().slice(0, 4)) - 10 + i,
                        ),
                      ]),
                    )
                      .sort()
                      .map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                  </select>
                </div>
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
        <div className="flex flex-wrap items-center gap-3 border-t border-stone-100 pt-4 text-xs text-stone-600">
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
            className="ml-auto flex min-h-11 items-center justify-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-bold text-[#38230d] shadow-sm transition hover:bg-amber-400 disabled:opacity-50"
          >
            {busy ? (
              <LoaderCircle size={16} className="animate-spin" />
            ) : (
              <BarChart3 size={16} />
            )}{" "}
            {busy ? <><Spinner /> Memuat…</> : "Tampilkan data"}
          </button>
        </div>
        <details className="rounded-xl bg-stone-50 p-3 text-xs text-stone-500">
          <summary className="flex cursor-pointer items-center gap-1.5 font-medium">
            <Info size={14} />
            Cara membaca periode dan filter jam
          </summary>
          <p className="mt-2 leading-relaxed">
            Tanggal mengikuti hari operasional mulai 03.00 WIB. Akhir jam tidak
            termasuk, misalnya 07.00–10.00 berarti sebelum pukul 10.00. Data
            impor tanpa jam dikecualikan saat memakai filter jam. Kosongkan
            filter promo untuk membandingkan seluruh penjualan sebelum dan
            sesudah campaign.
          </p>
        </details>
      </fieldset>
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">
          {error}
        </p>
      )}
      {paket.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200/60 bg-white/60 px-4 py-3">
            <p className="text-xs text-stone-500">
              Hasil di bawah mengikuti filter terakhir yang ditampilkan. Ubah
              filter lalu tekan Tampilkan data.
            </p>
            <div className="flex gap-2">
              <button
                disabled={busy}
                className={`${cls} flex items-center gap-2 font-semibold hover:border-emerald-300 hover:bg-emerald-50`}
                onClick={() => void ekspor("excel")}
              >
                <FileSpreadsheet size={16} className="text-emerald-600" /> Unduh
                Excel
              </button>
              <button
                disabled={busy}
                className={`${cls} flex items-center gap-2 font-semibold hover:border-amber-300 hover:bg-amber-50`}
                onClick={() => void ekspor("pdf")}
              >
                <FileText size={16} className="text-amber-600" /> Unduh PDF
              </button>
            </div>
          </div>
          {paket.length === 2 && (
            <>
              <section className="rounded-2xl border border-stone-200 bg-white p-4">
                <h2 className="font-bold">
                  Perbandingan penjualan · {outletAnalisis(paket[0])}
                </h2>
                <KonteksAnalisis paket={paket} />
              </section>
              <RingkasanPerubahan paket={paket} />
              <GrafikPerbandingan paket={paket} />
            </>
          )}
          {paket.map((p) => (
            <section key={p.label} className="min-w-0 space-y-4">
              {p.data.periode?.belum_selesai && (
                <p className="rounded-xl bg-amber-50 p-3 text-sm">
                  Periode belum selesai. Diminta sampai{" "}
                  {p.data.periode.diminta_sampai}; data tersedia sampai{" "}
                  {p.data.periode.efektif_sampai ?? "belum dimulai"}. Hari
                  operasional {p.data.periode.hari_ini} masih berjalan. Tanggal
                  mendatang tidak dihitung sebagai nol atau pembagi rata-rata.
                </p>
              )}
              <RingkasanPeriode paket={p} />
              <GrafikPenjualan
                paket={{
                  ...p,
                  filter: {
                    ...p.filter,
                    sampai: akhirEfektif(p),
                  },
                }}
              />
              <RincianCampaign paket={p} />
            </section>
          ))}
          {paket.length === 2 && (
            <section className="min-w-0 overflow-auto rounded-2xl border border-stone-200/80 bg-white p-4 shadow-[0_3px_20px_-12px_#38200d30] sm:p-5">
              <h2 className="mb-1 flex items-center gap-2 font-bold">
                <BarChart3 size={18} className="text-amber-600" />
                Perbandingan A → B · {outletAnalisis(paket[0])}
              </h2>
              <p className="mb-4 text-xs text-stone-400">
                Angka lengkap di balik perubahan setiap metrik.
              </p>
              <KonteksAnalisis paket={paket} />
              <table className="w-full text-sm">
                <thead className="bg-stone-50 text-xs font-semibold text-stone-500">
                  <tr>
                    {[
                      "Metrik",
                      kolomPeriode(paket[0]),
                      kolomPeriode(paket[1]),
                      "Selisih",
                      "Perubahan",
                    ].map((x) => (
                      <th className="whitespace-pre-line p-2 text-left" key={x}>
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
                          <td className="tabular-nums">
                            {d.nominal > 0 ? "+" : ""}
                            {fmt(d.nominal)}
                          </td>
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
          <section className="min-w-0 overflow-auto rounded-2xl border border-stone-200/80 bg-white p-4 shadow-[0_3px_20px_-12px_#38200d30] sm:p-5">
            <h2 className="flex items-center gap-2 font-bold">
              <Receipt size={18} className="text-amber-600" />
              Rincian transaksi · {paket[rincian]?.label ?? paket[0].label}
            </h2>
            <p className="mt-1 text-xs text-stone-400">
              Telusuri menu, potongan, dan total yang dibayar pada setiap nota.
            </p>
            {paket.length === 2 && (
              <select
                aria-label="Rincian periode"
                className={cls}
                value={rincian}
                disabled={busy}
                onChange={async (e) => {
                  const i = Number(e.target.value) as 0 | 1;
                  setBusy(true);
                  setError("");
                  try {
                    const p = paket[i];
                    const r = await ambilAnalisis(p.filter, 0, p.data.sidik);
                    if (r.error || !r.data)
                      throw new Error(r.error || "Data gagal dimuat");
                    setPaket((prev) =>
                      prev.map((p, n) =>
                        n === i
                          ? { ...p, data: { ...p.data, baris: r.data!.baris } }
                          : p,
                      ),
                    );
                    setRincian(i);
                    setHalaman(0);
                    setBarisLokal((prev) => ({ ...prev, [tab]: 0 }));
                  } catch (e) {
                    setError(
                      e instanceof Error ? e.message : "Gagal memuat rincian",
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {paket.map((p, i) => (
                  <option key={p.label} value={i}>
                    {p.label}
                  </option>
                ))}
              </select>
            )}
            <table className="my-3 w-full text-sm">
              <thead className="bg-stone-50 text-xs font-semibold text-stone-500">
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
                {paket[rincian].data.baris
                  .slice(barisLokal[tab] * 25, (barisLokal[tab] + 1) * 25)
                  .map((t) => (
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
            {paket[rincian].data.jumlah === 0 && (
              <p>Tidak ada transaksi sesuai filter.</p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <button
                className={cls}
                disabled={busy || (halaman === 0 && barisLokal[tab] === 0)}
                onClick={async () => {
                  if (barisLokal[tab] > 0)
                    setBarisLokal((p) => ({ ...p, [tab]: p[tab] - 1 }));
                  else {
                    if (!(await pindah(halaman - 1))) return;
                    setBarisLokal((p) => ({ ...p, [tab]: 19 }));
                  }
                }}
              >
                Sebelumnya
              </button>
              <span>
                Halaman {halaman * 20 + barisLokal[tab] + 1} dari{" "}
                {Math.max(1, Math.ceil(paket[rincian].data.jumlah / 25))} · 25
                baris per halaman · {paket[rincian].data.jumlah} transaksi
              </span>
              <button
                className={cls}
                disabled={
                  busy ||
                  halaman * 500 + (barisLokal[tab] + 1) * 25 >=
                    paket[rincian].data.jumlah
                }
                onClick={async () => {
                  if (
                    (barisLokal[tab] + 1) * 25 <
                    paket[rincian].data.baris.length
                  )
                    setBarisLokal((p) => ({ ...p, [tab]: p[tab] + 1 }));
                  else {
                    if (!(await pindah(halaman + 1))) return;
                    setBarisLokal((p) => ({ ...p, [tab]: 0 }));
                  }
                }}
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

function GrafikLoading() {
  return (
    <div
      className="grid gap-4 xl:grid-cols-[1.7fr_1fr]"
      role="status"
      aria-label="Memuat grafik"
    >
      <div className="h-96 animate-pulse rounded-2xl border border-stone-100 bg-stone-100/60" />
      <div className="h-96 animate-pulse rounded-2xl border border-stone-100 bg-stone-100/60" />
      <span className="sr-only">Memuat grafik…</span>
    </div>
  );
}
function RingkasanPeriode({ paket: p }: { paket: PaketAnalisis }) {
  const s = p.data.ringkasan;
  const kartu = [
    {
      nama: "Omzet bersih",
      nilai: formatRupiah(s.bersih),
      ket: "Total yang dibayar pelanggan",
      icon: Wallet,
      utama: true,
    },
    {
      nama: "Transaksi lunas",
      nilai: angkaVisual(s.trx),
      ket: `${angkaVisual(p.data.hari)} hari dalam filter`,
      icon: Receipt,
    },
    {
      nama: "Item / cup",
      nilai: angkaVisual(s.qty),
      ket: "Jumlah unit yang tercatat",
      icon: ShoppingBag,
    },
    {
      nama: "Total diskon",
      nilai: formatRupiah(s.diskon),
      ket: "Promo, voucher & potongan lain",
      icon: Percent,
    },
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-lg border border-amber-200/70 bg-amber-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-amber-800">
          {p.label}
        </span>
        <h2 className="text-sm font-bold text-stone-800">
          {p.filter.outlet
            ? p.data.outlet.find((o) => o.id === p.filter.outlet)?.nama
            : "Semua outlet sesuai akses"}
        </h2>
        <span className="text-xs text-stone-400">
          {tanggalVisual(p.filter.dari)} – {tanggalVisual(p.filter.sampai)}{" "}
          {p.filter.sampai.slice(0, 4)}
        </span>
      </div>
      <p className="text-[11px] leading-relaxed text-stone-500">
        {uraianFilter(p.filter)}
      </p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kartu.map((k) => (
          <div
            key={k.nama}
            className={`relative min-w-0 overflow-hidden rounded-2xl border p-4 shadow-[0_3px_20px_-12px_#38200d30] sm:p-5 ${k.utama ? "border-amber-800 bg-gradient-to-br from-[#47301d] to-[#261b14] text-white" : "border-stone-200/80 bg-white text-stone-800"}`}
          >
            <div className="mb-4 flex items-center justify-between gap-2">
              <p
                className={`text-xs font-medium ${k.utama ? "text-amber-100/80" : "text-stone-500"}`}
              >
                {k.nama}
              </p>
              <k.icon
                size={17}
                className={k.utama ? "text-amber-200/80" : "text-amber-600"}
              />
            </div>
            <b className="block break-words text-xl font-bold tracking-tight tabular-nums sm:text-2xl">
              {k.nilai}
            </b>
            <p
              className={`mt-1.5 text-[10px] leading-relaxed ${k.utama ? "text-amber-200/80" : "text-stone-400"}`}
            >
              {k.ket}
            </p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2 rounded-xl border border-stone-200/70 bg-white px-4 py-3 text-xs text-stone-500">
        <span>
          Penjualan kotor{" "}
          <b className="ml-1 text-stone-700">{formatRupiah(s.kotor)}</b>
        </span>
        <span>
          Rata-rata / struk{" "}
          <b className="ml-1 text-stone-700">
            {formatRupiah(s.trx ? s.bersih / s.trx : 0)}
          </b>
        </span>
        <span>
          Rata-rata / hari{" "}
          <b className="ml-1 text-stone-700">
            {formatRupiah(p.data.hari ? s.bersih / p.data.hari : 0)}
          </b>
        </span>
      </div>
      {(p.data.tanpa_jam > 0 || s.tanpa_qty > 0) && (
        <p className="flex items-start gap-2 rounded-xl border border-amber-100 bg-amber-50 p-3 text-xs leading-relaxed text-amber-800">
          <Info size={15} className="mt-0.5 shrink-0" />
          {p.data.tanpa_jam} transaksi impor tanpa jam dikecualikan;{" "}
          {s.tanpa_qty} transaksi tanpa rincian jumlah item.
        </p>
      )}
    </div>
  );
}
function RingkasanPerubahan({ paket }: { paket: PaketAnalisis[] }) {
  const [a, b] = paket.map((p) => p.data);
  const items = [
    {
      nama: "Perubahan omzet bersih",
      a: a.ringkasan.bersih,
      b: b.ringkasan.bersih,
      uang: true,
    },
    {
      nama: "Perubahan transaksi",
      a: a.ringkasan.trx,
      b: b.ringkasan.trx,
      uang: false,
    },
    {
      nama: "Perubahan omzet / hari",
      a: a.hari ? a.ringkasan.bersih / a.hari : 0,
      b: b.hari ? b.ringkasan.bersih / b.hari : 0,
      uang: true,
    },
  ];
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {items.map((x) => {
        const d = selisihPenjualan(x.a, x.b),
          naik = d.nominal > 0,
          turun = d.nominal < 0;
        return (
          <div
            key={x.nama}
            className="rounded-2xl border border-stone-200/80 bg-white p-4"
          >
            <p className="text-xs text-stone-500">{x.nama}</p>
            <b className="my-2 block text-xl tracking-tight tabular-nums">
              {d.nominal > 0 ? "+" : ""}
              {x.uang ? formatRupiah(d.nominal) : angkaVisual(d.nominal)}
            </b>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold ${naik ? "bg-emerald-50 text-emerald-700" : turun ? "bg-rose-50 text-rose-700" : "bg-stone-100 text-stone-600"}`}
            >
              {naik ? (
                <TrendingUp size={13} />
              ) : turun ? (
                <TrendingDown size={13} />
              ) : null}
              {d.persen === null
                ? "Basis A nol"
                : `${naik ? "Naik" : turun ? "Turun" : "Tetap"} ${angkaVisual(Math.abs(d.persen))}%`}{" "}
              · A → B
            </span>
          </div>
        );
      })}
    </div>
  );
}
