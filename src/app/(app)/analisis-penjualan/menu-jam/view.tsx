"use client";

// Analisis Menu & Jam: (1) kuantitas per menu, (2) rekap menu terpilih per hari (mis. KSK / menu seasonal), (3) jam ramai.
// Filter → Terapkan; semua bagian punya grafik dan unduhan PDF/Excel. Marketing tidak menerima HPP dari server.
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { BarList, ChartCard, Heatmap, StatTile, TrendChart } from "@/components/charts";
import { SERIES } from "@/lib/chart-utils";
import { NAMA_HARI, labelJam, rekapHarian, ringkasJam, type FilterMenuJam, type HasilMenuJam } from "@/lib/analisis-menu-jam";
import { ambilMenuJam } from "../actions";

type Tab = "menu" | "rekap" | "jam";
const KANAL: [string, string][] = [["", "Semua kanal"], ["langsung", "Kasir langsung"], ["ruma_app", "Ruma App"], ["gofood", "GoFood"], ["grabfood", "GrabFood"], ["shopeefood", "ShopeeFood"], ["tiktok", "TikTok"], ["tumbler", "Tumbler"]];
const ang = (n: number) => (Number(n) || 0).toLocaleString("id-ID", { maximumFractionDigits: 1 });
const rp = (n: number) => "Rp " + Math.round(Number(n) || 0).toLocaleString("id-ID");
const cls = "rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm";

