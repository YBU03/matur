import type {AturanShift} from "@/lib/pos-alur";
import { notFound } from "next/navigation";
import { getSession } from "@/lib/session";
import { supabaseServer } from "@/lib/supabase/server";
import type { AksesOutlet } from "./akses-outlet";
import { PanelPos, type PanelData } from "./view";
import { ModeHematPanel } from "./mode-hemat-panel";
import { SETELAN_HEMAT_AWAL, type SetelanHemat } from "@/lib/mode-hemat";
import Link from "next/link";
import {
  BarisAngka,
  ChipHeader,
  HeaderHalaman,
  KartuAngka,
  tombolHeader,
} from "@/components/ui-halaman";
export default async function Page() {
  const s = await getSession();
  if (
    !s?.active ||
    !["owner", "hrd", "admin_gudang", "admin_pusat", "spv", "finance"].includes(
      s.active.role,
    )
  )
    notFound();
  const db = await supabaseServer();
  const { data, error } = await db.rpc("panel_pos_admin");
  if (error) throw new Error(error.message);
  const { data: akses, error: aksesError } = await db.rpc(
    "panel_akses_pos_outlet",
  );
  if (aksesError) throw new Error(aksesError.message);
  const {data: aturan, error: aturanError} = await db.rpc("panel_alur_shift_pos");
  if(aturanError) throw new Error(aturanError.message);
  const allowed = (akses ?? []) as AksesOutlet[];
  const { data: hemat } = await db.rpc("setelan_mode_hemat");
  const bisaVoid = ["owner", "admin_pusat", "hrd", "admin_gudang"].includes(s.active.role);
  const { data: ov } = bisaVoid
    ? await db.from("outlet").select("id, nama, void_wajib_pin").eq("mode", "asli").is("deleted_at", null).order("tgl_mulai")
    : { data: [] };
  const panel = data as PanelData;
  if (["hrd", "admin_gudang"].includes(s.active.role)) {
    const ids = new Set(allowed.map((x) => x.id));
    panel.outlets = panel.outlets.filter((x) => ids.has(x.id));
    panel.devices = panel.devices.filter((x) => ids.has(x.outlet_id));
    panel.sessions = panel.sessions.filter((x) => ids.has(x.outlet_id));
    panel.staf = panel.staf.filter((x) =>
      x.tugas?.some((t) => ids.has(t.outlet_id)),
    );
    panel.pindah = panel.pindah?.filter((x) =>
      panel.sessions.some((y) => y.id === x.sesi_id),
    );
  }
  const sesiBuka = panel.sessions.filter((x) => !x.ditutup_at).length;
  const perangkatAktif = panel.devices.filter(
    (x) => x.status === "aktif",
  ).length;
  const aksesAktif = allowed.filter((x) => x.username && x.aktif).length;
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <HeaderHalaman
        ikon="🧾"
        judul="Akses Kasir POS per Outlet"
        keterangan="Kelola akun outlet dan pilihan alur shift. Alur langsung tetap tersedia untuk pelatihan."
        aksi={
          <Link href="/pengguna" className={tombolHeader}>
            👥 Kelola Pengguna Matoer
          </Link>
        }
      >
        <ChipHeader>{panel.outlets.length} outlet</ChipHeader>
        {sesiBuka > 0 && <ChipHeader>🟢 {sesiBuka} kas sedang buka</ChipHeader>}
      </HeaderHalaman>
      <BarisAngka>
        <KartuAngka
          ikon="🏪"
          label="Outlet"
          nilai={panel.outlets.length}
          sub="dalam kewenangan akun"
        />
        <KartuAngka
          ikon="🔐"
          label="Akun POS aktif"
          nilai={`${aksesAktif}/${allowed.length}`}
          sub="akses kasir outlet"
          nada="biru"
        />
        <KartuAngka
          ikon="📱"
          label="Perangkat aktif"
          nilai={`${perangkatAktif}/${panel.devices.length}`}
          sub="tablet & antrean"
          nada="ungu"
        />
        <KartuAngka
          ikon="💵"
          label="Kas terbuka"
          nilai={sesiBuka}
          sub={`${panel.sessions.length} sesi tercatat`}
          nada={sesiBuka ? "hijau" : "netral"}
        />
      </BarisAngka>
      {["owner", "admin_pusat"].includes(s.active.role) && <ModeHematPanel awal={{ ...SETELAN_HEMAT_AWAL, ...((hemat ?? {}) as Partial<SetelanHemat>) }} />}
      <PanelPos aturan={(aturan??[]) as AturanShift[]} data={panel} role={s.active.role} akses={allowed} voidOutlets={(ov ?? []) as { id: string; nama: string; void_wajib_pin: boolean }[]} />
    </div>
  );
}
