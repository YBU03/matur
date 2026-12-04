"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link, { Spinner } from "@/components/memuat";
import { LaporanDokumen } from "./laporan-dokumen";
import { siapkanLaporanDokumen, visualLaporan } from "@/lib/laporan-tampilan";
import { namaBulan, type Laporan, type Perusahaan } from "@/lib/laporan";
import { periksaPratinjau } from "@/lib/laporan-pratinjau";
const KOSONG: Laporan[] = [];
export function PratinjauLaporan({
  l,
  pt,
  semua = KOSONG,
  onEdit,
  kembaliHref,
  kembaliLabel = "Kembali ke editor",
  belumDisimpan = false,
  versi,
  simulasi = false,
}: {
  l: Laporan;
  pt: Perusahaan | null;
  semua?: Laporan[];
  onEdit?: () => void;
  kembaliHref?: string;
  kembaliLabel?: string;
  belumDisimpan?: boolean;
  versi?: string | null;
  simulasi?: boolean;
}) {
  const [tab, setTab] = useState<"dokumen" | "pdf">("dokumen");
  const [busy, setBusy] = useState(false),
    [url, setUrl] = useState<string | null>(null),
    [error, setError] = useState("");
  const alive = useRef(false),
    blob = useRef<string | null>(null),
    generation = useRef(0);
  useEffect(() => {
    alive.current = true;
    generation.current++;
    setUrl(null);
    setBusy(false);
    setError("");
    return () => {
      alive.current = false;
      generation.current++;
      if (blob.current) {
        URL.revokeObjectURL(blob.current);
        blob.current = null;
      }
    };
  }, [l, pt, semua]);
  const siap = useMemo(() => siapkanLaporanDokumen(l, pt), [l, pt]);
  const visual = useMemo(() => visualLaporan(siap.l, semua), [siap.l, semua]);
  const cek = useMemo(() => periksaPratinjau(siap.l), [siap.l]);
  const invalid = cek.some((x) => x.serius);
  const label = simulasi
    ? "Pratinjau simulasi · tidak dapat diterbitkan"
    : belumDisimpan
      ? "Pratinjau isian terbaru · belum disimpan dan belum diterbitkan ke Mitra"
      : "Pratinjau draft tersimpan · belum diterbitkan melalui pratinjau ini";
  const back = onEdit ? (
    <button
      type="button"
      onClick={onEdit}
      className="mr-auto rounded-lg border bg-white px-3 py-2 text-sm font-semibold"
    >
      ← {kembaliLabel}
    </button>
  ) : (
    <Link
      href={kembaliHref ?? `/laporan?outlet=${l.outlet_id}`}
      className="mr-auto rounded-lg border bg-white px-3 py-2 text-sm font-semibold"
    >
      ← {kembaliLabel}
    </Link>
  );
  async function bukaPdf() {
    setTab("pdf");
    if (url || busy || invalid) return;
    setBusy(true);
    setError("");
    const nomor = generation.current;
    try {
      const { buatLaporanKeuanganPdf } = await import(
        "@/lib/laporan-keuangan-pdf"
      );
      const doc = await buatLaporanKeuanganPdf({
        l: siap.l,
        pt: siap.pt,
        visual,
        internal: true,
      });
      if (!alive.current || generation.current !== nomor) return;
      const u = URL.createObjectURL(doc.output("blob"));
      blob.current = u;
      setUrl(u);
    } catch {
      if (alive.current && generation.current === nomor)
        setError(
          "Pratinjau PDF belum dapat dibuat. Coba lagi atau kembali ke editor.",
        );
    } finally {
      if (alive.current && generation.current === nomor) setBusy(false);
    }
  }
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <header className="rounded-2xl border border-matur-200 bg-white p-4">
        <h1 className="text-xl font-bold">
          Pratinjau Laporan · {l.nama_outlet}
        </h1>
        <p className="mt-1 text-sm text-stone-600">
          {namaBulan(l.periode)} · {label}
        </p>
        {versi && (
          <p className="mt-2 text-xs text-stone-500">
            Versi tersimpan:{" "}
            {new Date(versi).toLocaleString("id-ID", {
              timeZone: "Asia/Jakarta",
            })}{" "}
            WIB
          </p>
        )}
        <p className="mt-2 text-xs text-stone-500">
          Membuka pratinjau tidak menyimpan perubahan atau menerbitkan laporan.
          Format mengikuti versi resmi; PDF diberi penanda Draft Internal dan
          tidak memakai tanda tangan resmi.
        </p>
      </header>
      <nav
        aria-label="Tampilan pratinjau"
        className="sticky top-14 z-30 flex flex-wrap gap-2 rounded-xl border border-matur-200 bg-white/95 p-2 lg:top-2"
      >
        {back}
        <button
          type="button"
          aria-pressed={tab === "dokumen"}
          onClick={() => setTab("dokumen")}
          className={`rounded-lg px-3 py-2 text-sm font-semibold ${tab === "dokumen" ? "bg-matur-500 text-white" : "border"}`}
        >
          Dokumen
        </button>
        <button
          type="button"
          aria-pressed={tab === "pdf"}
          onClick={() => void bukaPdf()}
          disabled={invalid || busy}
          className={`rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-50 ${tab === "pdf" ? "bg-matur-500 text-white" : "border"}`}
        >
          {busy ? <><Spinner /> Menyiapkan PDF…</> : "Pratinjau PDF"}
        </button>
      </nav>
      <section
        className={`rounded-xl border p-3 text-sm ${cek.length ? "border-amber-200 bg-amber-50" : "border-green-200 bg-green-50"}`}
      >
        <h2 className="font-semibold">Pemeriksaan sebelum terbit</h2>
        {cek.length ? (
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {cek.map((x) => (
              <li key={x.teks}>{x.teks}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-1">
            Pemeriksaan dasar tidak menemukan peringatan. Angka dan sumber tetap
            perlu diperiksa akunting.
          </p>
        )}
        <p className="mt-2 text-xs">
          Pemeriksaan ini tidak mengubah angka atau menandai pembayaran sebagai
          lunas.
        </p>
      </section>
      {invalid ? (
        <p
          role="alert"
          className="rounded-xl bg-red-50 p-3 text-sm text-red-700"
        >
          Dokumen belum dapat ditampilkan. Perbaiki bagian yang belum valid di
          editor.
        </p>
      ) : tab === "dokumen" ? (
        <LaporanDokumen
          l={l}
          pt={pt}
          semua={semua}
          internal
          toolbarSticky={false}
          keteranganInternal={label}
          navigasiKembali={
            <span className="mr-auto text-xs text-stone-500">
              Unduhan dari isian yang sedang ditampilkan
            </span>
          }
        />
      ) : (
        <section className="rounded-2xl border bg-white p-3">
          {busy && (
            <p role="status" className="p-4">
              Menyiapkan PDF di perangkat ini…
            </p>
          )}
          {error && (
            <div role="alert" className="p-3 text-red-700">
              {error}
              <button
                type="button"
                onClick={() => void bukaPdf()}
                className="ml-2 underline"
              >
                Coba lagi
              </button>
            </div>
          )}
          {url && (
            <>
              <a
                href={url}
                download={`Draft Internal - ${l.nama_outlet} ${namaBulan(l.periode)}.pdf`}
                className="mb-3 inline-block rounded-lg bg-matur-500 px-4 py-2 text-sm font-semibold text-white"
              >
                Unduh PDF Draft
              </a>
              <p className="mb-3 text-xs text-stone-500">
                Jika perangkat tidak mendukung tampilan PDF, gunakan tombol
                unduh atau tab Dokumen.
              </p>
              <iframe
                title={`Pratinjau PDF ${l.nama_outlet} ${namaBulan(l.periode)}`}
                src={url}
                className="h-[75dvh] w-full rounded-lg border"
              />
            </>
          )}
        </section>
      )}
    </div>
  );
}