export function MenuJamView({ awal, awalData, awalError, tabAwal }: { awal: FilterMenuJam; awalData?: HasilMenuJam; awalError?: string; tabAwal: Tab }) {
  const [tab, setTab] = useState<Tab>(tabAwal);
  const [draf, setDraf] = useState<FilterMenuJam>(awal);
  const [aktif, setAktif] = useState<FilterMenuJam>(awal);
  const [data, setData] = useState<HasilMenuJam | undefined>(awalData);
  const [galat, setGalat] = useState(awalError ?? "");
  const [pending, start] = useTransition();
  const [cariMenu, setCariMenu] = useState("");
  const [kat, setKat] = useState("");
  const [unduh, setUnduh] = useState("");

  const berubah = JSON.stringify(draf) !== JSON.stringify(aktif);
  const terapkan = (f = draf) =>
    start(async () => {
      setGalat("");
      const r = await ambilMenuJam(f);
      if (r.error) setGalat(r.error);
      else {
        setData(r.data);
        setAktif(f);
      }
    });

  const outlets = data?.outlets ?? [];
  const namaOutlet = aktif.outlet_ids.length ? outlets.filter((o) => aktif.outlet_ids.includes(o.id)).map((o) => o.nama).join(", ") : "Semua outlet";
  const kategori = useMemo(() => [...new Set((data?.menu ?? []).map((m) => m.kategori))].sort(), [data]);
  const menuTampil = (data?.menu ?? []).filter((m) => (!kat || m.kategori === kat) && (!cariMenu.trim() || m.nama.toLowerCase().includes(cariMenu.trim().toLowerCase())));

  const ekspor = async (jenis: Tab, format: "xlsx" | "pdf") => {
    if (!data) return;
    setUnduh(`${jenis}-${format}`);
    try {
      const m = await import("@/lib/analisis-menu-jam-ekspor");
      const sub = jenis === "menu" ? { ...data, menu: menuTampil } : data;
      const o = { jenis, data: sub, menuIds: aktif.menu_ids, outletNama: namaOutlet };
      if (format === "xlsx") await m.eksporExcelMenuJam(o);
      else await m.eksporPdfMenuJam(o);
    } catch {
      setGalat("File belum berhasil dibuat. Coba lagi.");
    } finally {
      setUnduh("");
    }
  };
  const tombolUnduh = (jenis: Tab, mati = false) => (
    <div className="flex gap-2">
      {(["pdf", "xlsx"] as const).map((f) => (
        <button key={f} type="button" disabled={!data || mati || !!unduh || berubah} onClick={() => ekspor(jenis, f)} className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold disabled:opacity-40">
          {unduh === `${jenis}-${f}` ? "Menyiapkan…" : f === "pdf" ? "⬇ PDF" : "⬇ Excel"}
        </button>
      ))}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link href="/analisis-penjualan" className="rounded-full border border-stone-300 px-3 py-1.5 text-sm font-semibold text-kopi-800 hover:bg-stone-50">← Analisis & Unduhan</Link>
        <h1 className="text-xl font-bold text-kopi-900 sm:text-2xl">🍽️ Menu & Jam Ramai</h1>
      </div>
      <p className="text-sm text-stone-600">Kuantitas penjualan tiap menu, rekap menu tertentu per hari (mis. KSK atau menu seasonal), dan jam ramai outlet. Semua bisa diunduh PDF/Excel lengkap dengan grafik.</p>

      <section className="grid gap-3 rounded-2xl border border-matur-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-5">
        <label className="text-xs font-semibold text-stone-600">1. Dari<input type="date" value={draf.dari} max={draf.sampai} onChange={(e) => setDraf({ ...draf, dari: e.target.value })} className={`${cls} mt-1 w-full`} /></label>
        <label className="text-xs font-semibold text-stone-600">Sampai<input type="date" value={draf.sampai} min={draf.dari} onChange={(e) => setDraf({ ...draf, sampai: e.target.value })} className={`${cls} mt-1 w-full`} /></label>
        <label className="text-xs font-semibold text-stone-600">2. Outlet
          <select value={draf.outlet_ids[0] ?? ""} onChange={(e) => setDraf({ ...draf, outlet_ids: e.target.value ? [e.target.value] : [] })} className={`${cls} mt-1 w-full`}>
            {outlets.length > 1 && <option value="">Semua outlet</option>}
            {outlets.map((o) => <option key={o.id} value={o.id}>{o.nama}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-stone-600">Kanal
          <select value={draf.kanal} onChange={(e) => setDraf({ ...draf, kanal: e.target.value })} className={`${cls} mt-1 w-full`}>
            {KANAL.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
          </select>
        </label>
        <div className="flex items-end">
          <button type="button" disabled={pending} onClick={() => terapkan()} className="w-full rounded-lg bg-kopi-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
            {pending ? "Memuat…" : "3. Terapkan"}
          </button>
        </div>
        {berubah && <p className="text-xs text-amber-700 sm:col-span-2 lg:col-span-5">⚠️ Filter berubah — klik Terapkan untuk memuat data.</p>}
      </section>

      <div className="flex flex-wrap gap-1 rounded-xl bg-stone-100 p-1">
        {([["menu", "📦 Kuantitas per menu"], ["rekap", "📅 Rekap menu per hari"], ["jam", "⏰ Jam ramai"]] as [Tab, string][]).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={`flex-1 rounded-lg px-3 py-2 text-sm font-semibold ${tab === k ? "bg-white text-kopi-900 shadow-sm" : "text-stone-600"}`}>{l}</button>
        ))}
      </div>

      {galat && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{galat}</p>}
      {data && <p className="text-xs text-stone-500">{namaOutlet} · {data.dari} s/d {data.sampai} · {data.jumlah_hari} hari ada penjualan · transaksi lunas, hari operasional tutup buku 03.00 WIB.</p>}

      {data && tab === "menu" && (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-4">
            <StatTile label="Total qty terjual" value={ang(menuTampil.reduce((n, m) => n + Number(m.qty), 0))} />
            <StatTile label="Jumlah menu" value={ang(menuTampil.length)} />
            <StatTile label="Penjualan kotor" value={rp(menuTampil.reduce((n, m) => n + Number(m.omzet), 0))} />
            <StatTile label="Menu terlaris" value={menuTampil[0]?.nama ?? "-"} sub={menuTampil[0] ? `${ang(menuTampil[0].qty)} porsi` : undefined} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input value={cariMenu} onChange={(e) => setCariMenu(e.target.value)} placeholder="Cari menu…" className={`${cls} min-w-0 flex-1 basis-48`} />
            <select value={kat} onChange={(e) => setKat(e.target.value)} className={cls} aria-label="Kategori"><option value="">Semua kategori</option>{kategori.map((k) => <option key={k}>{k}</option>)}</select>
            {tombolUnduh("menu", !menuTampil.length)}
          </div>
          <ChartCard title="Menu terlaris (qty)" sub="20 teratas sesuai filter" rows={menuTampil.slice(0, 20).map((m) => ({ menu: m.nama, qty: Number(m.qty) }))} cols={[{ key: "menu", label: "Menu" }, { key: "qty", label: "Qty" }]}>
            <BarList data={menuTampil.slice(0, 20).map((m) => ({ name: m.nama, value: Number(m.qty) }))} money={false} unit=" porsi" />
          </ChartCard>
          <div className="max-h-[70vh] overflow-auto rounded-2xl border border-matur-200 bg-white">
            <table className="min-w-full text-sm">
              <thead className="sticky top-0 bg-[#c5e0b3] text-left">
                <tr>
                  <th className="px-3 py-2">No</th><th className="px-3 py-2">Menu</th><th className="px-3 py-2">Kategori</th><th className="px-3 py-2 text-right">Qty</th>
                  {outlets.length > 1 && !aktif.outlet_ids.length && outlets.map((o) => <th key={o.id} className="px-3 py-2 text-right">{o.nama.replace("Ruma Kopi ", "")}</th>)}
                  <th className="px-3 py-2 text-right">Transaksi</th><th className="px-3 py-2 text-right">Penjualan kotor</th>{data.hpp && <th className="px-3 py-2 text-right">HPP</th>}<th className="px-3 py-2">Varian</th>
                </tr>
              </thead>
              <tbody>
                {menuTampil.map((m, i) => (
                  <tr key={m.menu_id} className="border-t align-top hover:bg-amber-50/40">
                    <td className="px-3 py-1.5 text-stone-500">{i + 1}</td>
                    <td className="px-3 py-1.5 font-semibold">{m.nama}</td>
                    <td className="px-3 py-1.5 text-stone-500">{m.kategori}</td>
                    <td className="px-3 py-1.5 text-right font-bold tabular-nums">{ang(m.qty)}</td>
                    {outlets.length > 1 && !aktif.outlet_ids.length && outlets.map((o) => <td key={o.id} className="px-3 py-1.5 text-right tabular-nums">{ang(m.per_outlet?.[o.id] ?? 0)}</td>)}
                    <td className="px-3 py-1.5 text-right tabular-nums">{ang(m.transaksi)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{rp(m.omzet)}</td>
                    {data.hpp && <td className="px-3 py-1.5 text-right tabular-nums">{rp(m.hpp ?? 0)}</td>}
                    <td className="px-3 py-1.5 text-xs text-stone-600">{(m.varian ?? []).filter((v) => v.varian).map((v) => `${v.varian} (${ang(v.qty)})`).join(", ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!menuTampil.length && <p className="p-6 text-center text-sm text-stone-500">Tidak ada menu yang cocok.</p>}
          </div>
        </div>
      )}

      {data && tab === "rekap" && <RekapMenu data={data} draf={draf} setDraf={setDraf} aktif={aktif} terapkan={terapkan} pending={pending} tombolUnduh={tombolUnduh} />}

      {data && tab === "jam" && <JamRamai data={data} tombolUnduh={tombolUnduh} />}
    </div>
  );
}

function RekapMenu({ data, draf, setDraf, aktif, terapkan, pending, tombolUnduh }: {
  data: HasilMenuJam; draf: FilterMenuJam; setDraf: (f: FilterMenuJam) => void; aktif: FilterMenuJam; terapkan: (f?: FilterMenuJam) => void; pending: boolean;
  tombolUnduh: (jenis: Tab, mati?: boolean) => React.ReactNode;
}) {
  const [cari, setCari] = useState("");
  const pilih = new Set(draf.menu_ids);
  const kategori = [...new Set(data.menu.map((m) => m.kategori))].sort();
  const daftar = data.menu.filter((m) => !cari.trim() || m.nama.toLowerCase().includes(cari.trim().toLowerCase()) || m.kategori.toLowerCase().includes(cari.trim().toLowerCase()));
  const ubah = (ids: string[]) => setDraf({ ...draf, menu_ids: [...new Set(ids)].slice(0, 200) });
  const r = aktif.menu_ids.length ? rekapHarian(data, aktif.menu_ids) : null;
  return (
    <div className="space-y-3">
      <section className="space-y-2 rounded-2xl border border-matur-200 bg-white p-4">
        <p className="text-sm font-semibold text-kopi-900">Pilih menu yang mau direkap (bisa beberapa, mis. semua varian KSK atau satu series)</p>
        <div className="flex flex-wrap gap-2">
          <input value={cari} onChange={(e) => setCari(e.target.value)} placeholder="Ketik nama menu, mis. KSK / Kopi Susu Keluarga…" className={`${cls} min-w-0 flex-1 basis-60`} />
          <select value="" onChange={(e) => e.target.value && ubah([...draf.menu_ids, ...data.menu.filter((m) => m.kategori === e.target.value).map((m) => m.menu_id)])} className={cls} aria-label="Tambah satu kategori">
            <option value="">+ Pilih satu kategori/series</option>
            {kategori.map((k) => <option key={k}>{k}</option>)}
          </select>
          {cari.trim() && <button type="button" onClick={() => ubah([...draf.menu_ids, ...daftar.map((m) => m.menu_id)])} className="rounded-lg border px-3 py-2 text-sm font-semibold">Centang semua hasil cari</button>}
          {!!draf.menu_ids.length && <button type="button" onClick={() => ubah([])} className="rounded-lg border px-3 py-2 text-sm text-red-700">Kosongkan</button>}
        </div>
        <div className="grid max-h-56 gap-1 overflow-auto rounded-lg border p-2 sm:grid-cols-2 lg:grid-cols-3">
          {daftar.map((m) => (
            <label key={m.menu_id} className={`flex items-center gap-2 rounded px-2 py-1 text-sm ${pilih.has(m.menu_id) ? "bg-amber-50 font-semibold" : ""}`}>
              <input type="checkbox" checked={pilih.has(m.menu_id)} onChange={(e) => ubah(e.target.checked ? [...draf.menu_ids, m.menu_id] : draf.menu_ids.filter((x) => x !== m.menu_id))} />
              <span className="min-w-0 flex-1 truncate">{m.nama}</span><span className="text-xs text-stone-400">{ang(m.qty)}</span>
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={pending || !draf.menu_ids.length} onClick={() => terapkan(draf)} className="rounded-lg bg-kopi-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
            {pending ? "Memuat…" : `Tampilkan rekap ${draf.menu_ids.length} menu`}
          </button>
          <span className="text-xs text-stone-500">Daftar menu mengikuti periode & outlet yang diterapkan. Untuk satu bulan penuh, atur tanggal 1 s/d akhir bulan lalu Terapkan.</span>
        </div>
      </section>
      {r && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <StatTile label="Total qty" value={ang(r.totalQty)} sub={`${r.kolom.length} menu`} />
            <StatTile label="Rata-rata per hari" value={ang(r.totalQty / Math.max(1, r.baris.length))} />
            <StatTile label="Penjualan kotor" value={rp(r.totalOmzet)} />
          </div>
          <ChartCard
            title="Qty per hari"
            sub={r.kolom.length > 8 ? "Grafik menampilkan total; rincian per menu ada di tabel" : "Satu garis per menu"}
            rows={r.baris.map((b) => ({ tanggal: b.tanggal, qty: b.total }))}
            cols={[{ key: "tanggal", label: "Tanggal" }, { key: "qty", label: "Qty" }]}
            toolbar={tombolUnduh("rekap")}
          >
            <TrendChart
              money={false}
              unit=" porsi"
              data={r.baris.map((b) => ({ label: b.tanggal.slice(8) + "/" + b.tanggal.slice(5, 7), total: b.total, ...Object.fromEntries(r.kolom.map((k, i) => [k.id, b.qty[i]])) }))}
              series={r.kolom.length > 8 ? [{ key: "total", name: "Total", color: SERIES[0] }] : r.kolom.map((k, i) => ({ key: k.id, name: k.nama, color: SERIES[i % SERIES.length] }))}
            />
          </ChartCard>
          <div className="flex justify-end">{tombolUnduh("rekap")}</div>
          <div className="max-h-[70vh] overflow-auto rounded-2xl border border-matur-200 bg-white">
            <table className="min-w-full text-sm">
              <thead className="sticky top-0 bg-[#c5e0b3]">
                <tr><th className="sticky left-0 bg-[#c5e0b3] px-3 py-2 text-left">Tanggal</th>{r.kolom.map((k) => <th key={k.id} className="px-3 py-2 text-right">{k.nama}</th>)}<th className="px-3 py-2 text-right">Total qty</th><th className="px-3 py-2 text-right">Penjualan</th></tr>
              </thead>
              <tbody>
                {r.baris.map((b) => (
                  <tr key={b.tanggal} className="border-t">
                    <td className="sticky left-0 bg-white px-3 py-1.5 whitespace-nowrap">{new Date(b.tanggal + "T00:00:00").toLocaleDateString("id-ID", { weekday: "short", day: "2-digit", month: "short" })}</td>
                    {b.qty.map((q, i) => <td key={i} className={`px-3 py-1.5 text-right tabular-nums ${q ? "" : "text-stone-300"}`}>{ang(q)}</td>)}
                    <td className="px-3 py-1.5 text-right font-bold tabular-nums">{ang(b.total)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{rp(b.omzet)}</td>
                  </tr>
                ))}
                <tr className="border-t-2 bg-[#c5e0b3] font-bold">
                  <td className="sticky left-0 bg-[#c5e0b3] px-3 py-2">TOTAL</td>{r.total.map((t, i) => <td key={i} className="px-3 py-2 text-right tabular-nums">{ang(t)}</td>)}
                  <td className="px-3 py-2 text-right tabular-nums">{ang(r.totalQty)}</td><td className="px-3 py-2 text-right tabular-nums">{rp(r.totalOmzet)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function JamRamai({ data, tombolUnduh }: { data: HasilMenuJam; tombolUnduh: (jenis: Tab, mati?: boolean) => React.ReactNode }) {
  const j = ringkasJam(data);
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-4">
        <StatTile label="Total transaksi" value={ang(j.totalTrx)} />
        {j.puncak.map((p, i) => <StatTile key={p.jam} label={`Jam ramai #${i + 1}`} value={labelJam(p.jam)} sub={`${ang(p.transaksi)} transaksi · rata-rata ${ang(p.rata)}/hari`} />)}
      </div>
      <div className="flex justify-end">{tombolUnduh("jam", !j.jam.length)}</div>
      <ChartCard title="Transaksi per jam" sub="Jumlah transaksi selama periode" rows={j.jam.map((x) => ({ jam: labelJam(x.jam), trx: Number(x.transaksi) }))} cols={[{ key: "jam", label: "Jam" }, { key: "trx", label: "Transaksi" }]}>
        <BarList data={j.jam.map((x) => ({ name: labelJam(x.jam), value: Number(x.transaksi) }))} money={false} unit=" trx" />
      </ChartCard>
      <ChartCard title="Peta jam ramai (hari × jam)" sub="Jumlah transaksi selama periode; makin gelap makin ramai" rows={j.hariJam.map((c) => ({ hari: NAMA_HARI[c.hari], jam: labelJam(c.jam), trx: Number(c.transaksi) }))} cols={[{ key: "hari", label: "Hari" }, { key: "jam", label: "Jam" }, { key: "trx", label: "Transaksi" }]}>
        <Heatmap cells={data.hari_jam.map((c) => ({ dow: c.hari % 7, jam: c.jam, trx: Number(c.transaksi) }))} scrollJam />
      </ChartCard>
      <div className="max-h-[60vh] overflow-auto rounded-2xl border border-matur-200 bg-white">
        <table className="min-w-full text-sm">
          <thead className="sticky top-0 bg-[#c5e0b3]"><tr><th className="px-3 py-2 text-left">Jam</th><th className="px-3 py-2 text-right">Transaksi</th><th className="px-3 py-2 text-right">Rata-rata / hari</th><th className="px-3 py-2 text-right">Penjualan</th><th className="px-3 py-2 text-right">Persentase</th></tr></thead>
          <tbody>
            {j.jam.map((x) => (
              <tr key={x.jam} className={`border-t ${j.puncak.some((p) => p.jam === x.jam) ? "bg-amber-50 font-semibold" : ""}`}>
                <td className="px-3 py-1.5">{labelJam(x.jam)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{ang(x.transaksi)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{ang(x.rata)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{rp(x.omzet)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{j.totalTrx ? ang((Number(x.transaksi) / j.totalTrx) * 100) : 0}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
