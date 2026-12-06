"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

export default function ErrorLaporanInternal({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <section className="space-y-3 rounded-2xl border border-matur-200 bg-white p-6">
      <h1 className="text-lg font-bold">Laporan internal belum dapat dibuka</h1>
      <p className="text-sm text-stone-600">Pemuatan data laporan terhenti. Silakan coba lagi.</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={pending} aria-busy={pending}
          onClick={() => startTransition(() => { router.refresh(); reset(); })}
          className="inline-flex items-center gap-2 rounded-lg bg-matur-700 px-4 py-2 font-semibold text-white disabled:opacity-70">
          {pending && <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
          {pending ? "Memuat…" : "Coba lagi"}
        </button>
        <Link href="/laporan" className="rounded-lg border border-matur-300 px-4 py-2 font-semibold text-matur-700">Kembali ke daftar laporan</Link>
      </div>
    </section>
  );
}
