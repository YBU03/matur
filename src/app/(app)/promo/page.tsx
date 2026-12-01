import { notFound } from "next/navigation";
import { getSession } from "@/lib/session";
import { supabaseServer } from "@/lib/supabase/server";
import { tglOperasional } from "@/lib/hari-operasional";
import type { Promo, PemakaianPromo } from "@/lib/promo";
import { PromoPanel } from "./panel";
export default async function PromoPage({
  searchParams,
}: {
  searchParams: Promise<{
    dari?: string;
    sampai?: string;
    outlet?: string;
    campaign?: string;
  }>;
}) {
  const s = await getSession();
  if (
    !s?.active ||
    ![
      "owner",
      "admin_pusat",
      "admin_gudang",
      "hrd",
      "spv",
      "finance",
      "marketing",
    ].includes(s.active.role)
  )
    notFound();
  const sp = await searchParams;
  const hari = tglOperasional();
  const valid = (x?: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(x ?? "") && Number.isFinite(Date.parse(x!));
  const dari = valid(sp.dari) ? sp.dari! : hari,
    sampai = valid(sp.sampai) ? sp.sampai! : hari;
  const o = s.active.role === "spv" ? s.active.outletId : sp.outlet || null;
  if (s.active.role === "spv" && !o) notFound();
  const db = await supabaseServer();
  // Marketing receives only selling prices and names via a narrow RPC, never raw HPP/master rows.
  const katalog =
    s.active.role === "marketing"
      ? await db.rpc("katalog_promo_marketing")
      : null;
  const mk = katalog?.data as
    | import("@/lib/marketing").KatalogMarketing
    | undefined;
  const [promos, outlets, menus, variants, kategori, performa] =
    await Promise.all([
      db.rpc("daftar_promo", { o, manajemen: true }),
      katalog
        ? Promise.resolve({ data: mk?.outlets ?? [], error: katalog.error })
        : db
            .from("outlet")
            .select("id,nama")
            .is("deleted_at", null)
            .order("nama"),
      katalog
        ? Promise.resolve({ data: mk?.menus ?? [], error: katalog.error })
        : db
            .from("menu")
            .select(
              "id,nama,kemasan,harga_langsung,harga_ojol,kategori_id,penyajian,jenis_kemasan",
            )
            .eq("aktif", true)
            .eq("mode", "asli")
            .is("deleted_at", null)
            .order("nama"),
      katalog
        ? Promise.resolve({ data: mk?.variants ?? [], error: katalog.error })
        : db
            .from("varian")
            .select("id,nama,grup,menu_id")
            .is("deleted_at", null)
            .order("nama"),
      katalog
        ? Promise.resolve({ data: mk?.kategori ?? [], error: katalog.error })
        : db
            .from("kategori_menu")
            .select("id,nama")
            .eq("mode", "asli")
            .is("deleted_at", null)
            .order("urutan"),
      db.rpc("performa_promo", { o, d: dari, s: sampai }),
    ]);
  const analysis = performa.data as
    | import("@/lib/promo-performa").DataPerforma
    | null;
  const fallback = performa.error
    ? await db.rpc("laporan_promo", { o, d: dari, s: sampai })
    : null;
  return (
    <PromoPanel
      selectedCampaign={sp.campaign ?? ""}
      promos={(promos.data ?? []) as Promo[]}
      outlets={(outlets.data ?? []).filter(
        (x) => s.active!.role !== "spv" || x.id === o,
      )}
      menus={menus.data ?? []}
      variants={variants.data ?? []}
      laporan={
        (analysis?.transaksi ?? fallback?.data ?? []) as PemakaianPromo[]
      }
      kategori={kategori.data ?? []}
      performa={analysis}
      error={
        promos.error?.message ||
        fallback?.error?.message ||
        outlets.error?.message ||
        menus.error?.message ||
        variants.error?.message ||
        kategori.error?.message ||
        performa.error?.message
      }
      bisaEdit={s.active.role !== "finance"}
      spv={s.active.role === "spv"}
      dari={dari}
      sampai={sampai}
      outlet={o ?? ""}
    />
  );
}
