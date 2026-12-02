import Link from "next/link";
import { MaintenanceToggle } from "@/components/maintenance-toggle";
import type { ReactNode } from "react";
export function MaintenanceHub({
  tab,
  m,
  children,
}: {
  tab: "ringkasan" | "foto" | "mode";
  m: { aktif: boolean; pesan: string | null } | null;
  children?: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-wider text-matur-600">
          Pengelolaan sistem
        </p>
        <h1 className="mt-1 text-2xl font-bold">Maintenance & Penyimpanan</h1>
        <p className="mt-2 text-sm text-stone-500">
          Kelola masa simpan foto, pembersihan, dan mode maintenance dalam satu
          tempat.
        </p>
      </header>
      <nav
        aria-label="Bagian maintenance"
        className="flex flex-wrap gap-2 rounded-2xl border border-matur-100 bg-white p-2"
      >
        {[
          ["ringkasan", "Ringkasan"],
          ["foto", "Foto & Pembersihan"],
          ["mode", "Mode Maintenance"],
        ].map(([key, label]) => (
          <Link
            key={key}
            prefetch={false}
            aria-current={tab === key ? "page" : undefined}
            href={`/pengaturan/maintenance?tab=${key}`}
            className={`rounded-xl px-4 py-3 text-sm font-semibold ${tab === key ? "bg-matur-500 text-white" : "text-stone-600 hover:bg-matur-50"}`}
          >
            {label}
          </Link>
        ))}
      </nav>
      {tab === "foto" ? (
        children
      ) : tab === "mode" ? (
        <section className="space-y-4">
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
            <h2 className="font-bold">Atur akses selama perawatan</h2>
            <p className="mt-1 text-sm">
              Saat mode ini aktif, pengguna termasuk kasir POS melihat layar
              maintenance. Owner dan Admin Pusat tetap bisa masuk. Gunakan
              setelah berkoordinasi dengan outlet.
            </p>
          </div>
          <MaintenanceToggle aktif={m!.aktif} pesan={m!.pesan} />
        </section>
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-matur-200 bg-white p-5">
              <p className="text-sm text-stone-500">Mode maintenance</p>
              <p className="mt-2 text-xl font-bold">
                {m!.aktif ? "Aktif" : "Tidak aktif"}
              </p>
              <p className="mt-2 text-sm text-stone-500">
                {m!.aktif
                  ? "Pengguna operasional melihat layar perawatan."
                  : "Mode maintenance tidak membatasi akses pengguna."}
              </p>
              <Link
                prefetch={false}
                href="/pengaturan/maintenance?tab=mode"
                className="mt-4 inline-block font-semibold text-matur-600"
              >
                Kelola mode →
              </Link>
            </div>
            <div className="rounded-2xl border border-matur-200 bg-white p-5">
              <h2 className="font-bold">Foto absen & pembersihan</h2>
              <p className="mt-2 text-sm text-stone-500">
                Pilih masa simpan 7/30 hari, jadwal pembersihan, filter foto
                berdasarkan tanggal, dan lihat riwayat penghapusan.
              </p>
              <p className="mt-2 text-sm text-stone-500">
                Catatan absensi, jam, lokasi dan rekap tetap disimpan.
              </p>
              <Link
                prefetch={false}
                href="/pengaturan/maintenance?tab=foto"
                className="mt-4 inline-block font-semibold text-matur-600"
              >
                Kelola penyimpanan →
              </Link>
            </div>
          </section>
          <section className="rounded-2xl border border-dashed border-stone-300 bg-stone-50 p-5">
            <h2 className="font-bold">Pemantauan server & backup</h2>
            <span className="mt-2 inline-block rounded-full bg-stone-200 px-3 py-1 text-xs font-semibold">
              Belum terhubung
            </span>
            <p className="mt-3 text-sm text-stone-600">
              CPU, RAM, Disk I/O, kapasitas server dan status backup belum
              tersedia di panel ini. Integrasi disiapkan setelah VPS tersedia.
            </p>
            <p className="mt-2 text-sm text-stone-500">
              Halaman ini tidak menjalankan pemantauan berkala. Data foto baru
              dimuat saat tab Foto & Pembersihan dibuka.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
