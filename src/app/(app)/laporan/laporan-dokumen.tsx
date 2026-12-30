import { LaporanReimburseRincian } from "@/components/laporan-reimburse-rincian";
import { totalReimburse } from "@/lib/laporan-reimburse";
import Link from "@/components/memuat";
import { LaporanSumberExcel } from "@/components/laporan-sumber-excel";
import { formatRupiah as formatRupiahBiasa, formatTanggal } from "@/lib/format";
import {
  hitung,
  namaBulan,
  type Laporan,
  type Perusahaan,
} from "@/lib/laporan";
import { UnduhExcel } from "./[id]/excel";
import { UnduhPdf } from "./[id]/pdf";
import { LaporanVisual } from "./[id]/visual";
import { rupiahLaporan } from "@/lib/laporan-rekap";
import { siapkanLaporanDokumen, visualLaporan } from "@/lib/laporan-tampilan";
export function LaporanDokumen({
  l,
  pt,
  semua = [],
  internal = false,
  pendamping,
  keteranganInternal,
  navigasiKembali,
  toolbarSticky = true,
}: {
  l: Laporan;
  pt: Perusahaan | null;
  semua?: Laporan[];
  internal?: boolean;
  pendamping?: React.ReactNode;
  keteranganInternal?: string;
  navigasiKembali?: React.ReactNode;
  toolbarSticky?: boolean;
}) {
  const prepared = siapkanLaporanDokumen(l, pt);
  l = prepared.l;
  pt = prepared.pt;
  const h = hitung(l);
  const bulan = namaBulan(l.periode);
  const visual = visualLaporan(l, semua);
  const formatRupiah = l.sumber_excel ? rupiahLaporan : formatRupiahBiasa;
  const Row = (props: React.ComponentProps<typeof BarisLaporan>) => (
    <BarisLaporan {...props} format={formatRupiah} />
  );

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {internal && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">
          {keteranganInternal ??
            "Preview Internal · belum dibagikan ke Mitra. Data tersimpan; buka editor untuk perhitungan terbaru."}
        </p>
      )}
      <nav
        aria-label="Navigasi laporan"
        className={`${toolbarSticky ? "sticky top-14 z-20 lg:top-2" : ""} flex flex-wrap items-center gap-2 rounded-xl border border-matur-200 bg-white/95 p-2 backdrop-blur`}
      >
        {navigasiKembali ?? (
          <Link
            href={`/laporan?outlet=${l.outlet_id}`}
            className="mr-auto rounded-lg border border-matur-300 bg-white px-3 py-2 text-sm font-semibold text-kopi-900"
          >
            ← Kembali ke daftar laporan
          </Link>
        )}
        <UnduhExcel
          internal={internal}
          l={l}
          pt={
            (pt ?? {
              nama: "CV. Hazna Berkah Indonesia",
              alamat: null,
              email: null,
              telepon: null,
            }) as Perusahaan
          }
        />
        <UnduhPdf
          internal={internal}
          l={l}
          visual={visual}
          pt={
            (pt ?? {
              nama: "CV. Hazna Berkah Indonesia",
              alamat: null,
              email: null,
              telepon: null,
            }) as Perusahaan
          }
        />
      </nav>
      {pendamping}

      <LaporanVisual v={visual} />

      <article className="space-y-5 rounded-2xl border border-matur-200 bg-white p-4 sm:p-6">
        <header className="flex items-center gap-3 border-b-2 border-kopi-900 pb-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- logo kop surat */}
          <img
            src="/brand/hazna-logo.png"
            alt="Hazna Berkah Indonesia"
            className="h-14 w-auto shrink-0 sm:h-16"
          />
          <div className="min-w-0 flex-1 text-center">
            <p className="text-lg font-extrabold uppercase">
              {pt?.nama ?? "CV. Hazna Berkah Indonesia"}
            </p>
            {pt?.alamat && (
              <p className="text-xs text-stone-600">{pt.alamat}</p>
            )}
            {(pt?.email || pt?.telepon) && (
              <p className="text-xs text-stone-600">
                Email: {pt?.email} · Telp: {pt?.telepon}
              </p>
            )}
          </div>
        </header>
        <h1 className="text-center text-xl font-bold uppercase">
          Laporan Keuangan {l.nama_outlet}
        </h1>
        <p className="-mt-3 text-center text-sm text-stone-500">
          Periode {bulan}
        </p>

        <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[auto_1fr]">
          {[
            ["Nama Outlet", l.nama_outlet],
            [
              "Tanggal Mulai Operasional",
              l.outlet?.tgl_mulai ? formatTanggal(l.outlet.tgl_mulai) : "-",
            ],
            ["Jam Operasional", l.outlet?.jam_operasional ?? "-"],
            ["Periode Laporan", bulan],
            ["Mitra", l.mitra ?? "-"],
            ["Penanggung Jawab Laporan", l.pj_laporan ?? "-"],
            ["Jumlah Karyawan", `${l.karyawan.length} orang`],
          ].map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-stone-500">{k}</dt>
              <dd className="font-medium">{v}</dd>
            </div>
          ))}
        </dl>
        {l.karyawan.length > 0 && (
          <ol className="ml-5 list-decimal text-sm text-stone-700 sm:columns-2">
            {l.karyawan.map((k) => (
              <li key={k}>{k}</li>
            ))}
          </ol>
        )}

        <Bagian judul="Modal Outlet">
          <Row k="Saldo awal" v={l.modal_awal} />
        </Bagian>

        <Bagian judul="Harga Pokok Penjualan">
          <Row k="Persediaan awal barang dagangan" v={l.persediaan_awal} />
          <Row k="Pembelian bahan baku" v={l.pembelian} op="+" />
          {Number(l.tagihan_titipan ?? 0) > 0 && (
            <Row
              k={
                (l.rincian_titipan ?? []).length === 1
                  ? `Tagihan titipan ${l.rincian_titipan![0].produsen} (yang terjual)`
                  : "Tagihan titipan produsen (yang terjual)"
              }
              v={Number(l.tagihan_titipan)}
              op="+"
            />
          )}
          {(l.rincian_titipan ?? []).length > 1 &&
            l.rincian_titipan!.map((r) => (
              <Row key={r.produsen} k={`· ${r.produsen}`} v={r.jumlah} indent />
            ))}
          <Row k="Barang yang tersedia untuk dijual" v={h.tersedia} sub />
          <Row
            k="Persediaan akhir barang dagangan"
            v={l.persediaan_akhir}
            op="−"
          />
          <Row k="Harga pokok penjualan" v={h.hpp} total />
        </Bagian>

        <Bagian judul="Laba Rugi">
          <p className="pt-1 text-xs font-semibold uppercase text-stone-500">
            Pendapatan
          </p>
          {l.pendapatan.map((p) => (
            <Row key={p.nama} k={p.nama} v={p.jumlah} indent />
          ))}
          <Row k="Discount" v={-l.diskon} indent />
          <Row k="Total penjualan" v={h.totalPenjualan} sub />
          <p className="pt-2 text-xs font-semibold uppercase text-stone-500">
            Pengeluaran
          </p>
          <Row k="Bahan baku (HPP)" v={h.hpp} indent />
          <Row k="Laba kotor" v={h.labaKotor} sub />
          <p className="pt-2 text-xs font-semibold uppercase text-stone-500">
            Beban operasional
          </p>
          <Row
            k={`Sedekah ${String(l.persen_sedekah).replace(".", ",")}%`}
            v={l.sedekah}
            indent
          />
          {l.beban.map((b) => (
            <Row key={b.nama} k={b.nama} v={b.jumlah} indent />
          ))}
          <Row k="Total beban operasional" v={h.totalBeban} sub />
          <Row k="Laba bersih" v={h.labaBersih} total />
        </Bagian>

        <Bagian judul="Sharing Profit">
          <Row k="Modal awal" v={l.modal_awal} />
          <Row k="Laba outlet" v={h.labaBersih} op="+" />
          <Row k="Modal" v={h.modal} sub />
          {l.bagi_hasil.map((b) => (
            <Row
              key={b.nama}
              k={`${/pengelola/i.test(b.nama) ? "Untuk" : "Bagi hasil a.n"} ${b.nama} ${b.persen}%`}
              v={b.jumlah}
              indent
            />
          ))}
          <Row k="Modal akhir" v={l.modal_awal} total />
        </Bagian>

        <Bagian judul="Saldo Sedekah">
          <Row k="Sedekah bulan ini" v={l.sedekah} />
          <Row k="Disalurkan (Kelola Pusat)" v={-l.sedekah} />
          <Row k="Saldo" v={0} total />
        </Bagian>

        <LaporanReimburseRincian laporan={l} />
        <Bagian judul="Penerimaan Transfer Periode Pelaporan">
          <ul className="divide-y text-sm">
            {l.transfer.map((t, i) => (
              <li key={t.keterangan} className="flex items-start gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{t.keterangan}</p>
                  {totalReimburse(l.reimburse, `transfer:${i + 1}`) > 0 && <p className="text-xs text-stone-600">Hak sebelum reimburse {formatRupiah(t.jumlah - totalReimburse(l.reimburse, `transfer:${i + 1}`))} + reimburse {formatRupiah(totalReimburse(l.reimburse, `transfer:${i + 1}`))}</p>}
                  <p className="text-xs text-stone-500">
                    {t.no_rekening
                      ? `${t.bank} ${t.no_rekening} a.n ${t.atas_nama}`
                      : "Rekening belum dicantumkan"}
                  </p>
                </div>
                <span className="font-semibold tabular-nums">
                  {formatRupiah(t.jumlah)}
                </span>
              </li>
            ))}
            <li className="flex justify-between py-2 font-bold">
              <span>Total</span>
              <span className="tabular-nums">
                {formatRupiah(h.totalTransfer)}
              </span>
            </li>
          </ul>
        </Bagian>

        <footer className="flex justify-end pt-2 text-center text-sm">
          <div>
            <p>
              {l.kota_terbit},{" "}
              {l.tgl_terbit ? formatTanggal(l.tgl_terbit) : "-"}
            </p>
            {/* eslint-disable-next-line @next/next/no-img-element -- tanda tangan & stempel */}
            <img
              hidden={internal}
              src="/brand/ttd-hazna.png"
              alt="Tanda tangan"
              className="mx-auto my-1 h-20 w-auto"
            />
            <p className="font-bold underline">{l.penandatangan}</p>
            <p className="text-stone-500">{l.jabatan_penandatangan}</p>
          </div>
        </footer>
        {l.catatan && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Catatan: {l.catatan}
          </p>
        )}
      </article>
      {l.sumber_excel && (
        <details className="rounded-2xl border border-matur-200 bg-white p-4">
          <summary className="cursor-pointer font-semibold">
            Lampiran lengkap & Excel sumber
          </summary>
          <div className="mt-4">
            <LaporanSumberExcel
              sumber={l.sumber_excel}
              outletId={l.outlet_id}
              internal={internal}
            />
          </div>
        </details>
      )}
    </div>
  );
}

function Bagian({
  judul,
  children,
}: {
  judul: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h2 className="mb-1 rounded-lg bg-matur-100 px-3 py-1.5 text-sm font-bold uppercase text-kopi-900">
        {judul}
      </h2>
      <div className="px-1">{children}</div>
    </section>
  );
}

function BarisLaporan({
  k,
  v,
  op,
  sub,
  total,
  indent,
  format = formatRupiahBiasa,
}: {
  k: string;
  v: number;
  op?: string;
  sub?: boolean;
  total?: boolean;
  indent?: boolean;
  format?: (n: number) => string;
}) {
  return (
    <div
      className={`flex items-baseline gap-2 py-1 text-sm ${sub ? "border-t font-semibold" : ""} ${total ? "border-t-2 border-kopi-900 font-bold" : ""}`}
    >
      <span className={`min-w-0 flex-1 ${indent ? "pl-3 text-stone-700" : ""}`}>
        {k}
      </span>
      <span
        className={`whitespace-nowrap tabular-nums ${total ? "text-base" : ""}`}
      >
        {format(v)}
      </span>
      <span className="w-4 text-xs text-stone-400">{op ?? ""}</span>
    </div>
  );
}
