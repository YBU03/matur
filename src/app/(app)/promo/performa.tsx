"use client";
import { useMemo, useState } from "react";
import { Kartu, Badge } from "@/components/ui-halaman";
import { formatRupiah as rp } from "@/lib/format";
import type { Promo, PemakaianPromo } from "@/lib/promo";
import {
  CATATAN_PERFORMA,
  ringkasPerforma,
  type DataPerforma,
} from "@/lib/promo-performa";
const field =
  "mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-kopi-900";
const tabs = ["Transaksi", "Performa Campaign", "Rincian Menu"] as const;
export function PromoPerforma({
  initialCampaign = "",
  data,
  laporan,
  promos,
  outlets,
  spv,
  dari,
  sampai,
  outlet,
}: {
  initialCampaign?: string;
  data?: DataPerforma | null;
  laporan: PemakaianPromo[];
  promos: Promo[];
  outlets: { id: string; nama: string }[];
  spv: boolean;
  dari: string;
  sampai: string;
  outlet: string;
}) {
  const [tab, setTab] = useState<(typeof tabs)[number]>("Transaksi");
  const [campaign, setCampaign] = useState(initialCampaign);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const pilihan = useMemo(() => {
    const all = new Map(
      promos.filter((p) => !p.diarsipkan_at).map((p) => [p.id, p.nama]),
    );
    data?.transaksi.forEach((t) => all.set(t.promo_id, t.promo));
    return [...all].sort((a, b) => a[1].localeCompare(b[1]));
  }, [data, promos]);
  const transaksi = useMemo(
    () =>
      data?.transaksi.filter((t) => !campaign || t.promo_id === campaign) ?? [],
    [data, campaign],
  );
  const kuota = useMemo(
    () => data?.kuota.filter((k) => !campaign || k.promo_id === campaign) ?? [],
    [data, campaign],
  );
  const report = useMemo(() => ringkasPerforma(transaksi), [transaksi]);
  const rows = data ? transaksi : laporan;
  const target = kuota.reduce((s, k) => s + Number(k.kuota), 0),
    used = kuota.reduce((s, k) => s + Number(k.terpakai), 0);
  const capacityUsed = kuota.reduce(
    (s, k) => s + Math.min(Number(k.kuota), Number(k.terpakai)),
    0,
  );
  const satuan = new Set(
    kuota.map((k) => (k.cakupan === "transaksi" ? "transaksi" : "item")),
  );
  const unit = satuan.size === 1 ? [...satuan][0] : "unit kuota";
  const periode = `${dari} s.d. ${sampai}`;
  const lokasi = outlets.find((o) => o.id === outlet)?.nama ?? "Semua outlet";
  async function ekspor(jenis: "pdf" | "excel") {
    setBusy(true);
    setError("");
    try {
      const { eksporPerforma } = await import("@/lib/promo-performa-ekspor");
      await eksporPerforma(
        jenis,
        { transaksi, kuota },
        `${lokasi} | ${periode} | ${pilihan.find((p) => p[0] === campaign)?.[1] ?? "Semua campaign"}`,
      );
    } catch {
      setError("Ekspor belum berhasil. Silakan coba kembali.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Kartu
      judul="Pemakaian promo · Accounting"
      keterangan="Telusuri transaksi, hasil campaign, dan menu terjual dalam periode yang sama. Hari operasional berganti pukul 03.00 WIB."
    >
      <form className="grid grid-cols-2 gap-3 lg:grid-cols-[1fr_1fr_1.5fr_auto] items-end">
        <input type="hidden" name="campaign" value={campaign} />
        <label className="text-xs font-semibold text-stone-600">
          Dari
          <input
            className={field}
            type="date"
            name="dari"
            defaultValue={dari}
            required
          />
        </label>
        <label className="text-xs font-semibold text-stone-600">
          Sampai
          <input
            className={field}
            type="date"
            name="sampai"
            defaultValue={sampai}
            required
          />
        </label>
        <label className="col-span-2 lg:col-span-1 text-xs font-semibold text-stone-600">
          Outlet
          <select className={field} name="outlet" defaultValue={outlet}>
            {!spv && <option value="">Semua outlet</option>}
            {outlets.map((o) => (
              <option key={o.id} value={o.id}>
                {o.nama}
              </option>
            ))}
          </select>
        </label>
        <button className="col-span-2 lg:col-span-1 rounded-xl bg-matur-500 px-4 py-2.5 text-sm font-bold text-white">
          Tampilkan
        </button>
      </form>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
        <label className="min-w-0 w-full sm:max-w-sm text-xs font-semibold text-stone-600">
          Campaign
          <select
            className={field}
            value={campaign}
            disabled={!data}
            onChange={(e) => setCampaign(e.target.value)}
          >
            <option value="">Semua campaign</option>
            {pilihan.map(([id, nama]) => (
              <option key={id} value={id}>
                {nama}
              </option>
            ))}
          </select>
        </label>
        <div className="flex gap-2">
          <button
            disabled={!data || busy}
            onClick={() => ekspor("pdf")}
            className="rounded-xl border border-matur-200 px-4 py-2 text-sm font-semibold text-matur-700 disabled:opacity-50"
          >
            {busy ? "Menyiapkan…" : "Unduh PDF"}
          </button>
          <button
            disabled={!data || busy}
            onClick={() => ekspor("excel")}
            className="rounded-xl border border-emerald-200 px-4 py-2 text-sm font-semibold text-emerald-700 disabled:opacity-50"
          >
            Excel
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {!data && (
        <p role="alert" className="mt-3 rounded-xl bg-amber-50 p-3 text-sm">
          Analisis rinci belum tersedia. Daftar transaksi tetap ditampilkan;
          muat ulang untuk mencoba kembali.
        </p>
      )}
      <div
        role="tablist"
        aria-label="Laporan promo"
        className="mt-5 flex gap-1 overflow-x-auto rounded-xl bg-stone-100 p-1"
      >
        {tabs.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            id={`tab-${tabs.indexOf(t)}`}
            aria-selected={t === tab}
            aria-controls="panel-promo"
            onClick={() => setTab(t)}
            className={`shrink-0 rounded-lg px-4 py-2.5 text-sm font-semibold ${t === tab ? "bg-white text-matur-700 shadow-sm" : "text-stone-500 hover:text-kopi-900"}`}
          >
            {t}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id="panel-promo"
        aria-labelledby={`tab-${tabs.indexOf(tab)}`}
        className="mt-4 space-y-4"
      >
        {tab === "Transaksi" ? (
          <>
            <div className="grid gap-2 sm:grid-cols-3">
              {[
                [
                  "Transaksi lunas",
                  String(rows.filter((t) => t.status === "lunas").length),
                ],
                [
                  "Unit kuota terpakai",
                  String(
                    rows
                      .filter((t) => t.status === "lunas")
                      .reduce((s, t) => s + Number(t.qty), 0),
                  ),
                ],
                [
                  "Diskon promo",
                  rp(
                    rows
                      .filter((t) => t.status === "lunas")
                      .reduce((s, t) => s + Number(t.diskon), 0),
                  ),
                ],
              ].map(([l, v]) => (
                <Metric key={l} label={l} value={v} />
              ))}
            </div>
            <Table
              headers={[
                "Waktu / No.",
                "Outlet",
                "Promo",
                "Unit kuota",
                "Diskon promo",
                "Total bayar keranjang",
                "Status",
              ]}
              rows={rows.map((t) => [
                `${new Date(t.waktu).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "short", timeStyle: "short" })} · #${t.nomor}`,
                t.outlet,
                t.promo,
                `${t.qty} ${t.cakupan === "transaksi" ? "transaksi" : "item"}`,
                rp(t.diskon),
                rp(t.total),
                t.status,
              ])}
            />
          </>
        ) : tab === "Performa Campaign" ? (
          <>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              <Metric
                label="Transaksi lunas"
                value={String(report.aktif.length)}
              />
              <Metric
                label="Nilai normal keranjang"
                value={rp(report.normal)}
              />
              <Metric label="Diskon promo" value={rp(report.diskon)} />
              <Metric label="Total bayar keranjang" value={rp(report.bayar)} />
            </div>
            <p className="text-xs text-stone-500">
              Rata-rata bayar{" "}
              {rp(
                report.aktif.length
                  ? Math.round(report.bayar / report.aktif.length)
                  : 0,
              )}{" "}
              per transaksi promo. Nilai keranjang mencakup menu promo dan menu
              lainnya; ini bukan total omzet outlet atau laba campaign.
            </p>
            <div className="rounded-2xl border border-matur-100 bg-matur-50/50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold text-kopi-900">Pencapaian kuota</h3>
                <Badge nada="biru">Target dari pengaturan saat ini</Badge>
              </div>
              {target ? (
                <>
                  {satuan.size === 1 ? (
                    <>
                      <p className="mt-3 text-2xl font-extrabold tabular-nums">
                        {used.toLocaleString("id-ID")}{" "}
                        <span className="text-sm font-normal text-stone-500">
                          / {target.toLocaleString("id-ID")} {unit}
                        </span>
                      </p>
                      <p className="mt-1 text-xs text-stone-600">
                        Terpenuhi{" "}
                        {((capacityUsed / target) * 100).toLocaleString(
                          "id-ID",
                          { maximumFractionDigits: 1 },
                        )}
                        % · Sisa{" "}
                        {Math.max(target - capacityUsed, 0).toLocaleString(
                          "id-ID",
                        )}{" "}
                        {unit}
                      </p>
                      <div className="my-3 h-2 overflow-hidden rounded-full bg-white">
                        <div
                          className="h-full rounded-full bg-matur-500"
                          style={{ width: `${(capacityUsed / target) * 100}%` }}
                        />
                      </div>
                    </>
                  ) : (
                    <p className="mt-3 text-sm">
                      Target item dan transaksi dihitung terpisah pada tabel
                      agar satuannya tidak tercampur.
                    </p>
                  )}
                  <p className="my-3 text-xs text-stone-500">
                    Target dijumlahkan hanya pada hari yang memenuhi jadwal
                    dalam periode pilihan. Kuota gabungan tidak dikalikan jumlah
                    menu. Kuota bersama mencakup pemakaian semua outlet,
                    meskipun filter penjualan satu outlet. Bukan sisa kuota live
                    karena reservasi belum dibayar tidak dihitung.
                  </p>
                  <Table
                    headers={[
                      "Tanggal",
                      "Campaign / outlet",
                      "Kelompok kuota",
                      "Target",
                      "Terpakai",
                      "Sisa",
                      "Terpenuhi",
                      "Jam terpenuhi WIB",
                    ]}
                    rows={kuota.map((k) => [
                      k.tanggal,
                      `${k.promo} · ${k.outlet}`,
                      k.menu ??
                        (k.cakupan === "transaksi"
                          ? "Voucher / transaksi"
                          : "Gabungan menu"),
                      String(k.kuota),
                      String(k.terpakai),
                      String(Math.max(k.kuota - k.terpakai, 0)),
                      `${Math.min(100, (k.terpakai / k.kuota) * 100).toLocaleString("id-ID", { maximumFractionDigits: 1 })}%`,
                      k.habis_at
                        ? new Date(k.habis_at).toLocaleTimeString("id-ID", {
                            timeZone: "Asia/Jakarta",
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "—",
                    ])}
                  />
                </>
              ) : (
                <p className="mt-3 text-sm text-stone-600">
                  Tidak ada target kuota terbatas pada jadwal/periode ini.
                  Campaign tanpa batas kuota tetap masuk hasil penjualan.
                </p>
              )}
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
              <Bars
                title="Total bayar keranjang per hari"
                rows={report.harian.map((d) => ({
                  label: d.tanggal,
                  value: d.bayar,
                }))}
                rupiah
              />
              <Bars
                title="Menu paling banyak mendapat promo"
                rows={report.menus
                  .slice(0, 8)
                  .map((m) => ({ label: m.nama, value: m.qty }))}
              />
            </div>
            <Table
              headers={[
                "Hari operasional",
                "Transaksi lunas",
                "Diskon promo",
                "Total bayar keranjang",
              ]}
              rows={report.harian.map((d) => [
                d.tanggal,
                String(d.transaksi),
                rp(d.diskon),
                rp(d.bayar),
              ])}
            />
          </>
        ) : (
          <>
            <div className="rounded-xl bg-sky-50 p-3 text-xs leading-relaxed text-sky-900">
              Nama menu dan harga mengikuti transaksi asli. Jumlah di bawah
              hanya unit berpromo; untuk voucher, seluruh menu keranjang ikut
              alokasi. Nilai diskon per menu merupakan alokasi proporsional dari
              potongan aktual, termasuk batas maksimal per transaksi. Satuan
              ditulis item karena menu juga dapat berupa makanan.
            </div>
            <Table
              headers={[
                "Menu",
                "Item berpromo / voucher",
                "Nilai normal",
                "Alokasi diskon promo",
                "Nilai setelah promo",
              ]}
              rows={report.menus.map((m) => [
                m.nama,
                String(m.qty),
                rp(m.normal),
                rp(m.diskon),
                rp(m.bersih),
              ])}
            />
            <p className="text-xs text-stone-500">
              Nilai setelah promo belum memperhitungkan diskon manual lain pada
              keranjang.
            </p>
          </>
        )}
        {report.belumRinci > 0 && (
          <p
            role="status"
            className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900"
          >
            {report.belumRinci} transaksi tidak memiliki rincian historis yang
            cocok. Total transaksi tetap dihitung, tetapi rincian menu tidak
            diperkirakan dari harga saat ini.
          </p>
        )}
      </div>
      <details className="mt-4 rounded-xl border border-stone-100 p-3 text-xs text-stone-500">
        <summary className="cursor-pointer font-semibold">
          Cara membaca perhitungan
        </summary>
        <p className="mt-2 leading-relaxed">{CATATAN_PERFORMA}</p>
      </details>
    </Kartu>
  );
}
function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-matur-100 bg-matur-50/50 p-3">
      <p className="text-xs text-stone-500">{label}</p>
      <p className="mt-1 break-words text-lg font-extrabold tabular-nums text-kopi-900">
        {value}
      </p>
    </div>
  );
}
function Table({ headers, rows }: { headers: string[]; rows: string[][] }) {
  return rows.length ? (
    <div className="max-h-[32rem] overflow-auto rounded-xl border border-stone-100">
      <table className="w-full text-left text-xs sm:text-sm">
        <thead className="sticky top-0 bg-matur-50 text-xs text-kopi-900">
          <tr>
            {headers.map((h) => (
              <th key={h} className="whitespace-nowrap px-3 py-3">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr
              key={i}
              className="border-t border-stone-100 even:bg-stone-50/50"
            >
              {r.map((c, n) => (
                <td key={n} className="min-w-24 px-3 py-3 tabular-nums">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p className="rounded-xl bg-stone-50 p-5 text-sm text-stone-500">
      Belum ada data pada filter ini.
    </p>
  );
}
function Bars({
  title,
  rows,
  rupiah = false,
}: {
  title: string;
  rows: { label: string; value: number }[];
  rupiah?: boolean;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="rounded-2xl border border-stone-100 p-4">
      <h3 className="mb-4 text-sm font-bold text-kopi-900">{title}</h3>
      <div className="max-h-80 space-y-3 overflow-auto">
        {rows.length ? (
          rows.map((r, i) => (
            <div key={i}>
              <div className="mb-1 flex justify-between gap-3 text-xs">
                <span className="break-words">{r.label}</span>
                <b className="shrink-0 tabular-nums">
                  {rupiah ? rp(r.value) : `${r.value} item`}
                </b>
              </div>
              <div className="h-2 rounded-full bg-stone-100">
                <div
                  className="h-full rounded-full bg-matur-400"
                  style={{ width: `${(r.value / max) * 100}%` }}
                />
              </div>
            </div>
          ))
        ) : (
          <p className="text-sm text-stone-500">Belum ada transaksi lunas.</p>
        )}
      </div>
    </div>
  );
}
