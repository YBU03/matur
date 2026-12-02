import Link from "next/link";
import { Suspense } from "react";
import { loadDashboardPos } from "@/lib/dashboard-pos";
import { DashboardLive } from "@/components/dashboard-live";
import { sidikDashboard } from "@/lib/dashboard-sidik";
import { HeaderHalaman, tombolHeader } from "@/components/ui-halaman";
import { Filters } from "../dashboard/filters";
import { SalesDashboard } from "../dashboard/sales";
import { KartuOmzetHariIni } from "../dashboard/omzet-hari-ini";
import { tabKelas } from "@/components/ui-halaman";
import { Komparasi } from "./komparasi";

export default async function DashboardPos({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sidik = await sidikDashboard();
  const { outlets, outletId, mode, error, sp } = await loadDashboardPos(
    await searchParams,
  );
  return (
    <div className="space-y-5">
      <DashboardLive awal={sidik} />
      <HeaderHalaman
        ikon="📊"
        judul="Dashboard POS"
        keterangan="Pantau omzet, transaksi, menu terlaris, dan kinerja outlet."
        aksi={
          <Link href="/laporan" className={tombolHeader}>
            📑 Laporan Keuangan ›
          </Link>
        }
      />
      <nav className={tabKelas.wadah} aria-label="Tampilan Dashboard POS">
        {(
          [
            ["ringkasan", "📊 Ringkasan"],
            ["komparasi", "⚔️ Komparasi"],
          ] as const
        ).map(([k, l]) => (
          <Link
            key={k}
            href={`/dashboard-pos?tab=${k}${mode === "simulasi" ? "&mode=simulasi" : ""}`}
            aria-current={
              (sp.tab === "komparasi" ? "komparasi" : "ringkasan") === k
                ? "page"
                : undefined
            }
            className={
              (sp.tab === "komparasi" ? "komparasi" : "ringkasan") === k
                ? tabKelas.aktif
                : tabKelas.pasif
            }
          >
            {l}
          </Link>
        ))}
      </nav>
      {error ? (
        <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-700">
          Daftar outlet belum dapat dimuat. Silakan muat ulang halaman.
        </p>
      ) : sp.tab === "komparasi" ? (
        <Suspense
          fallback={
            <div
              className="h-96 animate-pulse rounded-2xl bg-matur-50"
              aria-busy="true"
            />
          }
        >
          <Komparasi outlets={outlets} sp={sp} mode={mode} />
        </Suspense>
      ) : (
        <>
          <Suspense
            fallback={
              <div
                className="h-48 animate-pulse rounded-3xl bg-kopi-900/20"
                aria-busy="true"
              />
            }
          >
            <KartuOmzetHariIni
              outletId={outletId}
              outletNama={outlets.find((o) => o.id === outletId)?.nama}
              mode={mode}
            />
          </Suspense>
          {outlets.length === 0 && (
            <p className="rounded-xl border border-matur-200 bg-matur-50 p-3 text-sm">
              Belum ada outlet yang ditampilkan. Atur switch melalui{" "}
              <Link href="/master/outlet" className="font-semibold underline">
                menu Outlet
              </Link>
              .
            </p>
          )}
          <Filters outlets={outlets} canSim ringkasHp />
          <Suspense
            fallback={
              <div
                className="h-96 animate-pulse rounded-2xl bg-matur-50"
                aria-busy="true"
              />
            }
          >
            <SalesDashboard
              outlets={outlets}
              outletId={outletId}
              periode={sp.periode ?? "bulan"}
              kDari={sp.dari}
              kSampai={sp.sampai}
              mode={mode}
              ringkasHp
            />
          </Suspense>
        </>
      )}
    </div>
  );
}
