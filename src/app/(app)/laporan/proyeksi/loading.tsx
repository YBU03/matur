export default function LoadingLaporanInternal() {
  return (
    <section className="rounded-2xl border border-matur-200 bg-white p-6" aria-busy="true">
      <div className="flex items-center gap-3" role="status">
        <span aria-hidden="true" className="h-6 w-6 shrink-0 animate-spin rounded-full border-2 border-matur-200 border-t-matur-700" />
        <div>
          <h1 className="text-lg font-bold">Membuka laporan internal…</h1>
          <p className="text-sm text-stone-600">Menyiapkan data laporan. Mohon tunggu sebentar.</p>
        </div>
      </div>
    </section>
  );
}
