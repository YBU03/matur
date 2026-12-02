"use client";
import { useId, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3, CircleHelp, TrendingUp } from "lucide-react";
import { ChartCard } from "@/components/charts";
import { formatRupiah } from "@/lib/format";
import {
  angkaVisual,
  komposisiPenjualan,
  rupiahRingkas,
  seriHarianPenjualan,
  tanggalVisual,
} from "@/lib/analisis-penjualan-visual";
import type { PaketAnalisis } from "@/lib/analisis-penjualan-export";
const GRID = "#f1ede7";
const tipStyle = {
  borderRadius: 14,
  border: "1px solid #eee7de",
  boxShadow: "0 10px 30px #23140712",
  fontSize: 12,
};
const chartStyle = "min-w-0 shadow-[0_3px_20px_-12px_#38200d30]";
const fmtMoney = (v: unknown) => formatRupiah(Number(v ?? 0));

export function GrafikPenjualan({ paket }: { paket: PaketAnalisis }) {
  const [mode, setMode] = useState<"omzet" | "transaksi">("omzet");
  const gradient = useId().replace(/:/g, "");
  const rows = useMemo(
    () => seriHarianPenjualan({ harian: paket.data.harian }, paket.filter),
    [paket.data.harian, paket.filter],
  );
  const komposisi = komposisiPenjualan(paket.data);
  const total = Number(paket.data.ringkasan.bersih);
  const puncak = rows.reduce<(typeof rows)[number] | null>(
    (a, d) => (!a || d.bersih > a.bersih ? d : a),
    null,
  );
  return (
    <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
      <ChartCard
        showEmptyContent
        title={
          mode === "omzet" ? "Tren omzet & diskon" : "Tren transaksi harian"
        }
        sub="Arahkan ke grafik untuk melihat rincian harian. Hari terpilih tanpa transaksi ditampilkan nol."
        className={chartStyle}
        rows={rows}
        cols={
          mode === "omzet"
            ? [
                { key: "tanggal", label: "Tanggal" },
                { key: "bersih", label: "Omzet bersih", money: true },
                { key: "diskon", label: "Diskon", money: true },
              ]
            : [
                { key: "tanggal", label: "Tanggal" },
                { key: "trx", label: "Transaksi" },
              ]
        }
        toolbar={
          <div className="my-4 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl bg-stone-100 p-1">
              {(
                [
                  ["omzet", "Omzet & diskon"],
                  ["transaksi", "Transaksi"],
                ] as const
              ).map(([v, label]) => (
                <button
                  type="button"
                  key={v}
                  aria-pressed={mode === v}
                  onClick={() => setMode(v)}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${mode === v ? "bg-white text-amber-800 shadow-sm" : "text-stone-500 hover:text-stone-800"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="flex items-center gap-1.5 text-[11px] text-stone-500">
              <span className="size-1.5 rounded-full bg-emerald-500" />
              Seluruh periode · {paket.data.hari} hari
            </span>
          </div>
        }
      >
        {paket.data.jumlah === 0 ? (
          <KosongGrafik />
        ) : (
          <>
            <div
              className="h-64 w-full min-w-0 overflow-hidden sm:h-72"
              aria-label={
                mode === "omzet"
                  ? "Grafik omzet bersih dan diskon harian"
                  : "Grafik jumlah transaksi harian"
              }
              role="img"
            >
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                {mode === "omzet" ? (
                  <AreaChart
                    data={rows}
                    margin={{ top: 12, right: 8, left: 0, bottom: 5 }}
                    accessibilityLayer
                  >
                    <defs>
                      <linearGradient
                        id={`${gradient}-net`}
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="0%"
                          stopColor="#f59e0b"
                          stopOpacity={0.25}
                        />
                        <stop
                          offset="100%"
                          stopColor="#f59e0b"
                          stopOpacity={0.015}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      stroke={GRID}
                      vertical={false}
                      strokeDasharray="3 5"
                    />
                    <XAxis
                      dataKey="tanggal"
                      tickFormatter={tanggalVisual}
                      tick={{ fontSize: 11, fill: "#78716c" }}
                      axisLine={false}
                      tickLine={false}
                      minTickGap={30}
                    />
                    <YAxis
                      tickFormatter={rupiahRingkas}
                      width={58}
                      tick={{ fontSize: 11, fill: "#78716c" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      formatter={fmtMoney}
                      labelFormatter={(v) => tanggalVisual(String(v))}
                      contentStyle={tipStyle}
                    />
                    <Legend
                      iconType="circle"
                      iconSize={8}
                      wrapperStyle={{ fontSize: 12, paddingTop: 16 }}
                    />
                    <Area
                      type="linear"
                      dataKey="bersih"
                      dot={rows.length === 1 ? { r: 4 } : false}
                      name="Omzet bersih"
                      stroke="#d97706"
                      strokeWidth={2.5}
                      fill={`url(#${gradient}-net)`}
                      isAnimationActive={false}
                    />
                    <Area
                      type="linear"
                      dataKey="diskon"
                      name="Diskon"
                      stroke="#2563eb"
                      strokeWidth={2}
                      strokeDasharray="5 4"
                      fill="transparent"
                      isAnimationActive={false}
                    />
                  </AreaChart>
                ) : (
                  <BarChart
                    data={rows}
                    margin={{ top: 12, right: 8, left: 0, bottom: 5 }}
                    accessibilityLayer
                  >
                    <CartesianGrid
                      stroke={GRID}
                      vertical={false}
                      strokeDasharray="3 5"
                    />
                    <XAxis
                      dataKey="tanggal"
                      tickFormatter={tanggalVisual}
                      tick={{ fontSize: 11, fill: "#78716c" }}
                      minTickGap={30}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      width={40}
                      tick={{ fontSize: 11, fill: "#78716c" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      formatter={(v) => `${angkaVisual(Number(v))} transaksi`}
                      labelFormatter={(v) => tanggalVisual(String(v))}
                      contentStyle={tipStyle}
                      cursor={{ fill: "#fef3c7" }}
                    />
                    <Bar
                      dataKey="trx"
                      name="Transaksi"
                      fill="#f59e0b"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={42}
                      isAnimationActive={false}
                    />
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
            {puncak && puncak.bersih > 0 && (
              <p className="mt-3 flex flex-wrap items-center gap-1.5 rounded-xl bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                <TrendingUp size={15} />
                <span>
                  Omzet tertinggi <b>{tanggalVisual(puncak.tanggal)}</b> ·{" "}
                  {formatRupiah(puncak.bersih)} dari {angkaVisual(puncak.trx)}{" "}
                  transaksi.
                </span>
              </p>
            )}
          </>
        )}
      </ChartCard>
      <ChartCard
        title="Kontribusi promo"
        sub="Bagian omzet bersih dari transaksi dengan dan tanpa promo."
        className={chartStyle}
        rows={komposisi}
        cols={[
          { key: "nama", label: "Kelompok" },
          { key: "nilai", label: "Omzet bersih", money: true },
          { key: "transaksi", label: "Transaksi" },
        ]}
      >
        {total <= 0 ? (
          <KosongGrafik />
        ) : (
          <>
            <div
              className="relative mx-auto h-60 max-w-xs overflow-hidden"
              aria-label="Diagram kontribusi omzet promo dan nonpromo"
              role="img"
            >
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <PieChart>
                  <Pie
                    data={komposisi}
                    dataKey="nilai"
                    nameKey="nama"
                    innerRadius={68}
                    outerRadius={94}
                    paddingAngle={komposisi.every((x) => x.nilai > 0) ? 4 : 0}
                    stroke="none"
                    isAnimationActive={false}
                  >
                    {komposisi.map((x) => (
                      <Cell key={x.nama} fill={x.warna} />
                    ))}
                  </Pie>
                  <Tooltip formatter={fmtMoney} contentStyle={tipStyle} />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-xs text-stone-500">Omzet bersih</span>
                <b className="mt-1 text-xl tracking-tight text-stone-800">
                  Rp{rupiahRingkas(total)}
                </b>
              </div>
            </div>
            <div className="space-y-3">
              {komposisi.map((x) => (
                <div
                  key={x.nama}
                  className="flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      <span
                        className="size-2.5 shrink-0 rounded-full"
                        style={{ background: x.warna }}
                      />
                      {x.nama}
                    </span>
                    <p className="ml-4 text-xs text-stone-400">
                      {angkaVisual(x.transaksi)} transaksi ·{" "}
                      {angkaVisual((x.nilai / total) * 100)}%
                    </p>
                  </div>
                  <b className="shrink-0 text-sm tabular-nums">
                    {formatRupiah(x.nilai)}
                  </b>
                </div>
              ))}
            </div>
            <p className="mt-4 flex gap-1.5 border-t border-stone-100 pt-3 text-[11px] leading-relaxed text-stone-500">
              <CircleHelp size={14} className="mt-0.5 shrink-0" />
              Omzet promo adalah total bayar seluruh nota yang memakai promo,
              bukan hanya harga menu promonya.
            </p>
          </>
        )}
      </ChartCard>
    </div>
  );
}
export function GrafikPerbandingan({ paket }: { paket: PaketAnalisis[] }) {
  const [mode, setMode] = useState<"nominal" | "transaksi">("nominal");
  if (paket.length !== 2) return null;
  const rows = paket.map((p) => ({
    periode: p.label,
    kotor: p.data.ringkasan.kotor,
    bersih: p.data.ringkasan.bersih,
    diskon: p.data.ringkasan.diskon,
    transaksi: p.data.ringkasan.trx,
  }));
  return (
    <ChartCard
      title="Dua periode, satu pandangan"
      sub="Bandingkan nilai total dengan filter hari, jam, outlet, dan kanal yang sama."
      className={chartStyle}
      rows={rows}
      cols={
        mode === "nominal"
          ? [
              { key: "periode", label: "Periode" },
              { key: "kotor", label: "Kotor", money: true },
              { key: "bersih", label: "Bersih", money: true },
              { key: "diskon", label: "Diskon", money: true },
            ]
          : [
              { key: "periode", label: "Periode" },
              { key: "transaksi", label: "Transaksi" },
            ]
      }
      toolbar={
        <div className="my-4 flex flex-wrap gap-2">
          {(
            [
              ["nominal", "Nilai penjualan"],
              ["transaksi", "Jumlah transaksi"],
            ] as const
          ).map(([v, n]) => (
            <button
              type="button"
              key={v}
              aria-pressed={mode === v}
              onClick={() => setMode(v)}
              className={`rounded-lg px-3 py-2 text-xs font-semibold ${mode === v ? "bg-amber-100 text-amber-900" : "bg-stone-50 text-stone-500"}`}
            >
              {n}
            </button>
          ))}
        </div>
      }
    >
      <div
        className="h-72 min-w-0 overflow-hidden"
        role="img"
        aria-label="Grafik perbandingan periode A dan B"
      >
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <BarChart
            data={rows}
            margin={{ top: 12, right: 10, left: 0, bottom: 5 }}
            accessibilityLayer
          >
            <CartesianGrid
              stroke={GRID}
              vertical={false}
              strokeDasharray="3 5"
            />
            <XAxis
              dataKey="periode"
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 12 }}
            />
            <YAxis
              width={60}
              allowDecimals={mode === "nominal"}
              tickFormatter={mode === "nominal" ? rupiahRingkas : angkaVisual}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11 }}
            />
            <Tooltip
              formatter={
                mode === "nominal" ? fmtMoney : (v) => angkaVisual(Number(v))
              }
              contentStyle={tipStyle}
              cursor={{ fill: "#fafaf9" }}
            />
            <Legend
              iconType="circle"
              iconSize={8}
              wrapperStyle={{ fontSize: 12, paddingTop: 16 }}
            />
            {mode === "nominal" ? (
              <>
                <Bar
                  dataKey="kotor"
                  name="Penjualan kotor"
                  fill="#cbd5e1"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={60}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="bersih"
                  name="Omzet bersih"
                  fill="#f59e0b"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={60}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="diskon"
                  name="Diskon"
                  fill="#2563eb"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={60}
                  isAnimationActive={false}
                />
              </>
            ) : (
              <Bar
                dataKey="transaksi"
                name="Transaksi"
                fill="#f59e0b"
                radius={[5, 5, 0, 0]}
                maxBarSize={75}
                isAnimationActive={false}
              />
            )}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-2 rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-500">
        Jika jumlah hari berbeda, gunakan rata-rata per hari di tabel untuk
        membaca perbandingan secara seimbang.
      </p>
    </ChartCard>
  );
}
function KosongGrafik() {
  return (
    <div className="flex min-h-64 flex-col items-center justify-center gap-2 rounded-xl bg-stone-50/70 p-5 text-center">
      <BarChart3 className="mb-2 text-stone-300" size={32} />
      <p className="text-sm font-semibold text-stone-600">
        Belum ada penjualan pada filter ini
      </p>
      <p className="max-w-xs text-xs leading-relaxed text-stone-400">
        Coba rentang tanggal atau pilihan outlet lain. Grafik akan muncul
        setelah ada transaksi lunas.
      </p>
    </div>
  );
}
