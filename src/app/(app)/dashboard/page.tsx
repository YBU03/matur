import { RingkasPos } from "./ringkas-pos";
import { KartuOmzetHariIni } from "./omzet-hari-ini";
import { isAdminDashboardRole } from "@/lib/dashboard-navigation";
import { DashboardLive } from "@/components/dashboard-live";
import { sidikDashboard } from "@/lib/dashboard-sidik";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ROLES, type Role } from "@/lib/roles";
import { getSession } from "@/lib/session";
import { supabaseServer } from "@/lib/supabase/server";
import { ProjectDetailCharts, ProjectsOverview } from "./projects";
import { SalesDashboard } from "./sales";
import { Filters } from "./filters";
import { LaporanRingkas } from "./laporan-ringkas";
import { MitraRingkas } from "./mitra-ringkas";
import { rentang } from "./sales";
import { HrdOverview } from "./hrd-overview";
import { RingkasSdm } from "./ringkas-sdm";
import { RingkasStok } from "./ringkas-stok";

const PUSAT: Role[] = ["owner", "admin_pusat", "finance", "manajer_area"];
const OUTLET: Role[] = ["spv"];
const PROYEK: Role[] = ["mitra", "pic"];

export default async function Dashboard({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const s = await getSession();
  // sesi login habis / peran belum dipilih: arahkan, jangan sampai halaman error
  if (!s) redirect("/login");
  if (!s.active) redirect(s.assignments.length ? "/pilih-peran" : "/menunggu");
  const sidik = await sidikDashboard();
  const active = s.active;
  const r = ROLES[active.role];
  const sp = await searchParams;
  const pusat = PUSAT.includes(active.role);
  const gudangPusat = active.role === "admin_gudang";
  const lihatPenjualan = pusat || gudangPusat || OUTLET.includes(active.role);
  const adminHome = isAdminDashboardRole(active.role);
  const canSim = active.role === "owner" || active.role === "admin_pusat";
  // tampilan POS baru (kartu omzet hari ini + HP ringkas): Finance & Admin Gudang; Mitra di Beranda
  const kartuBaru = active.role === "finance" || active.role === "admin_gudang";

  let outlets: { id: string; nama: string; jam_operasional: string | null }[] =
    [];
  if (lihatPenjualan) {
    const supabase = await supabaseServer();
    const { data } = await supabase
      .from("outlet")
      .select("id, nama, jam_operasional")
      .eq("mode", "asli")
      .eq("tampil_dashboard_pos", true)
      .is("deleted_at", null)
      .order("nama");
    outlets = data ?? [];
  }
  let pendaftar = 0;
  // HRD menerima pendaftar umum; Gudang tetap menyaring penanda staf.
  const staf = active.role === "hrd" || active.role === "admin_gudang";
  if (canSim || staf) {
    const supabase = await supabaseServer();
    let q = supabase
      .from("pengguna")
      .select("id", { count: "exact", head: true })
      .eq("status", "menunggu");
    q = q.eq("akun_tablet", false);
    if (active.role === "admin_gudang")
      q = q.eq("permintaan->>jenis", "staf_outlet");
    const { count, error } = await q;
    if (error)
      throw new Error("Antrean pendaftar belum dapat dimuat: " + error.message);
    pendaftar = count ?? 0;
  }
  const outletId =
    pusat || gudangPusat
      ? outlets.some((o) => o.id === sp.outlet)
        ? sp.outlet!
        : null
      : active.outletId;

  // kas POS tersangkut (lewat batas shift) — Owner, SPV, Admin Gudang bisa menutupnya
  let tertinggal: { outlet: string }[] = [];
  let belumDihitung = 0;
  if (!adminHome && ["owner", "spv", "admin_gudang"].includes(active.role)) {
    const db = await supabaseServer();
    const [{ data }, { data: oto }] = await Promise.all([
      db.rpc("kas_tertinggal"),
      db.rpc("riwayat_kas_otomatis"),
    ]);
    tertinggal = (data ?? []) as { outlet: string }[];
    belumDihitung = ((oto ?? []) as { dihitung_at: string | null }[]).filter(
      (k) => !k.dihitung_at,
    ).length;
  }
  const lihatLaporan = pusat || active.role === "mitra";
  // tab: Harian (POS, seperti dasbor Luna) & Laporan Keuangan (bulanan); peran yang hanya punya salah satu tidak melihat tab
  const duaTab = !adminHome && lihatPenjualan && lihatLaporan;
  const tab = !lihatPenjualan
    ? "bulanan"
    : !lihatLaporan
      ? "harian"
      : sp.tab === "bulanan"
        ? "bulanan"
        : "harian";
  const r0 = rentang(
    sp.periode ?? (tab === "bulanan" ? "12bln" : "bulan"),
    sp.dari,
    sp.sampai,
  );
  const simulasi = canSim && sp.mode === "simulasi";
  const tabHref = (t: string) =>
    `/dashboard?${new URLSearchParams({ ...(Object.fromEntries(Object.entries(sp).filter(([k, v]) => v && !["tab", "periode", "dari", "sampai"].includes(k))) as Record<string, string>), ...(t === "bulanan" ? { tab: t } : {}) })}`;
  return (
    <div className="space-y-6">
      <DashboardLive awal={sidik} />
      <section className="flex items-center gap-5 overflow-hidden rounded-3xl bg-gradient-to-r from-matur-400 to-matur-600 p-5 text-white">
        <Image
          src={`/mascot/${r.mascot}.png`}
          alt=""
          width={96}
          height={96}
          priority
          className="hidden rounded-2xl sm:block"
        />
        <div>
          <p className="text-sm text-white/80">{r.label}</p>
          <h1 className="text-2xl font-bold sm:text-3xl">
            Sugeng rawuh, {s.nama}!
          </h1>
          <p className="mt-1 text-white/90">{active.outletNama}</p>
        </div>
      </section>

      {!adminHome && tertinggal.length > 0 && (
        <Link
          href="/pengaturan/pos#tertinggal"
          className="block rounded-xl border-2 border-red-300 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800"
        >
          ⚠️ {tertinggal.length} kas POS tertinggal (
          {[...new Set(tertinggal.map((k) => k.outlet))].join(", ")}) — belum
          ditutup setelah shift berakhir dan menghalangi kas berikutnya. Tutup
          sekarang ›
        </Link>
      )}
      {!adminHome && belumDihitung > 0 && (
        <Link
          href="/pengaturan/pos#riwayat-kas"
          className="block rounded-xl border-2 border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900"
        >
          🕛 {belumDihitung} kas POS ditutup otomatis oleh sistem dan uangnya
          belum dihitung. Isi hitungan uang fisik ›
        </Link>
      )}
      {!adminHome && pendaftar > 0 && (
        <Link
          href="/pengguna"
          className="block rounded-xl border-2 border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900"
        >
          🔔 {pendaftar} {staf ? "pendaftar kasir/barista" : "pendaftar baru"}{" "}
          menunggu persetujuan → buka{" "}
          {staf ? "Akun Kasir & Barista" : "Pengguna & Akses"}
        </Link>
      )}

      {active.role === "finance" && (
        <Link
          href="/hpp-menu"
          className="flex items-center justify-between rounded-2xl border-2 border-green-300 bg-green-50 p-5 text-green-950"
        >
          <span>
            <b className="block text-lg">Resep & HPP Menu</b>
            <span className="text-sm">
              Cari menu, perbarui HPP titipan atau resep, dan periksa margin.
            </span>
          </span>
          <span className="rounded-xl bg-green-800 px-4 py-2 font-semibold text-white">
            Edit HPP →
          </span>
        </Link>
      )}
      {active.role === "spv" && (
        <Link
          href={`/jadwal?outlet=${active.outletId ?? ""}`}
          className="block rounded-2xl border-2 border-matur-300 bg-matur-50 p-5 text-kopi-900"
        >
          <b className="block text-lg">Kelola Jadwal Outlet</b>
          <span className="text-sm">
            Tambah jadwal, ubah tanggal/shift, atau ganti petugas. Pilih tanggal
            lalu Kelola tanggal →
          </span>
        </Link>
      )}
      {/* Owner & Admin Pusat: ringkasan POS paling atas, lalu stok, lalu karyawan (peringatan ada di lonceng) */}
      {adminHome && (
        <Suspense fallback={<Skeleton h="h-32" />}>
          <RingkasPos />
        </Suspense>
      )}
      {["owner", "admin_pusat", "finance", "admin_gudang", "spv"].includes(
        active.role,
      ) && (
        <Suspense fallback={<Skeleton h="h-24" />}>
          <RingkasStok s={s} />
        </Suspense>
      )}

      {active.role === "hrd" && (
        <Suspense fallback={<Skeleton h="h-48" />}>
          <KartuOmzetHariIni
            tautan={{ href: "/laporan-pos", teks: "Buka Laporan POS & Stok" }}
          />
        </Suspense>
      )}
      {["owner", "hrd", "spv"].includes(active.role) && (
        <Suspense fallback={<Skeleton h="h-32" />}>
          {active.role === "hrd" ? (
            <HrdOverview
              s={s}
              outletId={sp.hrd_outlet}
              periode={sp.hrd_periode}
              tanggal={sp.hrd_tgl}
            />
          ) : (
            <RingkasSdm s={s} />
          )}
        </Suspense>
      )}

      {active.role === "mitra" && (
        <>
          <Suspense fallback={<Skeleton h="h-48" />}>
            <KartuOmzetHariIni
              outletNama={
                [
                  ...new Set(
                    s.assignments
                      .filter((a) => a.role === "mitra" && a.outletId)
                      .map((a) => a.outletNama),
                  ),
                ].join(", ") || undefined
              }
              tautan={{ href: "/portal/pos", teks: "Buka POS Outlet" }}
            />
          </Suspense>
        </>
      )}
      {kartuBaru && (
        <>
          <Suspense fallback={<Skeleton h="h-48" />}>
            <KartuOmzetHariIni
              outletId={outletId}
              outletNama={outlets.find((o) => o.id === outletId)?.nama}
            />
          </Suspense>
        </>
      )}
      {active.role === "mitra" && (
        <Suspense fallback={<Skeleton h="h-40" />}>
          <MitraRingkas userId={s.userId} nama={s.nama} />
        </Suspense>
      )}
      {duaTab && (
        <nav className="flex gap-1 rounded-2xl bg-matur-50 p-1 text-sm font-semibold">
          {[
            ["harian", "📈 Penjualan Harian (POS)"],
            ["bulanan", "📊 Laporan Keuangan"],
          ].map(([k, l]) => (
            <Link
              key={k}
              href={tabHref(k)}
              className={`flex-1 rounded-xl px-3 py-2 text-center ${tab === k ? "bg-white text-kopi-900 shadow-sm" : "text-stone-500"}`}
            >
              {l}
            </Link>
          ))}
        </nav>
      )}
      {!adminHome && (lihatPenjualan || lihatLaporan) && (
        <Filters
          key={tab}
          jenis={tab === "bulanan" ? "bulan" : "tanggal"}
          outlets={pusat || gudangPusat ? outlets : null}
          canSim={canSim && tab === "harian"}
          ringkasHp={kartuBaru && tab === "harian"}
        />
      )}
      {!adminHome && lihatLaporan && tab === "bulanan" && (
        <Suspense fallback={<Skeleton h="h-96" />}>
          <LaporanRingkas
            outlets={outlets}
            outletId={pusat ? outletId : null}
            dari={r0.dari}
            sampai={r0.sampai}
          />
        </Suspense>
      )}
      {!adminHome && tab === "harian" && (
        <Suspense fallback={<Skeleton h="h-96" />}>
          <SalesDashboard
            outlets={outlets}
            outletId={outletId}
            periode={sp.periode ?? "bulan"}
            kDari={sp.dari}
            kSampai={sp.sampai}
            mode={simulasi ? "simulasi" : "asli"}
            ringkasHp={kartuBaru}
          />
        </Suspense>
      )}
      {pusat && (
        <Suspense fallback={<Skeleton h="h-48" />}>
          <ProjectsOverview />
        </Suspense>
      )}
      {PROYEK.includes(active.role) && (
        <Suspense fallback={<Skeleton h="h-96" />}>
          <ProjectDetailCharts />
        </Suspense>
      )}
    </div>
  );
}

function Skeleton({ h }: { h: string }) {
  return (
    <div
      className={`${h} animate-pulse rounded-2xl bg-matur-50`}
      aria-busy="true"
    />
  );
}
