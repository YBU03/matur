"use client";

// Indikator memuat kecil untuk halaman Akunting: spinner, link dengan spinner, penanda pindah halaman,
// halaman memuat ringkas, dan pesan gagal dengan tombol Coba lagi.
import NextLink, { useLinkStatus } from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition, type ComponentProps } from "react";

/** Spinner bulat kecil mengikuti warna teks. */
export function Spinner({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block size-3.5 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent align-[-2px] opacity-80 ${className}`}
    />
  );
}

function TandaLink() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <>
      <Spinner className="ml-1.5" />
      <span className="sr-only" role="status">Memuat…</span>
    </>
  );
}

/** Pengganti `next/link`: menampilkan spinner kecil selama halaman tujuan dimuat. */
export default function Link({ children, ...props }: ComponentProps<typeof NextLink>) {
  return (
    <NextLink {...props}>
      {children}
      <TandaLink />
    </NextLink>
  );
}

/** Penanda kecil mengambang "Memuat data…" di pojok kanan atas. */
export function PenandaMemuat({ aktif, label = "Memuat data…" }: { aktif: boolean; label?: string }) {
  if (!aktif) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed right-4 top-4 z-[60] flex items-center gap-2 rounded-full border border-matur-200 bg-white/95 px-3 py-1.5 text-xs font-semibold text-matur-800 shadow-md print:hidden"
    >
      <Spinner />
      {label}
    </div>
  );
}

/** router.push dengan status memuat (untuk filter outlet/bulan/tanggal). */
export function usePindah() {
  const router = useRouter();
  const [memuat, start] = useTransition();
  const pindah = useCallback(
    (url: string, opsi?: { scroll?: boolean }) => start(() => router.push(url, opsi)),
    [router],
  );
  return { pindah, memuat };
}

/** Isi `loading.tsx`: spinner kecil di area konten, tidak menutup menu. */
export function HalamanMemuat({ label = "Memuat data…" }: { label?: string }) {
  const [lama, setLama] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setLama(true), 6000);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="flex min-h-[40vh] flex-col items-center justify-center gap-2 text-center">
      <div className="flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-matur-800 shadow-sm ring-1 ring-matur-100">
        <Spinner className="size-4 text-matur-600" />
        {label}
      </div>
      {lama && <p className="max-w-xs text-xs text-stone-500">Data sedang ditarik dari server, mohon tunggu sebentar…</p>}
    </div>
  );
}

/** Isi `error.tsx`: pesan ramah + tombol Coba lagi, tanpa kehilangan menu. */
export function GagalMemuat({ reset }: { reset: () => void }) {
  const router = useRouter();
  const [memuat, start] = useTransition();
  const ulang = () =>
    start(() => {
      router.refresh();
      reset();
    });
  return (
    <div role="alert" className="mx-auto my-10 max-w-md rounded-2xl border border-amber-200 bg-amber-50 p-5 text-center">
      <p className="text-2xl">⏳</p>
      <h2 className="mt-1 text-base font-bold text-kopi-900">Data lambat dimuat</h2>
      <p className="mt-1 text-sm text-stone-600">
        Server sedang sibuk atau koneksi terputus. Data Anda aman, tidak ada yang berubah. Silakan coba lagi.
      </p>
      <button
        type="button"
        onClick={ulang}
        disabled={memuat}
        className="mt-4 inline-flex items-center gap-2 rounded-xl bg-matur-700 px-4 py-2 text-sm font-semibold text-white hover:bg-matur-800 disabled:opacity-70"
      >
        {memuat ? <><Spinner /> Memuat…</> : "↻ Coba lagi"}
      </button>
    </div>
  );
}
